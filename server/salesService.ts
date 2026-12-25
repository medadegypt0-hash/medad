import { assertMoney } from "../src/shared/money.ts";
import {
  FORBIDDEN_ORDER_FIELDS,
  createOrderRequestSchema,
} from "../src/shared/schemas.ts";
import {
  DEFAULT_PUBLIC_SETTINGS,
  computeDiscountAmountMinor,
  generateOrderCode,
  isValidImageUrl,
  type Discount,
  type Edition,
  type Order,
  type Product,
  type PublicSettings,
} from "../src/shared/types.ts";
import {
  buildEditionArtifactBuffer,
  resolveCandidateArtifactKeys,
  verifySignedDownloadToken,
} from "./artifacts.ts";
import { getArtifactObject, isStorageConfigured } from "./storage.ts";

export class SalesError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "SalesError";
    this.status = status;
  }
}

export interface OrderStoreDeps {
  getEdition: (slug: string) => Promise<Edition | null>;
  getDiscount: (code: string) => Promise<Discount | null>;
  getOrder: (code: string) => Promise<Order | null>;
  saveOrder: (code: string, order: Order) => Promise<void>;
  patchOrder: (code: string, patch: Record<string, unknown>) => Promise<void>;
  getProduct: (id: string) => Promise<Product | null>;
  patchProduct: (id: string, patch: Record<string, unknown>) => Promise<void>;
  findEditionsByProductId: (productId: string) => Promise<Edition[]>;
  patchEdition: (slug: string, patch: Record<string, unknown>) => Promise<void>;
  cardEnabled: () => Promise<boolean>;
  getSettings?: () => Promise<PublicSettings>;
  fetchObject?: (key: string) => Promise<{ body: Buffer; contentType: string } | null>;
}

function estimateDataUrlBytes(url: string): number {
  const comma = url.indexOf(",");
  if (comma === -1) return 0;
  return Math.floor(((url.length - comma - 1) * 3) / 4);
}

export function findForbiddenOrderField(rawBody: unknown): string | null {
  if (!rawBody || typeof rawBody !== "object" || Array.isArray(rawBody)) {
    return null;
  }
  const obj = rawBody as Record<string, unknown>;
  for (const field of FORBIDDEN_ORDER_FIELDS) {
    if (field in obj && obj[field] !== undefined) {
      return field;
    }
  }
  return null;
}

export async function createServerOrder(
  rawBody: unknown,
  deps: Pick<OrderStoreDeps, "getEdition" | "getDiscount" | "getOrder" | "saveOrder" | "cardEnabled">
): Promise<Order> {
  const forbidden = findForbiddenOrderField(rawBody);
  if (forbidden) {
    throw new SalesError(400, "لا يُسمح بإرسال السعر أو الخصم أو حالة الطلب من المتصفح.");
  }

  const parsed = createOrderRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    throw new SalesError(400, "بيانات الطلب غير مكتملة أو غير صالحة.");
  }

  const input = parsed.data;
  if (input.paymentMethod === "card") {
    const enabled = await deps.cardEnabled();
    if (!enabled) {
      throw new SalesError(400, "الدفع بالبطاقة غير مفعّل حالياً.");
    }
  }

  let receiptUrl: string | null = null;
  if (input.receiptUrl && input.receiptUrl.trim()) {
    const raw = input.receiptUrl.trim();
    if (/^data:image\/svg/i.test(raw) || !isValidImageUrl(raw)) {
      throw new SalesError(400, "صيغة غير مدعومة");
    }
    if (raw.startsWith("data:image/") && estimateDataUrlBytes(raw) > 350 * 1024) {
      throw new SalesError(400, "حجم صورة الإيصال يتجاوز 350 KB.");
    }
    receiptUrl = raw;
  }

  const edition = await deps.getEdition(input.editionSlug);
  if (!edition || edition.status !== "published") {
    throw new SalesError(404, "هذا المنتج غير متاح.");
  }

  const subtotalEGPMinor = edition.priceEGPMinor;
  assertMoney(subtotalEGPMinor, "subtotalEGPMinor");
  if (subtotalEGPMinor <= 0) {
    throw new SalesError(400, "سعر الإصدار غير صالح حالياً.");
  }

  let discountCode = "";
  let discountAmountEGPMinor = 0;
  const rawDiscCode = (input.discountCode || "").trim().toUpperCase();
  if (rawDiscCode) {
    const disc = await deps.getDiscount(rawDiscCode);
    if (!disc || disc.active !== true) {
      throw new SalesError(400, "كود الخصم غير صالح أو غير نشط.");
    }
    if (disc.minEGPMinor && subtotalEGPMinor < disc.minEGPMinor) {
      throw new SalesError(400, "قيمة الطلب أقل من الحد الأدنى لهذا الكود.");
    }
    discountAmountEGPMinor = computeDiscountAmountMinor(subtotalEGPMinor, disc);
    assertMoney(discountAmountEGPMinor, "discountAmountEGPMinor");
    discountCode = rawDiscCode;
  }

  const totalEGPMinor = subtotalEGPMinor - discountAmountEGPMinor;
  assertMoney(totalEGPMinor, "totalEGPMinor");

  let code = generateOrderCode();
  const existing = await deps.getOrder(code);
  if (existing) {
    code = generateOrderCode();
  }

  const now = new Date().toISOString();
  const artifactKey =
    edition.downloadPath && edition.downloadPath.startsWith("artifacts/")
      ? edition.downloadPath
      : undefined;

  const order: Order = {
    code,
    editionSlug: edition.slug,
    items: [
      {
        productId: edition.slug,
        title: edition.title,
        priceMinor: subtotalEGPMinor,
        qty: 1,
      },
    ],
    subtotalEGPMinor,
    totalEGPMinor,
    currency: "EGP",
    ...(discountCode ? { discountCode, discountAmountEGPMinor } : { discountAmountEGPMinor: 0 }),
    paymentMethod: input.paymentMethod,
    customerName: input.customerName,
    customerContact: input.customerContact,
    ...(input.customerEmail ? { customerEmail: input.customerEmail } : {}),
    ...(input.customerPhone ? { customerPhone: input.customerPhone } : {}),
    ...(receiptUrl ? { receiptUrl } : {}),
    ...(artifactKey ? { artifactKey } : {}),
    ...(edition.artifactContentType ? { artifactContentType: edition.artifactContentType } : {}),
    ...(edition.artifactFilename ? { artifactFilename: edition.artifactFilename } : {}),
    status: "pending_review",
    timeline: [
      {
        status: "pending_review",
        at: now,
        by: "system",
        note: "تم إنشاء الطلب وحساب الإجمالي على السيرفر.",
      },
    ],
    createdAt: now,
    updatedAt: now,
  };

  await deps.saveOrder(code, order);
  return order;
}

export async function resolvePaidOrderDownload(
  token: string,
  deps: Pick<
    OrderStoreDeps,
    "getOrder" | "getEdition" | "patchOrder" | "fetchObject" | "getProduct" | "getSettings"
  >
): Promise<{
  body: Buffer;
  contentType: string;
  filename: string;
  downloadCount: number;
  rebuilt?: boolean;
}> {
  const verified = verifySignedDownloadToken(token);
  if (!verified) {
    throw new SalesError(403, "الرابط غير صالح بعد.");
  }

  const order = await deps.getOrder(verified.orderCode);
  if (
    !order ||
    (order.status !== "paid" && order.status !== "delivered") ||
    order.editionSlug !== verified.slug
  ) {
    throw new SalesError(403, "الرابط غير صالح بعد.");
  }

  // Note: intentionally do NOT require edition.status === "published" so existing
  // buyers keep their downloads even after a product is deleted/unpublished.
  const edition = await deps.getEdition(verified.slug);
  const candidates: string[] = [];
  if (order.artifactKey && order.artifactKey.startsWith("artifacts/")) {
    candidates.push(order.artifactKey);
  }
  if (edition?.downloadPath && edition.downloadPath.startsWith("artifacts/")) {
    if (!candidates.includes(edition.downloadPath)) {
      candidates.push(edition.downloadPath);
    }
  }
  for (const k of resolveCandidateArtifactKeys(verified.slug)) {
    if (!candidates.includes(k)) candidates.push(k);
  }

  let foundKey = "";
  let foundObj: { body: Buffer; contentType: string } | null = null;
  let rebuilt = false;
  let rebuiltFilename = "";

  const canUseStorage = Boolean(deps.fetchObject) || isStorageConfigured();
  if (canUseStorage) {
    const fetchObj = deps.fetchObject ?? getArtifactObject;
    for (const key of candidates) {
      const obj = await fetchObj(key);
      if (obj) {
        foundKey = key;
        foundObj = obj;
        break;
      }
    }
  } else if (edition) {
    // S3 keys are not configured: rebuild the deliverable in memory from saved product/edition data.
    const savedProduct = edition.productId ? await deps.getProduct(edition.productId) : null;
    const settings = deps.getSettings ? await deps.getSettings() : DEFAULT_PUBLIC_SETTINGS;
    const productForBuild: Product = savedProduct ?? {
      id: edition.productId || edition.slug,
      type: edition.type,
      title: edition.title,
      titleEn: edition.titleEn || edition.title,
      subtitle: edition.subtitle || "",
      description: edition.description || "",
      descriptionEn: edition.description || "",
      language: "ar",
      targetMarket: "EG",
      items: [
        {
          title: edition.title,
          body: edition.description || edition.subtitle || edition.title,
          keyTakeaway: edition.subtitle || edition.title,
        },
      ],
      features: edition.features ?? [],
      assets: [],
      designConfig: {
        theme: "navy-gold",
        coverImageUrl: edition.coverImageUrl,
        previewImages: edition.previewImages,
      },
      status: "published",
      priceEGPMinor: edition.priceEGPMinor,
      priceUSDMinor: edition.priceUSDMinor,
      slug: edition.slug,
      deliveryKind: edition.deliveryKind,
      createdAt: edition.createdAt,
      updatedAt: edition.updatedAt,
    };
    const built = await buildEditionArtifactBuffer(productForBuild, edition, settings);
    foundObj = { body: built.buffer, contentType: built.contentType };
    foundKey = `rebuilt/${edition.slug}/${built.filename}`;
    rebuiltFilename = built.filename;
    rebuilt = true;
  }

  if (!foundObj || !foundKey) {
    throw new SalesError(404, "ملف الإصدار غير متاح حالياً.");
  }

  const nextCount = Number(order.downloadCount ?? 0) + 1;
  await deps.patchOrder(order.code, {
    downloadCount: nextCount,
    lastDownloadedAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });

  const filename =
    order.artifactFilename ||
    edition?.artifactFilename ||
    rebuiltFilename ||
    foundKey.split("/").pop() ||
    `${verified.slug}.bin`;

  return {
    body: foundObj.body,
    contentType: order.artifactContentType || edition?.artifactContentType || foundObj.contentType,
    filename,
    downloadCount: nextCount,
    rebuilt,
  };
}

export async function deleteProductAndUnpublishEdition(
  productId: string,
  deps: Pick<
    OrderStoreDeps,
    "getProduct" | "patchProduct" | "getEdition" | "findEditionsByProductId" | "patchEdition"
  >
): Promise<{ productId: string; unpublishedSlugs: string[] }> {
  const product = await deps.getProduct(productId);
  if (!product) {
    throw new SalesError(404, "Product not found");
  }

  const now = new Date().toISOString();
  const slugSet = new Set<string>();
  if (product.slug) {
    const bySlug = await deps.getEdition(product.slug);
    if (bySlug) slugSet.add(bySlug.slug);
  }
  const byProductId = await deps.findEditionsByProductId(productId);
  for (const ed of byProductId) {
    if (ed.slug) slugSet.add(ed.slug);
  }

  const unpublishedSlugs: string[] = [];
  for (const slug of slugSet) {
    await deps.patchEdition(slug, {
      status: "unpublished",
      unpublishedAt: now,
      updatedAt: now,
    });
    unpublishedSlugs.push(slug);
  }

  // Soft-delete product doc (never delete Firestore data; existing buyers keep S3 downloads).
  await deps.patchProduct(productId, {
    status: "draft",
    deletedAt: now,
    updatedAt: now,
  });

  return { productId, unpublishedSlugs };
}
