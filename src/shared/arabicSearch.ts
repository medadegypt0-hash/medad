import { PRODUCT_TYPE_META, isPhysicalItem, type Edition, type Product } from "./types";

/**
 * Normalises Arabic & Latin text for resilient storefront search:
 * - أ إ آ ٱ -> ا
 * - ة -> ه
 * - ى -> ي
 * - strips diacritics (tashkeel) and tatweel (ـ)
 * - collapses whitespace and lowercases Latin
 */
export function normalizeArabic(input: string | undefined | null): string {
  if (!input) return "";
  return String(input)
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u06D6-\u06ED]/g, "") // diacritics
    .replace(/\u0640/g, "") // tatweel
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/ؤ/g, "و")
    .replace(/ئ/g, "ي")
    .replace(/\s+/g, " ")
    .trim();
}

export interface StoreCategoryDef {
  key: string;
  ar: string;
  en: string;
  image: string;
  test: (ed: Pick<Edition, "title" | "description" | "type" | "physical" | "category" | "fulfillment"> & { deliveryKind?: string }) => boolean;
}

const NIGHTWEAR_RE = /قميص نوم|بيجامه|بيجاما|بيبي دول|لانجيري|روب|كيمونو|توب حمالات|دانتيل|بادي/;
const MEN_RE = /رجالي|شبابي/;
const KIDS_RE = /اطفال|ولادي|بناتي/;

export const STORE_CATEGORIES: StoreCategoryDef[] = [
  {
    key: "nightwear",
    ar: "قمصان نوم وبيجامات",
    en: "Nightwear & Pyjamas",
    image: "/images/cat-nightwear.jpg",
    test: (ed) => isPhysicalItem(ed) && NIGHTWEAR_RE.test(normalizeArabic(ed.title)),
  },
  {
    key: "men",
    ar: "رجالي",
    en: "Men",
    image: "/images/cat-men.jpg",
    test: (ed) => isPhysicalItem(ed) && MEN_RE.test(normalizeArabic(ed.title)),
  },
  {
    key: "kids",
    ar: "أطفال",
    en: "Kids",
    image: "/images/cat-kids.jpg",
    test: (ed) => isPhysicalItem(ed) && KIDS_RE.test(normalizeArabic(ed.title)),
  },
  {
    key: "daywear",
    ar: "خروج وبيتي",
    en: "Daywear",
    image: "/images/cat-daywear.jpg",
    test: (ed) => {
      if (!isPhysicalItem(ed)) return false;
      const t = normalizeArabic(ed.title);
      return !NIGHTWEAR_RE.test(t) && !MEN_RE.test(t) && !KIDS_RE.test(t);
    },
  },
  {
    key: "digital",
    ar: "إصدارات رقمية",
    en: "Digital Editions",
    image: "/images/cat-digital.jpg",
    test: (ed) => !isPhysicalItem(ed),
  },
];

export function detectCategoryKey(
  item: Pick<Edition | Product, "title" | "description" | "type" | "physical" | "category" | "fulfillment"> & { deliveryKind?: string }
): string {
  if (item.category && STORE_CATEGORIES.some((c) => c.key === item.category)) {
    return item.category;
  }
  const hit = STORE_CATEGORIES.find((c) => c.test(item));
  return hit?.key || (isPhysicalItem(item) ? "daywear" : "digital");
}

export function matchesNormalizedSearch(
  item: {
    title?: string;
    titleEn?: string;
    subtitle?: string;
    description?: string;
    category?: string;
    type?: keyof typeof PRODUCT_TYPE_META;
    physical?: boolean;
    deliveryKind?: string;
    fulfillment?: string;
  },
  rawQuery: string
): boolean {
  const q = normalizeArabic(rawQuery);
  if (!q) return true;
  const meta = item.type ? PRODUCT_TYPE_META[item.type] : null;
  const catKey = detectCategoryKey({
    title: item.title || "",
    description: item.description || "",
    type: item.type || "physical",
    physical: item.physical,
    category: item.category,
    deliveryKind: (item.deliveryKind as Edition["deliveryKind"]) || "shipping",
    fulfillment: item.fulfillment,
  });
  const catDef = STORE_CATEGORIES.find((c) => c.key === catKey);
  const typeLabel = isPhysicalItem(item) ? "ملابس clothing" : `${meta?.labelAr || ""} ${meta?.labelEn || ""} رقمي digital`;

  const hay = normalizeArabic(
    [
      item.title,
      item.titleEn,
      item.subtitle,
      item.description,
      item.category,
      catDef?.ar,
      catDef?.en,
      item.type,
      typeLabel,
    ]
      .filter(Boolean)
      .join(" ")
  );

  const tokens = q.split(" ").filter(Boolean);
  return tokens.every((tk) => hay.includes(tk));
}
