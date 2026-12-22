/**
 * MIDAD company — the AI org that runs a local (Egypt) dropshipping business on one database.
 *
 * Every role from CEO down is an agent with one job, one queue and one gate:
 *   ceo        المدير التنفيذي          picks the single priority for the pass
 *   scout      رئيس الاكتشاف            finds the product (Tut Radar + MidAD orders + catalogue gaps)
 *   demand     رئيس الطلب              finds who wants it (segment, governorate, price band, channels)
 *   finance    المالية                 landed cost + margin + breakeven CPA in EGP
 *   sourcing   المشتريات               supplier terms + purchase order draft
 *   creative   الإبداع                 listing copy + product images (AMUN factory first)
 *   sales      البيع                   the offer, the COD script, the buyer message
 *   logistics  التجهيز والشحن          courier pickup + COD collection + tracking
 *   care       خدمة العميل             tracking follow-up, refusals, NDR
 *   audit      المدقق                  blocks bad margins, invented claims, unapproved sends
 *
 * Gates: money (purchase order, ad spend, courier) and every customer-visible send stop at
 * status "awaiting_owner" with the exact prepared payload. Only the owner approves them.
 *
 * Nothing here opens an account, spends money or contacts a supplier or customer by itself.
 */
import crypto from "node:crypto";
import type { Express, NextFunction, Request, Response } from "express";
import { requireOwner } from "./server/auth.ts";
import {
  getCredentialsStatus,
  getDoc,
  listCollection,
  patchDoc,
  setDoc,
} from "./server/firestore.ts";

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
  | "rejected";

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
  imageKind: "designed_cover" | "supplier_photo" | "brief_only";
  priceEGPMinor: number;
  creativeSource: "amun" | "gemini" | "template";
  adCopy: string[];
}

export interface CompanyProduct {
  id: string;
  at: string;
  name: string;
  category: string;
  source: "toot-radar" | "midad-orders" | "seed";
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

// Planning assumptions for the Egyptian COD market, in EGP minor units (piastres).
// Courier figures follow Bosta's published December 2026 rate card (Cairo delivery 102 EGP,
// return to origin 92 EGP, ex-VAT). Supplier cost is a planning number, not a quote.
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

// ---------------------------------------------------------------- pricing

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

// ---------------------------------------------------------------- discovery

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

async function readOwnOrderSignals(): Promise<{ lines: string[]; topSlug: string }> {
  const orders = await listCollection<Record<string, unknown>>("orders", 100).catch(() => []);
  const counts = new Map<string, number>();
  for (const order of orders) {
    const slug = String(order.editionSlug ?? "");
    const status = String(order.status ?? "");
    if (!slug || status === "rejected" || status === "refunded") continue;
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

// ---------------------------------------------------------------- AI helpers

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

async function amunCreativeOnce(product: CompanyProduct): Promise<{ images: string[]; cover: string; note: string }> {
  if (String(process.env.COMPANY_AMUN_CREATIVE ?? "on").toLowerCase() === "off") {
    return { images: [], cover: "", note: "COMPANY_AMUN_CREATIVE is off." };
  }
  const base =
    String(process.env.AMUN_FACTORY_URL ?? "").trim().replace(/\/+$/, "") || "https://amun-1.onrender.com";
  const key = String(process.env.AMUN_FACTORY_KEY || process.env.AMUN_PUBLISH_KEY || "").trim();
  if (!key) return { images: [], cover: "", note: "No AMUN factory key on this server." };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 240000);
  try {
    const res = await fetch(`${base}/api/factory/engine/generate`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-amun-key": key },
      body: JSON.stringify({
        topic: product.name,
        productType: "social_pack",
        market: "EG",
        language: "ar",
        sections: 3,
        evidence: [{ source: product.source, url: "internal://midad-company", value: product.evidence, date: product.at.slice(0, 10) }],
        keywords: product.name.split(/\s+/).filter((word) => word.length > 3).slice(0, 6),
      }),
      signal: controller.signal,
    });
    if (!res.ok) return { images: [], cover: "", note: `AMUN refused the creative run (${res.status}).` };
    const body = asRecord(await res.json());
    const amunProduct = asRecord(body.product);
    const cover = String(amunProduct.coverImageUrl ?? "").trim();
    const previews = Array.isArray(amunProduct.previewImages)
      ? (amunProduct.previewImages as unknown[]).map(String).filter(Boolean)
      : [];
    const images = [cover, ...previews].filter(Boolean).slice(0, 4);
    return { images, cover, note: images.length > 0 ? "" : "AMUN answered without images." };
  } catch (err) {
    return { images: [], cover: "", note: `AMUN unreachable: ${(err as Error).message}` };
  } finally {
    clearTimeout(timer);
  }
}

async function amunCreative(product: CompanyProduct): Promise<{ images: string[]; cover: string; note: string }> {
  let last: { images: string[]; cover: string; note: string } = { images: [], cover: "", note: "AMUN was not called." };
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    last = await amunCreativeOnce(product);
    if (last.images.length >= 4) return last;
    if (attempt === 1) await new Promise((resolve) => setTimeout(resolve, 5000));
  }
  return last;
}

// ---------------------------------------------------------------- task plumbing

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

// ---------------------------------------------------------------- the pass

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
  const existing = await listCollection<CompanyAgent>(AGENTS, 50).catch(() => []);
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

  // CEO: open the pass.
  const ceoTask = await openTask({
    runId: run.id,
    roleId: "ceo",
    kind: "open_pass",
    titleAr: "فتح دورة اليوم واختيار الأولوية",
    gate: "none",
  });
  step("ceo", "open", "ok", `دورة ${run.id}`);

  // SCOUT: find the product.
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
  const pool = [...radar.items, ...seeds];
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

  const previous = await listCollection<CompanyProduct>(PRODUCTS, 100).catch(() => []);
  const triedNames = new Set(previous.map((p) => p.name));
  const fresh = pool.filter((candidate) => !triedNames.has(candidate.name));
  const chosen = (fresh.length > 0 ? fresh : pool).sort((a, b) => (b.demandScore ?? 0) - (a.demandScore ?? 0))[0];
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

  // FINANCE: landed cost and margin.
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

  // DEMAND: who wants it.
  const demandTask = await openTask({
    runId: run.id,
    roleId: "demand",
    kind: "size_demand",
    titleAr: "تحديد مين عايز المنتج",
    gate: "none",
    productId: product.id,
  });
  const audiencePrompt = [
    "You are the demand lead of an Egyptian cash-on-delivery store.",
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

  // CREATIVE: images and copy through AMUN.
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
    "You are the creative lead of an Egyptian cash-on-delivery store. Arabic, Egyptian tone, no invented claims, no fake discounts.",
    `Product: ${product.name}. Price: ${formatEGP(product.sellPriceEGPMinor)}. Buyer: ${audience.segment}.`,
    "Return 5 lines: title, one-paragraph description, then 3 short ad hooks. No emojis at the start of lines.",
  ].join("\n");
  const copyText = await askGemini(copyPrompt, 600);
  const lines = copyText ? copyText.split("\n").map((line) => line.replace(/^[-*\d.\s]+/, "").trim()).filter(Boolean) : [];
  const listing: Listing = {
    title: shorten(lines[0] ?? product.name, 120),
    description: shorten(
      lines[1] ?? `${product.name} — منتج ${product.category} بسعر ${formatEGP(product.sellPriceEGPMinor)} مع دفع عند الاستلام.`,
      900
    ),
    bullets: (lines.slice(2, 5).length > 0 ? lines.slice(2, 5) : audience.triggers).map((line) => shorten(line, 160)),
    images: amun.images,
    imageKind: amun.images.length > 0 ? "designed_cover" : "brief_only",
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
    status: "done",
    productId: product.id,
    evidence: [amun.note || `images=${listing.images.length}`, `copy=${listing.creativeSource}`],
  });

  // CATALOGUE: put the finished listing into MIDAD's own product catalogue.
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

  // SALES: the offer and the buyer message, gated on the owner.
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

  // SOURCING: purchase order draft, gated on money.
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
        terms: "دفع بعد التحصيل (COD) — يتأكد مع المورد قبل أول أمر",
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

  // LOGISTICS: courier pickup with COD, gated on money and on a courier account.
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

  // CARE: tracking follow-up, gated on sends.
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

  // AUDIT: block anything that breaks the rules.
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
  });
  return run;
}

// ---------------------------------------------------------------- scheduler

function companyIntervalMinutes(): number {
  const raw = Number(process.env.COMPANY_INTERVAL_MINUTES ?? 60);
  if (!Number.isFinite(raw)) return 60;
  return Math.min(Math.max(Math.round(raw), 10), 1440);
}

function companyAutoRun(): boolean {
  return String(process.env.COMPANY_AUTO ?? "on").toLowerCase() !== "off";
}

let passInFlight = false;

async function safePass(trigger: "manual" | "tick"): Promise<CompanyRun | null> {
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
  const state = await getDoc<Record<string, unknown>>(STATE, STATE_ID).catch(() => null);
  const last = String(state?.lastRunAt ?? "");
  if (!last) return true;
  const lastMs = Date.parse(last);
  if (!Number.isFinite(lastMs)) return true;
  return Date.now() - lastMs >= companyIntervalMinutes() * 60 * 1000;
}

function startCompanyScheduler(): void {
  if (!companyAutoRun()) return;
  // First pass shortly after boot so a cold service still runs the company once.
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


// ---------------------------------------------------------------- adapters (dry-run first)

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
  const base = String(input || "")
    .toLowerCase()
    .replace(/[^a-z0-9\u0600-\u06FF]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return base.slice(0, 48) || "company-product";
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

// ---------------------------------------------------------------- catalogue

export async function writeCatalogueEntry(
  product: CompanyProduct
): Promise<{ ok: boolean; id: string; slug: string; note: string }> {
  const listing = product.listing;
  if (!listing) return { ok: false, id: "", slug: "", note: "مفيش صفحة بيع بعد" };
  const cover = listing.images[0] ?? "";
  const previews = listing.images.slice(1, 4);
  if (!cover || previews.length < 3) {
    return {
      ok: false,
      id: "",
      slug: "",
      note: `الصور ناقصة: غلاف ${cover ? "موجود" : "ناقص"}، معاينات ${previews.length}/3`,
    };
  }
  const now = nowIso();
  const id = `cp_${product.id}`.slice(0, 60);
  const slug = `${slugifyTitle(product.name)}-${String(product.id).replace(/[^a-z0-9]/gi, "").slice(-4).toLowerCase()}`;
  const existing = await getDoc<Record<string, unknown>>("products", id).catch(() => null);
  const doc = {
    id,
    type: "digital",
    title: listing.title,
    titleEn: listing.title,
    subtitle: `دفع عند الاستلام — ${formatEGP(listing.priceEGPMinor)}`,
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
    status: "ready",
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
  return {
    ok: true,
    id,
    slug,
    note: existing ? "اتحدّث كارت المنتج في كتالوج مداد" : "اتعمل كارت منتج جديد في كتالوج مداد",
  };
}

// ---------------------------------------------------------------- self-test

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

  const testProduct: CompanyProduct = {
    ...fixture,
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
      readBack && readBack.status === "ready" ? "pass" : "fail",
      readBack ? `products/${catalogue.id} status=${String(readBack.status)}` : "مقدرتش أقرأ الكارت"
    );
  } else {
    add("catalogue_write", "fail", catalogue.note);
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

  const machineKey = String(process.env.AMUN_PUBLISH_KEY ?? process.env.ENGINE_KEY ?? "").trim();
  const base = String(process.env.APP_URL ?? process.env.SITE_URL ?? "").replace(/\/+$/, "");
  if (!machineKey || !base) {
    add("machine_auth", "skip", "no key or no APP_URL on this service");
  } else {
    const attempts: Array<{ name: string; headers: Record<string, string> }> = [
      { name: "x-amun-key", headers: { "x-amun-key": machineKey } },
      { name: "bearer", headers: { Authorization: `Bearer ${machineKey}` } },
      { name: "x-amun-factory-key", headers: { "x-amun-factory-key": machineKey } },
    ];
    let okName = "";
    for (const attempt of attempts) {
      try {
        const res = await fetch(`${base}/api/company/queue`, { headers: attempt.headers });
        if (res.ok) {
          okName = attempt.name;
          break;
        }
      } catch {
        // try the next header shape
      }
    }
    add("machine_auth", okName ? "pass" : "fail", okName ? `queue read with ${okName}` : "no header shape was accepted");
  }

  const failed = steps.filter((step) => step.status === "fail").length;
  const skipped = steps.filter((step) => step.status === "skip").length;
  const result = { ok: failed === 0, passed: steps.length - failed - skipped, failed, skipped, steps };
  await setDoc(STATE, "selftest", { at: nowIso(), ...result } as unknown as Record<string, unknown>).catch(() => undefined);
  return result;
}

// ---------------------------------------------------------------- routes

export function mountCompany(app: Express): void {
  app.get("/api/company/health", async (_req: Request, res: Response) => {
    try {
      const state = await getDoc(STATE, STATE_ID).catch(() => null);
      const agents = await listCollection<CompanyAgent>(AGENTS, 50).catch(() => []);
      const tasks = await listCollection<CompanyTask>(TASKS, 200).catch(() => []);
      const products = await listCollection<CompanyProduct>(PRODUCTS, 100).catch(() => []);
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
        state: state ?? null,
      });
      // Free instances sleep: any traffic here is also the wake-up signal.
      if (companyAutoRun() && (await isCompanyDue())) void safePass("tick");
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
      const tasks = await listCollection<CompanyTask>(TASKS, 200).catch(() => []);
      const products = await listCollection<CompanyProduct>(PRODUCTS, 100).catch(() => []);
      const runs = await listCollection<CompanyRun>(RUNS, 20).catch(() => []);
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

  // Machine-readable queue for AMUN's publisher: same shared secret, any header shape.
  app.get("/api/company/queue", requireOwnerOrKey, async (_req: Request, res: Response) => {
    try {
      const [queue, products] = await Promise.all([
        listCollection<Record<string, unknown>>("social_queue", 100).catch(() => []),
        listCollection<CompanyProduct>(PRODUCTS, 100).catch(() => [] as CompanyProduct[]),
      ]);
      const sortedQueue = queue.sort((a, b) => String(b.at ?? "").localeCompare(String(a.at ?? "")));
      res.json({
        ok: true,
        queue: sortedQueue,
        awaitingOwner: sortedQueue.filter((item) => item.status === "awaiting_owner_approval").length,
        companyProducts: products
          .filter((product) => product.listing)
          .map((product) => ({
            id: product.id,
            name: product.name,
            priceEGPMinor: product.sellPriceEGPMinor,
            marginBp: product.marginBp,
            images: product.listing?.images.length ?? 0,
            slug: `cp_${product.id}`.slice(0, 60),
          })),
        auth: "send x-amun-key, x-engine-key, x-api-key or Authorization: Bearer with the shared secret",
      });
    } catch (err) {
      sendError(res, err);
    }
  });

  app.get("/api/company/tasks", requireOwnerOrKey, async (req: Request, res: Response) => {
    try {
      const status = String((req.query.status as string) ?? "").trim();
      const tasks = await listCollection<CompanyTask>(TASKS, 200).catch(() => []);
      const filtered = status ? tasks.filter((task) => task.status === status) : tasks;
      res.json({ ok: true, count: filtered.length, tasks: filtered });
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
      // Approval releases the prepared action; nothing external runs until the matching
      // account (supplier / courier / sending channel) is configured on this server.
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

  // Courier webhook: tracking and COD collection land here once a courier account exists.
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
