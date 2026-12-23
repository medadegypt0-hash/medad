import { useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  CreditCard,
  FileCheck2,
  Headphones,
  Heart,
  Layers,
  MessageSquareText,
  RefreshCcw,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Zap,
  BookOpen,
  LayoutGrid,
  Package,
  Share2,
  GraduationCap,
  Wrench,
  Percent,
  Moon,
  Shirt,
} from "lucide-react";
import { formatMinor } from "../shared/money";
import type { Edition, ProductType, PublicSettings } from "../shared/types";

const HERO_IMAGE = "https://msweq.com/media/products/2026/11/0300-1.jpg";
const CAT_EBOOKS = "/src/assets/images/cat_ebooks_1797801710076.jpg";
const CAT_TEMPLATES = "/src/assets/images/cat_templates_1797801710302.jpg";
const CAT_BUNDLES = "/src/assets/images/cat_bundles_1797801711430.jpg";
const CAT_SOCIAL = "/src/assets/images/cat_social_packs_1797801709456.jpg";
const SERVICE_BANNER = "https://msweq.com/media/products/2026/11/1237-1.jpg";

interface HomeStorefrontProps {
  lang: "ar" | "en";
  editions: Edition[];
  settings: PublicSettings;
  searchQuery: string;
  wishlist: string[];
  onToggleWishlist: (slug: string) => void;
  onAddToCart: (edition: Edition) => void;
  onOpenAssistant: (prompt?: string) => void;
  onNavigate: (path: string) => void;
  onOpenCustomRequest: () => void;
}

const CLOTHING_SECTIONS: Array<{
  key: string;
  ar: string;
  en: string;
  icon: typeof BookOpen;
  test: (ed: Edition) => boolean;
}> = [
  {
    key: "nightwear",
    ar: "قمصان نوم",
    en: "Nightwear",
    icon: Moon,
    test: (ed) => /قميص نوم|بيجامة|بيجاما|بيبي دول|لانجيري|روب|كيمونو|توب حمالات|دانتيل|بادي/.test(ed.title),
  },
  { key: "men", ar: "رجالي", en: "Men", icon: Shirt, test: (ed) => /رجالي/.test(ed.title) },
  {
    key: "kids",
    ar: "أطفال",
    en: "Kids",
    icon: Sparkles,
    test: (ed) => /أطفال|ولادي|بناتي/.test(ed.title),
  },
  {
    key: "daywear",
    ar: "خروج وبيتي",
    en: "Daywear",
    icon: LayoutGrid,
    test: (ed) =>
      !/قميص نوم|بيجامة|بيجاما|بيبي دول|لانجيري|روب|كيمونو|توب حمالات|دانتيل|بادي|رجالي|أطفال|ولادي|بناتي/.test(ed.title),
  },
];

const HERO_SLIDES = [
  {
    arTitle: "ملابس بيت وأطقم بأسعار واضحة",
    enTitle: "Clothing at Honest Prices",
    arSub:
      "قمصان نوم وبيجامات وأطقم رجالية من كتالوج حقيقي، توصيل لكل مصر والدفع للمندوب عند الاستلام.",
    enSub:
      "Nightwear, pyjamas and men's sets from a real supplier catalogue. Delivered across Egypt, paid to the courier on delivery.",
  },
  {
    arTitle: "صور المنتج زي ما هي",
    enTitle: "The Real Product Photo",
    arSub: "بنتعامل مع مورد بكتالوج وصور حقيقية، والمقاس بنأكده معاك بالتليفون قبل الشحن.",
    enSub: "We work from a real supplier catalogue, and we confirm your size by phone before shipping.",
  },
  {
    arTitle: "تدفع لما يوصلك",
    enTitle: "Pay When It Arrives",
    arSub: "الدفع كاش للمندوب عند الاستلام، والشحن حسب المحافظة من ٩٥ لـ ١٠٥ جنيه.",
    enSub: "Cash to the courier on delivery. Shipping by governorate, 95 to 105 EGP.",
  },
];

const AI_CHIPS = [
  {
    ar: "احصل على توصية ذكية",
    en: "Get a smart recommendation",
  },
  {
    ar: "اكتشف الأنسب لاحتياجك",
    en: "Find the best fit for your goal",
  },
  {
    ar: "قارن بين المنتجات",
    en: "Compare products",
  },
];

export function HomeStorefront({
  lang,
  editions,
  settings,
  searchQuery,
  wishlist,
  onToggleWishlist,
  onAddToCart,
  onOpenAssistant,
  onNavigate,
  onOpenCustomRequest,
}: HomeStorefrontProps) {
  const [slideIdx, setSlideIdx] = useState(0);
  const [activeCategory, setActiveCategory] = useState<string>("all");
  const catScrollRef = useRef<HTMLDivElement>(null);
  const featScrollRef = useRef<HTMLDivElement>(null);

  const slide = HERO_SLIDES[slideIdx];
  const scrollByDir = (el: HTMLDivElement | null, dir: 1 | -1) => {
    if (!el) return;
    const sign = lang === "ar" ? -dir : dir;
    el.scrollBy({ left: sign * 300, behavior: "smooth" });
  };

  const filteredEditions = editions.filter((ed) => {
    const q = searchQuery.trim().toLowerCase();
    const matchesQuery =
      !q ||
      ed.title.toLowerCase().includes(q) ||
      (ed.titleEn || "").toLowerCase().includes(q) ||
      (ed.description || "").toLowerCase().includes(q);
    const section = CLOTHING_SECTIONS.find((item) => item.key === activeCategory);
    const matchesCat = activeCategory === "all" || !section || section.test(ed);
    return matchesQuery && matchesCat;
  });

  const trustItems = [
    { icon: Zap, ar: "توصيل ٣-٥ أيام", en: "3-5 Day Delivery" },
    { icon: ShieldCheck, ar: "الدفع عند الاستلام", en: "Cash on Delivery" },
    { icon: RefreshCcw, ar: "تأكيد المقاس بالتليفون", en: "Size Confirmed by Phone" },
    { icon: Headphones, ar: "دعم بالعربي", en: "Arabic Support" },
    { icon: FileCheck2, ar: "توصيل لكل مصر", en: "Delivery Across Egypt" },
  ];

  return (
    <main className="w-full bg-[#070A12]">
      {/* 4. Cinematic hero: 16:9 desktop, 4:5 phones */}
      <section className="relative w-full overflow-hidden border-b border-[rgba(212,175,55,0.18)]">
        <div className="relative aspect-[4/5] w-full md:aspect-[16/9] md:max-h-[640px]">
          <img
            src={HERO_IMAGE}
            alt={lang === "ar" ? "متجر مداد للملابس" : "MIDAD clothing store"}
            referrerPolicy="no-referrer"
            className="h-full w-full object-cover"
            style={{ objectPosition: "center 30%" }}
          />
          {/* Navy gradient scrim from inline-start */}
          <div
            className="absolute inset-0"
            style={{
              background:
                lang === "ar"
                  ? "linear-gradient(270deg, rgba(7,10,18,0.96) 0%, rgba(7,10,18,0.82) 45%, rgba(7,10,18,0.28) 100%)"
                  : "linear-gradient(90deg, rgba(7,10,18,0.96) 0%, rgba(7,10,18,0.82) 45%, rgba(7,10,18,0.28) 100%)",
            }}
          />

          <div className="absolute inset-0 mx-auto flex max-w-[1280px] flex-col justify-center px-5 py-10">
            <div className="max-w-[560px]">
              <div className="mb-3 flex flex-col items-start leading-none">
                <span className="font-display text-[22px] font-bold text-[#D4AF37]">
                  مداد
                </span>
                <span className="midad-wordmark-latin mt-1">MEDAD</span>
              </div>

              <h1
                className="font-display text-[32px] font-bold leading-[1.35] tracking-tight text-[#F2EDE3] sm:text-[38px] lg:text-[40px]"
                style={{ textWrap: "balance" }}
              >
                {lang === "ar" ? slide.arTitle : slide.enTitle}
              </h1>

              <p className="mt-3 max-w-[46ch] text-[14px] leading-[1.8] text-[#C9C3B6]">
                {lang === "ar" ? slide.arSub : slide.enSub}
              </p>

              {/* ONE gold CTA pill */}
              <div className="mt-6">
                <button
                  type="button"
                  onClick={() => {
                    const el = document.getElementById("products");
                    el?.scrollIntoView({ behavior: "smooth" });
                  }}
                  className="midad-gold-btn inline-flex cursor-pointer items-center gap-2 px-7 py-3 font-ui text-[12px] font-semibold whitespace-nowrap shrink-0"
                >
                  <span>{lang === "ar" ? "اكتشف منتجاتنا" : "Explore Products"}</span>
                </button>
              </div>

              {/* Three small feature items with 18px gold line icons */}
              <div className="mt-7 flex flex-wrap items-center gap-x-6 gap-y-2.5 text-[12px] text-[#C9C3B6]">
                <div className="inline-flex items-center gap-2">
                  <Zap className="h-[18px] w-[18px] text-[#D4AF37] shrink-0" />
                  <span>{lang === "ar" ? "توصيل ٣-٥ أيام عمل" : "3-5 working days"}</span>
                </div>
                <div className="inline-flex items-center gap-2">
                  <Layers className="h-[18px] w-[18px] text-[#D4AF37] shrink-0" />
                  <span>{lang === "ar" ? "الدفع عند الاستلام" : "Cash on delivery"}</span>
                </div>
                <div className="inline-flex items-center gap-2">
                  <CreditCard className="h-[18px] w-[18px] text-[#D4AF37] shrink-0" />
                  <span>{lang === "ar" ? "شحن حسب المحافظة" : "Shipping by governorate"}</span>
                </div>
              </div>
            </div>
          </div>

          {/* Slide dots at bottom */}
          <div className="absolute bottom-5 inset-x-0 flex items-center justify-center gap-2.5">
            {HERO_SLIDES.map((_, i) => (
              <button
                key={i}
                type="button"
                aria-label={`${lang === "ar" ? "شريحة" : "Slide"} ${i + 1}`}
                onClick={() => setSlideIdx(i)}
                className={`h-2 cursor-pointer rounded-[999px] transition-all ${
                  slideIdx === i
                    ? "w-7 bg-[#D4AF37]"
                    : "w-2 bg-[#F2EDE3]/35 hover:bg-[#F2EDE3]/60"
                }`}
              />
            ))}
          </div>
        </div>
      </section>

      {/* 5. AI Band */}
      <section className="mx-auto max-w-[1280px] px-5 pt-8">
        <div
          className="midad-panel-2 flex flex-col gap-5 p-5 md:flex-row md:items-center md:justify-between md:p-6"
          data-testid="ai-band"
        >
          <div className="flex items-start gap-4 md:items-center">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-[#D4AF37] bg-[#0F1420] text-[#D4AF37]">
              <MessageSquareText className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-display text-[20px] font-bold text-[#F2EDE3]">
                {lang === "ar" ? "مساعد مداد الذكي" : "MIDAD Smart Assistant"}
              </h2>
              <p className="mt-1 text-[13px] text-[#C9C3B6]">
                {lang === "ar"
                  ? "اسأل عن أي منتج، وسيقترح الأنسب لاحتياجك"
                  : "Ask about any product to find the best match for your needs."}
              </p>
              <div className="mt-3 flex flex-wrap gap-2" data-testid="ai-band-chips">
                {AI_CHIPS.map((chip) => (
                  <button
                    key={chip.ar}
                    type="button"
                    data-ai-chip="true"
                    onClick={() => onOpenAssistant(lang === "ar" ? chip.ar : chip.en)}
                    className="cursor-pointer rounded-[999px] border border-[rgba(212,175,55,0.22)] bg-[#0F1420] px-3.5 py-1.5 font-ui text-[11px] text-[#C9C3B6] transition-colors hover:border-[#D4AF37] hover:text-[#F2EDE3] whitespace-nowrap"
                  >
                    {lang === "ar" ? chip.ar : chip.en}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="shrink-0">
            <button
              type="button"
              onClick={() => onOpenAssistant()}
              className="midad-gold-btn inline-flex cursor-pointer items-center gap-2 px-6 py-2.5 font-ui text-[12px] font-semibold whitespace-nowrap shrink-0"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>{lang === "ar" ? "ابدأ المحادثة الآن" : "Start Chat"}</span>
            </button>
          </div>
        </div>
      </section>

      {/* 6. Category rail: 7 square tiles */}
      <section className="mx-auto max-w-[1280px] px-5 pt-12">
        <div className="mb-5 flex items-center justify-between gap-4">
          <h2 className="midad-section-heading text-[20px] md:text-[22px]">
            {lang === "ar" ? "تصفح حسب الفئة" : "Browse by Category"}
          </h2>
          <div className="hidden items-center gap-2 md:flex">
            <button
              type="button"
              aria-label={lang === "ar" ? "السابق" : "Previous"}
              onClick={() => scrollByDir(catScrollRef.current, -1)}
              className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-[10px] border border-[rgba(212,175,55,0.18)] bg-[#0F1420] text-[#D4AF37] hover:border-[#D4AF37]"
            >
              {lang === "ar" ? (
                <ChevronRight className="h-4 w-4" />
              ) : (
                <ChevronLeft className="h-4 w-4" />
              )}
            </button>
            <button
              type="button"
              aria-label={lang === "ar" ? "التالي" : "Next"}
              onClick={() => scrollByDir(catScrollRef.current, 1)}
              className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-[10px] border border-[rgba(212,175,55,0.18)] bg-[#0F1420] text-[#D4AF37] hover:border-[#D4AF37]"
            >
              {lang === "ar" ? (
                <ChevronLeft className="h-4 w-4" />
              ) : (
                <ChevronRight className="h-4 w-4" />
              )}
            </button>
          </div>
        </div>

        <div
          ref={catScrollRef}
          className="no-scrollbar flex gap-4 overflow-x-auto pb-2 snap-x snap-mandatory"
        >
          {CLOTHING_SECTIONS.map((cat) => {
            const Icon = cat.icon;
            const selected = activeCategory === cat.key;
            return (
              <button
                key={cat.key}
                type="button"
                onClick={() =>
                  setActiveCategory(selected ? "all" : cat.key)
                }
                className={`group flex w-[136px] shrink-0 snap-start cursor-pointer flex-col items-center sm:w-[156px]`}
              >
                <div
                  className={`relative aspect-square w-full overflow-hidden rounded-[14px] border bg-[#0F1420] transition-colors ${
                    selected
                      ? "border-[#D4AF37]"
                      : "border-[rgba(212,175,55,0.18)] group-hover:border-[#D4AF37]/60"
                  }`}
                >
                  {cat.image ? (
                    <img
                      src={cat.image}
                      alt={lang === "ar" ? cat.ar : cat.en}
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                    />
                  ) : (
                    <div className="flex h-full w-full flex-col items-center justify-center bg-gradient-to-br from-[#131A28] to-[#070A12] text-[#D4AF37]">
                      <Icon className="h-9 w-9" strokeWidth={1.4} />
                      <span className="midad-wordmark-latin mt-3">MEDAD</span>
                    </div>
                  )}
                </div>
                <span className="mt-2.5 font-ui text-[12px] text-[#F2EDE3]">
                  {lang === "ar" ? cat.ar : cat.en}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* 7. Service Banner */}
      <section id="custom" className="mx-auto max-w-[1280px] px-5 pt-12">
        <div className="midad-card grid overflow-hidden md:grid-cols-2 items-stretch">
          <div className="relative aspect-[16/9] md:aspect-auto md:min-h-[300px]">
            <img
              src={SERVICE_BANNER}
              alt={
                lang === "ar"
                  ? "طلبات الجملة للمحلات والفنادق"
                  : "Bulk orders for shops and hotels"
              }
              referrerPolicy="no-referrer"
              className="h-full w-full object-cover"
            />
          </div>
          <div className="flex flex-col justify-center p-6 md:p-10">
            <h2 className="font-display text-[24px] font-bold text-[#F2EDE3] md:text-[28px]">
              {lang === "ar"
                ? "طلبات الجملة والمحلات"
                : "Bulk Orders for Shops and Hotels"}
            </h2>
            <p className="mt-3 text-[14px] leading-[1.8] text-[#C9C3B6]">
              {lang === "ar"
                ? "عندنا طلبات بالجملة وأطقم كاملة للمحلات والفنادق والمناسبات، بأسعار ومواعيد تسليم متفق عليها قبل الشحن."
                : "Bulk orders and full sets for shops, hotels and occasions, with prices and delivery dates agreed before shipping."}
            </p>
            <div className="mt-6">
              <button
                type="button"
                onClick={onOpenCustomRequest}
                className="midad-gold-btn cursor-pointer px-6 py-2.5 font-ui text-[12px] font-semibold whitespace-nowrap"
              >
                {lang === "ar" ? "اطلب عرض جملة" : "Request a Bulk Quote"}
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* 8. Featured Row */}
      <section id="products" className="mx-auto max-w-[1280px] px-5 pt-12">
        <div className="mb-5 flex items-center justify-between gap-4">
          <h2 className="midad-section-heading text-[20px] md:text-[22px]">
            {lang === "ar" ? "إصدارات مميزة" : "Featured Editions"}
          </h2>
          <div className="hidden items-center gap-2 md:flex">
            <button
              type="button"
              aria-label={lang === "ar" ? "السابق" : "Previous"}
              onClick={() => scrollByDir(featScrollRef.current, -1)}
              className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-[10px] border border-[rgba(212,175,55,0.18)] bg-[#0F1420] text-[#D4AF37] hover:border-[#D4AF37]"
            >
              {lang === "ar" ? (
                <ChevronRight className="h-4 w-4" />
              ) : (
                <ChevronLeft className="h-4 w-4" />
              )}
            </button>
            <button
              type="button"
              aria-label={lang === "ar" ? "التالي" : "Next"}
              onClick={() => scrollByDir(featScrollRef.current, 1)}
              className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-[10px] border border-[rgba(212,175,55,0.18)] bg-[#0F1420] text-[#D4AF37] hover:border-[#D4AF37]"
            >
              {lang === "ar" ? (
                <ChevronLeft className="h-4 w-4" />
              ) : (
                <ChevronRight className="h-4 w-4" />
              )}
            </button>
          </div>
        </div>

        {filteredEditions.length > 0 ? (
          <div
            ref={featScrollRef}
            className="no-scrollbar flex gap-4 overflow-x-auto pb-3 snap-x snap-mandatory"
          >
            {filteredEditions.map((ed) => {
              const saved = wishlist.includes(ed.slug);
              const mode = settings.currencyMode || "EGP";
              const egpText = `${formatMinor(ed.priceEGPMinor, "EGP")} ج.م`;
              const usdText =
                ed.priceUSDMinor > 0 ? `$${formatMinor(ed.priceUSDMinor, "USD")}` : null;
              return (
                <article
                  key={ed.slug}
                  className="midad-card flex w-[71vw] max-w-[300px] shrink-0 snap-start flex-col overflow-hidden md:w-[calc(25%-12px)]"
                >
                  <div className="relative aspect-[4/5] w-full overflow-hidden bg-[#131A28]">
                    <button
                      type="button"
                      onClick={() => onNavigate(`/p/${ed.slug}`)}
                      className="block h-full w-full cursor-pointer text-start"
                    >
                      <img
                        src={ed.coverImageUrl || CAT_EBOOKS}
                        alt={ed.title}
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover transition-transform duration-300 hover:scale-[1.03]"
                      />
                    </button>
                    <button
                      type="button"
                      onClick={() => onToggleWishlist(ed.slug)}
                      aria-label={lang === "ar" ? "حفظ في المفضلة" : "Toggle wishlist"}
                      className="absolute top-3 flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-[rgba(212,175,55,0.28)] bg-[#070A12]/80 text-[#F2EDE3] hover:border-[#D4AF37]"
                      style={{ insetInlineEnd: "12px" }}
                    >
                      <Heart
                        className={`h-4 w-4 ${saved ? "fill-[#D4AF37] text-[#D4AF37]" : ""}`}
                      />
                    </button>
                  </div>

                  <div className="flex flex-1 flex-col justify-between p-4">
                    <button
                      type="button"
                      onClick={() => onNavigate(`/p/${ed.slug}`)}
                      className="cursor-pointer text-start"
                    >
                      <h3 className="font-display text-[17px] font-bold leading-snug text-[#F2EDE3] line-clamp-2 hover:text-[#D4AF37] transition-colors">
                        {lang === "ar" ? ed.title : ed.titleEn || ed.title}
                      </h3>
                    </button>

                    <div className="mt-4 flex items-center justify-between gap-2">
                      <div className="tabular-nums">
                        {mode === "USD" && usdText ? (
                          <span className="text-[15px] font-semibold text-[#D4AF37]">
                            {usdText}
                          </span>
                        ) : mode === "both" && usdText ? (
                          <div className="leading-tight">
                            <div className="text-[15px] font-semibold text-[#D4AF37]">
                              {egpText}
                            </div>
                            <div className="mt-0.5 text-[12px] text-[#8A93A5]">
                              {usdText}
                            </div>
                          </div>
                        ) : (
                          <span className="text-[15px] font-semibold text-[#D4AF37]">
                            {egpText}
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => onAddToCart(ed)}
                        aria-label={lang === "ar" ? "أضف للسلة" : "Add to cart"}
                        className="midad-gold-btn inline-flex h-9 w-9 cursor-pointer items-center justify-center"
                      >
                        <ShoppingBag className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <div className="midad-card flex flex-col items-start justify-between gap-4 p-6 sm:flex-row sm:items-center md:p-8">
            <div>
              <h3 className="font-display text-[20px] font-bold text-[#F2EDE3]">
                {lang === "ar"
                  ? "لا توجد إصدارات منشورة في هذا التصنيف حالياً"
                  : "No published editions in this category yet"}
              </h3>
              <p className="mt-1 text-[13px] text-[#C9C3B6]">
                {lang === "ar"
                  ? "كل إصدار يظهر هنا فور اعتماده ونشره من استوديو مداد."
                  : "Every edition appears here immediately once approved and published from MIDAD Studio."}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate("/app/make/new")}
              className="midad-gold-btn cursor-pointer px-5 py-2.5 font-ui text-[12px] font-semibold whitespace-nowrap shrink-0"
            >
              {lang === "ar" ? "افتح الاستوديو" : "Open Studio"}
            </button>
          </div>
        )}
      </section>

      {/* 9. Trust bar: 84px, 5 items with gold icons */}
      <section
        id="trust"
        className="mt-14 border-t border-[rgba(212,175,55,0.18)] bg-[#070A12]"
        data-testid="trust-bar"
      >
        <div className="mx-auto grid min-h-[84px] max-w-[1280px] grid-cols-2 gap-4 px-5 py-5 sm:grid-cols-3 lg:grid-cols-5">
          {trustItems.map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.ar}
                data-trust-item="true"
                className="flex items-center justify-center gap-2.5 text-[13px] text-[#F2EDE3]"
              >
                <Icon className="h-[18px] w-[18px] shrink-0 text-[#D4AF37]" />
                <span className="whitespace-nowrap">
                  {lang === "ar" ? item.ar : item.en}
                </span>
              </div>
            );
          })}
        </div>
      </section>
    </main>
  );
}
