export const DB_ID_REQUIRED_MESSAGE =
  "FIRESTORE_DATABASE_ID is required; refusing to fall back to (default)";

export type ProductType =
  | "physical"
  | "ebook"
  | "digital"
  | "bundle"
  | "social_pack"
  | "template"
  | "course";

export type ProductLanguage = "ar" | "en";
export type TargetMarket = "EG" | "GULF" | "WORLD";
export type ProductStatus = "draft" | "ready" | "published";
export type EditionStatus = "draft" | "published" | "unpublished";
export type DeliveryKind = "file" | "bundle" | "course" | "shipping";

export const CLOTHING_SIZES = ["S", "M", "L", "XL", "2XL", "3XL"] as const;
export type ClothingSize = (typeof CLOTHING_SIZES)[number];

// A real measurement row in centimetres, taken from the supplier's own chart.
// Nothing is ever estimated here: a row exists only when the supplier published it.
export interface SizeChartRow {
  size: string;
  bust?: number | null;
  waist?: number | null;
  hips?: number | null;
  length?: number | null;
}

export type OrderStatus =
  | "pending_review"
  | "awaiting_transfer"
  | "paid"
  | "delivered"
  | "rejected"
  | "refunded";

export type PaymentMethod = "instapay" | "wallet" | "card" | "bank" | "cod";

export interface ContentChapterItem {
  title: string;
  body: string;
  keyTakeaway: string;
}

export interface PackAssetItem {
  name: string;
  note: string;
}

export type ProductItem = ContentChapterItem | PackAssetItem;

export interface ProductAsset {
  kind: string;
  name: string;
  url: string;
}

export interface DesignConfig {
  theme: "navy-gold";
  coverTitle?: string;
  coverSubtitle?: string;
  coverFormatLabel?: string;
  coverImageUrl?: string;
  previewImages?: string[];
  accentRule?: boolean;
}

export interface AiDisclosure {
  text: boolean | string;
  images: boolean | string;
  translation: boolean | string;
}

export interface IngestedFile {
  name: string;
  url: string;
  sha256: string;
  mime: string;
  bytes: number;
  storageKey?: string;
  storageStatus: "stored" | "unconfigured";
}

export interface Product {
  id: string;
  externalId?: string;
  type: ProductType;
  physical?: boolean;
  fulfillment?: string;
  category?: string;
  sizes?: string[];
  fabric?: string;
  care?: string;
  flagship?: boolean;
  title: string;
  titleEn: string;
  subtitle?: string;
  description: string;
  descriptionEn: string;
  language: ProductLanguage;
  targetMarket: TargetMarket;
  items: ProductItem[];
  features?: string[];
  assets: ProductAsset[];
  ingestedFiles?: IngestedFile[];
  aiDisclosure?: AiDisclosure;
  designConfig: DesignConfig;
  status: ProductStatus;
  priceEGPMinor: number;
  priceUSDMinor: number;
  slug?: string;
  deliveryKind?: DeliveryKind;
  downloadPath?: string;
  deletedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface Edition {
  slug: string;
  productId: string;
  type: ProductType;
  physical?: boolean;
  fulfillment?: string;
  category?: string;
  sizes?: string[];
  fabric?: string;
  care?: string;
  flagship?: boolean;
  title: string;
  titleEn: string;
  subtitle: string;
  description: string;
  priceEGPMinor: number;
  priceUSDMinor: number;
  pages: number;
  format: string;
  coverImageUrl: string;
  previewImages: string[];
  /** Every real photo the supplier has for this product, cover first. */
  gallery?: string[];
  /** Supplier measurement rows in cm. Absent when the supplier published none. */
  sizeChart?: SizeChartRow[];
  /** The supplier's own sizing sentence, shown when there is no cm chart. */
  sizeNote?: string;
  features: string[];
  deliveryKind: DeliveryKind;
  downloadPath: string;
  artifactContentType?: string;
  artifactFilename?: string;
  status: EditionStatus;
  unpublishedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface OrderItem {
  productId: string;
  title: string;
  priceMinor: number;
  qty: 1;
  size?: string;
}

export interface OrderTimelineEntry {
  status: OrderStatus;
  at: string;
  note?: string;
  by?: string;
}

export interface Order {
  code: string;
  editionSlug: string;
  items: OrderItem[];
  size?: string;
  subtotalEGPMinor?: number;
  totalEGPMinor: number;
  /** Shipping the customer pays the courier on delivery, added on top of the product price. */
  shippingEGPMinor?: number;
  governorate?: string;
  currency: "EGP" | "USD";
  discountCode?: string;
  discountAmountEGPMinor?: number;
  paymentMethod?: PaymentMethod;
  customerName: string;
  customerContact: string;
  customerEmail?: string;
  customerPhone?: string;
  receiptUrl?: string | null;
  status: OrderStatus;
  deliveryKind?: string;
  artifactKey?: string;
  artifactContentType?: string;
  artifactFilename?: string;
  downloadUrl?: string;
  downloadCount?: number;
  lastDownloadedAt?: string;
  rejectionReason?: string;
  paidAt?: string;
  deliveredAt?: string;
  timeline?: OrderTimelineEntry[];
  createdAt: string;
  updatedAt: string;
}

export interface PublicSettings {
  brandName: string;
  supportEmail: string;
  supportHours?: string;
  whatsappNumber: string;
  instapayHandle: string;
  walletNumber: string;
  bankNote: string;
  cardProvider: "none" | "paymob" | "stripe";
  cardEnabled: boolean;
  currencyMode: string;
  rateUSDToEGP: string;
  deliveryTimeNote?: string;
  refundPolicy: string;
  licenseLine: string;
  adminEmails: string[];
  legalName?: string;
  commercialRegister?: string;
  taxId?: string;
  returnAddress?: string;
  refundWindowDays?: string;
}

export interface Discount {
  code: string;
  active: boolean;
  kind: "fixed" | "percent";
  valueMinor: number;
  percent: number;
  minEGPMinor: number;
}

export interface AiUsage {
  date: string;
  productDrafts: number;
  assistantChats: number;
  replySuggestions: number;
}

export interface ReplyThread {
  id: string;
  customerMessage: string;
  replies: string[];
  factsUsed: string[];
  createdAt: string;
}

export const PRODUCT_TYPES: ProductType[] = [
  "physical",
  "ebook",
  "digital",
  "bundle",
  "social_pack",
  "template",
  "course",
];

export const PRODUCT_TYPE_META: Record<
  ProductType,
  {
    labelAr: string;
    labelEn: string;
    deliveryKind: DeliveryKind;
    formatLabelAr: string;
    formatLabelEn: string;
    isLongForm: boolean;
  }
> = {
  physical: {
    labelAr: "ملابس",
    labelEn: "Clothing",
    deliveryKind: "shipping",
    formatLabelAr: "توصيل لباب البيت",
    formatLabelEn: "Home Delivery",
    isLongForm: false,
  },
  ebook: {
    labelAr: "كتاب",
    labelEn: "E-Book",
    deliveryKind: "file",
    formatLabelAr: "PDF رقمي",
    formatLabelEn: "Digital PDF",
    isLongForm: true,
  },
  digital: {
    labelAr: "منتج رقمي",
    labelEn: "Digital Product",
    deliveryKind: "file",
    formatLabelAr: "حزمة ZIP",
    formatLabelEn: "ZIP Package",
    isLongForm: false,
  },
  bundle: {
    labelAr: "حزمة",
    labelEn: "Bundle",
    deliveryKind: "bundle",
    formatLabelAr: "حزمة متكاملة",
    formatLabelEn: "Full Bundle",
    isLongForm: false,
  },
  social_pack: {
    labelAr: "حزمة سوشيال",
    labelEn: "Social Pack",
    deliveryKind: "file",
    formatLabelAr: "ملفات جاهزة",
    formatLabelEn: "Ready Pack",
    isLongForm: false,
  },
  template: {
    labelAr: "قالب",
    labelEn: "Template",
    deliveryKind: "file",
    formatLabelAr: "قوالب قابلة للتعديل",
    formatLabelEn: "Editable Templates",
    isLongForm: false,
  },
  course: {
    labelAr: "كورس",
    labelEn: "Course",
    deliveryKind: "course",
    formatLabelAr: "دروس تفاعلية",
    formatLabelEn: "Course Access",
    isLongForm: true,
  },
};

export function isPhysicalItem(
  item: { type?: string; physical?: boolean; deliveryKind?: string; fulfillment?: string } | null | undefined
): boolean {
  if (!item) return false;
  return (
    item.physical === true ||
    item.type === "physical" ||
    item.deliveryKind === "shipping" ||
    /cod|dropship|ship|physical/i.test(String(item.fulfillment ?? ""))
  );
}

/**
 * Sizes belong to clothing, not to every physical product. The catalogue also carries bags,
 * accessories and cosmetics, and asking a shopper to pick S–3XL for a handbag blocks the order.
 * A product that carries its own sizes always asks for one; a product whose title names an
 * accessory never does; the rest of the physical catalogue keeps the clothing sizes.
 */
const ACCESSORY_WORDS = [
  "حقيبة",
  "حقيبه",
  "شنطة",
  "شنطه",
  "محفظة",
  "محفظه",
  "جزدان",
  "حذاء",
  "جزمه",
  "جزمة",
  "كعب",
  "شبشب",
  "صندل",
  "ساعة",
  "ساعه",
  "عطر",
  "نظارة",
  "نظاره",
  "إكسسوار",
  "اكسسوار",
  "حزام",
  "شال",
  "طرحة",
  "قبعة",
  "كاب",
  "مكياج",
  "كريم",
  "سيروم",
  "ماسك",
  "فرشاة",
  "أدوات",
  "ادوات",
];

export function requiresSize(
  item:
    | {
        title?: string;
        titleEn?: string;
        sizes?: string[] | null;
        family?: string | null;
        physical?: boolean;
        type?: string;
        deliveryKind?: string;
        fulfillment?: string;
      }
    | null
    | undefined
): boolean {
  if (!item) return false;
  if (Array.isArray(item.sizes) && item.sizes.length > 0) return true;
  if (!isPhysicalItem(item)) return false;
  const haystack = `${item.title ?? ""} ${item.titleEn ?? ""}`;
  if (ACCESSORY_WORDS.some((word) => haystack.includes(word))) return false;
  return true;
}

export function isTestOrder(order: { customerName?: string; customerContact?: string }): boolean {
  const hay = `${order.customerName || ""} ${order.customerContact || ""}`;
  return /test\s*buyer|test\s*order|تجربة|اختبار|تيست/i.test(hay);
}

export const TARGET_MARKET_LABELS: Record<TargetMarket, { ar: string; en: string }> = {
  EG: { ar: "مصر", en: "Egypt" },
  GULF: { ar: "الخليج", en: "Gulf" },
  WORLD: { ar: "عالمي", en: "Worldwide" },
};

export const STATUS_LABELS: Record<ProductStatus | EditionStatus, { ar: string; en: string }> = {
  draft: { ar: "مسودة", en: "Draft" },
  ready: { ar: "جاهز للنشر", en: "Ready" },
  published: { ar: "منشور", en: "Published" },
  unpublished: { ar: "غير منشور", en: "Unpublished" },
};

export function isContentChapterItem(item: ProductItem): item is ContentChapterItem {
  return "body" in item && "title" in item;
}

export function isPackAssetItem(item: ProductItem): item is PackAssetItem {
  return "name" in item && "note" in item;
}

export function isValidSlug(s: string): boolean {
  return /^[a-z0-9-]{3,80}$/.test(s);
}

export function toEditionSlug(titleOrEn: string, fallbackId: string): string {
  const base = titleOrEn
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .slice(0, 56);
  const suffix = fallbackId
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "")
    .slice(-8);
  const candidate = base.length >= 3 ? `${base}-${suffix || "ed"}` : `midad-${suffix || "edition1"}`;
  return candidate.replace(/[^a-z0-9-]/g, "").slice(0, 80);
}

/**
 * Image sanitizer: strictly permits JPEG/PNG base64 data URLs and safe http(s)/relative paths.
 * Explicitly rejects SVG data URLs and javascript: URIs.
 */
export function isValidImageUrl(url: string | undefined | null): boolean {
  if (!url || typeof url !== "string") return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (/^data:image\/svg/i.test(trimmed)) return false;
  if (/^javascript:/i.test(trimmed)) return false;
  if (/^data:image\/(jpeg|jpg|png);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
    return trimmed.length <= 490_000;
  }
  if (/^https?:\/\//i.test(trimmed)) return true;
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) return true;
  return false;
}

export function countWords(text: string): number {
  const cleaned = text.trim();
  if (!cleaned) return 0;
  return cleaned.split(/\s+/).filter(Boolean).length;
}

export const ORDER_STATUS_LABELS: Record<OrderStatus, { ar: string; en: string }> = {
  pending_review: { ar: "قيد المراجعة", en: "Pending Review" },
  awaiting_transfer: { ar: "بانتظار الإثبات", en: "Awaiting Transfer" },
  paid: { ar: "مدفوع", en: "Paid" },
  delivered: { ar: "تم التسليم", en: "Delivered" },
  rejected: { ar: "مرفوض", en: "Rejected" },
  refunded: { ar: "مسترد", en: "Refunded" },
};

export const ORDER_CODE_REGEX = /^MDD-[A-Z0-9]{12}$/;

export function isValidOrderCode(code: string): boolean {
  return ORDER_CODE_REGEX.test(code);
}

export function generateOrderCode(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ0123456789";
  let out = "MDD-";
  const buf = new Uint8Array(12);
  if (typeof globalThis.crypto !== "undefined" && globalThis.crypto.getRandomValues) {
    globalThis.crypto.getRandomValues(buf);
  } else {
    for (let i = 0; i < 12; i++) buf[i] = Math.floor(Math.random() * 256);
  }
  for (let i = 0; i < 12; i++) {
    out += alphabet[buf[i] % alphabet.length];
  }
  return out;
}

/**
 * Pure integer minor-unit discount computation (no floats, no Math.round).
 */
export function computeDiscountAmountMinor(
  priceEGPMinor: number,
  discount: Discount
): number {
  if (!Number.isSafeInteger(priceEGPMinor) || priceEGPMinor <= 0) return 0;
  if (!discount.active) return 0;
  if (discount.minEGPMinor && priceEGPMinor < discount.minEGPMinor) return 0;
  let amount = 0;
  if (discount.kind === "fixed") {
    amount = Number.isSafeInteger(discount.valueMinor) && discount.valueMinor >= 0
      ? discount.valueMinor
      : 0;
  } else if (discount.kind === "percent") {
    const pct = Math.max(0, Math.min(100, Math.floor(Number(discount.percent) || 0)));
    amount = Math.floor((priceEGPMinor * pct) / 100);
  }
  if (amount > priceEGPMinor) amount = priceEGPMinor;
  return amount;
}

export function buildWhatsappHref(whatsappNumber: string | undefined, message?: string): string {
  const clean = String(whatsappNumber || "").replace(/[^\d]/g, "");
  if (!clean) return "";
  const query = message ? `?text=${encodeURIComponent(message)}` : "";
  return `https://wa.me/${clean}${query}`;
}

export const DEFAULT_PUBLIC_SETTINGS: PublicSettings = {
  brandName: "مداد | MIDAD",
  supportEmail: "",
  supportHours: "",
  whatsappNumber: "",
  instapayHandle: "",
  walletNumber: "",
  bankNote: "",
  cardProvider: "none",
  cardEnabled: false,
  currencyMode: "EGP",
  rateUSDToEGP: "50.00",
  deliveryTimeNote: "التوصيل من ٣ إلى ٥ أيام عمل داخل مصر حسب المحافظة.",
  refundPolicy: "الاستبدال والاسترجاع خلال ١٤ يوم من الاستلام وفق قانون حماية المستهلك المصري، و٣٠ يوم في حالة وجود عيب تصنيع.",
  licenseLine: "ترخيص استخدام رقمي شخصي أو تجاري وفق الفئة المختارة من مداد (MIDAD).",
  adminEmails: [],
  legalName: "",
  commercialRegister: "",
  taxId: "",
  returnAddress: "",
  refundWindowDays: "14",
};
