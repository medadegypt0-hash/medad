import crypto from "node:crypto";
import type { Express, NextFunction, Request, Response } from "express";
import { requireOwner } from "./server/auth.ts";
import {
  getCredentialsStatus,
  getDoc,
  deleteDoc,
  listCollection,
  patchDoc,
  setDoc,
} from "./server/firestore.ts";
import { putEditionFileChunk } from "./server/editionFiles.ts";
const AGENTS = "company_agents";
const TASKS = "company_tasks";
const PRODUCTS = "company_products";
const RUNS = "company_runs";
const STATE = "company_state";
const STATE_ID = "current";
export type Gate = "none" | "owner_money" | "owner_send" | "owner_account";
export type TaskStatus =
  | "queued"
  | "running"
  | "done"
  | "blocked"
  | "awaiting_owner"
  | "approved"
  | "rejected"
  | "failed";
export interface CompanyAgent {
  id: string;
  titleAr: string;
  titleEn: string;
  reportsTo: string | null;
  mission: string;
  inputs: string[];
  outputs: string[];
  gate: Gate;
  canSpend: boolean;
  kpi: string;
}
export interface PreparedAction {
  action: string;
  summaryAr: string;
  payload: Record<string, unknown>;
  needs: string[];
}
export interface CompanyTask {
  id: string;
  at: string;
  runId: string;
  roleId: string;
  kind: string;
  titleAr: string;
  status: TaskStatus;
  gate: Gate;
  productId?: string;
  steps: Array<{ step: string; status: "ok" | "skipped" | "failed"; detail: string }>;
  evidence: string[];
  prepared?: PreparedAction;
  blockedReason?: string;
  approvedAt?: string;
  approvedBy?: string;
  rejectedAt?: string;
}
export interface Audience {
  segment: string;
  governorates: string[];
  ageBand: string;
  priceBandEGP: string;
  triggers: string[];
  channels: string[];
  proof: string;
}
export interface Listing {
  title: string;
  description: string;
  bullets: string[];
  images: string[];
  imageKind: "designed_cover" | "supplier_photo" | "supplier_catalogue" | "brief_only";
  priceEGPMinor: number;
  creativeSource: "amun" | "gemini" | "template";
  adCopy: string[];
  coverVerified?: boolean;
}
export function collectImageUrls(value: unknown, out: string[] = []): string[] {
  if (typeof value === "string") {
    if (/^https?:\/\//i.test(value) && /\.(png|jpe?g|webp|gif|avif)(\?|$)/i.test(value)) out.push(value);
    else if (/^data:image\//i.test(value)) out.push(value);
    return out;
  }
  if (Array.isArray(value)) {
    value.forEach((item) => collectImageUrls(item, out));
    return out;
  }
  if (value && typeof value === "object") {
    Object.values(value as Record<string, unknown>).forEach((item) => collectImageUrls(item, out));
  }
  return out;
}
export interface CompanyProduct {
  id: string;
  at: string;
  name: string;
  category: string;
  source: "toot-radar" | "midad-orders" | "seed" | "msweq-catalogue";
  evidence: string;
  demandScore: number;
  supplierName: string;
  supplierStatus: "assumption" | "verified";
  supplierUnitEGPMinor: number;
  inboundShippingEGPMinor: number;
  packagingEGPMinor: number;
  courierFeeEGPMinor: number;
  courierReturnFeeEGPMinor: number;
  codFeeBp: number;
  returnRateBp: number;
  adCostPerDeliveredEGPMinor: number;
  sellPriceEGPMinor: number;
  landedCostEGPMinor: number;
  netPerDeliveredEGPMinor: number;
  marginBp: number;
  breakevenCpaEGPMinor: number;
  verdict: "go" | "test" | "reject";
  numbersAreAssumptions: boolean;
  audience?: Audience;
  listing?: Listing;
  supplierImages?: string[];
  slugOverride?: string;
  merchClass?: MerchClass;
  note?: string;
}
const AGENT_SEED: CompanyAgent[] = [
  {
    id: "ceo",
    titleAr: "المدير التنفيذي",
    titleEn: "CEO",
    reportsTo: null,
    mission: "يقرأ حالة الشركة ويختار أولوية واحدة لهذه الدورة، ويفتح سلسلة المهام من الاكتشاف لحد متابعة العميل.",
    inputs: ["company_state", "company_products", "company_tasks"],
    outputs: ["company_runs", "company_tasks"],
    gate: "none",
    canSpend: false,
    kpi: "دورة كاملة كل يوم بمنتج واحد ومن غير أي تدخل غير موافقة المالك",
  },
  {
    id: "scout",
    titleAr: "رئيس الاكتشاف",
    titleEn: "Head of Product Discovery",
    reportsTo: "ceo",
    mission: "يلاقي المنتج: يقرأ إشارات توت رادار، وطلبات مداد الحقيقية، والفجوات في الكتالوج، ويطلع مرشحين بمنتج فيزيائي واحد واضح.",
    inputs: ["toot_radar.early_signals", "midad.orders", "midad.products"],
    outputs: ["company_products"],
    gate: "none",
    canSpend: false,
    kpi: "منتج مرشح واحد كل دورة مع دليل طلب مكتوب",
  },
  {
    id: "demand",
    titleAr: "رئيس الطلب",
    titleEn: "Head of Demand",
    reportsTo: "ceo",
    mission: "يحدد مين عايز المنتج: الشريحة، المحافظات، شريحة السعر، الدافع للشراء، والقنوات اللي بتتكلم فيها.",
    inputs: ["company_products"],
    outputs: ["company_products.audience"],
    gate: "none",
    canSpend: false,
    kpi: "شريحة واحدة محددة بدافع شراء مكتوب",
  },
  {
    id: "finance",
    titleAr: "المالية",
    titleEn: "Finance & Pricing",
    reportsTo: "ceo",
    mission: "يحسب التكلفة الواصلة بالجنيه المصري: سعر المورد، الشحن الداخلي، التغليف، عمولة التحصيل، نسبة المرتجع، تكلفة الإعلان لكل طلب مسلَّم، ويطلع الهامش وسعر البيع وحد التعادل.",
    inputs: ["company_products"],
    outputs: ["company_products.landedCostEGPMinor", "company_products.verdict"],
    gate: "none",
    canSpend: false,
    kpi: "هامش صافي لا يقل عن 25% أو رفض المنتج",
  },
  {
    id: "sourcing",
    titleAr: "المشتريات",
    titleEn: "Sourcing",
    reportsTo: "ceo",
    mission: "يجهز أمر شراء من المورد: الكمية، سعر الوحدة، الشروط، ووقت التسليم، ويوقفه عند موافقة المالك قبل أي دفع.",
    inputs: ["company_products"],
    outputs: ["company_tasks.prepared"],
    gate: "owner_money",
    canSpend: false,
    kpi: "أمر شراء جاهز بضغطة واحدة",
  },
  {
    id: "creative",
    titleAr: "الإبداع",
    titleEn: "Creative Studio",
    reportsTo: "ceo",
    mission: "يعمل إعلان المنتج: عنوان ووصف وصور من مصنع آمون، ولو آمون مش متاح يكتب النسخة ويجهز بريف الصور.",
    inputs: ["company_products", "amun.factory"],
    outputs: ["company_products.listing"],
    gate: "none",
    canSpend: false,
    kpi: "صفحة بيع كاملة بصور و٣ نسخ إعلانية",
  },
  {
    id: "sales",
    titleAr: "البيع",
    titleEn: "Sales & Conversion",
    reportsTo: "ceo",
    mission: "يحول الصفحة لعرض: سعر، عرض تأكيد الطلب، رسالة الواتساب للعميل، ورابط الدفع أو الدفع عند الاستلام. أي رسالة للعميل بتستنى موافقة المالك.",
    inputs: ["company_products.listing", "company_products.audience"],
    outputs: ["company_tasks.prepared"],
    gate: "owner_send",
    canSpend: false,
    kpi: "عرض واحد جاهز للإرسال بضغطة واحدة",
  },
  {
    id: "logistics",
    titleAr: "التجهيز والشحن",
    titleEn: "Fulfillment",
    reportsTo: "ceo",
    mission: "يحجز الشحنة مع شركة التوصيل بنظام الدفع عند الاستلام ويجيب رقم تتبع يروح للعميل تلقائيًا.",
    inputs: ["company_products", "courier.api"],
    outputs: ["company_tasks.prepared"],
    gate: "owner_money",
    canSpend: false,
    kpi: "شحنة بوليصة وتتبع في نفس اليوم",
  },
  {
    id: "care",
    titleAr: "خدمة العميل",
    titleEn: "Customer Care",
    reportsTo: "ceo",
    mission: "يتابع التتبع لحد التسليم، ويرد على الرفض والتأجيل، ويجهز رسالة المتابعة قبل موعد التسليم.",
    inputs: ["company_tasks", "courier.webhook"],
    outputs: ["company_tasks.prepared"],
    gate: "owner_send",
    canSpend: false,
    kpi: "صفر شحنة من غير متابعة",
  },
  {
    id: "audit",
    titleAr: "المدقق",
    titleEn: "Quality & Compliance",
    reportsTo: "ceo",
    mission: "يمنع أي هامش ضعيف، أو ادعاء مش مثبت، أو إرسال للعميل أو دفع من غير موافقة المالك.",
    inputs: ["company_products", "company_tasks"],
    outputs: ["company_tasks", "company_runs"],
    gate: "none",
    canSpend: false,
    kpi: "صفر إجراء مالي أو رسالة عميل من غير موافقة",
  },
];
const DEFAULTS = {
  inboundShippingEGPMinor: 2500,
  packagingEGPMinor: 1000,
  courierFeeEGPMinor: 10200,
  courierReturnFeeEGPMinor: 9200,
  codFeeBp: 150,
  returnRateBp: 2800,
  adCostPerDeliveredEGPMinor: 9000,
};
const SEED_CANDIDATES: Array<{
  name: string;
  category: string;
  evidence: string;
  demandScore: number;
  supplierUnitEGPMinor: number;
  sellPriceEGPMinor: number;
}> = [
  {
    name: "حقيبة يد نسائية عملية للخروج اليومي",
    category: "حقائب",
    evidence: "أكبر فئة متكررة في متاجر الملابس النسائية المصرية؛ نفس العميلة بتشتري أكتر من حقيبة في السنة.",
    demandScore: 72,
    supplierUnitEGPMinor: 32000,
    sellPriceEGPMinor: 89900,
  },
  {
    name: "طقم عبايات صيفي خفيف",
    category: "عبايات",
    evidence: "دurar و Ward بيبيعوا عبايات، والطلب الموسمي في الصيف أعلى؛ القطعة الخفيفة أرخص في الشحن وأقل في المرتجعات.",
    demandScore: 68,
    supplierUnitEGPMinor: 45000,
    sellPriceEGPMinor: 119900,
  },
  {
    name: "روتين عناية بالبشرة الدهنية ٣ قطع",
    category: "عناية",
    evidence: "نفس محور أول منتج رقمي في مداد؛ الطلب موجود لكن المنتج الفيزيائي بياخد هامش أعلى.",
    demandScore: 65,
    supplierUnitEGPMinor: 28000,
    sellPriceEGPMinor: 79900,
  },
  {
    name: "منظم مكياج للسفر",
    category: "تنظيم",
    evidence: "فئة هدايا موسمية بتتباع على تيك توك مصر بسعر منخفض ومرتجع قليل.",
    demandScore: 60,
    supplierUnitEGPMinor: 18000,
    sellPriceEGPMinor: 59900,
  },
  {
    name: "إيشارب حرير صناعي بتغليف هدية",
    category: "إكسسوار",
    evidence: "منتج خفيف جدًا، شحن رخيص، وبيتباع كهدية في المناسبات؛ مناسب للتجربة الأولى.",
    demandScore: 56,
    supplierUnitEGPMinor: 12000,
    sellPriceEGPMinor: 44900,
  },
];
function nowIso(): string {
  return new Date().toISOString();
}
function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : {};
}
function shorten(text: string, max: number): string {
  const clean = String(text ?? "").replace(/\s+/g, " ").trim();
  return clean.length <= max ? clean : `${clean.slice(0, max - 1)}…`;
}
export function formatEGP(minor: number): string {
  const value = Math.max(0, Math.round(Number(minor) || 0));
  const whole = Math.floor(value / 100);
  const frac = String(value % 100).padStart(2, "0");
  return `${whole}.${frac} EGP`;
}
function companyKeyOk(req: Request): boolean {
  const matches = (expected: string, provided: string): boolean => {
    const a = Buffer.from(provided);
    const b = Buffer.from(expected);
    return a.length > 0 && a.length === b.length && crypto.timingSafeEqual(a, b);
  };
  const engineKey = String(process.env.ENGINE_KEY ?? "").trim();
  if (engineKey && matches(engineKey, String(req.header("x-engine-key") ?? "").trim())) return true;
  const amunKey = String(process.env.AMUN_PUBLISH_KEY ?? "").trim();
  return Boolean(amunKey) && matches(amunKey, String(req.header("x-amun-key") ?? "").trim());
}
function requireOwnerOrKey(req: Request, res: Response, next: NextFunction): void {
  if (companyKeyOk(req)) {
    next();
    return;
  }
  void requireOwner(req, res, next);
}
function sendError(res: Response, err: unknown): void {
  const message = err instanceof Error ? err.message : "Unexpected company error";
  console.error("[company] error:", message);
  res.status(502).json({ error: message });
}
export function priceCandidate(product: CompanyProduct): CompanyProduct {
  const unit =
    product.supplierUnitEGPMinor +
    product.inboundShippingEGPMinor +
    product.packagingEGPMinor +
    product.courierFeeEGPMinor +
    Math.round((product.sellPriceEGPMinor * product.codFeeBp) / 10000) +
    product.adCostPerDeliveredEGPMinor;
  const returnsCost = Math.round(
    (product.returnRateBp / 10000) *
      (product.courierReturnFeeEGPMinor +
        product.inboundShippingEGPMinor +
        product.packagingEGPMinor +
        product.adCostPerDeliveredEGPMinor)
  );
  const net = product.sellPriceEGPMinor - unit - returnsCost;
  const marginBp = product.sellPriceEGPMinor > 0 ? Math.round((net * 10000) / product.sellPriceEGPMinor) : 0;
  const breakeven = Math.max(
    0,
    product.sellPriceEGPMinor -
      product.supplierUnitEGPMinor -
      product.inboundShippingEGPMinor -
      product.packagingEGPMinor -
      product.courierFeeEGPMinor -
      Math.round((product.sellPriceEGPMinor * product.codFeeBp) / 10000) -
      returnsCost
  );
  const verdict: CompanyProduct["verdict"] = marginBp >= 2500 ? "go" : marginBp >= 1200 ? "test" : "reject";
  return {
    ...product,
    landedCostEGPMinor: unit + returnsCost,
    netPerDeliveredEGPMinor: net,
    marginBp,
    breakevenCpaEGPMinor: breakeven,
    verdict,
  };
}
async function readRadarCandidates(): Promise<{ items: CompanyProduct[]; note: string }> {
  const base = String(process.env.TOOT_RADAR_URL ?? "https://app.tootegypt.com").replace(/\/+$/, "");
  const key = String(process.env.TOOT_RADAR_KEY ?? "").trim();
  if (!key) {
    return { items: [], note: "No TOOT_RADAR_KEY on this server, so Tut Radar demand was not read." };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(`${base}/api/research/early-signals`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}`, "x-toot-key": key },
      body: JSON.stringify({ limit: 5, market: "EG" }),
      signal: controller.signal,
    });
    if (!res.ok) {
      return { items: [], note: `Tut Radar refused the call (${res.status}).` };
    }
    const body = asRecord(await res.json());
    const rows = Array.isArray(body.earlySignals)
      ? (body.earlySignals as Array<Record<string, unknown>>)
      : Array.isArray(body.signals)
        ? (body.signals as Array<Record<string, unknown>>)
        : [];
    const items = rows.slice(0, 5).map((row, index) => {
      const topic = String(row.productName ?? row.topic ?? row.title ?? "").slice(0, 160);
      const cost = DEFAULTS.inboundShippingEGPMinor + 25000;
      return priceCandidate({
        id: `cp_radar_${String(row.id ?? index)}`,
        at: nowIso(),
        name: topic || `مرشح توت رادار ${index + 1}`,
        category: String(row.category ?? "غير محدد"),
        source: "toot-radar" as const,
        evidence: shorten(String(row.signalSummary ?? row.evidence ?? "إشارة طلب من توت رادار"), 400),
        demandScore: Number(row.strengthScore ?? row.score ?? 60) || 60,
        supplierName: "غير محدد — محتاج مورد",
        supplierStatus: "assumption" as const,
        supplierUnitEGPMinor: cost,
        inboundShippingEGPMinor: DEFAULTS.inboundShippingEGPMinor,
        packagingEGPMinor: DEFAULTS.packagingEGPMinor,
        courierFeeEGPMinor: DEFAULTS.courierFeeEGPMinor,
        courierReturnFeeEGPMinor: DEFAULTS.courierReturnFeeEGPMinor,
        codFeeBp: DEFAULTS.codFeeBp,
        returnRateBp: DEFAULTS.returnRateBp,
        adCostPerDeliveredEGPMinor: DEFAULTS.adCostPerDeliveredEGPMinor,
        sellPriceEGPMinor: Math.round(cost * 2.6),
        landedCostEGPMinor: 0,
        netPerDeliveredEGPMinor: 0,
        marginBp: 0,
        breakevenCpaEGPMinor: 0,
        verdict: "test" as const,
        numbersAreAssumptions: true,
        note: "سعر المورد افتراضي لحد ما المشتريات تجيب عرض حقيقي.",
      });
    });
    return { items, note: "" };
  } catch (err) {
    return { items: [], note: `Tut Radar unreachable: ${(err as Error).message}` };
  } finally {
    clearTimeout(timer);
  }
}
export type MerchClass = "nightwear" | "women_other" | "men" | "kids";
// A lingerie-only storefront narrows the audience and what ad platforms approve, so nightwear is
// capped at half the published products and the rest of the shelf is filled from other lines.
const NIGHTWEAR_RE = /قميص نوم|بيجامة|بيبي دول|لانجيري|دانتيل|توب حمالات|روب|كيمونو|كاش|بودي|بدلة رقص|برا|جيبة طويلة بفتحة|هوت شورت|تطعيم تول|بيبي|بادي/;
export function classifyMerch(name: string, category: string): MerchClass {
  const title = String(name || "");
  const cat = String(category || "");
  if (/أطفال|ولادي|بناتي|اطفال/.test(cat) || /أطفال|ولادي|بناتي/.test(title)) return "kids";
  if (/رجالي/.test(cat) || /رجالي/.test(title)) return "men";
  if (NIGHTWEAR_RE.test(title)) return "nightwear";
  return "women_other";
}
const MERCH_PRIORITY: Record<MerchClass, number> = { men: 0, kids: 1, women_other: 2, nightwear: 3 };
const MERCH_CLASSES: MerchClass[] = ["nightwear", "women_other", "men", "kids"];
export function isMerchClass(value: unknown): value is MerchClass {
  return typeof value === "string" && (MERCH_CLASSES as string[]).includes(value);
}
const CATALOGUE = "company_catalogue";
const CATALOGUE_ID = "msweq";
export interface CatalogueProduct {
  id: string;
  name: string;
  /** Supplier category as exported (نسائي / رجالي / أطفال). */
  category?: string;
  /** Shelf tag we publish from. When present it wins over any inference from the name. */
  family?: MerchClass;
  base_price_egp: number;
  supplier_suggested_price_egp?: number;
  suggested_price_40pct_egp?: number;
  net_margin_pct?: number;
  stock_units?: number;
  images?: string[];
  product_url?: string;
  popularity_rank?: number;
  popularity_evidence?: string;
}
function cataloguePhoto(entry: CatalogueProduct): string {
  const images = (entry.images ?? []).map((url) => String(url ?? "").trim());
  return images.find((url) => /^https?:\/\//i.test(url)) ?? "";
}

// The supplier usually publishes several real photos of the same model. The store shows all of
// them, so they are carried through instead of being cut to the single cover.
function cataloguePhotos(entry: CatalogueProduct): string[] {
  const images = (entry.images ?? []).map((url) => String(url ?? "").trim());
  const http = images.filter((url) => /^https?:\/\//i.test(url));
  return Array.from(new Set(http)).slice(0, 6);
}
function catalogueCandidate(entry: CatalogueProduct): CompanyProduct | null {
  const unit = Math.round(Number(entry.base_price_egp) * 100);
  const sell = Math.round(
    Number(entry.suggested_price_40pct_egp ?? entry.supplier_suggested_price_egp ?? 0) * 100
  );
  const photo = cataloguePhoto(entry);
  const photos = cataloguePhotos(entry);
  if (!entry.id || !entry.name || !Number.isFinite(unit) || unit <= 0) return null;
  if (!Number.isFinite(sell) || sell <= 0 || !photo) return null;
  const rank = Number(entry.popularity_rank ?? 500) || 500;
  const idPart = String(entry.id).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return priceCandidate({
    id: `cp_msweq_${String(entry.id).replace(/[^a-zA-Z0-9]/g, "")}`,
    at: nowIso(),
    name: shorten(entry.name, 120),
    category: String(entry.category ?? "منتجات"),
    source: "msweq-catalogue" as const,
    evidence: `كتالوج مسوّق #${entry.id} · ترتيب الأكثر طلبًا ${rank} · مخزون ${Number(entry.stock_units ?? 0)}`,
    demandScore: Math.max(45, 100 - Math.min(50, rank)),
    supplierName: "مسوّق (msweq.com)",
    supplierStatus: "verified" as const,
    supplierUnitEGPMinor: unit,
    // مسوّق is a dropshipping supplier: its base price already covers the supplier side of delivery,
    // so our own courier, COD and packaging fees are not stacked on top of it again.
    inboundShippingEGPMinor: 0,
    packagingEGPMinor: 0,
    courierFeeEGPMinor: 0,
    courierReturnFeeEGPMinor: 0,
    codFeeBp: 0,
    returnRateBp: 2000,
    adCostPerDeliveredEGPMinor: DEFAULTS.adCostPerDeliveredEGPMinor,
    sellPriceEGPMinor: sell,
    landedCostEGPMinor: 0,
    netPerDeliveredEGPMinor: 0,
    marginBp: 0,
    breakevenCpaEGPMinor: 0,
    verdict: "test" as const,
    numbersAreAssumptions: false,
    supplierImages: photos.length > 0 ? photos : [photo],
    // Publish from the tag. Keyword inference on the name is only a last-resort fallback for rows
    // that have never been tagged, and it is known to miss items with vague titles.
    merchClass: isMerchClass(entry.family) ? entry.family : classifyMerch(entry.name, String(entry.category ?? "")),
    slugOverride: `msweq-${idPart}`.slice(0, 80),
    note: entry.product_url ? `صفحة المورد: ${entry.product_url}` : "من كتالوج مسوّق",
  });
}
export async function readCatalogue(): Promise<{
  products: CatalogueProduct[];
  importedAt: string;
  source: string;
}> {
  // getDoc already returns null for a missing document, so anything thrown here is a real read
  // failure. Swallowing it made an unreadable catalogue look like an empty one.
  const doc = await getDoc<Record<string, unknown>>(CATALOGUE, CATALOGUE_ID);
  const products = Array.isArray(doc?.products) ? (doc?.products as CatalogueProduct[]) : [];
  return {
    products,
    importedAt: String(doc?.importedAt ?? ""),
    source: String(doc?.source ?? ""),
  };
}
async function readCatalogueCandidates(): Promise<{ items: CompanyProduct[]; note: string }> {
  const doc = await readCatalogue();
  const inStock = doc.products.filter((entry) => Number(entry.stock_units ?? 0) > 0);
  const items = inStock
    .map((entry) => catalogueCandidate(entry))
    .filter((item): item is CompanyProduct => Boolean(item))
    .sort((a, b) => (b.demandScore ?? 0) - (a.demandScore ?? 0));
  return {
    items,
    note:
      doc.products.length === 0
        ? "مفيش كتالوج مسوّق مستورد"
        : `${items.length} منتج متاح من كتالوج مسوّق (مستورد ${doc.importedAt || "—"})`,
  };
}
export async function importCatalogue(
  products: CatalogueProduct[],
  source: string
): Promise<{ ok: boolean; count: number; usable: number; importedAt: string }> {
  const clean = products
    .map((entry) => ({ ...entry, id: String(entry.id ?? "").trim() }))
    .filter((entry) => entry.id && entry.name)
    .slice(0, 800);
  const usable = clean.filter((entry) => catalogueCandidate(entry)).length;
  const importedAt = nowIso();
  await setDoc(CATALOGUE, CATALOGUE_ID, {
    id: CATALOGUE_ID,
    source: shorten(source, 200),
    count: clean.length,
    usable,
    products: clean,
    importedAt,
  } as unknown as Record<string, unknown>);
  return { ok: true, count: clean.length, usable, importedAt };
}
export interface CataloguePublishResult {
  catalogueId: string;
  ok: boolean;
  slug: string;
  note: string;
  title: string;
  priceEGPMinor: number;
  marginPct: number;
  cover: string;
}
export async function publishFromCatalogue(input: {
  ids?: string[];
  limit?: number;
}): Promise<CataloguePublishResult[]> {
  const doc = await readCatalogue();
  const wanted = (input.ids ?? []).map((id) => String(id));
  const pool = wanted.length > 0 ? doc.products.filter((entry) => wanted.includes(String(entry.id))) : doc.products;
  const picked = pool
    .map((entry) => catalogueCandidate(entry))
    .filter((item): item is CompanyProduct => Boolean(item))
    .sort((a, b) => (b.demandScore ?? 0) - (a.demandScore ?? 0))
    .slice(0, Math.max(1, Math.min(10, input.limit ?? 3)));
  const out: CataloguePublishResult[] = [];
  for (const candidate of picked) {
    const priced = priceCandidate(candidate);
    const photo = (priced.supplierImages ?? [])[0] ?? "";
    const listing: Listing = {
      title: shorten(priced.name, 120),
      description: shorten(
        `${priced.name} — منتج ${priced.category} بسعر ${formatEGP(priced.sellPriceEGPMinor)}. الدفع كاش للمندوب عند الاستلام، والشحن حسب المحافظة بيتضاف على سعر المنتج.`,
        900
      ),
      bullets: [
        `منتج ${priced.category} من كتالوج المورد`,
        `السعر ${formatEGP(priced.sellPriceEGPMinor)}`,
        "الدفع كاش للمندوب عند الاستلام",
      ].map((line) => shorten(line, 160)),
      images: (priced.supplierImages ?? []).filter(Boolean).slice(0, 6).length > 0
        ? (priced.supplierImages ?? []).filter(Boolean).slice(0, 6)
        : [photo],
      imageKind: "supplier_photo",      coverVerified: true,
      priceEGPMinor: priced.sellPriceEGPMinor,
      creativeSource: "template",
      adCopy: [shorten(`${priced.name} — ${formatEGP(priced.sellPriceEGPMinor)}`, 200)],
    };
    const ready: CompanyProduct = {
      ...priced,
      listing,
      verdict: priced.marginBp >= 2500 ? "go" : "test",
    };
    await setDoc(PRODUCTS, ready.id, ready as unknown as Record<string, unknown>);
    const written = await writeCatalogueEntry(ready);
    out.push({
      catalogueId: String(ready.id).replace(/^cp_msweq_/, ""),
      ok: written.ok,
      slug: written.slug,
      note: written.note,
      title: listing.title,
      priceEGPMinor: listing.priceEGPMinor,
      marginPct: Number(((priced.marginBp ?? 0) / 100).toFixed(1)),
      cover: photo,
    });
  }
  return out;
}
function isTestOrder(order: Record<string, unknown>): boolean {
  // Test orders, owner orders and self-test flows are not demand. They must never steer product choice.
  if (order.isTest === true || order.testFlow === true || order.ownerOrder === true) return true;
  const name = String(order.customerName ?? "").toLowerCase();
  const contact = String(order.customerContact ?? order.customerPhone ?? "").toLowerCase();
  const email = String(order.customerEmail ?? "").toLowerCase();
  const code = String(order.code ?? "");
  if (/^(test|demo|تجربة|اختبار|تست)/.test(name)) return true;
  if (/^(test|demo)/.test(email)) return true;
  if (/^0{6,}/.test(contact.replace(/\D/g, ""))) return true;
  if (contact === "01000000000" || contact === "01000000001" || contact === "01000000002") return true;
  const owners = String(process.env.OWNER_EMAILS ?? "")
    .split(",")
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
  if (email && owners.includes(email)) return true;
  if (/^MDD-TEST/i.test(code)) return true;
  return false;
}
async function readOwnOrderSignals(): Promise<{ lines: string[]; topSlug: string }> {
  // A failed read must not look like "no orders": that is how a real order gets missed.
  const orders = await listCollection<Record<string, unknown>>("orders", 100);
  const counts = new Map<string, number>();
  for (const order of orders) {
    const slug = String(order.editionSlug ?? "");
    const status = String(order.status ?? "");
    if (!slug || status === "rejected" || status === "refunded") continue;
    if (isTestOrder(order)) continue;
    counts.set(slug, (counts.get(slug) ?? 0) + 1);
  }
  const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3);
  return {
    lines: sorted.map(([slug, count]) => `${count} طلب على ${slug}`),
    topSlug: sorted[0]?.[0] ?? "",
  };
}
function seedCandidates(): CompanyProduct[] {
  return SEED_CANDIDATES.map((seed, index) =>
    priceCandidate({
      id: `cp_seed_${index + 1}`,
      at: nowIso(),
      name: seed.name,
      category: seed.category,
      source: "seed" as const,
      evidence: seed.evidence,
      demandScore: seed.demandScore,
      supplierName: "غير محدد — محتاج مورد",
      supplierStatus: "assumption" as const,
      supplierUnitEGPMinor: seed.supplierUnitEGPMinor,
      inboundShippingEGPMinor: DEFAULTS.inboundShippingEGPMinor,
      packagingEGPMinor: DEFAULTS.packagingEGPMinor,
      courierFeeEGPMinor: DEFAULTS.courierFeeEGPMinor,
      courierReturnFeeEGPMinor: DEFAULTS.courierReturnFeeEGPMinor,
      codFeeBp: DEFAULTS.codFeeBp,
      returnRateBp: DEFAULTS.returnRateBp,
      adCostPerDeliveredEGPMinor: DEFAULTS.adCostPerDeliveredEGPMinor,
      sellPriceEGPMinor: seed.sellPriceEGPMinor,
      landedCostEGPMinor: 0,
      netPerDeliveredEGPMinor: 0,
      marginBp: 0,
      breakevenCpaEGPMinor: 0,
      verdict: "test" as const,
      numbersAreAssumptions: true,
      note: "أرقام تخطيط للسوق المصري (شحن، تغليف، تحصيل، مرتجع، إعلان) — مش عرض سعر من مورد.",
    })
  );
}
async function askGemini(prompt: string, maxTokens = 700): Promise<string> {
  const key = String(process.env.GEMINI_API_KEY ?? "").trim();
  if (!key) return "";
  const model = String(process.env.GEMINI_MODEL ?? "gemini-helium").trim();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25000);
  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(key)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ role: "user", parts: [{ text: prompt }] }],
          generationConfig: { temperature: 0.7, maxOutputTokens: maxTokens },
        }),
        signal: controller.signal,
      }
    );
    if (!res.ok) return "";
    const body = asRecord(await res.json());
    const candidates = Array.isArray(body.candidates) ? (body.candidates as Array<Record<string, unknown>>) : [];
    const content = asRecord(candidates[0]?.content);
    const parts = Array.isArray(content.parts) ? (content.parts as Array<Record<string, unknown>>) : [];
    return parts.map((part) => String(part.text ?? "")).join("").trim();
  } catch {
    return "";
  } finally {
    clearTimeout(timer);
  }
}
async function amunCreativeOnce(product: CompanyProduct): Promise<{ images: string[]; cover: string; note: string; verified?: boolean }> {
  if (String(process.env.COMPANY_AMUN_CREATIVE ?? "on").toLowerCase() === "off") {
    return { images: [], cover: "", note: "COMPANY_AMUN_CREATIVE is off." };
  }
  const supplierImages = (product.supplierImages ?? []).map(String).filter(Boolean);
  if (supplierImages.length >= 1) {
    // A real photo of the product from the supplier catalogue is the best cover there is:
    // one is enough, and it never needs generated art next to it.
    return {
      images: supplierImages.slice(0, 4),
      cover: supplierImages[0],
      note: `صورة المورد الحقيقية (${supplierImages.length})`,
      verified: true,
    };
  }
  const base =
    String(process.env.AMUN_FACTORY_URL ?? "").trim().replace(/\/+$/, "") || "https://amun-1.onrender.com";
  const key = String(process.env.AMUN_FACTORY_KEY || process.env.AMUN_PUBLISH_KEY || "").trim();
  if (!key) return { images: supplierImages, cover: supplierImages[0] ?? "", note: "No AMUN key on this server." };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 300000);
  try {
    const res = await fetch(`${base}/api/factory/engine/cover`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-amun-key": key },
      body: JSON.stringify({
        topic: product.name,
        prompt: `غلاف منتج لمتجر مصري بالدفع عند الاستلام: ${product.name}`,
        count: 4,
        budgetMs: 280000,
      }),
      signal: controller.signal,
    });
    if (res.status === 401 || res.status === 403) {
      return {
        images: supplierImages,
        cover: supplierImages[0] ?? "",
        note: "مسار الغلاف في آمون محتاج مصادقة المالك — مستني مسار بالآلة (x-amun-key). الصور متوقفة مؤقتًا، الدورة كمّلت.",
      };
    }
    if (!res.ok) {
      return { images: supplierImages, cover: supplierImages[0] ?? "", note: `AMUN cover route answered ${res.status}.` };
    }
    const body = asRecord(await res.json().catch(() => ({})));
    const found = Array.from(new Set(collectImageUrls(body)));
    const lastError = String(body.lastError ?? "");
    // The cover is the field AMUN names as the product cover, never the first URL in the response:
    // ok:true with several images can mean the cover was dropped and the array starts with a preview page.
    const amunCover = String(body.coverImageUrl ?? "").trim();
    const previews = Array.isArray(body.previewImages)
      ? (body.previewImages as unknown[]).map(String).filter((url) => /^https?:\/\//i.test(url))
      : found.filter((url) => url !== amunCover);
    const images = [...supplierImages, amunCover, ...previews].filter(Boolean).slice(0, 4);
    // AMUN's cover route reports its own subject verdict on every response: passed, rejected or unavailable.
    // A generated cover publishes only on "passed" with a real cover URL; rejected falls back to the supplier
    // photo, unavailable means nothing was verified, and both mean no verified cover.
    const subjectCheck = String(body.subjectCheck ?? "").toLowerCase();
    const subjectLabel = String(body.subjectLabel ?? "");
    const verified = supplierImages.length > 0 ? true : subjectCheck === "passed" && amunCover !== "";
    return {
      images,
      cover: supplierImages[0] ?? (verified ? amunCover : ""),
      verified,
      note:
        images.length > 0
          ? `صور آمون: ${images.length} (${String(body.elapsedMs ?? "?")}ms) · ${
              supplierImages.length > 0
                ? "صورة المورد"
                : subjectCheck === "passed"
                  ? `فحص الموضوع عدّى${subjectLabel ? ` (${subjectLabel})` : ""}`
                  : `فحص الموضوع: ${subjectCheck || "غير موجود"} — مش هينشر${lastError ? ` · ${lastError}` : ""}`
            }`
          : `AMUN cover route answered without an image URL${lastError ? `: ${lastError}` : "."}`,
    };
  } catch (err) {
    return { images: supplierImages, cover: supplierImages[0] ?? "", note: `AMUN unreachable: ${(err as Error).message}` };
  } finally {
    clearTimeout(timer);
  }
}
async function amunCreative(product: CompanyProduct): Promise<{ images: string[]; cover: string; note: string; verified?: boolean }> {
  let last: { images: string[]; cover: string; note: string; verified?: boolean } = { images: [], cover: "", note: "AMUN was not called." };
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    last = await amunCreativeOnce(product);
    if (last.verified === true && last.images.length >= 1) return last;
    if (last.images.length >= 4) return last;
    if (attempt === 1) await new Promise((resolve) => setTimeout(resolve, 5000));
  }
  return last;
}
async function openTask(input: {
  runId: string;
  roleId: string;
  kind: string;
  titleAr: string;
  gate: Gate;
  productId?: string;
}): Promise<CompanyTask> {
  const task: CompanyTask = {
    id: `task_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
    at: nowIso(),
    runId: input.runId,
    roleId: input.roleId,
    kind: input.kind,
    titleAr: input.titleAr,
    status: "running",
    gate: input.gate,
    productId: input.productId,
    steps: [],
    evidence: [],
  };
  await setDoc(TASKS, task.id, task as unknown as Record<string, unknown>);
  return task;
}
async function finishTask(
  task: CompanyTask,
  patch: Partial<CompanyTask>
): Promise<CompanyTask> {
  const next = { ...task, ...patch };
  await setDoc(TASKS, task.id, next as unknown as Record<string, unknown>);
  return next;
}
export interface CompanyRun {
  id: string;
  at: string;
  trigger: "manual" | "tick";
  status: "ok" | "blocked";
  steps: Array<{ role: string; step: string; status: "ok" | "skipped" | "failed"; detail: string }>;
  productId?: string;
  productName?: string;
  verdict?: string;
  marginBp?: number;
  awaitingOwner: number;
  blockedOn: string[];
  summaryAr: string;
}
async function ensureAgents(): Promise<CompanyAgent[]> {
  // A failed read must not look like "no agents yet": that re-seeds the whole org.
  const existing = await listCollection<CompanyAgent>(AGENTS, 50);
  if (existing.length >= AGENT_SEED.length) return existing;
  for (const agent of AGENT_SEED) {
    await setDoc(AGENTS, agent.id, agent as unknown as Record<string, unknown>);
  }
  return AGENT_SEED;
}
export async function runCompanyPass(trigger: "manual" | "tick"): Promise<CompanyRun> {
  const run: CompanyRun = {
    id: `run_${Date.now().toString(36)}`,
    at: nowIso(),
    trigger,
    status: "ok",
    steps: [],
    awaitingOwner: 0,
    blockedOn: [],
    summaryAr: "",
  };
  const step = (
    role: string,
    name: string,
    status: "ok" | "skipped" | "failed",
    detail: string
  ): void => {
    run.steps.push({ role, step: name, status, detail });
  };
  await ensureAgents();
  const ceoTask = await openTask({
    runId: run.id,
    roleId: "ceo",
    kind: "open_pass",
    titleAr: "فتح دورة اليوم واختيار الأولوية",
    gate: "none",
  });
  step("ceo", "open", "ok", `دورة ${run.id}`);
  const scoutTask = await openTask({
    runId: run.id,
    roleId: "scout",
    kind: "discover",
    titleAr: "اكتشاف منتج اليوم",
    gate: "none",
  });
  const radar = await readRadarCandidates();
  const own = await readOwnOrderSignals();
  const seeds = seedCandidates();
  // If the catalogue cannot be read the pass fails (safePass logs it and writes nothing);
  // it must never continue on an empty pool.
  const cataloguePool = await readCatalogueCandidates();
  const pool = [...cataloguePool.items, ...radar.items, ...seeds];
  step(
    "scout",
    "msweq-catalogue",
    cataloguePool.items.length > 0 ? "ok" : "skipped",
    cataloguePool.note
  );
  if (radar.items.length > 0) {
    step("scout", "toot-radar", "ok", `${radar.items.length} إشارة من توت رادار`);
  } else {
    step("scout", "toot-radar", "skipped", radar.note || "مفيش إشارات من توت رادار");
  }
  step(
    "scout",
    "midad-orders",
    own.lines.length > 0 ? "ok" : "skipped",
    own.lines.length > 0 ? own.lines.join(" · ") : "مفيش طلبات حقيقية في مداد لحد الآن"
  );
  const previous = await listCollection<CompanyProduct>(PRODUCTS, 100);
  const triedNames = new Set(previous.map((p) => p.name));
  const fresh = pool.filter((candidate) => !triedNames.has(candidate.name));
  // No invented products. This store publishes only what the supplier catalogue actually has;
  // when nothing there is left to try, the pass stops instead of generating an idea.
  const candidates = fresh.length > 0 ? fresh : pool;
  const priced = candidates.map((candidate) => priceCandidate(candidate));
  const goReady = priced.filter((candidate) => candidate.verdict === "go");
  const catalogueGo = goReady.filter((candidate) => candidate.source === "msweq-catalogue");
  const cataloguePriced = priced.filter((candidate) => candidate.source === "msweq-catalogue");
  // A real catalogue product with a real supplier photo beats a guessed product with generated art.
  // Catalogue only: a candidate with no supplier behind it can never be published, so it never
  // enters the choice pool. Radar and seed candidates stay signals, not products.
  const choicePool = catalogueGo.length > 0 ? catalogueGo : cataloguePriced;
  // The shelf mix is computed from this: a failed read used to look like "nothing is published",
  // which zeroed the whole shelf report.
  const publishedEditions = await listCollection<Record<string, unknown>>("editions", 100);
  const liveEditions = publishedEditions.filter((edition) => String(edition.status ?? "") === "published");
  const merchCounts: Record<MerchClass, number> = { nightwear: 0, women_other: 0, men: 0, kids: 0 };
  for (const edition of liveEditions) {
    const tagged = edition.family;
    const shelfClass = isMerchClass(tagged)
      ? tagged
      : classifyMerch(String(edition.title ?? ""), String(edition.category ?? ""));
    merchCounts[shelfClass] += 1;
  }
  const nightShare = liveEditions.length > 0 ? merchCounts.nightwear / liveEditions.length : 0;
  const capBlocksNightwear = nightShare >= 0.5;
  const underCap = choicePool.filter(
    (candidate) => !(capBlocksNightwear && candidate.merchClass === "nightwear")
  );
  // The non-nightwear shelf pool, counted from what is still unpublished and in stock.
  const otherPoolRemaining = fresh.filter(
    (candidate) => candidate.source === "msweq-catalogue" && candidate.merchClass !== "nightwear"
  ).length;
  const shelfReport = {
    nightwear: merchCounts.nightwear,
    women_other: merchCounts.women_other,
    men: merchCounts.men,
    kids: merchCounts.kids,
    published: liveEditions.length,
    otherPoolRemaining,
    capBlocksNightwear,
  };
  if (underCap.length === 0) {
    // Never fall back to nightwear to keep the shelf filling, and never invent a product. Stop, and say what is left.
    const reason =
      cataloguePriced.length === 0
        ? "مفيش منتج من كتالوج مسوّق جاهز للنشر: الدورة وقفت بدل ما تنشر منتج مش في الكتالوج."
        : `مخزون الرف غير الليلي خلص: فاضي ${otherPoolRemaining} منتج غير ليلي لسه ما اتنشرش، والقبعة بتمنع الليلي.`;
    if (cataloguePriced.length === 0) run.blockedOn.push("no_catalogue_candidate");
    await finishTask(scoutTask, { status: "blocked", blockedReason: reason });
    await finishTask(ceoTask, { status: "blocked", blockedReason: reason });
    run.status = "blocked";
    run.summaryAr = reason;
    run.blockedOn.push("shelf_pool_exhausted");
    await setDoc(RUNS, run.id, run as unknown as Record<string, unknown>);
    await setDoc(STATE, STATE_ID, {
      lastRunAt: run.at,
      lastRunId: run.id,
      lastSummary: reason,
      blockedOn: run.blockedOn,
      shelf: shelfReport,
    });
    return run;
  }
  const shelf = underCap;
  step(
    "scout",
    "shelf-mix",
    "ok",
    `المنشور ${liveEditions.length} · لانجيري/ملابس نوم ${merchCounts.nightwear} (${Math.round(nightShare * 100)}%) · رجالي ${merchCounts.men} · أطفال ${merchCounts.kids}`
  );
  const chosen = shelf.sort(
    (a, b) =>
      (MERCH_PRIORITY[a.merchClass ?? "women_other"] ?? 2) - (MERCH_PRIORITY[b.merchClass ?? "women_other"] ?? 2) ||
      (b.demandScore ?? 0) - (a.demandScore ?? 0) ||
      b.marginBp - a.marginBp
  )[0];
  if (!chosen) {
    await finishTask(scoutTask, { status: "failed", blockedReason: "No candidate product." });
    await finishTask(ceoTask, { status: "failed", blockedReason: "No candidate product." });
    run.status = "blocked";
    run.summaryAr = "الدورة وقفت: مفيش مرشح منتج.";
    run.blockedOn.push("no_product_candidate");
    await setDoc(RUNS, run.id, run as unknown as Record<string, unknown>);
    return run;
  }
  run.productId = chosen.id;
  run.productName = chosen.name;
  step("scout", "pick", "ok", `${chosen.name} (${chosen.source}, قوة ${chosen.demandScore})`);
  await finishTask(scoutTask, {
    status: "done",
    productId: chosen.id,
    evidence: [chosen.evidence, ...own.lines],
    steps: [{ step: "pick", status: "ok", detail: chosen.name }],
  });
  const financeTask = await openTask({
    runId: run.id,
    roleId: "finance",
    kind: "price",
    titleAr: "حساب التكلفة الواصلة والهامش",
    gate: "none",
    productId: chosen.id,
  });
  let product = priceCandidate(chosen);
  step(
    "finance",
    "landed-cost",
    "ok",
    `تكلفة ${formatEGP(product.landedCostEGPMinor)} · صافي ${formatEGP(product.netPerDeliveredEGPMinor)} · هامش ${(product.marginBp / 100).toFixed(1)}% · تعادل إعلاني ${formatEGP(product.breakevenCpaEGPMinor)}`
  );
  await finishTask(financeTask, {
    status: "done",
    productId: product.id,
    evidence: [
      `sellPrice=${formatEGP(product.sellPriceEGPMinor)}`,
      `landed=${formatEGP(product.landedCostEGPMinor)}`,
      `net=${formatEGP(product.netPerDeliveredEGPMinor)}`,
      `breakevenCpa=${formatEGP(product.breakevenCpaEGPMinor)}`,
    ],
  });
  const demandTask = await openTask({
    runId: run.id,
    roleId: "demand",
    kind: "size_demand",
    titleAr: "تحديد مين عايز المنتج",
    gate: "none",
    productId: product.id,
  });
  const audiencePrompt = [
    "You are the demand lead of an Egyptian clothing store that sells cash on delivery: the courier collects the product price plus shipping by governorate, and the customer confirms size by phone before shipping. Never mention transfers, wallets, download links, returns, exchanges or delivery times.",
    `Product: ${product.name} (${product.category}), selling at ${formatEGP(product.sellPriceEGPMinor)}.`,
    "Name the single buyer segment, 3 governorates to start, the price band, the buying trigger, and 2 channels.",
    "Answer in Arabic, 5 short lines, no invented statistics.",
  ].join("\n");
  const audienceText = await askGemini(audiencePrompt, 400);
  const audience: Audience = audienceText
    ? {
        segment: shorten(audienceText.split("\n")[0] ?? "", 180),
        governorates: ["القاهرة", "الجيزة", "الإسكندرية"],
        ageBand: "20-38",
        priceBandEGP: formatEGP(product.sellPriceEGPMinor),
        triggers: audienceText.split("\n").slice(1, 4).map((line) => shorten(line, 160)),
        channels: ["فيسبوك", "تيك توك"],
        proof: `Gemini brief: ${shorten(audienceText, 300)}`,
      }
    : {
        segment: "نساء 20-38 في المدن الكبرى بيدوروا على حاجة عملية بسعر تحت 1000 جنيه",
        governorates: ["القاهرة", "الجيزة", "الإسكندرية"],
        ageBand: "20-38",
        priceBandEGP: formatEGP(product.sellPriceEGPMinor),
        triggers: ["عرض واضح بسعر ثابت", "دفع عند الاستلام", "تسليم سريع"],
        channels: ["فيسبوك", "تيك توك"],
        proof: "قالب ثابت مبني على فئات المتاجر النسائية الحالية؛ مفيش GEMINI_API_KEY على السيرفر.",
      };
  product = { ...product, audience };
  step("demand", "audience", "ok", audience.segment);
  await finishTask(demandTask, { status: "done", productId: product.id, evidence: [audience.proof] });
  const creativeTask = await openTask({
    runId: run.id,
    roleId: "creative",
    kind: "create_assets",
    titleAr: "صور ونسخ إعلانية للمنتج",
    gate: "none",
    productId: product.id,
  });
  const amun = await amunCreative(product);
  const copyPrompt = [
    "You are the creative lead of an Egyptian clothing store that sells cash on delivery: the courier collects the product price plus shipping by governorate. Arabic, Egyptian tone, no invented claims, no fake discounts. Never mention transfers, wallets, download links, returns, exchanges, delivery times or warranties.",
    `Product: ${product.name}. Price: ${formatEGP(product.sellPriceEGPMinor)}. Buyer: ${audience.segment}.`,
    "Return 5 lines: title, one-paragraph description, then 3 short ad hooks. No emojis at the start of lines.",
  ].join("\n");
  const copyText = await askGemini(copyPrompt, 600);
  const lines = copyText ? copyText.split("\n").map((line) => line.replace(/^[-*\d.\s]+/, "").trim()).filter(Boolean) : [];
  const listing: Listing = {
    title: shorten(lines[0] ?? product.name, 120),
    description: shorten(
      lines[1] ?? `${product.name} — منتج ${product.category} بسعر ${formatEGP(product.sellPriceEGPMinor)} — الدفع كاش للمندوب عند الاستلام، والشحن حسب المحافظة بيتضاف على سعر المنتج.`,
      900
    ),
    bullets: (lines.slice(2, 5).length > 0 ? lines.slice(2, 5) : audience.triggers).map((line) => shorten(line, 160)),
    images: amun.images,
    imageKind: amun.images.length > 0 ? (amun.verified ? "supplier_catalogue" : "designed_cover") : "brief_only",
    coverVerified: amun.verified === true,
    priceEGPMinor: product.sellPriceEGPMinor,
    creativeSource: amun.images.length > 0 ? "amun" : copyText ? "gemini" : "template",
    adCopy: (lines.slice(2, 5).length > 0 ? lines.slice(2, 5) : audience.triggers).map((line) => shorten(line, 200)),
  };
  product = { ...product, listing };
  step(
    "creative",
    "assets",
    listing.images.length > 0 ? "ok" : "skipped",
    listing.images.length > 0
      ? `${listing.images.length} صورة من آمون + نسخ ${listing.creativeSource}`
      : `نسخة ${listing.creativeSource} بدون صور: ${amun.note || "مفيش صور"}`
  );
  await finishTask(creativeTask, {
    status: listing.images.length > 0 ? "done" : "blocked",
    blockedReason: listing.images.length > 0 ? undefined : amun.note || "مفيش صور لسه",
    productId: product.id,
    evidence: [amun.note || `images=${listing.images.length}`, `copy=${listing.creativeSource}`],
  });
  const catalogueTask = await openTask({
    runId: run.id,
    roleId: "creative",
    kind: "catalogue_entry",
    titleAr: "كتابة المنتج في كتالوج مداد",
    gate: "none",
    productId: product.id,
  });
  const catalogue = await writeCatalogueEntry(product);
  await finishTask(catalogueTask, {
    status: catalogue.ok ? "done" : "blocked",
    productId: product.id,
    evidence: [catalogue.note, catalogue.slug ? `slug=${catalogue.slug}` : ""].filter(Boolean),
    blockedReason: catalogue.ok ? undefined : catalogue.note,
    steps: [{ step: "catalogue", status: catalogue.ok ? "ok" : "skipped", detail: catalogue.note }],
  });
  step("creative", "catalogue", catalogue.ok ? "ok" : "skipped", catalogue.note);
  const socialTask = await openTask({ runId: run.id, roleId: "sales", kind: "social_post", titleAr: "محتوى السوشيال للمنتج", gate: "none", productId: product.id });
  const socialId = `q_${Date.now().toString(36)}`;
  const postUrl = String(process.env.SOCIAL_POST_URL ?? "").trim();
  const postKey = String(process.env.SOCIAL_POST_KEY ?? "").trim();
  let posted = false;
  let postNote = "محتوى جاهز — هيتنشر أول ما حساب سوشيال أو إعلاني يتوصل";
  if (postUrl && postKey && listing.images.length > 0) {
    try {
      const res = await fetch(postUrl, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${postKey}` }, body: JSON.stringify({ text: listing.adCopy[0] ?? listing.title, image: listing.images[0], product: listing.title }) });
      posted = res.ok;
      postNote = posted ? "اتنشر على السوشيال" : `السوشيال رفض البوست (${res.status})`;
    } catch (err) {
      postNote = `السوشيال مش متاح: ${(err as Error).message}`;
    }
  }
  await setDoc("social_queue", socialId, { id: socialId, at: nowIso(), productId: product.id, productTitle: listing.title, platform: "instagram", mediaUrl: listing.images[0] ?? "", text: listing.adCopy[0] ?? listing.title, variants: listing.adCopy, hashtags: [], status: posted ? "published" : "auto_approved_awaiting_account", decisionId: run.id, publishedAt: posted ? nowIso() : undefined });
  await finishTask(socialTask, { status: posted ? "done" : "blocked", blockedReason: posted ? undefined : postNote, productId: product.id, evidence: [postNote, `queue=${socialId}`], steps: [{ step: "social", status: posted ? "ok" : "skipped", detail: postNote }] });
  step("sales", "social", posted ? "ok" : "skipped", postNote);
  const salesTask = await openTask({
    runId: run.id,
    roleId: "sales",
    kind: "prepare_offer",
    titleAr: "تجهيز العرض ورسالة العميل",
    gate: "owner_send",
    productId: product.id,
  });
  const buyerMessage = `أهلاً 👋 ${listing.title}\nالسعر ${formatEGP(product.sellPriceEGPMinor)} والدفع عند الاستلام.\nتحب أحجزلك قطعة؟`;
  const sales = await finishTask(salesTask, {
    status: "awaiting_owner",
    productId: product.id,
    prepared: {
      action: "send_buyer_message",
      summaryAr: `رسالة عرض للعميل على الواتساب بسعر ${formatEGP(product.sellPriceEGPMinor)}`,
      payload: {
        channel: "whatsapp",
        body: buyerMessage,
        listingTitle: listing.title,
        priceEGPMinor: product.sellPriceEGPMinor,
        images: listing.images,
      },
      needs: ["رقم العميل أو قائمة الشريحة المستهدفة", "قناة الإرسال الموصولة"],
    },
    steps: [{ step: "offer", status: "ok", detail: formatEGP(product.sellPriceEGPMinor) }],
  });
  run.awaitingOwner += 1;
  step("sales", "offer", "ok", "عرض جاهز — مستني موافقة المالك قبل أي إرسال");
  const sourcingTask = await openTask({
    runId: run.id,
    roleId: "sourcing",
    kind: "purchase_order",
    titleAr: "أمر شراء من المورد",
    gate: "owner_money",
    productId: product.id,
  });
  const poQty = 10;
  const po = supplierOrderRequest(product, poQty);
  const poTotal = po.totalEGPMinor;
  const sourcing = await finishTask(sourcingTask, {
    status: "awaiting_owner",
    productId: product.id,
    blockedReason: product.supplierStatus === "assumption" ? "محتاج مورد حقيقي (مفيش حساب مورد مفعّل)" : undefined,
    prepared: {
      action: "place_supplier_order",
      summaryAr: `أمر شراء ${poQty} قطعة من ${product.supplierName} بإجمالي ${formatEGP(poTotal)}`,
      payload: {
        supplier: product.supplierName,
        quantity: poQty,
        unitEGPMinor: product.supplierUnitEGPMinor,
        totalEGPMinor: poTotal,
        product: product.name,
        terms: "تحصيل كاش عند الاستلام — يتأكد مع المورد قبل أول أمر",
        request: po.request,
        dryRun: true,
      },
      needs: ["حساب مورد أو اتفاق توريد", "وسيلة دفع معتمدة من المالك"],
    },
    steps: [{ step: "po", status: "ok", detail: `${poQty} × ${formatEGP(product.supplierUnitEGPMinor)}` }],
  });
  run.awaitingOwner += 1;
  if (product.supplierStatus === "assumption") run.blockedOn.push("supplier_account");
  step("sourcing", "po", "ok", `أمر شراء ${formatEGP(poTotal)} مستني موافقة المالك`);
  const logisticsTask = await openTask({
    runId: run.id,
    roleId: "logistics",
    kind: "book_courier",
    titleAr: "حجز شحنة دفع عند الاستلام",
    gate: "owner_money",
    productId: product.id,
  });
  const bostaKey = String(process.env.BOSTA_API_KEY ?? "").trim();
  const logistics = await finishTask(logisticsTask, {
    status: "awaiting_owner",
    productId: product.id,
    blockedReason: bostaKey ? undefined : "محتاج حساب بوسطة (BOSTA_API_KEY)",
    prepared: {
      action: "create_cod_shipment",
      summaryAr: `شحنة ${product.name} بتحصيل ${formatEGP(product.sellPriceEGPMinor)} عن طريق بوسطة`,
      payload: {
        provider: "bosta",
        endpoint: "POST https://app.bosta.co/api/v2/deliveries?apiVersion=1",
        dryRun: !bostaKey,
        request: bostaShipmentRequest(product, {}).request,
        missingCustomerFields: bostaShipmentRequest(product, {}).missing,
        trackingEndpoint: "GET https://app.bosta.co/api/v2/deliveries/{tracking}/tracking",
        webhookPath: "/api/company/courier/webhook",
      },
      needs: ["حساب بوسطة + مفتاح API", "موقع استلام (business location)"],
    },
    steps: [{ step: "courier", status: "ok", detail: bostaKey ? "مفتاح بوسطة موجود" : "مفيش مفتاح بوسطة" }],
  });
  run.awaitingOwner += 1;
  if (!bostaKey) run.blockedOn.push("courier_account");
  step(
    "logistics",
    "courier",
    "ok",
    bostaKey ? "بوليصة جاهزة للإرسال" : "بوليصة جاهزة بس محتاجة حساب بوسطة"
  );
  const careTask = await openTask({
    runId: run.id,
    roleId: "care",
    kind: "tracking_followup",
    titleAr: "متابعة التتبع مع العميل",
    gate: "owner_send",
    productId: product.id,
  });
  const care = await finishTask(careTask, {
    status: "awaiting_owner",
    productId: product.id,
    prepared: {
      action: "send_tracking_update",
      summaryAr: "رسالة تتبع للعميل تتبعت أول ما الشحنة تتحرك",
      payload: {
        channel: "whatsapp",
        body: renderTrackingMessage(product, "41", "<tracking>"),
        byState: {
          "30": renderTrackingMessage(product, "30", "<tracking>"),
          "41": renderTrackingMessage(product, "41", "<tracking>"),
          "45": renderTrackingMessage(product, "45", "<tracking>"),
          "46": renderTrackingMessage(product, "46", "<tracking>"),
          "47": renderTrackingMessage(product, "47", "<tracking>"),
        },
        trigger: "courier webhook state in transit / delivered / exception",
        endpoint: "/api/company/courier/webhook",
      },
      needs: ["حساب شركة توصيل مفعّل", "موافقة المالك على الرسائل التلقائية"],
    },
    steps: [{ step: "template", status: "ok", detail: "قالب متابعة جاهز" }],
  });
  run.awaitingOwner += 1;
  const auditTask = await openTask({
    runId: run.id,
    roleId: "audit",
    kind: "review",
    titleAr: "مراجعة الدورة",
    gate: "none",
    productId: product.id,
  });
  const auditFindings: string[] = [];
  if (product.marginBp < 1200) auditFindings.push(`هامش ${(product.marginBp / 100).toFixed(1)}% أقل من الحد`);
  if (product.numbersAreAssumptions) auditFindings.push("تكلفة المورد أرقام تخطيط مش عرض سعر");
  if (product.supplierStatus === "assumption") auditFindings.push("مفيش مورد مؤكد");
  if (product.listing?.images.length === 0) auditFindings.push("مفيش صور منتج حقيقية");
  const gated = [sales, sourcing, logistics, care].filter((task) => task.status === "awaiting_owner").length;
  if (gated !== 4) auditFindings.push(`عدد البوابات ${gated}/4`);
  await finishTask(auditTask, {
    status: "done",
    productId: product.id,
    evidence: auditFindings.length > 0 ? auditFindings : ["الدورة سليمة"],
    steps: [{ step: "review", status: auditFindings.length > 0 ? "skipped" : "ok", detail: auditFindings.join(" · ") || "ok" }],
  });
  step("audit", "review", auditFindings.length > 0 ? "skipped" : "ok", auditFindings.join(" · ") || "مفيش ملاحظات");
  product = { ...product, verdict: product.verdict };
  await setDoc(PRODUCTS, product.id, product as unknown as Record<string, unknown>);
  run.verdict = product.verdict;
  run.marginBp = product.marginBp;
  const summary = [
    `المنتج: ${product.name}`,
    `الهامش الصافي ${(product.marginBp / 100).toFixed(1)}% (${formatEGP(product.netPerDeliveredEGPMinor)} للطلب المسلَّم)`,
    `قرار المالية: ${product.verdict}`,
    `${run.awaitingOwner} إجراء مستني موافقة المالك`,
    run.blockedOn.length > 0 ? `محتاج حساب: ${run.blockedOn.join(", ")}` : "مفيش حساب ناقص",
  ].join(" · ");
  run.summaryAr = summary;
  await finishTask(ceoTask, {
    status: "done",
    productId: product.id,
    evidence: [summary],
    steps: [{ step: "summary", status: "ok", detail: summary }],
  });
  step("ceo", "summary", "ok", summary);
  await setDoc(RUNS, run.id, run as unknown as Record<string, unknown>);
  await setDoc(STATE, STATE_ID, {
    lastRunAt: run.at,
    lastRunId: run.id,
    lastProductId: product.id,
    lastSummary: summary,
    awaitingOwner: run.awaitingOwner,
    blockedOn: run.blockedOn,
    shelf: shelfReport,
  });
  return run;
}
// Three hours, not one. Every pass lists tasks, products and editions, and on the free
// Firestore tier an hourly pass is what exhausted the daily quota on 25 Dec.
function companyIntervalMinutes(): number {
  const raw = Number(process.env.COMPANY_INTERVAL_MINUTES ?? 180);
  if (!Number.isFinite(raw)) return 180;
  return Math.min(Math.max(Math.round(raw), 10), 1440);
}
function hasFirestoreConfig(): boolean {
  return (
    Boolean((process.env.FIRESTORE_DATABASE_ID ?? "").trim()) &&
    getCredentialsStatus() !== "missing"
  );
}
function companyAutoRun(): boolean {
  return String(process.env.COMPANY_AUTO ?? "on").toLowerCase() !== "off";
}
let passInFlight = false;
async function safePass(trigger: "manual" | "tick"): Promise<CompanyRun | null> {
  if (trigger === "tick" && !hasFirestoreConfig()) return null;
  if (passInFlight) return null;
  passInFlight = true;
  try {
    return await runCompanyPass(trigger);
  } catch (err) {
    console.error("[company] pass failed:", err instanceof Error ? err.message : err);
    return null;
  } finally {
    passInFlight = false;
  }
}
export async function isCompanyDue(): Promise<boolean> {
  if (!hasFirestoreConfig()) return false;
  // A failed state read must not read as "never run": that would start a pass blind.
  let state: Record<string, unknown> | null = null;
  try {
    state = await getDoc<Record<string, unknown>>(STATE, STATE_ID);
  } catch (err) {
    console.error(
      "[company] state read failed, skipping this tick:",
      err instanceof Error ? err.message : err
    );
    return false;
  }
  const last = String(state?.lastRunAt ?? "");
  if (!last) return true;
  const lastMs = Date.parse(last);
  if (!Number.isFinite(lastMs)) return true;
  return Date.now() - lastMs >= companyIntervalMinutes() * 60 * 1000;
}
function startCompanyScheduler(): void {
  if (!companyAutoRun()) return;
  if (!hasFirestoreConfig()) {
    console.log(
      "[company] scheduler paused: FIRESTORE_DATABASE_ID or Firestore credentials not configured"
    );
    return;
  }
  setTimeout(() => {
    void (async () => {
      if (await isCompanyDue()) await safePass("tick");
    })();
  }, 45000).unref?.();
  setInterval(() => {
    void (async () => {
      if (await isCompanyDue()) await safePass("tick");
    })();
  }, Math.max(10, companyIntervalMinutes()) * 60 * 1000).unref?.();
}
const BOSTA_STATES: Record<string, string> = {
  "10": "اتسجلت عند بوسطة",
  "20": "اتعيّن لها مندوب",
  "21": "اتلمّت من المخزن",
  "24": "وصلت مخزن بوسطة",
  "30": "في الطريق",
  "41": "مع المندوب في الطريق للعميل",
  "45": "اتسلّمت",
  "46": "رجعت للتاجر",
  "47": "تعذّر التسليم",
};
export function slugifyTitle(input: string): string {
  // Storefront slugs must be ASCII: editions/{slug} is validated by /^[a-z0-9-]{3,80}$/.
  const base = String(input || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return base.slice(0, 48) || "product";
}
export interface DryRunResult {
  mode: "dry_run" | "live";
  ok: boolean;
  request: Record<string, unknown>;
  missing: string[];
  response?: Record<string, unknown>;
  note: string;
}
export function bostaShipmentRequest(
  product: CompanyProduct,
  receiver: { firstName?: string; phone?: string; city?: string; zone?: string; firstLine?: string }
): { request: Record<string, unknown>; missing: string[] } {
  const cod = Math.round(product.sellPriceEGPMinor / 100);
  const missing: string[] = [];
  if (!receiver.firstName) missing.push("receiver.firstName");
  if (!receiver.phone) missing.push("receiver.phone");
  if (!receiver.city) missing.push("dropOffAddress.city");
  if (!receiver.zone) missing.push("dropOffAddress.zone");
  if (!receiver.firstLine) missing.push("dropOffAddress.firstLine");
  const appUrl = String(process.env.APP_URL ?? process.env.SITE_URL ?? "").replace(/\/+$/, "");
  const request: Record<string, unknown> = {
    type: 10,
    cod,
    businessReference: product.id,
    receiver: {
      firstName: receiver.firstName || "<customer first name>",
      phone: receiver.phone || "<01xxxxxxxxx>",
    },
    dropOffAddress: {
      city: receiver.city || "<city code>",
      zone: receiver.zone || "<zone>",
      firstLine: receiver.firstLine || "<street>",
    },
    specs: { packageDetails: { itemsCount: 1, description: shorten(product.name, 80), weight: 1 } },
    notes: "اتصل قبل التسليم",
    webhookUrl: appUrl ? `${appUrl}/api/company/courier/webhook` : "",
  };
  return { request, missing };
}
export async function createBostaShipment(request: Record<string, unknown>): Promise<DryRunResult> {
  const key = String(process.env.BOSTA_API_KEY ?? "").trim();
  if (!key) {
    return {
      mode: "dry_run",
      ok: true,
      request,
      missing: [],
      note: "Dry run: the exact Bosta v2 body is built and validated. POST /api/v2/deliveries?apiVersion=1 runs the moment BOSTA_API_KEY exists.",
    };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30000);
  try {
    const res = await fetch("https://app.bosta.co/api/v2/deliveries?apiVersion=1", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: key, "X-Requested-By": "midad-company" },
      body: JSON.stringify(request),
      signal: controller.signal,
    });
    const body = asRecord(await res.json().catch(() => ({})));
    return { mode: "live", ok: res.ok, request, missing: [], response: body, note: res.ok ? "Bosta accepted the shipment." : `Bosta refused it (${res.status}).` };
  } catch (err) {
    return { mode: "live", ok: false, request, missing: [], note: `Bosta unreachable: ${(err as Error).message}` };
  } finally {
    clearTimeout(timer);
  }
}
export function supplierOrderRequest(
  product: CompanyProduct,
  quantity: number
): { request: Record<string, unknown>; missing: string[]; totalEGPMinor: number } {
  const qty = Math.max(1, Math.round(quantity));
  const total = product.supplierUnitEGPMinor * qty;
  const missing: string[] = [];
  if (product.supplierStatus !== "verified") missing.push("supplier");
  return {
    totalEGPMinor: total,
    missing,
    request: {
      supplier: product.supplierName,
      reference: `MIDAD-${product.id}`,
      lines: [
        {
          sku: product.id,
          name: product.name,
          quantity: qty,
          unitEGPMinor: product.supplierUnitEGPMinor,
          lineEGPMinor: total,
        },
      ],
      totalEGPMinor: total,
      paymentTerms: "cod_after_collection",
      shipTo: "customer_address_on_file",
      notes: "dropship per order — supplier ships to the customer and is paid after collection",
    },
  };
}
export async function placeSupplierOrder(request: Record<string, unknown>): Promise<DryRunResult> {
  const url = String(process.env.SUPPLIER_API_URL ?? "").trim();
  const key = String(process.env.SUPPLIER_API_KEY ?? "").trim();
  if (!url || !key) {
    return {
      mode: "dry_run",
      ok: true,
      request,
      missing: [],
      note: "Dry run: the purchase order is built and validated. It posts to SUPPLIER_API_URL with SUPPLIER_API_KEY the moment a supplier account exists.",
    };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30000);
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      body: JSON.stringify(request),
      signal: controller.signal,
    });
    const body = asRecord(await res.json().catch(() => ({})));
    return { mode: "live", ok: res.ok, request, missing: [], response: body, note: res.ok ? "Supplier accepted the order." : `Supplier refused it (${res.status}).` };
  } catch (err) {
    return { mode: "live", ok: false, request, missing: [], note: `Supplier unreachable: ${(err as Error).message}` };
  } finally {
    clearTimeout(timer);
  }
}
export function renderTrackingMessage(product: CompanyProduct, state: string, trackingNumber: string): string {
  const label = BOSTA_STATES[state] || "اتحدّثت حالتها";
  const code = trackingNumber ? ` رقم التتبع ${trackingNumber}.` : "";
  return `طلبك ${product.name} ${label}.${code}`;
}
export async function writeCatalogueEntry(
  product: CompanyProduct
): Promise<{ ok: boolean; id: string; slug: string; note: string }> {
  const listing = product.listing;
  if (!listing) return { ok: false, id: "", slug: "", note: "مفيش صفحة بيع بعد" };
  const cover = listing.images[0] ?? "";
  const previews = listing.images.slice(1, 4);
  const gallery = listing.images.filter(Boolean).slice(0, 6);
  const coverVerified = listing.coverVerified === true;
  // A verified supplier photo needs no previews: one real photo of the product is the cover.
  if (!cover || (!coverVerified && previews.length < 3)) {
    return {
      ok: false,
      id: "",
      slug: "",
      note: `الصور ناقصة: غلاف ${cover ? "موجود" : "ناقص"}، معاينات ${previews.length}/3`,
    };
  }
  const now = nowIso();
  const id = `cp_${product.id}`.slice(0, 60);
  const slug = product.slugOverride
    ? slugifyTitle(product.slugOverride).slice(0, 80)
    : `${slugifyTitle(product.name)}-${String(product.id).replace(/[^a-z0-9]/gi, "").slice(-4).toLowerCase()}`;
  // A failed read here would look like "new product" and overwrite an existing one.
  const existing = await getDoc<Record<string, unknown>>("products", id);
  const doc = {
    id,
    type: "digital",
    title: listing.title,
    titleEn: listing.title,
    subtitle: `الدفع عند الاستلام — التوصيل من ٣ إلى ٥ أيام عمل، حسب المحافظة · ${formatEGP(listing.priceEGPMinor)}`,
    description: listing.description,
    descriptionEn: listing.description,
    language: "ar",
    targetMarket: "EG",
    items: listing.bullets.map((bullet, index) => ({
      title: `ميزة ${index + 1}`,
      body: bullet,
      keyTakeaway: bullet,
    })),
    features: listing.bullets,
    assets: [],
    designConfig: {
      theme: "navy-gold",
      coverTitle: listing.title,
      coverSubtitle: formatEGP(listing.priceEGPMinor),
      coverImageUrl: cover,
      previewImages: previews,
      accentRule: true,
    },
    status: product.verdict === "go" ? "published" : "ready",
    physical: true,
    paymentFlow: "cod",
    priceEGPMinor: listing.priceEGPMinor,
    priceUSDMinor: 0,
    slug,
    deliveryKind: "file",
    fulfillment: "cod_dropship",
    companyProductId: product.id,
    createdAt: String(existing?.createdAt ?? now),
    updatedAt: now,
  };
  await setDoc("products", id, doc);
  if (product.verdict === "go" && !coverVerified) {
    await setDoc("products", id, { ...doc, status: "ready" });
    return {
      ok: true,
      id,
      slug: "",
      note: "الغلاف مش متأكد إنه بيعرض المنتج نفسه — الكارت اتكتب والمنتج مستني صورة مورد حقيقية قبل النشر.",
    };
  }
  if (product.verdict === "go") {
    await setDoc("editions", slug, {
      slug,
      productId: id,
      type: "digital",
      title: listing.title,
      titleEn: listing.title,
      subtitle: `الدفع عند الاستلام — التوصيل من ٣ إلى ٥ أيام عمل، حسب المحافظة · ${formatEGP(listing.priceEGPMinor)}`,
      description: listing.description,
      priceEGPMinor: listing.priceEGPMinor,
      priceUSDMinor: 0,
      pages: listing.bullets.length,
      format: "توصيل لكل مصر",
      coverImageUrl: cover,
      previewImages: previews,
      gallery,
      features: listing.bullets,
      deliveryKind: "file",
      downloadPath: "",
      fulfillment: "cod_dropship",
      status: "published",
      physical: true,
      family: product.merchClass ?? classifyMerch(listing.title, product.category),
      paymentFlow: "cod",
      createdAt: now,
      updatedAt: now,
    });
  }
  return {
    ok: true,
    id,
    slug,
    note: product.verdict === "go" ? `اتنشر في المتجر تلقائيًا: /p/${slug}` : `اتعمل كارت في الكتالوج (قرار مالي: ${product.verdict})`,
  };
}
export interface SelfTestStep {
  name: string;
  status: "pass" | "fail" | "skip";
  detail: string;
}
export async function runSelfTest(probe = false): Promise<{ ok: boolean; passed: number; failed: number; skipped: number; steps: SelfTestStep[] }> {
  const steps: SelfTestStep[] = [];
  const add = (name: string, status: SelfTestStep["status"], detail: string): void => {
    steps.push({ name, status, detail });
  };
  const agents = await ensureAgents().catch(() => [] as CompanyAgent[]);
  add("roles", agents.length >= 10 ? "pass" : "fail", `${agents.length} دور`);
  const radar = await readRadarCandidates().catch(() => ({ items: [] as CompanyProduct[], note: "read failed" }));
  const seeds = seedCandidates();
  const pool = [...radar.items, ...seeds];
  add(
    "discovery",
    pool.length > 0 ? "pass" : "fail",
    `${pool.length} مرشح (توت رادار ${radar.items.length} · قائمة ${seeds.length})`
  );
  const fixture = priceCandidate({
    id: "fixture",
    at: nowIso(),
    name: "fixture",
    category: "test",
    source: "seed",
    evidence: "self-test",
    demandScore: 50,
    supplierName: "test",
    supplierStatus: "assumption",
    supplierUnitEGPMinor: 32000,
    inboundShippingEGPMinor: 2500,
    packagingEGPMinor: 1000,
    courierFeeEGPMinor: 10200,
    courierReturnFeeEGPMinor: 9200,
    codFeeBp: 150,
    returnRateBp: 2800,
    adCostPerDeliveredEGPMinor: 9000,
    sellPriceEGPMinor: 89900,
    landedCostEGPMinor: 0,
    netPerDeliveredEGPMinor: 0,
    marginBp: 0,
    breakevenCpaEGPMinor: 0,
    verdict: "test",
    numbersAreAssumptions: true,
  });
  const mathOk =
    fixture.landedCostEGPMinor === 62125 &&
    fixture.netPerDeliveredEGPMinor === 27775 &&
    fixture.marginBp === 3090 &&
    fixture.breakevenCpaEGPMinor === 36775;
  add(
    "pricing_math",
    mathOk ? "pass" : "fail",
    `landed ${fixture.landedCostEGPMinor} · net ${fixture.netPerDeliveredEGPMinor} · margin ${fixture.marginBp}bp · breakeven ${fixture.breakevenCpaEGPMinor}`
  );
  const products = await listCollection<CompanyProduct>(PRODUCTS, 100).catch(() => [] as CompanyProduct[]);
  let newest = products.sort((a, b) => (b.at || "").localeCompare(a.at || ""))[0];
  if (probe && newest) {
    const probeResult = await amunCreative(newest).catch((err: Error) => ({
      images: [] as string[],
      cover: "",
      note: err.message,
    }));
    if (probeResult.images.length > 0) {
      newest = { ...newest, listing: { ...(newest.listing as Listing), images: probeResult.images } };
      await setDoc(PRODUCTS, newest.id, newest as unknown as Record<string, unknown>);
    }
    add("creative_probe", probeResult.images.length > 0 ? "pass" : "fail", probeResult.note || `${probeResult.images.length} صورة`);
  }
  const images = newest?.listing?.images.length ?? 0;
  add(
    "creative_assets",
    images >= 4 ? "pass" : "fail",
    images >= 4 ? `${images} صورة` : `${images} صورة فقط (محتاج غلاف + 3 معاينات)`
  );
  if (newest && images >= 4 && newest.verdict === "go") {
    const publish = await writeCatalogueEntry(newest).catch((err: Error) => ({
      ok: false,
      id: "",
      slug: "",
      note: err.message,
    }));
    add(
      "storefront_publish",
      publish.ok && /^[a-z0-9-]{3,80}$/.test(publish.slug) ? "pass" : "fail",
      publish.ok ? `/p/${publish.slug}` : publish.note
    );
  }
  const testProduct: CompanyProduct = {
    ...fixture,
    verdict: "reject",
    id: "selftest",
    name: "selftest catalogue entry",
    listing: {
      title: "selftest",
      description: "selftest",
      bullets: ["a", "b", "c"],
      images: ["https://example.com/1.jpg", "https://example.com/2.jpg", "https://example.com/3.jpg", "https://example.com/4.jpg"],
      imageKind: "designed_cover",
      priceEGPMinor: 89900,
      creativeSource: "template",
      adCopy: ["a"],
    },
  };
  const catalogue = await writeCatalogueEntry(testProduct).catch((err: Error) => ({
    ok: false,
    id: "",
    slug: "",
    note: err.message,
  }));
  if (catalogue.ok) {
    const readBack = await getDoc<Record<string, unknown>>("products", catalogue.id).catch(() => null);
    add(
      "catalogue_write",
      readBack && (readBack.status === "ready" || readBack.status === "published") ? "pass" : "fail",
      readBack ? `products/${catalogue.id} status=${String(readBack.status)}` : "مقدرتش أقرأ الكارت"
    );
  } else {
    add("catalogue_write", "fail", catalogue.note);
  }
  const strayEditions = await listCollection<Record<string, unknown>>("editions", 100);
  for (const edition of strayEditions.filter((row) => String(row.slug ?? "").startsWith("selftest-"))) {
    await deleteDoc("editions", String(edition.slug)).catch(() => undefined);
  }
  const po = supplierOrderRequest({ ...fixture, supplierName: "self-test supplier" }, 10);
  add(
    "supplier_po",
    po.totalEGPMinor === 320000 ? "pass" : "fail",
    `total ${formatEGP(po.totalEGPMinor)} · missing ${po.missing.join(",") || "none"}`
  );
  const bosta = bostaShipmentRequest({ ...fixture, id: "selftest", sellPriceEGPMinor: 89900 }, {
    firstName: "Test",
    phone: "01000000000",
    city: "EG-01",
    zone: "Dokki",
    firstLine: "1 Test St",
  });
  const bostaBodyOk = bosta.request.type === 10 && bosta.request.cod === 899 && bosta.missing.length === 0;
  add(
    "bosta_body",
    bostaBodyOk ? "pass" : "fail",
    `type ${String(bosta.request.type)} · cod ${String(bosta.request.cod)} · missing ${bosta.missing.join(",") || "none"}`
  );
  const bostaDry = await createBostaShipment(bosta.request);
  add(
    "bosta_call",
    bostaDry.mode === "dry_run" ? "skip" : bostaDry.ok ? "pass" : "fail",
    bostaDry.mode === "dry_run" ? "dry run only (no BOSTA_API_KEY)" : bostaDry.note
  );
  const delivered = renderTrackingMessage({ ...fixture, name: "منتج" }, "45", "48089608");
  const returned = renderTrackingMessage({ ...fixture, name: "منتج" }, "46", "");
  add(
    "tracking_render",
    delivered.includes("اتسلّمت") && returned.includes("رجعت") ? "pass" : "fail",
    delivered
  );
  const sample = asRecord({
    _id: "abc",
    trackingNumber: 48089608,
    state: 45,
    cod: 899,
    businessReference: "cp_seed_1",
  });
  add(
    "webhook_parse",
    String(sample.state) === "45" && Number(sample.cod) === 899 ? "pass" : "fail",
    `state ${String(sample.state)} · cod ${String(sample.cod)}`
  );
  const tasks = await listCollection<CompanyTask>(TASKS, 200).catch(() => [] as CompanyTask[]);
  const gated = tasks.filter((task) => task.status === "awaiting_owner").length;
  add("gates", gated >= 4 ? "pass" : "fail", `${gated} إجراء مستني موافقة المالك`);
  const due = await isCompanyDue().catch(() => true);
  add("scheduler", due ? "skip" : "pass", due ? "دورة مستحقة دلوقتي" : "آخر دورة جوه الفترة");
  const failed = steps.filter((step) => step.status === "fail").length;
  const skipped = steps.filter((step) => step.status === "skip").length;
  const result = { ok: failed === 0, passed: steps.length - failed - skipped, failed, skipped, steps };
  await setDoc(STATE, "selftest", { at: nowIso(), ...result } as unknown as Record<string, unknown>).catch(() => undefined);
  return result;
}
export function mountCompany(app: Express): void {
  app.get("/api/company/health", async (_req: Request, res: Response) => {
    if (!hasFirestoreConfig()) {
      res.status(503).json({
        ok: false,
        company: "MIDAD AI COMPANY",
        autoRun: companyAutoRun(),
        intervalMinutes: companyIntervalMinutes(),
        credentials: getCredentialsStatus(),
        databaseIdConfigured: Boolean((process.env.FIRESTORE_DATABASE_ID ?? "").trim()),
        error: "Firestore not configured (missing FIRESTORE_DATABASE_ID or credentials)",
      });
      return;
    }
    try {
      // Strict reads: an unreadable Firestore must not be reported as "ok, zero of everything".
      // The handler's catch turns a read failure into an error response instead.
      const state = await getDoc(STATE, STATE_ID);
      const agents = await listCollection<CompanyAgent>(AGENTS, 50);
      const tasks = await listCollection<CompanyTask>(TASKS, 200);
      const products = await listCollection<CompanyProduct>(PRODUCTS, 100);
      // Real orders only: test and owner orders never count, here or in demand. Codes and counts only, no customer data.
      const orders = await listCollection<Record<string, unknown>>("orders", 100);
      const realOrders = orders.filter((order) => !isTestOrder(order));
      const openOrders = realOrders.filter((order) =>
        ["pending_review", "awaiting_transfer", "paid"].includes(String(order.status ?? ""))
      );
      res.json({
        ok: true,
        company: "MIDAD AI COMPANY",
        autoRun: companyAutoRun(),
        intervalMinutes: companyIntervalMinutes(),
        credentials: getCredentialsStatus(),
        roles: agents.length || AGENT_SEED.length,
        counts: {
          tasks: tasks.length,
          awaitingOwner: tasks.filter((task) => task.status === "awaiting_owner").length,
          blocked: tasks.filter((task) => task.status === "blocked").length,
          products: products.length,
        },
        integrations: {
          amunFactory: Boolean(String(process.env.AMUN_FACTORY_KEY || process.env.AMUN_PUBLISH_KEY || "").trim()),
          tootRadar: Boolean(String(process.env.TOOT_RADAR_KEY ?? "").trim()),
          gemini: Boolean(String(process.env.GEMINI_API_KEY ?? "").trim()),
          bosta: Boolean(String(process.env.BOSTA_API_KEY ?? "").trim()),
        },
        orders: {
          real: realOrders.length,
          open: openOrders.length,
          pendingReview: realOrders.filter((order) => order.status === "pending_review").length,
          openCodes: openOrders.slice(0, 5).map((order) => String(order.code ?? "")),
        },
        state: state ?? null,
      });
      if (hasFirestoreConfig() && companyAutoRun() && (await isCompanyDue())) {
        void safePass("tick");
      }
    } catch (err) {
      sendError(res, err);
    }
  });
  app.get("/api/company/org", async (_req: Request, res: Response) => {
    try {
      const agents = await ensureAgents();
      res.json({ ok: true, count: agents.length, agents });
    } catch (err) {
      sendError(res, err);
    }
  });
  app.get("/api/company/board", async (_req: Request, res: Response) => {
    try {
      const agents = await ensureAgents();
      // Strict reads: an unreadable Firestore must not render as an empty board.
      const tasks = await listCollection<CompanyTask>(TASKS, 200);
      const products = await listCollection<CompanyProduct>(PRODUCTS, 100);
      const runs = await listCollection<CompanyRun>(RUNS, 20);
      const latest = runs.sort((a, b) => (b.at || "").localeCompare(a.at || ""))[0] ?? null;
      const open = tasks
        .filter((task) => task.status === "awaiting_owner")
        .sort((a, b) => (b.at || "").localeCompare(a.at || ""))
        .slice(0, 20);
      res.json({
        ok: true,
        roles: agents.length,
        latestRun: latest,
        gates: open.map((task) => ({
          id: task.id,
          roleId: task.roleId,
          titleAr: task.titleAr,
          action: task.prepared?.action ?? "",
          summaryAr: task.prepared?.summaryAr ?? "",
          needs: task.prepared?.needs ?? [],
          blockedReason: task.blockedReason ?? "",
        })),
        products: products
          .sort((a, b) => (b.marginBp ?? 0) - (a.marginBp ?? 0))
          .slice(0, 10)
          .map((product) => ({
            id: product.id,
            name: product.name,
            verdict: product.verdict,
            marginPct: Number(((product.marginBp ?? 0) / 100).toFixed(1)),
            sellEGP: formatEGP(product.sellPriceEGPMinor),
            landedEGP: formatEGP(product.landedCostEGPMinor),
            images: product.listing?.images.length ?? 0,
          })),
      });
    } catch (err) {
      sendError(res, err);
    }
  });
  app.get("/api/company/tasks", requireOwnerOrKey, async (req: Request, res: Response) => {
    try {
      const status = String((req.query.status as string) ?? "").trim();
      const tasks = await listCollection<CompanyTask>(TASKS, 200);
      const filtered = status ? tasks.filter((task) => task.status === status) : tasks;
      res.json({ ok: true, count: filtered.length, tasks: filtered });
    } catch (err) {
      sendError(res, err);
    }
  });
  app.post("/api/company/edition/:slug/cover", requireOwnerOrKey, async (req: Request, res: Response) => {
  try {
    const slug = String(req.params.slug || "").trim();
    const coverImageUrl = String(req.body?.coverImageUrl || "").trim();
    const previewImages = Array.isArray(req.body?.previewImages)
      ? (req.body.previewImages as unknown[]).map(String).filter(Boolean).slice(0, 3)
      : [];
    if (!slug || !coverImageUrl || previewImages.length < 3) {
      res.status(400).json({ error: "محتاج slug وغلاف و٣ معاينات." });
      return;
    }
    const edition = await getDoc<Record<string, unknown>>("editions", slug);
    if (!edition) {
      res.status(404).json({ error: "Edition not found" });
      return;
    }
    const images = [coverImageUrl, ...previewImages];
    await setDoc("editions", slug, { coverImageUrl, previewImages, coverVerified: true, updatedAt: nowIso() }, { merge: true });
    const productId = String(edition.productId ?? "");
    if (productId) {
      // Strict: a failed read must not be reported as "nothing to update".
      const product = await getDoc<CompanyProduct>(PRODUCTS, productId);
      if (product) {
        const listing = { ...(product.listing as Listing), images, imageKind: "supplier_catalogue" as const, coverVerified: true };
        await setDoc(PRODUCTS, productId, { ...product, listing } as unknown as Record<string, unknown>);
      }
    }
    res.json({ ok: true, slug, images });
  } catch (err) {
    sendError(res, err);
  }
});
// One-off data repair: no published edition may keep the old transfer flow or the old delivery line.
  app.post("/api/company/editions/migrate", requireOwnerOrKey, async (_req: Request, res: Response) => {
    try {
      // A write route must never run on a silently empty list and report success.
      const editions = await listCollection<Record<string, unknown>>("editions", 100);
      const updated: string[] = [];
      for (const edition of editions) {
        const slug = String(edition.slug ?? edition._id ?? "").trim();
        if (!slug || String(edition.status ?? "") !== "published") continue;
        const price = Number(edition.priceEGPMinor ?? 0);
        const legacySubtitle = String(edition.subtitle ?? "");
        const patch: Record<string, unknown> = {
          paymentFlow: "cod",
          physical: true,
          format: "توصيل لكل مصر",
          downloadPath: "",
          updatedAt: nowIso(),
        };
        if (/تحويل|إنستاباي|٢ لـ ٣/.test(legacySubtitle) && price > 0) {
          patch.subtitle = `الدفع عند الاستلام — التوصيل من ٣ إلى ٥ أيام عمل، حسب المحافظة · ${formatEGP(price)}`;
        }
        await setDoc("editions", slug, patch, { merge: true });
        updated.push(slug);
      }
      res.json({ ok: true, scanned: editions.length, updated: updated.length, slugs: updated });
    } catch (err) {
      sendError(res, err);
    }
  });
  // Store a finished file (the designed PDF) in Firestore, one chunk per call, each well under
  // the 4 MB body limit. The last chunk carries the checksum and writes the meta document.
  app.post("/api/company/edition/:slug/file/chunk", requireOwnerOrKey, async (req: Request, res: Response) => {
    try {
      const slug = String(req.params.slug || "");
      if (!/^[a-z0-9-]{3,80}$/.test(slug)) {
        res.status(400).json({ error: "invalid slug" });
        return;
      }
      const body = (req.body ?? {}) as Record<string, unknown>;
      const index = Number(body.index);
      const totalChunks = Number(body.totalChunks);
      const data = typeof body.data === "string" ? body.data : "";
      const checksum = String(body.checksum || "").trim().toLowerCase();
      const bytes = Number(body.bytes);
      const contentType = String(body.contentType || "application/pdf").slice(0, 80);
      const filename = String(body.filename || `${slug}.pdf`).slice(0, 120);
      if (!Number.isInteger(totalChunks) || totalChunks < 1 || totalChunks > 100) {
        res.status(400).json({ error: "totalChunks must be 1..100" });
        return;
      }
      if (!/^[0-9a-f]{64}$/.test(checksum)) {
        res.status(400).json({ error: "checksum must be sha256 hex" });
        return;
      }
      if (!Number.isInteger(bytes) || bytes < 1) {
        res.status(400).json({ error: "bytes is required" });
        return;
      }
      const edition = await getDoc<Record<string, unknown>>("editions", slug);
      if (!edition) {
        res.status(404).json({ error: "edition not found" });
        return;
      }
      const saved = await putEditionFileChunk({
        slug,
        index,
        totalChunks,
        data,
        checksum,
        bytes,
        contentType,
        filename,
        final: index === totalChunks - 1,
      });
      res.json({ ...saved, ok: true });
    } catch (err) {
      sendError(res, err);
    }
  });

  // Attach the finished file's Cloudinary public id to an edition. The download route then
  // verifies the order and redirects to a signed URL that expires in minutes.
  app.post("/api/company/edition/:slug/file", requireOwnerOrKey, async (req: Request, res: Response) => {
    try {
      const slug = String(req.params.slug || "");
      if (!/^[a-z0-9-]{3,80}$/.test(slug)) {
        res.status(400).json({ error: "invalid slug" });
        return;
      }
      const publicId = String((req.body as Record<string, unknown>)?.cloudinaryPublicId || "").trim();
      if (!publicId || publicId.length > 200) {
        res.status(400).json({ error: "cloudinaryPublicId is required" });
        return;
      }
      const edition = await getDoc<Record<string, unknown>>("editions", slug);
      if (!edition) {
        res.status(404).json({ error: "edition not found" });
        return;
      }
      await setDoc("editions", slug, { cloudinaryPublicId: publicId, updatedAt: nowIso() }, { merge: true });
      res.json({ ok: true, slug, cloudinaryPublicId: publicId });
    } catch (err) {
      sendError(res, err);
    }
  });

  app.post("/api/company/edition/:slug/unpublish", requireOwnerOrKey, async (req: Request, res: Response) => {
    try {
      const slug = String(req.params.slug || "").trim();
      if (!slug) {
        res.status(400).json({ error: "محتاج slug." });
        return;
      }
      const edition = await getDoc<Record<string, unknown>>("editions", slug);
      if (!edition) {
        res.status(404).json({ error: "Edition not found" });
        return;
      }
      await setDoc("editions", slug, { status: "draft", unpublishedAt: nowIso(), updatedAt: nowIso() }, { merge: true });
      const productId = String(edition.productId ?? "");
      if (productId) {
        await setDoc("products", productId, { status: "ready", updatedAt: nowIso() }, { merge: true });
      }
      res.json({ ok: true, slug, status: "draft" });
    } catch (err) {
      sendError(res, err);
    }
  });
  app.post("/api/company/catalogue/tag", requireOwnerOrKey, async (req: Request, res: Response) => {
    try {
      const tags = Array.isArray(req.body?.tags) ? (req.body.tags as Array<Record<string, unknown>>) : [];
      if (tags.length === 0) {
        res.status(400).json({ error: "محتاج قائمة tags." });
        return;
      }
      const doc = await readCatalogue();
      const wanted = new Map<string, MerchClass>();
      for (const tag of tags) {
        const id = String(tag.id ?? "").trim();
        const family = tag.family;
        if (id && isMerchClass(family)) wanted.set(id, family);
      }
      const products = doc.products.map((entry) => {
        const family = wanted.get(String(entry.id));
        return family ? { ...entry, family } : entry;
      });
      const counts: Record<MerchClass, number> = { nightwear: 0, women_other: 0, men: 0, kids: 0 };
      let untagged = 0;
      for (const entry of products) {
        if (isMerchClass(entry.family)) counts[entry.family] += 1;
        else untagged += 1;
      }
      await setDoc(CATALOGUE, CATALOGUE_ID, {
        id: CATALOGUE_ID,
        source: doc.source,
        count: products.length,
        usable: products.length,
        products,
        importedAt: doc.importedAt,
        taggedAt: nowIso(),
        familyCounts: counts,
        untagged,
      } as unknown as Record<string, unknown>);
      res.json({ ok: true, tagged: wanted.size, counts, untagged });
    } catch (err) {
      sendError(res, err);
    }
  });
  app.post("/api/company/catalogue/import", requireOwnerOrKey, async (req: Request, res: Response) => {
    try {
      const products = Array.isArray(req.body?.products) ? (req.body.products as CatalogueProduct[]) : [];
      if (products.length === 0) {
        res.status(400).json({ error: "محتاج قائمة products." });
        return;
      }
      const result = await importCatalogue(products, String(req.body?.source ?? "msweq"));
      res.json(result);
    } catch (err) {
      sendError(res, err);
    }
  });
  app.get("/api/company/catalogue", requireOwnerOrKey, async (_req: Request, res: Response) => {
    try {
      const doc = await readCatalogue();
      const candidates = doc.products
        .filter((entry) => Number(entry.stock_units ?? 0) > 0)
        .map((entry) => catalogueCandidate(entry))
        .filter((item): item is CompanyProduct => Boolean(item))
        .sort((a, b) => (b.demandScore ?? 0) - (a.demandScore ?? 0));
      res.json({
        ok: true,
        count: doc.products.length,
        usable: candidates.length,
        importedAt: doc.importedAt,
        source: doc.source,
        top: candidates.slice(0, 10).map((item) => ({
          id: item.id,
          name: item.name,
          category: item.category,
          costEGP: formatEGP(item.supplierUnitEGPMinor),
          sellEGP: formatEGP(item.sellPriceEGPMinor),
          marginPct: Number(((item.marginBp ?? 0) / 100).toFixed(1)),
          verdict: item.verdict,
          cover: (item.supplierImages ?? [])[0] ?? "",
        })),
      });
    } catch (err) {
      sendError(res, err);
    }
  });
  app.post("/api/company/catalogue/publish", requireOwnerOrKey, async (req: Request, res: Response) => {
    try {
      const ids = Array.isArray(req.body?.ids) ? (req.body.ids as unknown[]).map(String) : [];
      const limit = Number(req.body?.limit ?? 3);
      const published = await publishFromCatalogue({ ids, limit });
      res.json({ ok: true, count: published.length, published });
    } catch (err) {
      sendError(res, err);
    }
  });
  app.post("/api/company/run", requireOwnerOrKey, async (_req: Request, res: Response) => {
    try {
      const run = await safePass("manual");
      res.json({ ok: true, run });
    } catch (err) {
      sendError(res, err);
    }
  });
  app.post("/api/company/tasks/:id/approve", requireOwner, async (req: Request, res: Response) => {
    try {
      const id = String(req.params.id ?? "");
      const task = await getDoc<CompanyTask>(TASKS, id);
      if (!task) {
        res.status(404).json({ error: "Task not found" });
        return;
      }
      if (task.status !== "awaiting_owner") {
        res.status(409).json({ error: `Task is ${task.status}, not awaiting_owner` });
        return;
      }
      const approved = await finishTask(task, {
        status: "approved",
        approvedAt: nowIso(),
        approvedBy: "owner",
      });
      res.json({
        ok: true,
        task: approved,
        executed: false,
        note: "Approved. The prepared action runs as soon as its account is configured; nothing was sent or charged.",
      });
    } catch (err) {
      sendError(res, err);
    }
  });
  app.post("/api/company/tasks/:id/reject", requireOwner, async (req: Request, res: Response) => {
    try {
      const id = String(req.params.id ?? "");
      const task = await getDoc<CompanyTask>(TASKS, id);
      if (!task) {
        res.status(404).json({ error: "Task not found" });
        return;
      }
      await patchDoc(TASKS, id, { status: "rejected", rejectedAt: nowIso() });
      res.json({ ok: true, id, status: "rejected" });
    } catch (err) {
      sendError(res, err);
    }
  });
  app.post("/api/company/courier/webhook", async (req: Request, res: Response) => {
    try {
      const body = asRecord(req.body);
      const tracking = String(body.trackingNumber ?? "");
      const state = String(body.state ?? "");
      const event = {
        id: `courier_${Date.now().toString(36)}`,
        at: nowIso(),
        provider: "bosta",
        trackingNumber: tracking,
        state,
        cod: Number(body.cod ?? 0),
        businessReference: String(body.businessReference ?? ""),
        exceptionReason: String(body.exceptionReason ?? ""),
      };
      await setDoc("company_courier_events", event.id, event);
      res.json({ ok: true, id: event.id });
    } catch (err) {
      sendError(res, err);
    }
  });
  app.get("/api/company/selftest", async (req: Request, res: Response) => {
    try {
      const probe = String((req.query.probe as string) ?? "") === "1";
      const result = await runSelfTest(probe);
      res.status(result.ok ? 200 : 500).json(result);
    } catch (err) {
      sendError(res, err);
    }
  });
  startCompanyScheduler();
}
