import "dotenv/config";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import express, { type Request, type Response } from "express";
import { createServer as createViteServer } from "vite";
import { assertMoney, parsePriceToMinor } from "./src/shared/money.ts";
import { generateProductRequestSchema } from "./src/shared/schemas.ts";
import {
  CLOTHING_SIZES,
  DEFAULT_PUBLIC_SETTINGS,
  ORDER_STATUS_LABELS,
  PRODUCT_TYPE_META,
  computeDiscountAmountMinor,
  isPhysicalItem,
  requiresSize,
  isTestOrder,
  isValidImageUrl,
  isValidOrderCode,
  isValidSlug,
  toEditionSlug,
  type Discount,
  type Edition,
  type Order,
  type OrderStatus,
  type OrderTimelineEntry,
  type Product,
  type PublicSettings,
  type ReplyThread,
} from "./src/shared/types.ts";
import {
  buildEditionArtifact,
  buildEditionArtifactBuffer,
  createSignedDownloadToken,
  enforceSigningSecretOrExit,
  verifySignedDownloadToken,
} from "./server/artifacts.ts";
import {
  extractOrderCodeFromText,
  runCustomerAssistant,
  runReplyCopilot,
  type AssistantMessage,
} from "./server/aiSurfaces.ts";
import { getOwnerEmails, requireOwner } from "./server/auth.ts";
import { shippingFeeForGovernorate } from "./src/shared/shipping.ts";
import { getCardPaymentAdapter } from "./server/payments.ts";
import { publicRateLimiter } from "./server/rateLimit.ts";
import {
  CredentialsMissingError,
  FirestoreRequestError,
  deleteDoc,
  enforceDatabaseIdOrExit,
  getCredentialsStatus,
  getDoc,
  getDocCached,
  getFirestoreConfig,
  invalidateCollectionCache,
  listCollection,
  listCollectionAll,
  listCollectionCached,
  patchDoc,
  setDoc,
} from "./server/firestore.ts";
import { generateProductDraft } from "./server/gemini.ts";
import { mountEngine } from "./server/engine/index.ts";
import { cloudinarySignedUrl } from "./server/cloudinary.ts";
import { EditionFileError, putEditionFileChunk, readEditionFile } from "./server/editionFiles.ts";
import { StorageNotConfiguredError } from "./server/storage.ts";
import { mountCompany } from "./company.ts";
import { mountOwnerStudio, recordStudioEvent } from "./server/ownerStudio.ts";
import {
  defaultSalesManagerState,
  type AiActionLog,
  type SalesManagerMode,
  type SalesManagerState,
} from "./server/salesManager.ts";
import { seedFlagshipBudgetPlanner, FLAGSHIP_SLUG } from "./server/flagshipBudgetPlanner.ts";

// R1: Exit immediately with the exact message if FIRESTORE_DATABASE_ID is missing or empty.
// Only explicit non-production --dev-preview boots the UI shell without a DB id; it NEVER
// substitutes "(default)", and every Firestore read/write still enforces assertDatabaseId().
const IS_DEV_PREVIEW =
  process.env.NODE_ENV !== "production" && process.argv.includes("--dev-preview");
const FIRESTORE_DATABASE_ID = IS_DEV_PREVIEW
  ? (process.env.FIRESTORE_DATABASE_ID ?? "").trim()
  : enforceDatabaseIdOrExit();

if (process.env.NODE_ENV === "production") {
  enforceSigningSecretOrExit(true);
}

const app = express();
app.set("trust proxy", 1);
app.use(express.json({ limit: "4mb" }));

function handleServerError(res: Response, err: unknown): void {
  if (err instanceof CredentialsMissingError) {
    res.status(503).json({ error: "server credentials missing" });
    return;
  }
  if (err instanceof FirestoreRequestError) {
    // A customer should never see a raw Firestore status. 429 and 5xx are
    // transient (quota, rate limit, upstream blip), so answer with a calm
    // notice the client turns into "try again" instead of an error page.
    if (err.status === 429 || err.status >= 500) {
      console.warn(
        `[server] firestore transient ${err.status} on ${err.collection}/${err.documentId}`
      );
      res.status(503).json({
        error: "الخدمة مشغولة لحظة، ودي مش مشكلة من عندك. جرّب تاني بعد شوية.",
        retry: true,
        code: `firestore_${err.status}`,
      });
      return;
    }
    res.status(err.status === 404 ? 404 : 502).json({
      error: "مقدرناش نجيب البيانات المطلوبة. جرّب تاني.",
      retry: true,
      code: `firestore_${err.status}`,
    });
    return;
  }
  const message = err instanceof Error ? err.message : "Unexpected server error";
  console.error("[server] error:", message);
  res.status(500).json({ error: message });
}

function estimateDataUrlBytes(url: string): number {
  const comma = url.indexOf(",");
  if (comma === -1) return 0;
  const b64 = url.slice(comma + 1);
  return Math.floor((b64.length * 3) / 4);
}

function assertValidImageOrThrow(url: string, label: string): void {
  if (!isValidImageUrl(url)) {
    throw new Error(
      `Invalid image for ${label}. Only JPEG/PNG base64 data URLs or safe paths are accepted; SVG data URLs are rejected.`
    );
  }
  if (url.startsWith("data:image/")) {
    const bytes = estimateDataUrlBytes(url);
    if (bytes > 350 * 1024) {
      throw new Error(
        `Image ${label} exceeds 350 KB limit (${Math.round(bytes / 1024)} KB). Lower JPEG quality and retry.`
      );
    }
  }
}

async function readSettingsOrDefault(): Promise<PublicSettings> {
  if (getCredentialsStatus() === "missing") {
    return { ...DEFAULT_PUBLIC_SETTINGS, adminEmails: getOwnerEmails() };
  }
  try {
    const doc = await getDocCached<PublicSettings>("settings", "public", 60_000);
    return doc ? { ...DEFAULT_PUBLIC_SETTINGS, ...doc } : { ...DEFAULT_PUBLIC_SETTINGS };
  } catch {
    return { ...DEFAULT_PUBLIC_SETTINGS };
  }
}

async function incrementAiUsage(field: "productDrafts" | "assistantChats" | "replySuggestions"): Promise<void> {
  if (getCredentialsStatus() === "missing") return;
  const day = new Date().toISOString().slice(0, 10);
  try {
    const existing = await getDoc<Record<string, unknown>>("ai_usage", day);
    const current = Number(existing?.[field] ?? 0);
    await setDoc(
      "ai_usage",
      day,
      {
        date: day,
        [field]: Number.isSafeInteger(current) ? current + 1 : 1,
        updatedAt: new Date().toISOString(),
      },
      { merge: true }
    );
  } catch (err) {
    console.error("[ai_usage] failed to increment counter:", err instanceof Error ? err.message : err);
  }
}

// ==================================================
// Health & Public Config
// ==================================================

function readPublicServerConfig(): {
  projectId: string;
  firestoreDatabaseId: string;
  credentials: "service-account" | "missing";
} {
  if (!IS_DEV_PREVIEW || FIRESTORE_DATABASE_ID) {
    return getFirestoreConfig();
  }
  return {
    projectId: (process.env.FIREBASE_PROJECT_ID || "").trim(),
    firestoreDatabaseId: "",
    credentials: getCredentialsStatus(),
  };
}

app.get("/api/health", (_req: Request, res: Response) => {
  const cfg = readPublicServerConfig();
  res.json({
    ok: true,
    buildId: process.env.BUILD_ID || "midad-p1-dev",
    projectId: cfg.projectId || "",
    firestoreDatabaseId: FIRESTORE_DATABASE_ID,
    credentials: cfg.credentials,
  });
});

app.get("/api/config/public", async (_req: Request, res: Response) => {
  const cfg = readPublicServerConfig();
  const settings = await readSettingsOrDefault();
  res.json({
    firebase: {
      apiKey: process.env.FIREBASE_API_KEY || process.env.VITE_FIREBASE_API_KEY || "",
      authDomain:
        process.env.FIREBASE_AUTH_DOMAIN || process.env.VITE_FIREBASE_AUTH_DOMAIN || "",
      projectId: cfg.projectId || process.env.VITE_FIREBASE_PROJECT_ID || "",
      appId: process.env.FIREBASE_APP_ID || process.env.VITE_FIREBASE_APP_ID || "",
      firestoreDatabaseId: FIRESTORE_DATABASE_ID,
    },
    ownerEmails: getOwnerEmails(),
    credentials: cfg.credentials,
    settings,
    siteUrl: process.env.SITE_URL || process.env.APP_URL || "",
  });
});

// ==================================================
// Public Catalog (Read-Only Published Editions)
// ==================================================

// The list is fetched by every visitor, so it must stay small: it carries text only.
// Images are base64 data URLs on the edition document, and sending them here made one
// response about 7 MB, which burned the Firestore quota in a day. The grid now points at
// /api/editions/:slug/cover, which is cached at the edge, and the full images come from
// /api/editions/:slug for the one product a buyer actually opens.
function lightEdition(e: Edition): Edition & { previewCount?: number } {
  const physical = isPhysicalItem(e);
  return {
    ...e,
    type: physical ? "physical" : e.type,
    physical,
    deliveryKind: physical ? "shipping" : e.deliveryKind,
    format: physical ? (e.format || "توصيل لباب البيت") : e.format,
    coverImageUrl: isValidSlug(e.slug) ? `/api/editions/${e.slug}/cover` : "",
    previewImages: [],
    previewCount: Array.isArray(e.previewImages) ? e.previewImages.length : 0,
  };
}

const EDITIONS_FALLBACK_PATH = path.join(process.cwd(), ".cache", "editions.json");

function writeEditionsFallback(editions: unknown[]): void {
  try {
    fs.mkdirSync(path.dirname(EDITIONS_FALLBACK_PATH), { recursive: true });
    const tmp = `${EDITIONS_FALLBACK_PATH}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(editions));
    fs.renameSync(tmp, EDITIONS_FALLBACK_PATH);
  } catch (err) {
    console.warn(`[editions] could not write the fallback catalogue: ${String(err)}`);
  }
}

function readEditionsFallback(): unknown[] | null {
  try {
    const raw = fs.readFileSync(EDITIONS_FALLBACK_PATH, "utf8");
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : null;
  } catch {
    return null;
  }
}

// One product document, cached so opening a product or a checkout costs no Firestore read.
// Order of preference: the in-memory copy (5 min) -> the copy this process wrote to disk ->
// the catalogue listing that is already cached for the grid. The last two are what keep the
// shop open when the free daily read quota is spent, which is what closed the checkout.
const EDITIONS_DISK_DIR = path.join(process.cwd(), ".cache", "editions");
const EDITION_DISK_MAX_AGE_MS = 3 * 86_400_000;

function editionDiskPath(slug: string): string {
  return path.join(EDITIONS_DISK_DIR, `${slug}.json`);
}

function writeEditionDisk(slug: string, edition: Edition): void {
  try {
    fs.mkdirSync(EDITIONS_DISK_DIR, { recursive: true });
    const target = editionDiskPath(slug);
    const tmp = `${target}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(edition));
    fs.renameSync(tmp, target);
  } catch (err) {
    console.warn(`[editions] could not write the cached copy of ${slug}: ${String(err)}`);
  }
}

function readEditionDisk(slug: string): Edition | null {
  try {
    const target = editionDiskPath(slug);
    const stat = fs.statSync(target);
    if (Date.now() - stat.mtimeMs > EDITION_DISK_MAX_AGE_MS) return null;
    const parsed = JSON.parse(fs.readFileSync(target, "utf8")) as Edition;
    return parsed && parsed.slug ? parsed : null;
  } catch {
    return null;
  }
}

async function readEditionCached(slug: string): Promise<Edition | null> {
  try {
    const live = await getDocCached<Edition>("editions", slug, 300_000);
    if (live) {
      writeEditionDisk(slug, live);
      return live;
    }
  } catch (err) {
    console.warn(
      `[editions] live read of ${slug} failed (${String(err)}); serving the cached copies`
    );
  }
  const disk = readEditionDisk(slug);
  if (disk) return disk;
  try {
    const all = await listCollectionCached<Edition>("editions", 120, 3_600_000);
    const found = all.find((e) => e.slug === slug);
    if (found) return found;
  } catch {
    // fall through to the on-disk catalogue
  }
  const fallback = readEditionsFallback() as Edition[] | null;
  if (fallback) {
    const found = fallback.find((e) => e.slug === slug);
    if (found) return found;
  }
  return null;
}

app.get("/api/editions", async (_req: Request, res: Response) => {
  if (getCredentialsStatus() === "missing") {
    res.json({ editions: [], credentials: "missing" });
    return;
  }
  try {
    // Ten minutes, not thirty seconds: a 100-document list every half minute of browsing is
    // what actually spends a free-tier read quota (100 reads x 2/minute = 12k/hour). A shop
    // that adds a product rarely can live with a ten-minute-old list.
    const all = await listCollectionCached<Edition>("editions", 120, 3_600_000);
    const published = all
      .filter((e) => e.status === "published" && isValidSlug(e.slug))
      .sort((a, b) => {
        const aFlag = a.flagship || a.slug === FLAGSHIP_SLUG ? 1 : 0;
        const bFlag = b.flagship || b.slug === FLAGSHIP_SLUG ? 1 : 0;
        if (aFlag !== bFlag) return bFlag - aFlag;
        return String(b.updatedAt || b.createdAt || "").localeCompare(
          String(a.updatedAt || a.createdAt || "")
        );
      });
    const light = published.map(lightEdition);
    writeEditionsFallback(light);
    res.setHeader("Cache-Control", "public, max-age=60, s-maxage=300");
    res.json({ editions: light, credentials: "service-account" });
  } catch (err) {
    // A spent free-tier read quota (429) used to take the whole shop down with a 502 and the
    // shopper saw "the server cannot load the products". Serve the last catalogue we built —
    // from disk when this process has not built one yet, which is the case after a restart.
    const fallback = readEditionsFallback();
    if (fallback) {
      console.warn("[editions] serving the last good catalogue while Firestore is unavailable");
      res.setHeader("Cache-Control", "public, max-age=30, s-maxage=60");
      res.json({ editions: fallback, credentials: "service-account", stale: true });
      return;
    }
    handleServerError(res, err);
  }
});

// One cover per product, byte-for-byte from the stored data URL. Cached for a day in the
// browser and an hour at the edge, so a returning visitor costs no Firestore read at all.
app.get("/api/editions/:slug/cover", async (req: Request, res: Response) => {
  const slug = String(req.params.slug || "");
  if (!isValidSlug(slug)) {
    res.status(400).json({ error: "Invalid edition slug" });
    return;
  }
  if (getCredentialsStatus() === "missing") {
    res.status(503).json({ error: "server credentials missing" });
    return;
  }
  try {
    // The store's own copy of the cover wins over any supplier URL: a supplier that moves or
    // deletes an image must never blank the catalogue. Cached for a day so a cover costs at
    // most one Firestore read per slug per day.
    const local = await getDocCached<{ image?: string }>("edition_covers", slug, 86_400_000).catch(
      () => null
    );
    let cover = String(local?.image || "");
    if (!cover) {
      const ed = await getDocCached<Edition>("editions", slug, 60_000);
      cover = ed && ed.status === "published" ? String(ed.coverImageUrl || "") : "";
    }
    if (!cover) {
      res.status(404).json({ error: "No cover for this edition" });
      return;
    }
    if (!cover.startsWith("data:")) {
      res.redirect(302, cover);
      return;
    }
    const parsed = /^data:([^;,]+)(;base64)?,([\s\S]*)$/.exec(cover);
    if (!parsed) {
      res.status(404).json({ error: "No cover for this edition" });
      return;
    }
    const bytes = parsed[2]
      ? Buffer.from(parsed[3], "base64")
      : Buffer.from(decodeURIComponent(parsed[3]), "utf8");
    res.setHeader("Content-Type", parsed[1] || "image/jpeg");
    res.setHeader("Content-Length", String(bytes.byteLength));
    res.setHeader("Cache-Control", "public, max-age=86400, s-maxage=3600");
    res.end(bytes);
  } catch (err) {
    handleServerError(res, err);
  }
});

app.get("/api/editions/:slug", async (req: Request, res: Response) => {
  const slug = String(req.params.slug || "");
  if (!isValidSlug(slug)) {
    res.status(400).json({ error: "Invalid edition slug" });
    return;
  }
  if (getCredentialsStatus() === "missing") {
    res.status(503).json({ error: "server credentials missing" });
    return;
  }
  try {
    const ed = await readEditionCached(slug);
    if (!ed || ed.status !== "published") {
      res.status(404).json({ error: "Edition not found" });
      return;
    }
    res.setHeader("Cache-Control", "public, max-age=60, s-maxage=600");
    res.json({ edition: ed });
  } catch (err) {
    handleServerError(res, err);
  }
});

// Every real photo the supplier has for one product, plus the supplier's own sizing sentence.
// The edition document carries the cover (and, for digital items, previews); the rest comes
// from the imported supplier catalogue, and as a last resort from the supplier's own image
// series beside the cover. Nothing is generated here: every URL is a supplier photo.
const galleryProbeCache = new Map<string, { at: number; images: string[] }>();
const GALLERY_PROBE_TTL = 3_600_000;

function galleryImageOrder(url: string): number {
  const numbered = /-(\d+)\.(?:jpe?g|png|webp)$/i.exec(url);
  if (numbered) return Number(numbered[1]);
  if (/-mannequin\./i.test(url)) return 90;
  return 50;
}

async function probeSupplierSeries(cover: string): Promise<string[]> {
  const match = /^https?:\/\/([^/]+)\/media\/products\/(\d{4})\/(\d{2})\/(.+)\.(jpe?g|png|webp)$/i.exec(
    cover
  );
  if (!match) return [];
  const [, host, year, month, rawStem, ext] = match;
  const stem = rawStem.replace(/-(?:mannequin|\d+)$/i, "");
  const base = `https://${host}/media/products/${year}/${month}/${stem}`;
  const candidates = [1, 2, 3, 4, 5, 6].map((n) => `${base}-${n}.${ext}`);
  candidates.push(`${base}-mannequin.${ext}`);
  const hits: string[] = [];
  await Promise.all(
    candidates.map(async (url) => {
      try {
        const probe = await fetch(url, { method: "HEAD", signal: AbortSignal.timeout(4000) });
        if (probe.ok) hits.push(url);
      } catch {
        // A missing or slow photo simply is not part of the gallery.
      }
    })
  );
  return hits.sort((a, b) => galleryImageOrder(a) - galleryImageOrder(b));
}

// The catalogue's product_url points at msweq's own app shell, which carries no description.
// The supplier's storefront page does, and its sitemap maps a product id to that page.
const storefrontIndex: { at: number; map: Map<string, string> } = { at: 0, map: new Map() };

async function storefrontUrlFor(id: string): Promise<string> {
  const base = "https://volt-storee.myeasyorders.com";
  if (Date.now() - storefrontIndex.at > 12 * 60 * 60 * 1000) {
    try {
      const res = await fetch(`${base}/sitemap.xml`, { signal: AbortSignal.timeout(8000) });
      if (res.ok) {
        const xml = await res.text();
        const map = new Map<string, string>();
        for (const match of xml.matchAll(/https:\/\/[^\s<>"]+\/products\/[A-Za-z0-9-]+/g)) {
          const url = match[0];
          const numbered = /\/products\/(\d+)-/.exec(url);
          if (numbered) map.set(numbered[1].replace(/^0+(?=\d)/, ""), url);
        }
        storefrontIndex.map = map;
        storefrontIndex.at = Date.now();
      }
    } catch {
      // No sitemap, no extra sizing source: the store never invents measurements.
    }
  }
  return storefrontIndex.map.get(id.replace(/^0+(?=\d)/, "")) || "";
}

const supplierPageCache = new Map<
  string,
  { at: number; images: string[]; sizeNote: string }
>();
const SUPPLIER_PAGE_TTL = 6 * 60 * 60 * 1000;

function supplierText(html: string): string {
  return html
    .replace(/\\u003c/gi, "<")
    .replace(/\\u003e/gi, ">")
    .replace(/\\n/g, "\n")
    .replace(/<script[\s\S]*?<\/script>/gi, "\n")
    .replace(/<style[\s\S]*?<\/style>/gi, "\n")
    .replace(/<[^>]+>/g, "\n")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

// The supplier's own product page carries every photo and the sizing sentence in words.
// Only what that page actually says is used; nothing here is inferred.
async function fetchSupplierPage(
  url: string
): Promise<{ images: string[]; sizeNote: string }> {
  if (!/^https?:\/\//i.test(url)) return { images: [], sizeNote: "" };
  const cached = supplierPageCache.get(url);
  if (cached && Date.now() - cached.at < SUPPLIER_PAGE_TTL) return cached;
  const empty = { images: [], sizeNote: "" };
  try {
    const res = await fetch(url, {
      signal: AbortSignal.timeout(8000),
      headers: { "User-Agent": "Mozilla/5.0 (compatible; MedadStore/1.0)" },
    });
    if (!res.ok) return empty;
    const html = await res.text();
    const images: string[] = [];
    for (const match of html.matchAll(/https?:\/\/[^"'\s<>\\]+?\.(?:jpe?g|png|webp)(?:\?[^"'\s<>\\]*)?/gi)) {
      const candidate = match[0];
      if (/sprite|logo|icon|favicon|placeholder/i.test(candidate)) continue;
      // Only the supplier's own product photos: the storefront's own chrome (logos, banners,
      // badges) is not a photo of this product.
      const isProductPhoto =
        /^https?:\/\/msweq\.com\/media\/products\//i.test(candidate) ||
        /^https?:\/\/cdn\.shopify\.com\//i.test(candidate);
      if (!isProductPhoto) continue;
      if (!images.includes(candidate)) images.push(candidate);
    }
    const text = supplierText(html);
    const lines = text
      .split(/\n+/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0 && line.length < 200 && !/https?:\/\//.test(line));
    const sizingLine =
      lines.find((line) => /المقاس/.test(line) && /كيلو|كجم|كج|سم/.test(line)) ||
      lines.find((line) => /المقاس/.test(line)) ||
      "";
    const value = {
      images: images.slice(0, 8),
      sizeNote: sizingLine.replace(/^[^\p{L}\p{N}]+/u, "").slice(0, 240),
    };
    supplierPageCache.set(url, { at: Date.now(), ...value });
    return value;
  } catch {
    return empty;
  }
}

async function catalogueEntryFor(
  slug: string
): Promise<{ images: string[]; sizeNote: string; productUrl: string }> {
  const wanted = slug.replace(/^msweq-/i, "").toLowerCase();
  if (!wanted) return { images: [], sizeNote: "", productUrl: "" };
  const norm = (value: unknown) =>
    String(value ?? "")
      .trim()
      .toLowerCase()
      .replace(/^0+(?=\d)/, "");
  try {
    const doc = await getDocCached<{
      products?: Array<Record<string, unknown> & { id?: unknown; images?: unknown }>;
    }>("company_catalogue", "msweq", 600_000);
    const entry = (doc?.products ?? []).find((item) => norm(item?.id) === norm(wanted));
    if (!entry) return { images: [], sizeNote: "", productUrl: "" };
    const images = (Array.isArray(entry.images) ? entry.images : [])
      .map((url) => String(url ?? "").trim())
      .filter((url) => /^https?:\/\//i.test(url));
    return {
      images,
      sizeNote: supplierSizeNote(entry),
      productUrl: String(entry.product_url ?? "").trim(),
    };
  } catch {
    return { images: [], sizeNote: "", productUrl: "" };
  }
}

// The supplier states sizing in words, not in a centimetre chart ("بيج سايز، بيلبس من ٧٥ لـ١٢٠ كيلو").
// That sentence is the real sizing data, so it is shown as it is and never translated into numbers.
function supplierSizeNote(entry: Record<string, unknown>): string {
  const candidates = [
    entry.size_note,
    entry.sizeNote,
    entry.size,
    entry.sizes_note,
    entry.description,
    entry.short_description,
    entry.details,
  ];
  for (const raw of candidates) {
    if (typeof raw !== "string") continue;
    const lines = raw.split(/\r?\n/);
    const hit = lines.find((line) => /كيلو|كجم|كج|مقاس|سم\b/.test(line));
    const value = (hit || "").trim();
    if (value) return value.slice(0, 240);
  }
  return "";
}

async function resolveEditionGallery(ed: Edition): Promise<string[]> {
  const out: string[] = [];
  const push = (url: unknown) => {
    const value = String(url ?? "").trim();
    if (!value) return;
    if (!/^(https?:\/\/|\/api\/)/i.test(value)) return;
    if (!out.includes(value)) out.push(value);
  };
  // The store's own copy of the cover first, so the main photo never depends on the supplier.
  if (isValidSlug(ed.slug)) push(`/api/editions/${ed.slug}/cover`);
  (Array.isArray(ed.gallery) ? ed.gallery : []).forEach(push);
  (Array.isArray(ed.previewImages) ? ed.previewImages : []).forEach(push);
  const entry = await catalogueEntryFor(ed.slug);
  if (out.length < 3) entry.images.forEach(push);
  const cover = String(ed.coverImageUrl || "");
  if (out.length < 3 && entry.productUrl) {
    const page = await fetchSupplierPage(entry.productUrl);
    page.images.forEach(push);
  }
  if (out.length < 3 && /^https?:\/\//i.test(cover)) {
    const cached = galleryProbeCache.get(cover);
    let probed: string[] = [];
    if (cached && Date.now() - cached.at < GALLERY_PROBE_TTL) {
      probed = cached.images;
    } else {
      probed = await probeSupplierSeries(cover);
      galleryProbeCache.set(cover, { at: Date.now(), images: probed });
    }
    probed.forEach(push);
  }
  return out.slice(0, 8);
}

app.get("/api/editions/:slug/gallery", async (req: Request, res: Response) => {
  const slug = String(req.params.slug || "");
  if (!isValidSlug(slug)) {
    res.status(400).json({ error: "Invalid edition slug" });
    return;
  }
  if (getCredentialsStatus() === "missing") {
    res.status(503).json({ error: "server credentials missing" });
    return;
  }
  try {
    const ed = await readEditionCached(slug);
    if (!ed || ed.status !== "published") {
      res.status(404).json({ error: "Edition not found" });
      return;
    }
    const images = await resolveEditionGallery(ed);
    const entry = await catalogueEntryFor(slug);
    let sizeNote =
      (typeof ed.sizeNote === "string" && ed.sizeNote.trim()) || entry.sizeNote || "";
    if (!sizeNote && entry.productUrl) {
      sizeNote = (await fetchSupplierPage(entry.productUrl)).sizeNote;
    }
    if (!sizeNote) {
      const storefront = await storefrontUrlFor(slug.replace(/^msweq-/i, ""));
      if (storefront) sizeNote = (await fetchSupplierPage(storefront)).sizeNote;
    }
    res.setHeader("Cache-Control", "public, max-age=600, s-maxage=3600");
    res.json({
      images,
      sizeChart: Array.isArray(ed.sizeChart) ? ed.sizeChart : [],
      sizeNote,
    });
  } catch (err) {
    handleServerError(res, err);
  }
});

// Rate-limited public routes helper
function logRouteFail(route: string, status: number, reason: string): void {
  console.error(`[api] route=${route} status=${status} reason=${reason.slice(0, 180)}`);
}

// ==================================================
// Signed Artifact Delivery (GET /api/download/:token)
// ==================================================

async function handleSignedDownload(req: Request, res: Response): Promise<void> {
  const token = String(req.params.token || "");
  const verified = verifySignedDownloadToken(token);
  if (!verified) {
    logRouteFail("/api/download", 403, "invalid_or_expired_token");
    res.status(403).json({ error: "الرابط غير صالح بعد." });
    return;
  }

  // Confirm live order status is paid or delivered (never serve unpaid/rejected/refunded)
  if (getCredentialsStatus() === "missing") {
    res.status(503).json({ error: "server credentials missing" });
    return;
  }

  try {
    const order = await getDoc<Order>("orders", verified.orderCode);
    if (
      !order ||
      (order.status !== "paid" && order.status !== "delivered") ||
      order.editionSlug !== verified.slug
    ) {
      logRouteFail("/api/download", 403, `order_status=${order?.status || "missing"}`);
      res.status(403).json({ error: "الرابط غير صالح بعد." });
      return;
    }

    // The finished file (the designed PDF) is stored in Firestore in chunks, so it survives
    // deploys and needs no external host. The order check above is the gate; the checksum is
    // verified before a single byte is sent.
    try {
      const stored = await readEditionFile(verified.slug);
      await patchDoc("orders", order.code, {
        downloadCount: Number(order.downloadCount ?? 0) + 1,
        lastDownloadedAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
      res.setHeader("Content-Type", stored.meta.contentType || "application/pdf");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="${stored.meta.filename || `${verified.slug}.pdf`}"`
      );
      res.setHeader("Content-Length", String(stored.buffer.byteLength));
      res.setHeader("Cache-Control", "no-store");
      res.end(stored.buffer);
      return;
    } catch (fileErr) {
      if (fileErr instanceof EditionFileError && fileErr.code !== "file_missing") {
        logRouteFail("/api/download", 409, `stored_file_${fileErr.code}`);
        res.status(409).json({ error: "ملف الإصدار مش مكتمل حالياً. كلّمنا وهنبعتهولك." });
        return;
      }
      // file_missing: fall through to the other delivery paths.
    }

    const editionDoc = await getDoc<Edition>("editions", verified.slug);
    const cloudinaryPublicId = String(
      (editionDoc as { cloudinaryPublicId?: string } | null)?.cloudinaryPublicId ?? ""
    );
    if (cloudinaryPublicId) {
      const signed = cloudinarySignedUrl({ publicId: cloudinaryPublicId, resourceType: "raw", ttlSeconds: 300 });
      if (signed) {
        await patchDoc("orders", order.code, {
          downloadCount: Number(order.downloadCount ?? 0) + 1,
          lastDownloadedAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        });
        res.setHeader("Cache-Control", "no-store");
        res.redirect(302, signed);
        return;
      }
    }

    logRouteFail("/api/download", 404, "artifact_missing");
    res.status(404).json({ error: "ملف الإصدار غير متاح حالياً. تواصل معنا عبر صفحة الدعم وسنرسله لك." });
  } catch (err) {
    handleServerError(res, err);
  }
}

app.get("/api/download/:token", publicRateLimiter, handleSignedDownload);
app.get("/api/delivery/:token", publicRateLimiter, handleSignedDownload);

// ==================================================
// Prompt 2 Public API: Discounts, Order Status, Assistant, Payments
// ==================================================

app.post("/api/discount/check", publicRateLimiter, async (req: Request, res: Response) => {
  const code = String(req.body?.code || "").trim().toUpperCase();
  const editionSlug = String(req.body?.editionSlug || "").trim();

  if (!code || !isValidSlug(editionSlug)) {
    res.status(400).json({ ok: false, reason: "يرجى إدخال كود خصم صالح." });
    return;
  }
  if (getCredentialsStatus() === "missing") {
    res.status(503).json({ ok: false, reason: "server credentials missing" });
    return;
  }
  try {
    const [ed, disc] = await Promise.all([
      readEditionCached(editionSlug),
      getDocCached<Discount>("discounts", code, 60_000),
    ]);
    if (!ed || ed.status !== "published") {
      res.status(404).json({ ok: false, reason: "هذا المنتج غير متاح." });
      return;
    }
    if (!disc || disc.active !== true) {
      res.json({ ok: false, reason: "كود الخصم غير صالح أو غير نشط." });
      return;
    }
    if (disc.minEGPMinor && ed.priceEGPMinor < disc.minEGPMinor) {
      res.json({ ok: false, reason: "قيمة الطلب أقل من الحد الأدنى لهذا الكود." });
      return;
    }
    const discountAmountEGPMinor = computeDiscountAmountMinor(ed.priceEGPMinor, disc);
    assertMoney(discountAmountEGPMinor, "discountAmountEGPMinor");
    const totalEGPMinor = ed.priceEGPMinor - discountAmountEGPMinor;
    assertMoney(totalEGPMinor, "totalEGPMinor");

    res.json({
      ok: true,
      code,
      kind: disc.kind,
      valueMinor: disc.valueMinor || 0,
      discountAmountEGPMinor,
      totalEGPMinor,
    });
  } catch (err) {
    logRouteFail("/api/discount/check", 500, err instanceof Error ? err.message : "err");
    handleServerError(res, err);
  }
});

// Public order creation. The product price comes from the published edition, never from the client,
// and shipping is added on top by governorate because the supplier collects it on delivery.
app.post("/api/orders", publicRateLimiter, async (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const code = String(body.code || "").trim().toUpperCase();
  const editionSlug = String(body.editionSlug || "").trim();
  const customerName = String(body.customerName || "").trim().slice(0, 120);
  const customerContact = String(body.customerContact || "").trim().slice(0, 160);
  const governorate = String(body.governorate || "").trim();
  const size = String(body.size || "").trim().toUpperCase();
  const paymentMethod = String(body.paymentMethod || "").trim();
  const receiptUrl = typeof body.receiptUrl === "string" ? body.receiptUrl : "";
  const customerEmail = String(body.customerEmail || "").trim().slice(0, 200);
  const customerPhone = String(body.customerPhone || "").trim().slice(0, 40);
  const discountCode = String(body.discountCode || "").trim().toUpperCase();

  if (!isValidOrderCode(code) || !isValidSlug(editionSlug)) {
    res.status(400).json({ ok: false, reason: "بيانات الطلب غير صحيحة." });
    return;
  }
  if (!customerName || !customerContact) {
    res.status(400).json({ ok: false, reason: "الاسم ووسيلة التواصل مطلوبان." });
    return;
  }
  if (!["instapay", "wallet", "card", "bank", "cod"].includes(paymentMethod)) {
    res.status(400).json({ ok: false, reason: "وسيلة الدفع غير معروفة." });
    return;
  }
  if (!["cod", "card"].includes(paymentMethod) && !receiptUrl) {
    res.status(400).json({ ok: false, reason: "إيصال التحويل مطلوب قبل إرسال الطلب." });
    return;
  }
  if (receiptUrl.length > 380000) {
    res.status(400).json({ ok: false, reason: "صورة الإيصال كبيرة — اضغطها وأعد المحاولة." });
    return;
  }
  if (getCredentialsStatus() === "missing") {
    res.status(503).json({ ok: false, reason: "server credentials missing" });
    return;
  }
  try {
    const edition = await readEditionCached(editionSlug);
    if (!edition || edition.status !== "published") {
      res.status(404).json({ ok: false, reason: "هذا المنتج غير متاح." });
      return;
    }
    // Shipping & size only apply to physical products. A digital file has no governorate, size or fee.
    const isPhysical = isPhysicalItem(edition);
    if (isPhysical && !governorate) {
      res.status(400).json({ ok: false, reason: "اختر المحافظة لحساب الشحن." });
      return;
    }
    // Only clothing carries a size. A bag or an accessory is physical too, and demanding
    // S-3XL for it used to block the order on the server.
    if (isPhysical && requiresSize(edition) && !(CLOTHING_SIZES as readonly string[]).includes(size)) {
      res.status(400).json({ ok: false, reason: "اختر المقاس المطلوب (S إلى 3XL)." });
      return;
    }
    if (!isPhysical && paymentMethod === "cod") {
      res.status(400).json({ ok: false, reason: "الدفع عند الاستلام للمنتجات اللي بتتشحن بس." });
      return;
    }
    let discountAmountEGPMinor = 0;
    if (discountCode) {
      let disc: Discount | null = null;
      try {
        disc = await getDocCached<Discount>("discounts", discountCode, 60_000);
      } catch {
        // Never guess a discount: an unverified code could charge the buyer more than the code
        // promised. Orders without a code are unaffected.
        res.status(503).json({
          ok: false,
          reason:
            "تعذر التحقق من كود الخصم دلوقتي. جرّب تاني بعد دقيقة، أو أرسل الطلب من غير كود الخصم.",
        });
        return;
      }
      if (disc && disc.active === true) {
        discountAmountEGPMinor = computeDiscountAmountMinor(edition.priceEGPMinor, disc);
      }
    }
    const shippingEGPMinor = isPhysical ? shippingFeeForGovernorate(governorate) : 0;
    const totalEGPMinor =
      Math.max(0, edition.priceEGPMinor - discountAmountEGPMinor) + shippingEGPMinor;
    assertMoney(totalEGPMinor, "totalEGPMinor");
    const existing = await getDoc<Order>("orders", code).catch(() => null);
    if (existing) {
      res.status(409).json({ ok: false, reason: "كود الطلب مستخدم بالفعل — أعد المحاولة." });
      return;
    }
    const now = new Date().toISOString();
    const orderItem: Record<string, unknown> = {
      productId: editionSlug,
      title: edition.title,
      priceMinor: edition.priceEGPMinor,
      qty: 1,
    };
    if (isPhysical && size) orderItem.size = size;
    const payload: Record<string, unknown> = {
      code,
      editionSlug,
      items: [orderItem],
      subtotalEGPMinor: edition.priceEGPMinor,
      totalEGPMinor,
      shippingEGPMinor,
      governorate,
      deliveryKind: isPhysical ? "shipping" : edition.deliveryKind || "file",
      currency: "EGP",
      paymentMethod,
      customerName,
      customerContact,
      status: "pending_review",
      timeline: [{ status: "pending_review", at: now, note: "تم تسجيل الطلب." }],
      createdAt: now,
      updatedAt: now,
    };
    if (isPhysical && size) payload.size = size;
    if (customerEmail) payload.customerEmail = customerEmail;
    if (customerPhone) payload.customerPhone = customerPhone;
    if (receiptUrl) payload.receiptUrl = receiptUrl;
    if (discountCode && discountAmountEGPMinor > 0) {
      payload.discountCode = discountCode;
      payload.discountAmountEGPMinor = discountAmountEGPMinor;
    }
    const editTemplateId = EDIT_TEMPLATE_BY_SLUG[editionSlug] || "";
    if (editTemplateId) {
      const editCode = newEditCode();
      payload.editCode = editCode;
      await setDoc("editCodes", normalizeEditCode(editCode), {
        orderCode: code,
        editionSlug,
        productId: editTemplateId,
        createdAt: now,
      });
    }
    await setDoc("orders", code, payload);
    void recordStudioEvent("order", `أوردر جديد ${code} — ${customerName}${isPhysical && size ? ` (${size})` : ""}`, {
      kind: "order",
      orderCode: code,
      valueMinor: totalEGPMinor,
    });
    logRouteFail("/api/orders", 200, `created ${code} ${totalEGPMinor}`);
    res.json({ ok: true, code, totalEGPMinor, shippingEGPMinor, discountAmountEGPMinor, size: isPhysical ? size : undefined });
  } catch (err) {
    logRouteFail("/api/orders", 500, err instanceof Error ? err.message : "err");
    handleServerError(res, err);
  }
});


app.get("/api/edit/unlock", publicRateLimiter, async (req: Request, res: Response) => {
  const code = normalizeEditCode(req.query.code);
  if (code.length !== 12) {
    res.status(400).json({ ok: false, reason: "الكود غير صحيح." });
    return;
  }
  if (getCredentialsStatus() === "missing") {
    res.status(503).json({ ok: false, reason: "server credentials missing" });
    return;
  }
  try {
    const record = await getDoc<{ orderCode?: string; productId?: string }>("editCodes", code);
    if (!record || !record.orderCode) {
      res.status(404).json({ ok: false, reason: "الكود غير معروف." });
      return;
    }
    const order = await getDoc<Order>("orders", record.orderCode);
    if (!order) {
      res.status(404).json({ ok: false, reason: "الكود غير معروف." });
      return;
    }
    if (order.status !== "paid" && order.status !== "delivered") {
      res.status(403).json({ ok: false, reason: "الطلب لسه ما اتدفعش." });
      return;
    }
    const productId = record.productId || EDIT_TEMPLATE_BY_SLUG[order.editionSlug] || "";
    if (!productId) {
      res.status(404).json({ ok: false, reason: "المنتج ده مش قابل للتعديل." });
      return;
    }
    const templateFile = editTemplatePath(productId);
    if (!fs.existsSync(templateFile)) {
      res.status(503).json({ ok: false, reason: "قالب التعديل مش متاح." });
      return;
    }
    const templateJson = fs.readFileSync(templateFile, "utf8");
    const salt = crypto.randomBytes(16);
    const iv = crypto.randomBytes(12);
    const key = crypto.pbkdf2Sync(Buffer.from(code, "utf8"), salt, 200000, 32, "sha256");
    const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
    cipher.setAAD(Buffer.from(`edit:${productId}`, "utf8"));
    const body = Buffer.concat([cipher.update(templateJson, "utf8"), cipher.final(), cipher.getAuthTag()]);
    res.json({
      ok: true,
      payload: {
        productId,
        keyId: order.code,
        salt: salt.toString("base64"),
        iterations: 200000,
        iv: iv.toString("base64"),
        ct: body.toString("base64"),
      },
    });
  } catch (err) {
    logRouteFail("/api/edit/unlock", 500, err instanceof Error ? err.message : "err");
    handleServerError(res, err);
  }
});

function normalizePhoneDigits(raw: unknown): string {
  return String(raw || "").replace(/[^\d]/g, "");
}

function phonesMatch(storedOrder: Order, inputPhone: string): boolean {
  const input = normalizePhoneDigits(inputPhone);
  if (input.length < 7) return false;
  const candidates = [
    normalizePhoneDigits(storedOrder.customerPhone),
    normalizePhoneDigits(storedOrder.customerContact),
  ].filter(Boolean);
  const inputTail = input.slice(-9);
  return candidates.some((c) => c === input || (c.length >= 9 && c.slice(-9) === inputTail));
}

function toPublicOrderSummary(order: Order, includeDownload: boolean) {
  const isPhysical = order.paymentMethod === "cod" || order.deliveryKind === "shipping";
  const downloadUrl =
    includeDownload && !isPhysical && (order.status === "paid" || order.status === "delivered")
      ? order.downloadUrl ||
        `/api/download/${createSignedDownloadToken(order.editionSlug, order.code, 7 * 24 * 60 * 60)}`
      : null;
  const subtotalEGPMinor =
    typeof order.subtotalEGPMinor === "number"
      ? order.subtotalEGPMinor
      : order.items?.[0]?.priceMinor ?? Math.max(0, order.totalEGPMinor - (order.shippingEGPMinor || 0));
  return {
    code: order.code,
    editionSlug: order.editionSlug,
    editionTitle: order.items?.[0]?.title || order.editionSlug,
    status: order.status,
    statusLabelAr: ORDER_STATUS_LABELS[order.status]?.ar || order.status,
    subtotalEGPMinor,
    shippingEGPMinor: order.shippingEGPMinor || 0,
    discountCode: order.discountCode || undefined,
    discountAmountEGPMinor: order.discountAmountEGPMinor || 0,
    totalEGPMinor: order.totalEGPMinor,
    currency: order.currency || "EGP",
    paymentMethod: order.paymentMethod,
    governorate: order.governorate || "",
    size: order.size || order.items?.[0]?.size || "",
    isPhysical,
    downloadUrl,
    editCode: (order as { editCode?: string }).editCode || null,
    editProduct: (order as { editCode?: string }).editCode
      ? EDIT_TEMPLATE_BY_SLUG[order.editionSlug] || null
      : null,
    createdAt: order.createdAt,
    timeline: Array.isArray(order.timeline)
      ? order.timeline.map((t) => ({ status: t.status, at: t.at, note: t.note }))
      : [{ status: order.status, at: order.updatedAt || order.createdAt }],
  };
}

/* ---- public order reads: short TTL + last-good copy ----
 * Opening «تتبّع طلبك» used to cost a Firestore read on every load, so one
 * quota or rate-limit blip showed the customer a raw 429. Order state still
 * comes fresh from Firestore for owner and money routes; only the two public
 * status endpoints read through this cache, which absorbs repeat opens and
 * keeps the last good copy for up to six hours while Firestore is unavailable.
 */
const publicOrderCache = new Map<string, { at: number; order: Order }>();
const PUBLIC_ORDER_TTL_MS = 45_000;
const PUBLIC_ORDER_STALE_MS = 6 * 60 * 60 * 1000;
const PUBLIC_ORDER_CACHE_MAX = 500;

async function readPublicOrder(code: string): Promise<{ order: Order | null; stale: boolean }> {
  const hit = publicOrderCache.get(code);
  if (hit && Date.now() - hit.at < PUBLIC_ORDER_TTL_MS) {
    return { order: hit.order, stale: false };
  }
  try {
    const order = await getDoc<Order>("orders", code);
    if (order) {
      if (publicOrderCache.size >= PUBLIC_ORDER_CACHE_MAX) {
        const oldest = publicOrderCache.keys().next().value;
        if (oldest) publicOrderCache.delete(oldest);
      }
      publicOrderCache.set(code, { at: Date.now(), order });
    }
    return { order, stale: false };
  } catch (err) {
    if (hit && Date.now() - hit.at < PUBLIC_ORDER_STALE_MS) {
      console.warn(`[order-cache] Firestore unavailable, serving last good copy for ${code}`);
      return { order: hit.order, stale: true };
    }
    throw err;
  }
}

app.get("/api/order-done/:code", publicRateLimiter, async (req: Request, res: Response) => {
  const code = String(req.params.code || "").trim().toUpperCase();
  if (!isValidOrderCode(code)) {
    res.status(400).json({ error: "صيغة كود الطلب غير صحيحة." });
    return;
  }
  if (getCredentialsStatus() === "missing") {
    res.status(503).json({ error: "server credentials missing" });
    return;
  }
  try {
    const { order, stale } = await readPublicOrder(code);
    if (!order) {
      res.status(404).json({ error: "لا يوجد طلب مطابق لهذا الكود." });
      return;
    }
    res.setHeader("Cache-Control", "no-store");
    if (stale) res.setHeader("X-Order-Freshness", "stale");
    res.json({ ...toPublicOrderSummary(order, true), stale });
  } catch (err) {
    logRouteFail("/api/order-done", 503, err instanceof Error ? err.message : "err");
    handleServerError(res, err);
  }
});

app.get("/api/order-status/:code", publicRateLimiter, async (req: Request, res: Response) => {
  const code = String(req.params.code || "").trim().toUpperCase();
  const phone = String(req.query.phone || "").trim();
  if (!isValidOrderCode(code)) {
    res.status(400).json({ error: "صيغة كود الطلب غير صحيحة." });
    return;
  }
  if (getCredentialsStatus() === "missing") {
    res.status(503).json({ error: "server credentials missing" });
    return;
  }
  try {
    const { order, stale } = await readPublicOrder(code);
    if (!order) {
      res.status(404).json({ error: "لا يوجد طلب مطابق لهذا الكود." });
      return;
    }
    if (phone && !phonesMatch(order, phone)) {
      res.status(403).json({ error: "رقم الهاتف غير مطابق لهذا الطلب." });
      return;
    }
    // Never expose PII, contact, email, phone, or receipt on this public endpoint
    res.setHeader("Cache-Control", "no-store");
    if (stale) res.setHeader("X-Order-Freshness", "stale");
    res.json({ ...toPublicOrderSummary(order, true), stale });
  } catch (err) {
    logRouteFail("/api/order-status", 503, err instanceof Error ? err.message : "err");
    handleServerError(res, err);
  }
});

app.post("/api/order-status/:code/resend-link", publicRateLimiter, async (req: Request, res: Response) => {
  const code = String(req.params.code || "").trim().toUpperCase();
  const phone = String(req.body?.phone || "").trim();
  if (!isValidOrderCode(code) || !phone) {
    res.status(400).json({ error: "أدخل كود الطلب ورقم الهاتف المستخدم عند الشراء." });
    return;
  }
  if (getCredentialsStatus() === "missing") {
    res.status(503).json({ error: "server credentials missing" });
    return;
  }
  try {
    const order = await getDoc<Order>("orders", code);
    if (!order || !phonesMatch(order, phone)) {
      res.status(403).json({ error: "كود الطلب أو رقم الهاتف غير متطابقين." });
      return;
    }
    if (order.paymentMethod === "cod" || order.deliveryKind === "shipping") {
      res.status(400).json({ error: "هذا طلب شحن ملابس ولا يحتاج رابط تحميل." });
      return;
    }
    if (order.status !== "paid" && order.status !== "delivered") {
      res.status(403).json({ error: "الرابط يصدر فقط بعد اعتماد الدفع." });
      return;
    }
    const token = createSignedDownloadToken(order.editionSlug, order.code, 7 * 24 * 60 * 60);
    const downloadUrl = `/api/download/${token}`;
    await patchDoc("orders", order.code, {
      downloadUrl,
      updatedAt: new Date().toISOString(),
    });
    res.json({
      ok: true,
      downloadUrl,
      message: "تم إصدار رابط تحميل جديد صالح لمدة 7 أيام.",
    });
  } catch (err) {
    logRouteFail("/api/order-status/resend-link", 500, err instanceof Error ? err.message : "err");
    handleServerError(res, err);
  }
});

app.post("/api/assistant", publicRateLimiter, async (req: Request, res: Response) => {
  const rawMessages = Array.isArray(req.body?.messages) ? req.body.messages : [];
  const messages: AssistantMessage[] = rawMessages
    .filter((m: unknown) => m && typeof m === "object")
    .slice(-10)
    .map((m: Record<string, unknown>) => ({
      role: m.role === "assistant" ? "assistant" : "user",
      text: String(m.text || "").slice(0, 1200),
    }))
    .filter((m: AssistantMessage) => m.text.trim().length > 0);

  const page = typeof req.body?.page === "string" ? req.body.page.slice(0, 120) : "/";
  const settings = await readSettingsOrDefault();

  let editions: Edition[] = [];
  let orderLookup: { code: string; status: string; editionTitle: string } | null = null;

  if (getCredentialsStatus() === "service-account") {
    try {
      const all = await listCollectionCached<Edition>("editions", 120, 3_600_000);
      editions = all.filter((e) => e.status === "published" && isValidSlug(e.slug));
    } catch (err) {
      logRouteFail("/api/assistant", 502, err instanceof Error ? err.message : "editions_read");
    }

    const lastUser = [...messages].reverse().find((m) => m.role === "user")?.text || "";
    const maybeCode = extractOrderCodeFromText(lastUser);
    if (maybeCode) {
      try {
        const ord = await getDoc<Order>("orders", maybeCode);
        if (ord) {
          orderLookup = {
            code: ord.code,
            status: ord.status,
            editionTitle: ord.items?.[0]?.title || ord.editionSlug,
          };
        }
      } catch {
        // leave null
      }
    }
  }

  try {
    const out = await runCustomerAssistant({
      messages,
      page,
      editions,
      settings,
      orderLookup,
    });
    await incrementAiUsage("assistantChats");
    res.json({
      reply: out.reply,
      recommended: out.recommended.map((e) => ({
        slug: e.slug,
        title: e.title,
        subtitle: e.subtitle,
        priceEGPMinor: e.priceEGPMinor,
        priceUSDMinor: e.priceUSDMinor,
        coverImageUrl: e.coverImageUrl,
        type: e.type,
      })),
      fallback: out.fallback,
      whatsappNumber: out.whatsappNumber,
    });
  } catch (err) {
    logRouteFail("/api/assistant", 500, err instanceof Error ? err.message : "err");
    res.status(500).json({ error: "تعذر الرد حالياً، تواصل معنا عبر واتساب." });
  }
});

// Card payment adapter endpoints (501 until live provider test passes)
app.post("/api/payments/checkout", publicRateLimiter, async (req: Request, res: Response) => {
  const settings = await readSettingsOrDefault();
  const adapter = getCardPaymentAdapter();
  if (!settings.cardEnabled || !adapter.isConfigured()) {
    res.status(501).json({
      error: "الدفع بالبطاقة غير مفعّل بعد على هذا المتجر.",
      provider: adapter.providerName,
    });
    return;
  }
  try {
    const result = await adapter.createCheckout(req.body);
    res.json(result);
  } catch (err) {
    const status = (err as Error & { status?: number }).status || 501;
    logRouteFail("/api/payments/checkout", status, err instanceof Error ? err.message : "err");
    res.status(status).json({ error: err instanceof Error ? err.message : "Payment error" });
  }
});

app.post("/api/payments/webhook", async (req: Request, res: Response) => {
  const adapter = getCardPaymentAdapter();
  if (!adapter.isConfigured()) {
    res.status(501).json({ error: "Card webhook not configured" });
    return;
  }
  const verify = await adapter.verifyWebhook(JSON.stringify(req.body || {}), req.headers);
  if (!verify.ok) {
    res.status(400).json({ ok: false, reason: verify.reason });
    return;
  }
  res.json({ ok: true });
});

// ==================================================
// Owner-Only Orders Lifecycle (/api/orders/*)
// ==================================================

async function appendOrderTransition(
  order: Order,
  nextStatus: OrderStatus,
  ownerEmail: string,
  extra: Record<string, unknown> = {},
  note?: string
): Promise<Order> {
  const now = new Date().toISOString();
  const entry: OrderTimelineEntry = {
    status: nextStatus,
    at: now,
    by: ownerEmail,
    ...(note ? { note } : {}),
  };
  const timeline = [...(order.timeline ?? []), entry];
  const patch: Record<string, unknown> = {
    status: nextStatus,
    timeline,
    updatedAt: now,
    ...extra,
  };
  // Never overwrite code, totalEGPMinor, or customer fields
  delete patch.code;
  delete patch.totalEGPMinor;
  await patchDoc("orders", order.code, patch);
  return { ...order, ...patch } as Order;
}

app.get("/api/orders", requireOwner, async (req: Request, res: Response) => {
  if (getCredentialsStatus() === "missing") {
    res.status(503).json({ error: "server credentials missing" });
    return;
  }
  try {
    const statusFilter = String(req.query.status || "").trim();
    const cursor = String(req.query.cursor || "").trim();
    const all = await listCollection<Order>("orders", 100);
    all.sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")));

    const counts: Record<string, number> = { all: all.length };
    for (const o of all) {
      counts[o.status] = (counts[o.status] || 0) + 1;
    }

    const filtered = statusFilter && statusFilter !== "all"
      ? all.filter((o) => o.status === statusFilter)
      : all;

    let startIdx = 0;
    if (cursor) {
      const idx = filtered.findIndex((o) => o.code === cursor);
      if (idx >= 0) startIdx = idx + 1;
    }
    const pageSize = 20;
    const page = filtered.slice(startIdx, startIdx + pageSize);
    const nextCursor =
      startIdx + pageSize < filtered.length ? page[page.length - 1]?.code || null : null;

    res.json({ orders: page, counts, nextCursor });
  } catch (err) {
    logRouteFail("/api/orders", 500, err instanceof Error ? err.message : "err");
    handleServerError(res, err);
  }
});

app.post("/api/orders/:code/approve", requireOwner, async (req: Request, res: Response) => {
  if (getCredentialsStatus() === "missing") {
    res.status(503).json({ error: "server credentials missing" });
    return;
  }
  try {
    const code = String(req.params.code || "").toUpperCase();
    const order = await getDoc<Order>("orders", code);
    if (!order) {
      res.status(404).json({ error: "Order not found" });
      return;
    }
    const token = createSignedDownloadToken(order.editionSlug, order.code, 7 * 24 * 60 * 60);
    const downloadUrl = `/api/download/${token}`;
    const ownerEmail = (req as Request & { owner?: { email: string } }).owner?.email || "owner";
    const edition = await getDoc<Edition & { physical?: boolean; fulfillment?: string }>(
      "editions",
      order.editionSlug
    ).catch(() => null);
    const orderSize = order.size || order.items?.[0]?.size || "";
    const physicalFlag = isPhysicalItem(edition) || order.paymentMethod === "cod";
    const paidAt = new Date().toISOString();
    if (physicalFlag) {
      const updated = await appendOrderTransition(
        order,
        "paid",
        ownerEmail,
        {
          paidAt,
          fulfillment: "supplier_order_pending",
          fulfillmentStage: "awaiting_supplier_order",
          deliveryKind: "shipping",
        },
        "تم تأكيد الطلب — دخل التجهيز: طلب المورد ثم الشحن."
      );
      const whatsappText = `أهلاً ${order.customerName}، تم تأكيد طلبك من مداد (${order.code}) — ${
        order.items?.[0]?.title || order.editionSlug
      }${orderSize ? ` | المقاس: ${orderSize}` : ""}${order.governorate ? ` | المحافظة: ${order.governorate}` : ""}.\nالدفع كاش للمندوب عند الاستلام.`;
      res.json({ ok: true, delivery: "fulfillment", order: updated, next: "supplier_order", whatsappText });
      return;
    }
    const paid = await appendOrderTransition(
      order,
      "paid",
      ownerEmail,
      { paidAt, downloadUrl, deliveryKind: "digital" },
      "تم تأكيد الدفع وإصدار رابط تحميل لمدة 7 أيام."
    );
    const delivered = await appendOrderTransition(
      paid,
      "delivered",
      ownerEmail,
      { deliveredAt: new Date().toISOString() },
      "تم التسليم تلقائيًا بعد تأكيد التحويل."
    );
    const baseUrl = (process.env.SITE_URL || process.env.APP_URL || "").replace(/\/+$/, "");
    const fullLink = baseUrl ? `${baseUrl}${downloadUrl}` : downloadUrl;
    const whatsappText = `أهلاً ${order.customerName}، تم تأكيد تحويلك لطلب ${order.code} — ${
      order.items?.[0]?.title || order.editionSlug
    }.\nرابط التحميل (صالح لمدة 7 أيام):\n${fullLink}`;
    res.json({ ok: true, delivery: "download", order: delivered, downloadUrl, whatsappText });
  } catch (err) {
    logRouteFail("/api/orders/approve", 500, err instanceof Error ? err.message : "err");
    handleServerError(res, err);
  }
});

app.delete("/api/orders/:code", requireOwner, async (req: Request, res: Response) => {
  if (getCredentialsStatus() === "missing") {
    res.status(503).json({ error: "server credentials missing" });
    return;
  }
  try {
    const code = String(req.params.code || "").trim().toUpperCase();
    const order = await getDoc<Order>("orders", code);
    if (!order) {
      res.status(404).json({ error: "Order not found" });
      return;
    }
    if (!isTestOrder(order) && req.query.force !== "1") {
      res.status(400).json({ error: "لحماية بيانات المبيعات الحقيقية، لا يُحذف إلا الطلبات التجريبية." });
      return;
    }
    await deleteDoc("orders", code);
    res.json({ ok: true, code });
  } catch (err) {
    handleServerError(res, err);
  }
});

app.post("/api/orders/:code/request-proof", requireOwner, async (req: Request, res: Response) => {
  if (getCredentialsStatus() === "missing") {
    res.status(503).json({ error: "server credentials missing" });
    return;
  }
  try {
    const code = String(req.params.code || "").toUpperCase();
    const order = await getDoc<Order>("orders", code);
    if (!order) {
      res.status(404).json({ error: "Order not found" });
      return;
    }
    const ownerEmail = (req as Request & { owner?: { email: string } }).owner?.email || "owner";
    const updated = await appendOrderTransition(
      order,
      "awaiting_transfer",
      ownerEmail,
      {},
      "تم طلب إثبات تحويل أوضح من العميل."
    );
    res.json({ ok: true, order: updated });
  } catch (err) {
    handleServerError(res, err);
  }
});

app.post("/api/orders/:code/reject", requireOwner, async (req: Request, res: Response) => {
  if (getCredentialsStatus() === "missing") {
    res.status(503).json({ error: "server credentials missing" });
    return;
  }
  try {
    const code = String(req.params.code || "").toUpperCase();
    const reason = String(req.body?.reason || "").trim().slice(0, 300);
    if (!reason) {
      res.status(400).json({ error: "يرجى ذكر سبب الرفض." });
      return;
    }
    const order = await getDoc<Order>("orders", code);
    if (!order) {
      res.status(404).json({ error: "Order not found" });
      return;
    }
    const ownerEmail = (req as Request & { owner?: { email: string } }).owner?.email || "owner";
    const updated = await appendOrderTransition(
      order,
      "rejected",
      ownerEmail,
      { rejectionReason: reason },
      `رفض الطلب: ${reason}`
    );
    res.json({ ok: true, order: updated });
  } catch (err) {
    handleServerError(res, err);
  }
});

app.post("/api/orders/:code/deliver", requireOwner, async (req: Request, res: Response) => {
  if (getCredentialsStatus() === "missing") {
    res.status(503).json({ error: "server credentials missing" });
    return;
  }
  try {
    const code = String(req.params.code || "").toUpperCase();
    const order = await getDoc<Order>("orders", code);
    if (!order) {
      res.status(404).json({ error: "Order not found" });
      return;
    }
    const downloadUrl =
      order.downloadUrl ||
      `/api/download/${createSignedDownloadToken(order.editionSlug, order.code, 7 * 24 * 60 * 60)}`;
    const baseUrl = (process.env.SITE_URL || process.env.APP_URL || "").replace(/\/+$/, "");
    const fullLink = baseUrl ? `${baseUrl}${downloadUrl}` : downloadUrl;
    const ownerEmail = (req as Request & { owner?: { email: string } }).owner?.email || "owner";
    const updated = await appendOrderTransition(
      order,
      "delivered",
      ownerEmail,
      { downloadUrl },
      "تم تجهيز رسالة التسليم للمالك لإرسالها للعميل."
    );
    const orderSize = order.size || order.items?.[0]?.size || "";
    const whatsappText =
      order.paymentMethod === "cod" || order.deliveryKind === "shipping"
        ? `أهلاً ${order.customerName}، طلبك من مداد (${order.code}) — ${
            order.items?.[0]?.title || order.editionSlug
          }${orderSize ? ` | المقاس: ${orderSize}` : ""}${order.governorate ? ` | المحافظة: ${order.governorate}` : ""} في طريقه إليك.`
        : `أهلاً ${order.customerName}، تم تأكيد طلبك من مداد (${order.code}) — ${
            order.items?.[0]?.title || order.editionSlug
          }.\nرابط التحميل (صالح لمدة 7 أيام):\n${fullLink}`;
    res.json({ ok: true, order: updated, whatsappText });
  } catch (err) {
    handleServerError(res, err);
  }
});

app.post("/api/orders/:code/refund", requireOwner, async (req: Request, res: Response) => {
  if (getCredentialsStatus() === "missing") {
    res.status(503).json({ error: "server credentials missing" });
    return;
  }
  try {
    const code = String(req.params.code || "").toUpperCase();
    const order = await getDoc<Order>("orders", code);
    if (!order) {
      res.status(404).json({ error: "Order not found" });
      return;
    }
    const ownerEmail = (req as Request & { owner?: { email: string } }).owner?.email || "owner";
    const updated = await appendOrderTransition(
      order,
      "refunded",
      ownerEmail,
      {},
      "تم تسجيل الاسترداد وإيقاف صلاحية رابط التحميل."
    );
    res.json({ ok: true, order: updated });
  } catch (err) {
    handleServerError(res, err);
  }
});

app.post("/api/orders/:code/reissue-link", requireOwner, async (req: Request, res: Response) => {
  if (getCredentialsStatus() === "missing") {
    res.status(503).json({ error: "server credentials missing" });
    return;
  }
  try {
    const code = String(req.params.code || "").toUpperCase();
    const order = await getDoc<Order>("orders", code);
    if (!order || (order.status !== "paid" && order.status !== "delivered")) {
      res.status(403).json({ error: "الرابط غير صالح بعد." });
      return;
    }
    const token = createSignedDownloadToken(order.editionSlug, order.code, 7 * 24 * 60 * 60);
    const downloadUrl = `/api/download/${token}`;
    await patchDoc("orders", order.code, {
      downloadUrl,
      updatedAt: new Date().toISOString(),
    });
    res.json({ ok: true, downloadUrl });
  } catch (err) {
    handleServerError(res, err);
  }
});

// ==================================================
// Owner-Only Reply Copilot (/api/copilot)
// ==================================================

app.get("/api/copilot/threads", requireOwner, async (_req: Request, res: Response) => {
  if (getCredentialsStatus() === "missing") {
    res.status(503).json({ error: "server credentials missing" });
    return;
  }
  try {
    const threads = await listCollection<ReplyThread>("reply_threads", 30);
    threads.sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")));
    const day = new Date().toISOString().slice(0, 10);
    const usage = await getDoc<Record<string, unknown>>("ai_usage", day);
    const usedToday = Number(usage?.replySuggestions ?? 0);
    res.json({ threads: threads.slice(0, 20), usedToday, dailyLimit: 100 });
  } catch (err) {
    handleServerError(res, err);
  }
});

app.post("/api/copilot", requireOwner, async (req: Request, res: Response) => {
  const customerMessage = String(req.body?.customerMessage || "").trim().slice(0, 2500);
  const explicitCode = String(req.body?.orderCode || "").trim().toUpperCase();
  if (!customerMessage) {
    res.status(400).json({ error: "الصق رسالة العميل أولاً." });
    return;
  }

  const day = new Date().toISOString().slice(0, 10);
  if (getCredentialsStatus() === "service-account") {
    const usage = await getDoc<Record<string, unknown>>("ai_usage", day);
    const usedToday = Number(usage?.replySuggestions ?? 0);
    if (usedToday >= 100) {
      res.status(429).json({ error: "وصلت لحد اليوم، حاول غدًا." });
      return;
    }
  }

  const settings = await readSettingsOrDefault();
  const codeToCheck = explicitCode || extractOrderCodeFromText(customerMessage) || "";

  let matchedOrder: Order | null = null;
  let matchedEdition: Edition | null = null;
  if (codeToCheck && isValidOrderCode(codeToCheck) && getCredentialsStatus() === "service-account") {
    try {
      matchedOrder = await getDoc<Order>("orders", codeToCheck);
      if (matchedOrder?.editionSlug) {
        matchedEdition = await getDoc<Edition>("editions", matchedOrder.editionSlug);
      }
    } catch {
      matchedOrder = null;
    }
  }

  try {
    const out = await runReplyCopilot({
      customerMessage,
      orderCode: codeToCheck || undefined,
      matchedOrder,
      matchedEdition,
      settings,
    });

    const thread: ReplyThread = {
      id: `rt_${crypto.randomBytes(6).toString("hex")}`,
      customerMessage,
      replies: [out.short, out.warm, out.firm],
      factsUsed: out.factsUsed,
      createdAt: new Date().toISOString(),
    };

    if (getCredentialsStatus() === "service-account") {
      await setDoc("reply_threads", thread.id, thread as unknown as Record<string, unknown>);
      await incrementAiUsage("replySuggestions");
    }

    res.json({
      ok: true,
      short: out.short,
      warm: out.warm,
      firm: out.firm,
      factsUsed: out.factsUsed,
      orderMatched: Boolean(matchedOrder),
      fallback: out.fallback,
      thread,
    });
  } catch (err) {
    logRouteFail("/api/copilot", 502, err instanceof Error ? err.message : "err");
    res.status(502).json({ error: "تعذر توليد الردود حالياً." });
  }
});

// ==================================================
// Owner-Only Studio API (/api/studio/* & /api/generate/*)
// ==================================================

app.get("/api/studio/summary", requireOwner, async (_req: Request, res: Response) => {
  if (getCredentialsStatus() === "missing") {
    res.status(503).json({ error: "server credentials missing" });
    return;
  }
  try {
    const [products, editions, orders] = await Promise.all([
      listCollection<Product>("products", 100),
      listCollection<Edition>("editions", 100),
      listCollection<{ status?: string }>("orders", 100),
    ]);
    const drafts = products.filter((p) => p.status === "draft").length;
    const ready = products.filter((p) => p.status === "ready").length;
    const published = editions.filter((e) => e.status === "published").length;
    const waitingOrders = orders.filter(
      (o) => o.status === "pending_review" || o.status === "awaiting_transfer"
    ).length;

    let dailyDecision = "ابدأ بإنشاء أول منتج رقمي في المصنع ونشره إلى المتجر.";
    let dailyActionHref = "/app/make/new";
    if (waitingOrders > 0) {
      dailyDecision = `لديك ${waitingOrders} طلبات بانتظار المراجعة والاعتماد.`;
      dailyActionHref = "/app/today";
    } else if (ready > 0) {
      const nextReady = products.find((p) => p.status === "ready");
      dailyDecision = `المنتج "${nextReady?.title || ""}" جاهز للمراجعة والنشر.`;
      dailyActionHref = nextReady ? `/app/prepare/${nextReady.id}` : "/app/products";
    } else if (drafts > 0) {
      const nextDraft = products.find((p) => p.status === "draft");
      dailyDecision = `استكمل تحرير المسودة "${nextDraft?.title || ""}" وتوليد الغلاف.`;
      dailyActionHref = nextDraft ? `/app/make/${nextDraft.id}` : "/app/products";
    }

    res.json({
      counts: {
        productsTotal: products.length,
        drafts,
        ready,
        published,
        waitingOrders,
      },
      dailyDecision,
      dailyActionHref,
      recentProducts: products
        .sort((a, b) => (b.updatedAt || "").localeCompare(a.updatedAt || ""))
        .slice(0, 6),
    });
  } catch (err) {
    handleServerError(res, err);
  }
});

app.get("/api/studio/products", requireOwner, async (_req: Request, res: Response) => {
  if (getCredentialsStatus() === "missing") {
    res.status(503).json({ error: "server credentials missing" });
    return;
  }
  try {
    // Every page, not one: with 119 products a single page silently dropped the newest ones,
    // so a freshly created product never reached the studio's edition-files dropdown.
    const products = await listCollectionAll<Product>("products", 100);
    products.sort((a, b) => (b.updatedAt || "").localeCompare(a.updatedAt || ""));
    res.json({ products });
  } catch (err) {
    handleServerError(res, err);
  }
});

app.get("/api/studio/products/:id", requireOwner, async (req: Request, res: Response) => {
  if (getCredentialsStatus() === "missing") {
    res.status(503).json({ error: "server credentials missing" });
    return;
  }
  try {
    const id = String(req.params.id || "");
    const product = await getDoc<Product>("products", id);
    if (!product) {
      res.status(404).json({ error: "Product not found" });
      return;
    }
    res.json({ product });
  } catch (err) {
    handleServerError(res, err);
  }
});

app.post("/api/studio/products", requireOwner, async (req: Request, res: Response) => {
  if (getCredentialsStatus() === "missing") {
    res.status(503).json({ error: "server credentials missing" });
    return;
  }
  try {
    const body = req.body as Record<string, unknown>;
    const type = String(body.type || "ebook") as Product["type"];
    if (!(type in PRODUCT_TYPE_META)) {
      res.status(400).json({ error: "Invalid product type" });
      return;
    }
    const now = new Date().toISOString();
    const id = `prd_${crypto.randomBytes(6).toString("hex")}`;
    const priceEGPMinor = body.priceEGPString
      ? parsePriceToMinor(String(body.priceEGPString))
      : 0;
    const priceUSDMinor = body.priceUSDString
      ? parsePriceToMinor(String(body.priceUSDString))
      : 0;
    assertMoney(priceEGPMinor, "priceEGPMinor");
    assertMoney(priceUSDMinor, "priceUSDMinor");

    const title = String(body.title || "").trim().slice(0, 180);
    if (!title) {
      res.status(400).json({ error: "Title is required" });
      return;
    }
    const product: Product = {
      id,
      type,
      title,
      titleEn: String(body.titleEn || "").trim().slice(0, 180),
      subtitle: String(body.subtitle || "").trim().slice(0, 240),
      description: String(body.description || "").trim().slice(0, 2000),
      descriptionEn: String(body.descriptionEn || "").trim().slice(0, 2000),
      language: body.language === "en" ? "en" : "ar",
      targetMarket:
        body.targetMarket === "GULF" || body.targetMarket === "WORLD"
          ? body.targetMarket
          : "EG",
      items: [],
      features: [],
      assets: [],
      designConfig: { theme: "navy-gold" },
      status: "draft",
      priceEGPMinor,
      priceUSDMinor,
      deliveryKind: PRODUCT_TYPE_META[type].deliveryKind,
      createdAt: now,
      updatedAt: now,
    };

    await setDoc("products", id, product as unknown as Record<string, unknown>);
    res.status(201).json({ product });
  } catch (err) {
    handleServerError(res, err);
  }
});

// AMUN studio -> MIDAD intake. Machine to machine, shared secret only.
// AMUN studio -> MIDAD cleanup. Same shared secret as intake.
// AMUN studio -> MIDAD copy refresh. Same shared secret as intake.
app.patch("/api/ingest/product/:id", async (req: Request, res: Response) => {
  const expected = String(process.env.AMUN_PUBLISH_KEY || "").trim();
  if (!expected) {
    res.status(503).json({ error: "AMUN_PUBLISH_KEY is not configured on this service" });
    return;
  }
  const provided = String(req.header("x-amun-key") || "").trim();
  const aBuf = Buffer.from(provided);
  const bBuf = Buffer.from(expected);
  if (!(aBuf.length === bBuf.length && crypto.timingSafeEqual(aBuf, bBuf))) {
    res.status(401).json({ error: "invalid publish key" });
    return;
  }
  const id = String(req.params.id || "").trim();
  if (!/^prd_[a-f0-9]{6,32}$/.test(id)) {
    res.status(400).json({ error: "invalid product id" });
    return;
  }
  try {
    const existing = await getDoc<Product>("products", id);
    if (!existing) {
      res.status(404).json({ error: "Product not found" });
      return;
    }
    const body = req.body as Record<string, unknown>;
    const patch: Record<string, unknown> = { updatedAt: new Date().toISOString() };
    if (typeof body.description === "string" && body.description.trim()) {
      patch.description = body.description.trim().slice(0, 2000);
    }
    if (Array.isArray(body.keywords)) {
      patch.features = body.keywords.map(String).slice(0, 8);
    }
    if (typeof body.subtitle === "string") {
      patch.subtitle = body.subtitle.trim().slice(0, 240);
    }
    await patchDoc("products", id, patch);
    const updated = await getDoc<Product>("products", id);
    res.json({ ok: true, productId: id, description: updated?.description || "", features: updated?.features || [] });
  } catch (err) {
    handleServerError(res, err);
  }
});

app.delete("/api/ingest/product/:id", async (req: Request, res: Response) => {
  const expected = String(process.env.AMUN_PUBLISH_KEY || "").trim();
  if (!expected) {
    res.status(503).json({ error: "AMUN_PUBLISH_KEY is not configured on this service" });
    return;
  }
  const provided = String(req.header("x-amun-key") || "").trim();
  const aBuf = Buffer.from(provided);
  const bBuf = Buffer.from(expected);
  if (!(aBuf.length === bBuf.length && crypto.timingSafeEqual(aBuf, bBuf))) {
    res.status(401).json({ error: "invalid publish key" });
    return;
  }
  const id = String(req.params.id || "").trim();
  if (!/^prd_[a-f0-9]{6,32}$/.test(id)) {
    res.status(400).json({ error: "invalid product id" });
    return;
  }
  try {
    const existing = await getDoc<Product>("products", id);
    if (!existing) {
      res.status(404).json({ error: "Product not found" });
      return;
    }
    await deleteDoc("products", id);
    res.json({ ok: true, deleted: id, title: existing.title });
  } catch (err) {
    handleServerError(res, err);
  }
});

app.post("/api/ingest/product", async (req: Request, res: Response) => {
  const expected = String(process.env.AMUN_PUBLISH_KEY || "").trim();
  if (!expected) {
    res.status(503).json({ error: "AMUN_PUBLISH_KEY is not configured on this service" });
    return;
  }
  const provided = String(req.header("x-amun-key") || "").trim();
  const aBuf = Buffer.from(provided);
  const bBuf = Buffer.from(expected);
  const keyOk = aBuf.length === bBuf.length && crypto.timingSafeEqual(aBuf, bBuf);
  if (!keyOk) {
    res.status(401).json({ error: "invalid publish key" });
    return;
  }
  if (getCredentialsStatus() === "missing") {
    res.status(503).json({ error: "server credentials missing" });
    return;
  }
  try {
    const body = req.body as Record<string, unknown>;
    const title = String(body.title || "").trim().slice(0, 180);
    if (!title) {
      res.status(400).json({ error: "Title is required" });
      return;
    }
    const rawSections = Array.isArray(body.sections) ? (body.sections as Array<Record<string, unknown>>) : [];
    const items = rawSections
      .map((section) => {
        const heading = String(section?.heading || "").trim().slice(0, 200);
        const text = String(section?.body || "").trim().slice(0, 12000);
        const stop = text.search(/[.!؟]/);
        const keyTakeaway = stop > 12 ? text.slice(0, stop + 1).slice(0, 220) : "";
        return { title: heading, body: text, keyTakeaway };
      })
      .filter((item) => item.title && item.body)
      .slice(0, 30);
    const coverImageUrl = String(body.coverImageUrl || "").trim();
    if (!coverImageUrl) {
      res.status(400).json({ error: "coverImageUrl is required: a listing needs a cover" });
      return;
    }
    assertValidImageOrThrow(coverImageUrl, "coverImageUrl");
    const previewImages = Array.isArray(body.previewImages)
      ? body.previewImages.map(String).slice(0, 3)
      : [];
    if (previewImages.length !== 3) {
      res.status(400).json({ error: "exactly 3 previewImages are required" });
      return;
    }
    previewImages.forEach((image, index) => assertValidImageOrThrow(image, `previewImages[${index}]`));

    const priceEGPMinor = parsePriceToMinor(String(body.priceEGPString || ""));
    const priceUSDMinor = parsePriceToMinor(String(body.priceUSDString || ""));
    assertMoney(priceEGPMinor, "priceEGPMinor");
    assertMoney(priceUSDMinor, "priceUSDMinor");
    if (priceEGPMinor <= 0) {
      res.status(400).json({ error: "priceEGPString must be greater than zero" });
      return;
    }

    const now = new Date().toISOString();
    const id = `prd_${crypto.randomBytes(6).toString("hex")}`;
    const product: Product = {
      id,
      type: "ebook",
      title,
      titleEn: String(body.titleEn || "").trim().slice(0, 180),
      subtitle: String(body.subtitle || "").trim().slice(0, 240),
      description: String(body.description || "").trim().slice(0, 2000),
      descriptionEn: "",
      language: "ar",
      targetMarket: "EG",
      items,
      features: Array.isArray(body.keywords) ? body.keywords.map(String).slice(0, 8) : [],
      assets: [],
      designConfig: { theme: "navy-gold", coverImageUrl, previewImages },
      status: "ready",
      priceEGPMinor,
      priceUSDMinor,
      deliveryKind: PRODUCT_TYPE_META["ebook"].deliveryKind,
      createdAt: now,
      updatedAt: now,
    };
    await setDoc("products", id, product as unknown as Record<string, unknown>);
    res.status(201).json({
      ok: true,
      productId: id,
      title,
      chapters: items.length,
      images: 1 + previewImages.length,
      price: { egp: priceEGPMinor / 100, usd: priceUSDMinor / 100 },
    });
  } catch (err) {
    handleServerError(res, err);
  }
});

app.patch("/api/studio/products/:id", requireOwner, async (req: Request, res: Response) => {
  if (getCredentialsStatus() === "missing") {
    res.status(503).json({ error: "server credentials missing" });
    return;
  }
  try {
    const id = String(req.params.id || "");
    const existing = await getDoc<Product>("products", id);
    if (!existing) {
      res.status(404).json({ error: "Product not found" });
      return;
    }

    const body = req.body as Record<string, unknown>;
    const patch: Record<string, unknown> = { updatedAt: new Date().toISOString() };

    if (typeof body.title === "string") patch.title = body.title.trim().slice(0, 180);
    if (typeof body.titleEn === "string") patch.titleEn = body.titleEn.trim().slice(0, 180);
    if (typeof body.subtitle === "string") patch.subtitle = body.subtitle.trim().slice(0, 240);
    if (typeof body.description === "string") patch.description = body.description.trim().slice(0, 2000);
    if (typeof body.descriptionEn === "string") patch.descriptionEn = body.descriptionEn.trim().slice(0, 2000);
    if (body.language === "ar" || body.language === "en") patch.language = body.language;
    if (body.targetMarket === "EG" || body.targetMarket === "GULF" || body.targetMarket === "WORLD") {
      patch.targetMarket = body.targetMarket;
    }
    if (Array.isArray(body.items)) patch.items = body.items;
    if (Array.isArray(body.features)) patch.features = body.features.map(String).slice(0, 8);
    if (Array.isArray(body.assets)) patch.assets = body.assets;

    if (typeof body.priceEGPString === "string" && body.priceEGPString.trim() !== "") {
      const minor = parsePriceToMinor(body.priceEGPString);
      assertMoney(minor, "priceEGPMinor");
      patch.priceEGPMinor = minor;
    }
    if (typeof body.priceUSDString === "string" && body.priceUSDString.trim() !== "") {
      const minor = parsePriceToMinor(body.priceUSDString);
      assertMoney(minor, "priceUSDMinor");
      patch.priceUSDMinor = minor;
    }

    if (body.designConfig && typeof body.designConfig === "object") {
      const dc = body.designConfig as Record<string, unknown>;
      const nextDc: Record<string, unknown> = {
        ...existing.designConfig,
        theme: "navy-gold",
      };
      if (typeof dc.coverTitle === "string") nextDc.coverTitle = dc.coverTitle.slice(0, 180);
      if (typeof dc.coverSubtitle === "string") nextDc.coverSubtitle = dc.coverSubtitle.slice(0, 240);
      if (typeof dc.coverFormatLabel === "string") nextDc.coverFormatLabel = dc.coverFormatLabel.slice(0, 60);
      if (typeof dc.coverImageUrl === "string" && dc.coverImageUrl) {
        assertValidImageOrThrow(dc.coverImageUrl, "coverImageUrl");
        nextDc.coverImageUrl = dc.coverImageUrl;
      }
      if (Array.isArray(dc.previewImages)) {
        const sanitized = dc.previewImages.map(String);
        sanitized.forEach((img, idx) =>
          assertValidImageOrThrow(img, `previewImages[${idx}]`)
        );
        nextDc.previewImages = sanitized.slice(0, 3);
      }
      patch.designConfig = nextDc;
    }

    if (body.status === "draft" || body.status === "ready") {
      patch.status = body.status;
    }

    await patchDoc("products", id, patch);
    const updated = { ...existing, ...patch } as Product;
    res.json({ product: updated });
  } catch (err) {
    handleServerError(res, err);
  }
});

app.post("/api/studio/products/bulk-status", requireOwner, async (req: Request, res: Response) => {
  if (getCredentialsStatus() === "missing") {
    res.status(503).json({ error: "server credentials missing" });
    return;
  }
  const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(String).filter(Boolean).slice(0, 100) : [];
  const nextStatus = String(req.body?.status || "");
  if (ids.length === 0 || !["draft", "ready", "published"].includes(nextStatus)) {
    res.status(400).json({ error: "اختر المنتجات والحالة المطلوبة." });
    return;
  }
  try {
    let updated = 0;
    const skipped: Array<{ id: string; reason: string }> = [];
    const now = new Date().toISOString();
    for (const id of ids) {
      const p = await getDoc<Product>("products", id).catch(() => null);
      if (!p) {
        skipped.push({ id, reason: "غير موجود" });
        continue;
      }
      if (nextStatus === "published" && (!Number.isSafeInteger(p.priceEGPMinor) || p.priceEGPMinor <= 0)) {
        skipped.push({ id, reason: "السعر 0.00 ج.م — لا يمكن النشر قبل تحديد سعر" });
        continue;
      }
      await patchDoc("products", id, { status: nextStatus, updatedAt: now });
      if (p.slug && nextStatus !== "published") {
        await patchDoc("editions", p.slug, { status: "unpublished", updatedAt: now }).catch(() => undefined);
      } else if (p.slug && nextStatus === "published") {
        await patchDoc("editions", p.slug, { status: "published", updatedAt: now }).catch(() => undefined);
      }
      updated += 1;
    }
    if (updated > 0) invalidateCollectionCache("editions");
    res.json({ ok: true, updated, skipped });
  } catch (err) {
    handleServerError(res, err);
  }
});

app.post("/api/studio/migrate-physical", requireOwner, async (_req: Request, res: Response) => {
  if (getCredentialsStatus() === "missing") {
    res.status(503).json({ error: "server credentials missing" });
    return;
  }
  try {
    const [products, editions] = await Promise.all([
      listCollection<Product>("products", 200),
      listCollection<Edition>("editions", 200),
    ]);
    const digitalKeywords = /ميزانية|دفتر|كتاب|دليل|قالب|باكدج|كورس|رمضان|budget|planner|ebook|course|template/i;
    const isDigitalRecord = (r: { slug?: string; title?: string; deliveryKind?: string; flagship?: boolean }) =>
      r.flagship === true ||
      r.slug === FLAGSHIP_SLUG ||
      r.slug === "ramadan-planner-1448" ||
      digitalKeywords.test(String(r.title || ""));
    const now = new Date().toISOString();
    let productsMigrated = 0;
    let editionsMigrated = 0;
    for (const p of products) {
      if (isDigitalRecord(p)) continue;
      if (p.type === "physical" && p.physical === true && p.deliveryKind === "shipping" && p.fulfillment === "cod_dropship") {
        continue;
      }
      await patchDoc("products", p.id, {
        type: "physical",
        physical: true,
        deliveryKind: "shipping",
        fulfillment: "cod_dropship",
        sizes: Array.isArray(p.sizes) && p.sizes.length > 0 ? p.sizes : [...CLOTHING_SIZES],
        updatedAt: now,
      });
      productsMigrated += 1;
    }
    for (const e of editions) {
      if (isDigitalRecord(e)) continue;
      if (e.type === "physical" && e.physical === true && e.deliveryKind === "shipping" && e.fulfillment === "cod_dropship") {
        continue;
      }
      await patchDoc("editions", e.slug, {
        type: "physical",
        physical: true,
        deliveryKind: "shipping",
        fulfillment: "cod_dropship",
        format: "ملابس · توصيل",
        sizes: Array.isArray(e.sizes) && e.sizes.length > 0 ? e.sizes : [...CLOTHING_SIZES],
        updatedAt: now,
      });
      editionsMigrated += 1;
    }
    res.json({ ok: true, productsMigrated, editionsMigrated });
  } catch (err) {
    handleServerError(res, err);
  }
});

app.post("/api/studio/cleanup-zero-drafts", requireOwner, async (_req: Request, res: Response) => {
  if (getCredentialsStatus() === "missing") {
    res.status(503).json({ error: "server credentials missing" });
    return;
  }
  try {
    const products = await listCollection<Product>("products", 200);
    const removed: string[] = [];
    for (const p of products) {
      const emptyDraft =
        p.status === "draft" &&
        (!p.priceEGPMinor || p.priceEGPMinor <= 0) &&
        (!Array.isArray(p.items) || p.items.length === 0);
      if (emptyDraft) {
        await deleteDoc("products", p.id);
        removed.push(p.id);
      }
    }
    res.json({ ok: true, removedCount: removed.length, removed });
  } catch (err) {
    handleServerError(res, err);
  }
});

app.post("/api/studio/seed-flagship", requireOwner, async (_req: Request, res: Response) => {
  if (getCredentialsStatus() === "missing") {
    res.status(503).json({ error: "server credentials missing" });
    return;
  }
  try {
    const settings = await readSettingsOrDefault();
    const out = await seedFlagshipBudgetPlanner(settings);
    res.json(out);
  } catch (err) {
    handleServerError(res, err);
  }
});

app.delete("/api/studio/products/:id", requireOwner, async (req: Request, res: Response) => {
  if (getCredentialsStatus() === "missing") {
    res.status(503).json({ error: "server credentials missing" });
    return;
  }
  try {
    await deleteDoc("products", String(req.params.id || ""));
    res.json({ ok: true });
  } catch (err) {
    handleServerError(res, err);
  }
});

// ==================================================
// Server-side Product Draft Generation (Gemini Interactions API)
// ==================================================

async function handleGenerateProductDraft(req: Request, res: Response): Promise<void> {
  const parsed = generateProductRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: "بيانات طلب التوليد غير صالحة",
      details: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`),
    });
    return;
  }

  const input = parsed.data;
  const credentials = getCredentialsStatus();
  const settings = await readSettingsOrDefault();

  try {
    const result = await generateProductDraft({
      type: input.type,
      title: input.title,
      description: input.description,
      language: input.language,
      targetMarket: input.targetMarket,
      itemCount: input.itemCount,
      settings,
    });

    await incrementAiUsage("productDrafts");

    const gen = result.data as {
      title: string;
      titleEn: string;
      subtitle: string;
      description: string;
      descriptionEn: string;
      features: string[];
      items: Product["items"];
    };

    const now = new Date().toISOString();
    let savedProduct: Product | null = null;

    if (credentials === "service-account" && input.productId) {
      const existing = await getDoc<Product>("products", input.productId);
      if (existing) {
        const patch: Partial<Product> = {
          type: input.type,
          title: gen.title,
          titleEn: gen.titleEn,
          subtitle: gen.subtitle,
          description: gen.description,
          descriptionEn: gen.descriptionEn,
          features: gen.features,
          items: gen.items,
          language: input.language,
          targetMarket: input.targetMarket,
          deliveryKind: PRODUCT_TYPE_META[input.type].deliveryKind,
          status: "draft",
          updatedAt: now,
        };
        await patchDoc("products", input.productId, patch as Record<string, unknown>);
        savedProduct = { ...existing, ...patch };
      }
    }

    res.json({
      ok: true,
      attempts: result.attempts,
      model: result.model,
      generated: gen,
      product: savedProduct,
      credentials,
      progress: `تم إنشاء المسودة بنجاح والتحقق من المخطط (${result.attempts} محاولة).`,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "فشل توليد المسودة";
    res.status(502).json({ error: msg, status: "draft" });
  }
}

// De-duplication: product generation belongs to AMUN. MIDAD receives finished products through
// /api/ingest/product. Set MIDAD_FACTORY=on to re-enable this legacy path.
app.post("/api/generate/product", requireOwner, async (req: Request, res: Response) => {
  if (String(process.env.MIDAD_FACTORY ?? "off").toLowerCase() !== "on") {
    res.status(410).json({
      error: "مصنع مداد متوقف. التوليد مسؤولية آمون استوديو، والمنتج بينزل هنا جاهز.",
      code: "FACTORY_MOVED_TO_AMUN",
      factory: "https://amun-1.onrender.com/app/studio-v2",
    });
    return;
  }
  await handleGenerateProductDraft(req, res);
});

// The studio's «اصنع المسودة» button posts here. The route was removed when generation moved to
// Amun but the button stayed, so every attempt got Express's HTML 404 page and the studio showed
// "Unexpected token '<' ... is not valid JSON" — the content step never opened. The owner's own
// studio keeps a working generator on this path.
app.post("/api/studio/generate", requireOwner, handleGenerateProductDraft);

// ==================================================
// Idempotent Publish -> editions/{slug} + Real Artifacts (delivery/{slug}/)
// ==================================================

// A digital edition must be able to hold its finished file BEFORE it is visible to buyers.
// Publish is the only thing that used to create an edition document, and it publishes at the
// same time, so the file always arrived after the product was live. This creates the edition
// document in draft, and fixes the public slug, so /app/files can attach the file first.
app.post("/api/studio/products/:id/edition-draft", requireOwner, async (req: Request, res: Response) => {
  if (getCredentialsStatus() === "missing") {
    res.status(503).json({ error: "server credentials missing" });
    return;
  }
  try {
    const id = String(req.params.id || "");
    const product = await getDoc<Product>("products", id);
    if (!product) {
      res.status(404).json({ error: "Product not found" });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const requested = String(body.slug || "").trim();
    const slug =
      isValidSlug(requested)
        ? requested
        : product.slug && isValidSlug(product.slug)
          ? product.slug
          : toEditionSlug(product.titleEn || product.title, product.id);
    const coverImageUrl = String(product.designConfig?.coverImageUrl || "");
    const previewImages = product.designConfig?.previewImages ?? [];
    assertValidImageOrThrow(coverImageUrl, "coverImageUrl");
    if (previewImages.length !== 3) {
      res.status(400).json({ error: "مطلوب 3 صور معاينة بالضبط قبل تجهيز الإصدار" });
      return;
    }
    previewImages.forEach((img, idx) => assertValidImageOrThrow(img, `previewImages[${idx}]`));
    const now = new Date().toISOString();
    const existing = await getDoc<Edition>("editions", slug).catch(() => null);
    await setDoc(
      "editions",
      slug,
      {
        slug,
        productId: product.id,
        type: product.type,
        title: product.title,
        titleEn: product.titleEn || product.title,
        subtitle: product.subtitle || product.designConfig?.coverSubtitle || "",
        description: product.description,
        priceEGPMinor: product.priceEGPMinor,
        priceUSDMinor: product.priceUSDMinor,
        pages: Number(existing?.pages ?? 0),
        format: String(existing?.format ?? ""),
        coverImageUrl,
        previewImages,
        features: product.features ?? [],
        deliveryKind: PRODUCT_TYPE_META[product.type].deliveryKind,
        downloadPath: String(existing?.downloadPath ?? ""),
        status: "draft",
        createdAt: String(existing?.createdAt ?? now),
        updatedAt: now,
      },
      { merge: true }
    );
    await patchDoc("products", product.id, { slug, updatedAt: now });
    res.json({ ok: true, slug, status: "draft", productId: product.id });
  } catch (err) {
    handleServerError(res, err);
  }
});

app.post("/api/studio/products/:id/publish", requireOwner, async (req: Request, res: Response) => {
  if (getCredentialsStatus() === "missing") {
    res.status(503).json({ error: "server credentials missing" });
    return;
  }

  try {
    const id = String(req.params.id || "");
    const product = await getDoc<Product>("products", id);
    if (!product) {
      res.status(404).json({ error: "Product not found" });
      return;
    }

    const body = req.body as Record<string, unknown>;
    if (body.confirmed !== true) {
      res.status(400).json({ error: "يجب تأكيد الموافقة على السعر والمحتوى قبل النشر" });
      return;
    }

    const priceEGPMinor =
      typeof body.priceEGPString === "string"
        ? parsePriceToMinor(body.priceEGPString)
        : product.priceEGPMinor;
    const priceUSDMinor =
      typeof body.priceUSDString === "string" && body.priceUSDString.trim()
        ? parsePriceToMinor(body.priceUSDString)
        : product.priceUSDMinor;

    assertMoney(priceEGPMinor, "priceEGPMinor");
    assertMoney(priceUSDMinor, "priceUSDMinor");
    if (priceEGPMinor <= 0) {
      res.status(400).json({ error: "السعر بالجنيه يجب أن يكون أكبر من صفر" });
      return;
    }

    const coverImageUrl = String(
      body.coverImageUrl || product.designConfig?.coverImageUrl || ""
    );
    const previewImages = Array.isArray(body.previewImages)
      ? body.previewImages.map(String)
      : product.designConfig?.previewImages ?? [];

    assertValidImageOrThrow(coverImageUrl, "coverImageUrl");
    if (previewImages.length !== 3) {
      res.status(400).json({ error: "مطلوب 3 صور معاينة بالضبط قبل النشر" });
      return;
    }
    previewImages.forEach((img, idx) =>
      assertValidImageOrThrow(img, `previewImages[${idx}]`)
    );

    const meta = PRODUCT_TYPE_META[product.type];
    const slug =
      product.slug && isValidSlug(product.slug)
        ? product.slug
        : toEditionSlug(product.titleEn || product.title, product.id);

    const settings = await readSettingsOrDefault();
    const now = new Date().toISOString();

    const editionDraft: Edition = {
      slug,
      productId: product.id,
      type: product.type,
      title: product.title,
      titleEn: product.titleEn || product.title,
      subtitle: product.subtitle || product.designConfig?.coverSubtitle || "",
      description: product.description,
      priceEGPMinor,
      priceUSDMinor,
      pages: product.items.length,
      format: product.language === "ar" ? meta.formatLabelAr : meta.formatLabelEn,
      coverImageUrl,
      previewImages,
      features: product.features ?? [],
      deliveryKind: meta.deliveryKind,
      downloadPath: "",
      status: "published",
      createdAt: now,
      updatedAt: now,
    };

    // Build real server-side artifact in delivery/{slug}/. When object storage is not
    // configured on this service, the finished file is stored in Firestore chunks
    // (edition_files) instead: the download route serves that first, so delivery works
    // without S3.
    let artifact: { relativePath: string; pages: number };
    try {
      artifact = await buildEditionArtifact(
        { ...product, priceEGPMinor, priceUSDMinor },
        editionDraft,
        settings
      );
    } catch (err) {
      if (!(err instanceof StorageNotConfiguredError)) throw err;
      const built = await buildEditionArtifactBuffer(
        { ...product, priceEGPMinor, priceUSDMinor },
        editionDraft,
        settings
      );
      const CHUNK = 480_000;
      const totalChunks = Math.max(1, Math.ceil(built.buffer.byteLength / CHUNK));
      const checksum = crypto.createHash("sha256").update(built.buffer).digest("hex");
      for (let i = 0; i < totalChunks; i += 1) {
        const slice = built.buffer.subarray(i * CHUNK, (i + 1) * CHUNK);
        await putEditionFileChunk({
          slug,
          index: i,
          totalChunks,
          data: slice.toString("base64"),
          checksum,
          bytes: built.buffer.byteLength,
          contentType: built.contentType,
          filename: built.filename,
          final: i === totalChunks - 1,
        });
      }
      artifact = { relativePath: `edition_files/${slug}`, pages: built.pages };
    }
    editionDraft.downloadPath = artifact.relativePath;
    editionDraft.pages = artifact.pages;

    // Idempotent merge write to editions/{slug}
    await setDoc("editions", slug, editionDraft as unknown as Record<string, unknown>, {
      merge: true,
    });

    // A freshly published product must appear on the storefront immediately, not when the
    // hour-long catalogue cache happens to expire.
    invalidateCollectionCache("editions");
    await patchDoc("products", product.id, {
      status: "published",
      slug,
      priceEGPMinor,
      priceUSDMinor,
      deliveryKind: meta.deliveryKind,
      downloadPath: artifact.relativePath,
      designConfig: {
        ...product.designConfig,
        coverImageUrl,
        previewImages,
      },
      updatedAt: now,
    });

    res.json({
      ok: true,
      edition: editionDraft,
      artifact,
    });
  } catch (err) {
    handleServerError(res, err);
  }
});

// ==================================================
// AI Sales Manager Control Plane (/api/manager/*)
// ==================================================

let memoryManagerState: SalesManagerState = defaultSalesManagerState();
let memoryManagerActions: AiActionLog[] = [];

async function readManagerState(): Promise<SalesManagerState> {
  if (getCredentialsStatus() === "missing") return memoryManagerState;
  try {
    const doc = await getDoc<SalesManagerState>("settings", "sales_manager");
    return doc ? { ...defaultSalesManagerState(), ...doc } : defaultSalesManagerState();
  } catch {
    return memoryManagerState;
  }
}

async function saveManagerState(next: SalesManagerState): Promise<SalesManagerState> {
  const stamped = { ...next, updatedAt: new Date().toISOString() };
  memoryManagerState = stamped;
  if (getCredentialsStatus() === "service-account") {
    await setDoc("settings", "sales_manager", stamped as unknown as Record<string, unknown>, {
      merge: true,
    });
  }
  return stamped;
}

async function appendManagerAction(entry: AiActionLog): Promise<void> {
  memoryManagerActions = [entry, ...memoryManagerActions].slice(0, 50);
  if (getCredentialsStatus() === "service-account") {
    await setDoc("ai_actions", entry.id, entry as unknown as Record<string, unknown>).catch(() => undefined);
  }
}

app.get("/api/manager/actions", requireOwner, async (_req: Request, res: Response) => {
  try {
    const state = await readManagerState();
    let actions: AiActionLog[] = memoryManagerActions;
    let paidOrdersCount = 0;
    let grossEGPMinor = 0;
    const pendingApprovals: Array<{ kind: string; id: string; title: string; reason: string; href: string }> = [];

    if (getCredentialsStatus() === "service-account") {
      const [dbActions, orders, products] = await Promise.all([
        listCollection<AiActionLog>("ai_actions", 50).catch(() => []),
        listCollection<Order>("orders", 200).catch(() => []),
        listCollection<Product>("products", 200).catch(() => []),
      ]);
      actions = dbActions.sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")));
      for (const o of orders) {
        if (o.status === "paid" || o.status === "delivered") {
          paidOrdersCount += 1;
          grossEGPMinor += Number(o.totalEGPMinor || 0);
        }
        if (o.status === "pending_review" || o.status === "awaiting_transfer") {
          pendingApprovals.push({
            kind: "order",
            id: o.code,
            title: `طلب ${o.code} — ${o.customerName}`,
            reason: o.status === "pending_review" ? "بانتظار المراجعة والتأكيد" : "بانتظار إثبات التحويل",
            href: "/app/orders",
          });
        }
      }
      for (const p of products) {
        if (p.status === "ready" && (p.priceEGPMinor || 0) > 0) {
          pendingApprovals.push({
            kind: "publish",
            id: p.id,
            title: p.title,
            reason: "جاهز للمراجعة والنشر",
            href: `/app/prepare/${p.id}`,
          });
        }
      }
    }

    res.json({
      ok: true,
      state,
      actions: actions.slice(0, 30),
      pendingApprovals: pendingApprovals.slice(0, 20),
      realSales: { paidOrdersCount, grossEGPMinor },
    });
  } catch (err) {
    handleServerError(res, err);
  }
});

app.post("/api/manager/mode", requireOwner, async (req: Request, res: Response) => {
  const mode = String(req.body?.mode || "").toUpperCase() as SalesManagerMode;
  if (!["OFF", "ASSISTED", "AUTO"].includes(mode)) {
    res.status(400).json({ error: "وضع غير صالح (OFF / ASSISTED / AUTO)." });
    return;
  }
  try {
    const current = await readManagerState();
    const next = await saveManagerState({ ...current, mode });
    await appendManagerAction({
      id: `act_${crypto.randomBytes(5).toString("hex")}`,
      specialist: "system",
      action: `تغيير الوضع إلى ${mode}`,
      reason: "قرار يدوي من المالك",
      costUSD: 0,
      result: `تم ضبط مدير المبيعات على ${mode}.`,
      status: "done",
      createdAt: new Date().toISOString(),
    });
    res.json({ ok: true, state: next });
  } catch (err) {
    handleServerError(res, err);
  }
});

app.post("/api/manager/kill", requireOwner, async (req: Request, res: Response) => {
  const active = Boolean(req.body?.active);
  const reason = typeof req.body?.reason === "string" ? req.body.reason.trim().slice(0, 200) : "";
  try {
    const current = await readManagerState();
    const next = await saveManagerState({
      ...current,
      killSwitch: active,
      killReason: active ? reason || "إيقاف يدوي من المالك" : "",
      ownerAlert: active ? reason || "تم تفعيل زر «إيقاف الكل» — النظام متوقف." : "",
    });
    await appendManagerAction({
      id: `act_${crypto.randomBytes(5).toString("hex")}`,
      specialist: "system",
      action: active ? "تفعيل إيقاف الكل" : "استئناف التشغيل",
      reason: reason || "قرار يدوي من المالك",
      costUSD: 0,
      result: active ? "تم إيقاف العمليات التلقائية على السيرفر." : "تم استئناف التشغيل.",
      status: "done",
      createdAt: new Date().toISOString(),
    });
    res.json({ ok: true, state: next });
  } catch (err) {
    handleServerError(res, err);
  }
});

app.post("/api/manager/spend-limit", requireOwner, async (req: Request, res: Response) => {
  const raw = req.body?.spendLimitMinor;
  if (typeof raw !== "number" || !Number.isSafeInteger(raw) || raw < 0) {
    res.status(400).json({ error: "أدخل حد إنفاق صحيح بالقرش (0 أو أكثر)." });
    return;
  }
  try {
    const current = await readManagerState();
    const next = await saveManagerState({ ...current, spendLimitMinor: raw });
    res.json({ ok: true, state: next });
  } catch (err) {
    handleServerError(res, err);
  }
});

// ==================================================
// The engine (one unattended loop, one shared database)
// ==================================================

mountEngine(app);
mountCompany(app);
mountOwnerStudio(app);

// ==================================================
// SEO: robots.txt & sitemap.xml
// ==================================================

function getCanonicalBaseUrl(req: Request): string {
  const configured = (process.env.SITE_URL || process.env.APP_URL || "").trim().replace(/\/+$/, "");
  if (configured) return configured;
  const proto = String(req.headers["x-forwarded-proto"] || req.protocol || "https").split(",")[0].trim();
  const host = String(req.headers["x-forwarded-host"] || req.get("host") || "").split(",")[0].trim();
  return host ? `${proto}://${host}` : "https://medad-5xq1.onrender.com";
}

function escapeHtmlAttr(str: string): string {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

app.get("/robots.txt", (req: Request, res: Response) => {
  const base = getCanonicalBaseUrl(req);
  res.setHeader("Content-Type", "text/plain; charset=utf-8");
  res.setHeader("Cache-Control", "public, max-age=3600");
  res.send(
    [
      "User-agent: *",
      "Allow: /",
      "Disallow: /app/",
      "Disallow: /api/",
      "Disallow: /p/*/done/",
      `Sitemap: ${base}/sitemap.xml`,
      "",
    ].join("\n")
  );
});

app.get("/sitemap.xml", async (req: Request, res: Response) => {
  const base = getCanonicalBaseUrl(req);
  const staticPaths = ["/", "/products", "/track", "/returns", "/terms", "/privacy", "/shipping", "/support"];
  let editionUrls: Array<{ loc: string; lastmod: string }> = [];
  if (getCredentialsStatus() === "service-account") {
    try {
      // Same page size and cache as the storefront, so a crawler walking the sitemap costs
      // no extra Firestore reads.
      const all = await listCollectionCached<Edition>("editions", 120, 3_600_000);
      editionUrls = all
        .filter((e) => e.status === "published" && isValidSlug(e.slug))
        .map((e) => ({
          loc: `${base}/p/${encodeURIComponent(e.slug)}`,
          lastmod: String(e.updatedAt || e.createdAt || new Date().toISOString()).slice(0, 10),
        }));
    } catch {
      editionUrls = [];
    }
  }
  const today = new Date().toISOString().slice(0, 10);
  const entries = [
    ...staticPaths.map((p) => ({ loc: `${base}${p}`, lastmod: today })),
    ...editionUrls,
  ];
  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...entries.map(
      (u) => `  <url><loc>${escapeHtmlAttr(u.loc)}</loc><lastmod>${u.lastmod}</lastmod></url>`
    ),
    "</urlset>",
    "",
  ].join("\n");
  res.setHeader("Content-Type", "application/xml; charset=utf-8");
  res.setHeader("Cache-Control", "public, max-age=1800");
  res.send(xml);
});

// ==================================================
// Static / Vite SPA Hosting
// ==================================================

/* ---- editable products: one edit code per order, never a shared one ---- */

const EDIT_TEMPLATE_BY_SLUG: Record<string, string> = {
  "ramadan-planner-1448": "ramadan",
  "home-budget-planner-2027": "budget2027",
};
const EDIT_CODE_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

function newEditCode(): string {
  const bytes = crypto.randomBytes(12);
  let out = "";
  for (let i = 0; i < 12; i += 1) out += EDIT_CODE_ALPHABET[bytes[i] % 32];
  return `${out.slice(0, 4)}-${out.slice(4, 8)}-${out.slice(8, 12)}`;
}

function normalizeEditCode(input: unknown): string {
  return String(input || "")
    .toUpperCase()
    .replace(/[^0-9A-Z]/g, "")
    .replace(/O/g, "0")
    .replace(/[IL]/g, "1")
    .replace(/U/g, "V");
}

function editTemplatePath(id: string): string {
  return path.resolve(process.cwd(), "dist", "edit-templates", `${id}.json`);
}

/**
 * A free Render instance spins down after 15 minutes with no requests, and the next visitor then
 * waits 50 seconds or more for the machine to boot — on a phone that reads as a dead shop. An
 * outside cron is the usual fix, but a GitHub Actions schedule is throttled (measured 35 minutes
 * between runs on a five-minute cron), so the server nudges its own public URL instead.
 *
 * It cannot wake a sleeping instance; it only has to be frequent enough that the instance never
 * sleeps during shopping hours. Outside 06:00-23:00 UTC (08:00-01:00 Cairo) it stays quiet and
 * lets the instance rest.
 */
function startKeepAlive(): void {
  const base = (process.env.SITE_URL || process.env.APP_URL || "").trim().replace(/\/+$/, "");
  if (!/^https:\/\//.test(base)) {
    console.warn("[keepalive] SITE_URL/APP_URL is not an https URL; self-ping disabled");
    return;
  }
  const everyMs = 10 * 60 * 1000;
  const tick = () => {
    const hourUtc = new Date().getUTCHours();
    if (hourUtc < 6 || hourUtc >= 23) return;
    void fetch(`${base}/api/health`, { signal: AbortSignal.timeout(20_000) })
      .then((res) => {
        console.log(`[keepalive] ping ${res.status}`);
      })
      .catch((err) => {
        console.warn(`[keepalive] ping failed: ${err instanceof Error ? err.message : String(err)}`);
      });
  };
  const timer = setInterval(tick, everyMs);
  // Never hold the process open just for this.
  if (typeof timer.unref === "function") timer.unref();
  console.log(`[keepalive] self-ping every 10 min, 06:00-23:00 UTC, target ${base}`);
}

async function start(): Promise<void> {
  const isProd = process.env.NODE_ENV === "production";
  if (isProd) {
    const distDir = path.resolve(process.cwd(), "dist");
    // The app shell must never be served stale: a cached bundle can show old copy and old payment
    // wording while the data underneath has already moved. Hashed assets keep their long cache.
    app.use(
      express.static(distDir, {
        // The shell must go through the handler below so every page, home included, gets a
        // canonical link, an og:image and its own title instead of the raw index.html.
        index: false,
        setHeaders: (res, filePath) => {
          const name = path.basename(filePath);
          if (name === "sw.js" || name.endsWith(".webmanifest")) {
            res.setHeader("Cache-Control", "no-cache, must-revalidate");
            res.setHeader("Service-Worker-Allowed", "/");
            return;
          }
          if (name === "index.html") {
            res.setHeader("Cache-Control", "no-store, must-revalidate");
            return;
          }
          if (/\/assets\//.test(filePath)) {
            res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
            return;
          }
          // Hero, banner and category art are the heaviest files a shopper downloads. A week of
          // browser caching keeps a repeat visit from re-fetching megabytes on a phone.
          if (/\/images\//.test(filePath)) {
            res.setHeader("Cache-Control", "public, max-age=604800");
          }
        },
      })
    );
    const indexHtmlPath = path.join(distDir, "index.html");
    const indexHtmlTemplate = fs.readFileSync(indexHtmlPath, "utf8");

    app.get("*", async (req, res) => {
      const base = getCanonicalBaseUrl(req);
      const reqPath = req.path || "/";
      let title = "مداد | MIDAD — متجر ملابس أونلاين في مصر";
      let description =
        "متجر مداد — قمصان نوم وبيجامات وأطقم رجالية بأسعار واضحة مع الدفع عند الاستلام.";
      let ogImage = `${base}/images/hero-midad.jpg`;
      let jsonLd = "";

      if (reqPath === "/products") {
        title = "جميع المنتجات — مداد | MIDAD";
        description = "تصفح كتالوج مداد الكامل: ملابس بيت وأطقم رجالية وأطفال وإصدارات رقمية قابلة للتحميل.";
      } else if (reqPath === "/track") {
        title = "تتبع طلبك — مداد | MIDAD";
        description = "تابع حالة طلبك في مداد باستخدام كود الطلب ورقم الهاتف، وأعد إصدار رابط التحميل للمنتجات الرقمية.";
      } else if (reqPath === "/returns") {
        title = "الاستبدال والاسترجاع — مداد | MIDAD";
        description = "سياسة الاستبدال والاسترجاع خلال ١٤ يوماً وفق قانون حماية المستهلك المصري.";
      } else if (reqPath === "/terms") {
        title = "الشروط والأحكام — مداد | MIDAD";
        description = "شروط وأحكام الشراء والشحن والتسليم في متجر مداد.";
      } else if (reqPath === "/privacy") {
        title = "سياسة الخصوصية — مداد | MIDAD";
        description = "كيف نحمي بياناتك الشخصية ومعلومات طلبك في متجر مداد.";
      } else if (reqPath === "/shipping") {
        title = "الشحن والتوصيل — مداد | MIDAD";
        description = "مواعيد وتكلفة الشحن داخل جميع محافظات مصر مع الدفع عند الاستلام.";
      } else if (reqPath === "/support") {
        title = "الدعم والتواصل — مداد | MIDAD";
        description = "تواصل مع فريق دعم مداد عبر واتساب أو البريد الإلكتروني.";
      } else {
        const m = reqPath.match(/^\/p\/([^/]+)$/);
        if (m && isValidSlug(decodeURIComponent(m[1])) && getCredentialsStatus() === "service-account") {
          const slug = decodeURIComponent(m[1]);
          // A shared product link must preview the garment, not the shop front. The cover URL is
          // derived from the slug alone, so set it before any read: a failed read must not leave
          // the product page pointing at the store hero.
          ogImage = `${base}/api/editions/${encodeURIComponent(slug)}/cover`;
          try {
            const ed = await getDocCached<Edition>("editions", slug, 60_000);
            if (ed && ed.status === "published") {
              title = `${ed.title} — مداد | MIDAD`;
              description = (ed.subtitle || ed.description || description).slice(0, 160);
              ogImage = `${base}/api/editions/${encodeURIComponent(slug)}/cover`;
              const schemaObj = {
                "@context": "https://schema.org",
                "@type": "Product",
                name: ed.title,
                description: (ed.description || ed.subtitle || "").slice(0, 300),
                image: ogImage,
                sku: ed.slug,
                brand: { "@type": "Brand", name: "مداد | MIDAD" },
                offers: {
                  "@type": "Offer",
                  url: `${base}/p/${encodeURIComponent(slug)}`,
                  priceCurrency: "EGP",
                  price: (ed.priceEGPMinor / 100).toFixed(2),
                  availability: "https://schema.org/InStock",
                },
              };
              jsonLd = `<script type="application/ld+json">${JSON.stringify(schemaObj).replace(/</g, "\\u003c")}</script>`;
            }
          } catch {
            // fall back to default meta
          }
        }
      }

      const canonical = `${base}${reqPath}`;
      let html = indexHtmlTemplate
        .replace(/<title>[\s\S]*?<\/title>/i, `<title>${escapeHtmlAttr(title)}</title>`)
        .replace(
          /<meta\s+name="description"\s+content="[^"]*"\s*\/?>/i,
          `<meta name="description" content="${escapeHtmlAttr(description)}" />`
        )
        .replace(
          /<meta\s+property="og:title"\s+content="[^"]*"\s*\/?>/i,
          `<meta property="og:title" content="${escapeHtmlAttr(title)}" />`
        )
        .replace(
          /<meta\s+property="og:description"\s+content="[^"]*"\s*\/?>/i,
          `<meta property="og:description" content="${escapeHtmlAttr(description)}" />`
        );
      const extraHead = [
        `<link rel="canonical" href="${escapeHtmlAttr(canonical)}" />`,
        `<meta property="og:url" content="${escapeHtmlAttr(canonical)}" />`,
        `<meta property="og:image" content="${escapeHtmlAttr(ogImage)}" />`,
        `<meta name="twitter:title" content="${escapeHtmlAttr(title)}" />`,
        `<meta name="twitter:description" content="${escapeHtmlAttr(description)}" />`,
        `<meta name="twitter:image" content="${escapeHtmlAttr(ogImage)}" />`,
        jsonLd,
      ]
        .filter(Boolean)
        .join("\n    ");
      html = html.replace("</head>", `    ${extraHead}\n  </head>`);
      res.setHeader("Cache-Control", "no-store, must-revalidate");
      res.status(200).send(html);
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, watch: null },
      appType: "spa",
    });
    
app.use(vite.middlewares);
  }

  startKeepAlive();

  const port = Number(process.env.PORT || 3000);
  app.listen(port, "0.0.0.0", () => {
    const creds = getCredentialsStatus();
    console.log(
      `[midad] server listening on http://0.0.0.0:${port} db=${FIRESTORE_DATABASE_ID} credentials=${creds}`
    );
  });
}

start().catch((err) => {
  console.error("[midad] fatal boot error:", err);
  process.exit(1);
});
