import crypto from "node:crypto";
import path from "node:path";
import { z } from "zod";
import { assertMoney, parsePriceToMinor } from "../src/shared/money.ts";
import {
  PRODUCT_TYPES,
  PRODUCT_TYPE_META,
  isValidImageUrl,
  type AiDisclosure,
  type IngestedFile,
  type Product,
  type ProductItem,
  type ProductType,
} from "../src/shared/types.ts";
import { assertSafeObjectKey, isStorageConfigured, putArtifactObject } from "./storage.ts";

export class AmunIngestError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "AmunIngestError";
    this.status = status;
  }
}

export const MAX_INGEST_FILE_BYTES = 50 * 1024 * 1024; // 50 MB hard cap per file

export const amunFileSchema = z.object({
  name: z.string().trim().min(1).max(160),
  url: z.string().trim().url().max(1000),
  sha256: z.string().trim().regex(/^[a-fA-F0-9]{64}$/, "sha256 must be 64 hex chars"),
  mime: z.string().trim().min(1).max(120),
  bytes: z.number().int().positive().max(MAX_INGEST_FILE_BYTES),
});

export const aiDisclosureSchema = z.object({
  text: z.union([z.boolean(), z.string().trim().max(400)]),
  images: z.union([z.boolean(), z.string().trim().max(400)]),
  translation: z.union([z.boolean(), z.string().trim().max(400)]),
});

const sectionSchema = z.object({
  heading: z.string().trim().max(200).optional(),
  body: z.string().trim().max(12000).optional(),
});

export const amunIngestPayloadSchema = z.object({
  externalId: z
    .string()
    .trim()
    .min(2)
    .max(120)
    .regex(/^[a-zA-Z0-9._:-]+$/, "externalId contains invalid characters")
    .optional(),
  type: z.enum(PRODUCT_TYPES as [ProductType, ...ProductType[]]).optional().default("ebook"),
  title: z.string().trim().min(1).max(180),
  titleEn: z.string().trim().max(180).optional().default(""),
  subtitle: z.string().trim().max(240).optional().default(""),
  description: z.string().trim().max(2000).optional().default(""),
  descriptionEn: z.string().trim().max(2000).optional().default(""),
  language: z.enum(["ar", "en"]).optional().default("ar"),
  targetMarket: z.enum(["EG", "GULF", "WORLD"]).optional().default("EG"),
  sections: z.array(sectionSchema).max(40).optional().default([]),
  keywords: z.array(z.string().trim().max(80)).max(20).optional().default([]),
  coverImageUrl: z.string().trim().min(1),
  previewImages: z.array(z.string().trim().min(1)).length(3),
  priceEGPString: z.string().trim().min(1),
  priceUSDString: z.string().trim().optional().default("0"),
  files: z.array(amunFileSchema).max(20).optional().default([]),
  aiDisclosure: aiDisclosureSchema.optional(),
});

export function verifyAmunKey(provided: string | undefined): { ok: true } | { ok: false; status: number; error: string } {
  const expected = String(process.env.AMUN_PUBLISH_KEY || "").trim();
  if (!expected) {
    return { ok: false, status: 503, error: "AMUN_PUBLISH_KEY is not configured on this service" };
  }
  const actual = String(provided || "").trim();
  const aBuf = Buffer.from(actual);
  const bBuf = Buffer.from(expected);
  if (aBuf.length !== bBuf.length || !crypto.timingSafeEqual(aBuf, bBuf)) {
    return { ok: false, status: 401, error: "invalid publish key" };
  }
  return { ok: true };
}

export function sanitizeIngestFilename(raw: string): string {
  const base = path.basename(raw.trim()).replace(/[^a-zA-Z0-9._-]/g, "_");
  if (!base || base === "." || base === "..") {
    return "file.bin";
  }
  return base.slice(0, 120);
}

export function assertUrlMatchesAmunOrigin(fileUrl: string, amunOriginRaw?: string): URL {
  const originStr = (amunOriginRaw ?? process.env.AMUN_ORIGIN ?? "").trim();
  if (!originStr) {
    throw new AmunIngestError(503, "AMUN_ORIGIN is not configured on this service");
  }
  let expectedOrigin: URL;
  let targetUrl: URL;
  try {
    expectedOrigin = new URL(originStr);
    targetUrl = new URL(fileUrl);
  } catch {
    throw new AmunIngestError(400, "Invalid AMUN_ORIGIN or file URL");
  }
  if (expectedOrigin.protocol !== "https:" && expectedOrigin.protocol !== "http:") {
    throw new AmunIngestError(503, "AMUN_ORIGIN must use http or https");
  }
  if (targetUrl.protocol !== "https:" && targetUrl.protocol !== "http:") {
    throw new AmunIngestError(400, "File URL must use http or https");
  }
  if (targetUrl.origin !== expectedOrigin.origin) {
    throw new AmunIngestError(400, "File URL origin does not match AMUN_ORIGIN");
  }
  if (targetUrl.username || targetUrl.password) {
    throw new AmunIngestError(400, "File URL must not contain embedded credentials");
  }
  return targetUrl;
}

export async function fetchVerifyAndStoreAmunFiles(opts: {
  productId: string;
  files: z.infer<typeof amunFileSchema>[];
  amunOrigin?: string;
  fetchImpl?: typeof fetch;
  putObject?: (key: string, body: Buffer, contentType: string) => Promise<{ key: string; bytes: number; sha256: string }>;
  storageReady?: boolean;
}): Promise<IngestedFile[]> {
  if (opts.files.length === 0) return [];
  const fetchFn = opts.fetchImpl ?? fetch;
  const useStorage = opts.storageReady ?? isStorageConfigured();
  const putFn = opts.putObject ?? putArtifactObject;
  const stored: IngestedFile[] = [];

  for (const file of opts.files) {
    const validatedUrl = assertUrlMatchesAmunOrigin(file.url, opts.amunOrigin);
    const resp = await fetchFn(validatedUrl.toString(), {
      method: "GET",
      redirect: "manual",
      headers: {
        "x-amun-key": String(process.env.AMUN_PUBLISH_KEY || ""),
      },
    });
    if (resp.status >= 300 && resp.status < 400) {
      throw new AmunIngestError(400, `Redirects are not permitted when fetching ${file.name}`);
    }
    if (!resp.ok) {
      throw new AmunIngestError(400, `Failed to fetch AMUN file ${file.name} (${resp.status})`);
    }

    const arrayBuf = await resp.arrayBuffer();
    const buf = Buffer.from(arrayBuf);
    if (buf.byteLength > MAX_INGEST_FILE_BYTES) {
      throw new AmunIngestError(400, `File ${file.name} exceeds max size limit`);
    }
    if (buf.byteLength !== file.bytes) {
      throw new AmunIngestError(
        400,
        `Byte size mismatch for ${file.name}: expected ${file.bytes}, got ${buf.byteLength}`
      );
    }

    const actualSha = crypto.createHash("sha256").update(buf).digest("hex").toLowerCase();
    const expectedSha = file.sha256.toLowerCase();
    if (actualSha !== expectedSha) {
      throw new AmunIngestError(400, `SHA-256 checksum mismatch for ${file.name}`);
    }

    if (useStorage) {
      const safeName = sanitizeIngestFilename(file.name);
      const safePid = opts.productId.replace(/[^a-zA-Z0-9_-]/g, "");
      const objectKey = assertSafeObjectKey(`artifacts/ingest/${safePid}/${safeName}`);
      const uploaded = await putFn(objectKey, buf, file.mime);
      stored.push({
        name: file.name,
        url: validatedUrl.toString(),
        sha256: expectedSha,
        mime: file.mime,
        bytes: uploaded.bytes,
        storageKey: uploaded.key,
        storageStatus: "stored",
      });
    } else {
      stored.push({
        name: file.name,
        url: validatedUrl.toString(),
        sha256: expectedSha,
        mime: file.mime,
        bytes: buf.byteLength,
        storageStatus: "unconfigured",
      });
    }
  }

  return stored;
}

function estimateDataUrlBytes(url: string): number {
  const comma = url.indexOf(",");
  if (comma === -1) return 0;
  return Math.floor(((url.length - comma - 1) * 3) / 4);
}

function assertValidImage(url: string, label: string): void {
  if (!isValidImageUrl(url)) {
    throw new AmunIngestError(400, `Invalid image for ${label}`);
  }
  if (url.startsWith("data:image/") && estimateDataUrlBytes(url) > 350 * 1024) {
    throw new AmunIngestError(400, `Image ${label} exceeds 350 KB limit`);
  }
}

export interface AmunUpsertDeps {
  findByExternalId: (externalId: string) => Promise<Product | null>;
  saveProduct: (id: string, product: Product) => Promise<void>;
  patchProduct: (id: string, patch: Record<string, unknown>) => Promise<void>;
  fetchImpl?: typeof fetch;
  putObject?: (key: string, body: Buffer, contentType: string) => Promise<{ key: string; bytes: number; sha256: string }>;
  storageReady?: boolean;
  amunOrigin?: string;
}

export async function upsertAmunProduct(
  rawBody: unknown,
  deps: AmunUpsertDeps
): Promise<{ action: "created" | "updated"; product: Product }> {
  const parsed = amunIngestPayloadSchema.safeParse(rawBody);
  if (!parsed.success) {
    const detail = parsed.error.issues
      .slice(0, 5)
      .map((i) => `${i.path.join(".") || "root"}: ${i.message}`)
      .join("; ");
    throw new AmunIngestError(400, `Invalid ingest payload: ${detail}`);
  }

  const input = parsed.data;
  assertValidImage(input.coverImageUrl, "coverImageUrl");
  input.previewImages.forEach((img, idx) => assertValidImage(img, `previewImages[${idx}]`));

  const priceEGPMinor = parsePriceToMinor(input.priceEGPString);
  const priceUSDMinor = input.priceUSDString ? parsePriceToMinor(input.priceUSDString) : 0;
  assertMoney(priceEGPMinor, "priceEGPMinor");
  assertMoney(priceUSDMinor, "priceUSDMinor");
  if (priceEGPMinor <= 0) {
    throw new AmunIngestError(400, "priceEGPString must be greater than zero");
  }

  const isLong = PRODUCT_TYPE_META[input.type].isLongForm;
  const items: ProductItem[] = input.sections
    .map((section) => {
      const heading = String(section?.heading || "").trim().slice(0, 200);
      const text = String(section?.body || "").trim().slice(0, 12000);
      if (!heading || !text) return null;
      if (isLong) {
        const stop = text.search(/[.!؟]/);
        const keyTakeaway = stop > 12 ? text.slice(0, stop + 1).slice(0, 220) : "";
        return { title: heading, body: text, keyTakeaway };
      }
      return { name: heading, note: text.slice(0, 600) };
    })
    .filter((x): x is ProductItem => x !== null)
    .slice(0, 30);

  const existing = input.externalId ? await deps.findByExternalId(input.externalId) : null;
  const now = new Date().toISOString();
  const productId = existing ? existing.id : `prd_${crypto.randomBytes(6).toString("hex")}`;

  const ingestedFiles = await fetchVerifyAndStoreAmunFiles({
    productId,
    files: input.files,
    amunOrigin: deps.amunOrigin,
    fetchImpl: deps.fetchImpl,
    putObject: deps.putObject,
    storageReady: deps.storageReady,
  });

  const aiDisclosure: AiDisclosure | undefined = input.aiDisclosure
    ? {
        text: input.aiDisclosure.text,
        images: input.aiDisclosure.images,
        translation: input.aiDisclosure.translation,
      }
    : existing?.aiDisclosure;

  const features = input.keywords.slice(0, 8);
  const meta = PRODUCT_TYPE_META[input.type];

  if (existing) {
    const patch: Record<string, unknown> = {
      externalId: input.externalId,
      type: input.type,
      title: input.title,
      titleEn: input.titleEn,
      subtitle: input.subtitle,
      description: input.description,
      descriptionEn: input.descriptionEn,
      language: input.language,
      targetMarket: input.targetMarket,
      items: items.length > 0 ? items : existing.items,
      features: features.length > 0 ? features : existing.features ?? [],
      designConfig: {
        ...existing.designConfig,
        theme: "navy-gold",
        coverImageUrl: input.coverImageUrl,
        previewImages: input.previewImages,
      },
      priceEGPMinor,
      priceUSDMinor,
      deliveryKind: meta.deliveryKind,
      status: existing.status === "published" ? "published" : "ready",
      updatedAt: now,
    };
    if (ingestedFiles.length > 0) patch.ingestedFiles = ingestedFiles;
    if (aiDisclosure) patch.aiDisclosure = aiDisclosure;
    if (existing.deletedAt) {
      patch.deletedAt = "";
    }
    await deps.patchProduct(existing.id, patch);
    return {
      action: "updated",
      product: { ...existing, ...patch } as Product,
    };
  }

  const product: Product = {
    id: productId,
    ...(input.externalId ? { externalId: input.externalId } : {}),
    type: input.type,
    title: input.title,
    titleEn: input.titleEn,
    subtitle: input.subtitle,
    description: input.description,
    descriptionEn: input.descriptionEn,
    language: input.language,
    targetMarket: input.targetMarket,
    items,
    features,
    assets: [],
    ...(ingestedFiles.length > 0 ? { ingestedFiles } : {}),
    ...(aiDisclosure ? { aiDisclosure } : {}),
    designConfig: {
      theme: "navy-gold",
      coverImageUrl: input.coverImageUrl,
      previewImages: input.previewImages,
    },
    status: "ready",
    priceEGPMinor,
    priceUSDMinor,
    deliveryKind: meta.deliveryKind,
    createdAt: now,
    updatedAt: now,
  };
  await deps.saveProduct(productId, product);
  return { action: "created", product };
}
