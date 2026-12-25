import { useRef, useState } from "react";
import {
  BookOpen,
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
  Sparkles,
  Zap,
} from "lucide-react";
import { formatMinor } from "../shared/money";
import { isPhysicalItem, type Edition, type PublicSettings } from "../shared/types";
import {
  STORE_CATEGORIES,
  detectCategoryKey,
  matchesNormalizedSearch,
} from "../shared/arabicSearch";

const HERO_IMAGE = "/images/hero-midad.jpg";
const SERVICE_BANNER = "/images/bulk-banner.jpg";
const AMUN_STUDIO_URL = "https://amun-1.onrender.com/app/studio-v2";

interface HomeStorefrontProps {
  lang: "ar" | "en";
  editions: Edition[];
  settings: PublicSettings;
  searchQuery: string;
  wishlist: string[];
  onToggleWishlist: (slug: string) => void;
  onOpenAssistant: (prompt?: string) => void;
  onNavigate: (path: string) => void;
  onOpenCustomRequest: () => void;
}

const HERO_SLIDES = [
  {
    arTitle: "ملابس بيت وأطقم بأسعار واضحة",
    enTitle: "Clothing at Honest Prices",
    arSub:
      "قمصان نوم وبيجامات وأطقم رجالية وإصدارات رقمية منتقاة، توصيل لكل مصر والدفع للمندوب عند الاستلام للملابس.",
    enSub:
      "Nightwear, pyjamas, men's sets and curated digital editions. Delivered across Egypt with cash on delivery for clothing.",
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
    arSub: "الدفع كاش للمندوب عند الاستلام للملابس، والشحن حسب المحافظة من ٩٥ لـ ١٠٥ جنيه.",
    enSub: "Cash to the courier on delivery for clothing. Shipping by governorate, 95 to 105 EGP.",
  },
];

const AI_CHIPS = [
  { ar: "احصل على توصية ذكية", en: "Get a smart recommendation" },
  { ar: "اكتشف الأنسب لاحتياجك", en: "Find the best fit for your goal" },
  { ar: "قارن بين المنتجات", en: "Compare products" },
];

export function HomeStorefront({
  lang,
  editions,
  settings,
  searchQuery,
  wishlist,
  onToggleWishlist,
  onOpenAssistant,
  onNavigate,
  onOpenCustomRequest,
}: HomeStorefrontProps) {
  const ar = lang === "ar";
  const [slideIdx, setSlideIdx] = useState(0);
  const [activeCategory, setActiveCategory] = useState<string>("all");
  const catScrollRef = useRef<HTMLDivElement>(null);
  const featScrollRef = useRef<HTMLDivElement>(null);

  const slide = HERO_SLIDES[slideIdx];
  const scrollByDir = (el: HTMLDivElement | null, dir: 1 | -1) => {
    if (!el) return;
    const sign = ar ? -dir : dir;
    el.scrollBy({ left: sign * 300, behavior: "smooth" });
  };

  const categoryCounts = STORE_CATEGORIES.reduce<Record<string, number>>((acc, cat) => {
    acc[cat.key] = editions.filter((ed) => detectCategoryKey(ed) === cat.key).length;
    return acc;
  }, {});

  const flagshipEdition =
    editions.find((ed) => ed.flagship || ed.slug === "home-budget-planner-2027") ||
    editions.find((ed) => !isPhysicalItem(ed));

  const filteredEditions = editions.filter((ed) => {
    if (!matchesNormalizedSearch(ed, searchQuery)) return false;
    if (activeCategory !== "all" && detectCategoryKey(ed) !== activeCategory) return false;
    return true;
  });

  const trustItems = [
    { icon: Zap, ar: "توصيل ٣-٥ أيام", en: "3-5 Day Delivery" },
    { icon: ShieldCheck, ar: "الدفع عند الاستلام", en: "Cash on Delivery" },
    { icon: RefreshCcw, ar: "تأكيد المقاس بالتليفون", en: "Size Confirmed by Phone" },
    { icon: Headphones, ar: "دعم بالعربي", en: "Arabic Support" },
    { icon: FileCheck2, ar: "توصيل لكل مصر", en: "Delivery Across Egypt" },
  ];

  const quickEmptyCategories = STORE_CATEGORIES.slice(0, 3);

  return (
    <main className="w-full bg-[#070A12]">
      {/* 1. Cinematic hero: 16:9 desktop, 4:5 phones */}
      <section className="relative w-full overflow-hidden border-b border-[rgba(212,175,55,0.18)]">
        <div className="relative aspect-[4/5] w-full md:aspect-[16/9] md:max-h-[620px]">
          <img
            src={HERO_IMAGE}
            alt={ar ? "متجر مداد للملابس والإصدارات الرقمية" : "MIDAD store"}
            className="h-full w-full object-cover object-center"
          />
          <div
            className="absolute inset-0"
            style={{
              background: ar
                ? "linear-gradient(270deg, rgba(7,10,18,0.95) 0%, rgba(7,10,18,0.78) 45%, rgba(7,10,18,0.28) 100%)"
                : "linear-gradient(90deg, rgba(7,10,18,0.95) 0%, rgba(7,10,18,0.78) 45%, rgba(7,10,18,0.28) 100%)",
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
                className="font-display text-[30px] font-bold leading-[1.35] tracking-tight text-[#F2EDE3] sm:text-[38px] lg:text-[42px]"
                style={{ textWrap: "balance" }}
              >
                {ar ? slide.arTitle : slide.enTitle}
              </h1>

              <p className="mt-3 max-w-[46ch] text-[14px] leading-[1.8] text-[#C9C3B6]">
                {ar ? slide.arSub : slide.enSub}
              </p>

              <div className="mt-6 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => onNavigate("/products")}
                  className="midad-gold-btn inline-flex min-h-[46px] cursor-pointer items-center gap-2 px-7 font-ui text-[13px] font-semibold whitespace-nowrap shrink-0"
                >
                  <span>{ar ? "تصفّح كل المنتجات" : "Explore Products"}</span>
                </button>
              </div>

              <div className="mt-7 flex flex-wrap items-center gap-x-6 gap-y-2.5 text-[12px] text-[#C9C3B6]">
                <div className="inline-flex items-center gap-2">
                  <Zap className="h-[18px] w-[18px] shrink-0 text-[#D4AF37]" />
                  <span>{ar ? "توصيل ٣-٥ أيام عمل" : "3-5 working days"}</span>
                </div>
                <div className="inline-flex items-center gap-2">
                  <Layers className="h-[18px] w-[18px] shrink-0 text-[#D4AF37]" />
                  <span>{ar ? "الدفع عند الاستلام" : "Cash on delivery"}</span>
                </div>
                <div className="inline-flex items-center gap-2">
                  <CreditCard className="h-[18px] w-[18px] shrink-0 text-[#D4AF37]" />
                  <span>{ar ? "شحن حسب المحافظة" : "Shipping by governorate"}</span>
                </div>
              </div>
            </div>
          </div>

          <div className="absolute bottom-5 inset-x-0 flex items-center justify-center gap-2.5">
            {HERO_SLIDES.map((_, i) => (
              <button
                key={i}
                type="button"
                aria-label={`${ar ? "شريحة" : "Slide"} ${i + 1}`}
                onClick={() => setSlideIdx(i)}
                className={`h-2.5 cursor-pointer rounded-[999px] transition-all ${
                  slideIdx === i
                    ? "w-8 bg-[#D4AF37]"
                    : "w-2.5 bg-[#F2EDE3]/35 hover:bg-[#F2EDE3]/60"
                }`}
              />
            ))}
          </div>
        </div>
      </section>

      {/* 2. Flagship Digital Product Spotlight */}
      {flagshipEdition && (
        <section className="mx-auto max-w-[1280px] px-4 pt-10 sm:px-5">
          <div className="midad-card grid overflow-hidden border-[rgba(212,175,55,0.4)] md:grid-cols-12">
            <div className="relative bg-[#131A28] md:col-span-5">
              <img
                src={flagshipEdition.coverImageUrl || "/images/budget-cover.jpg"}
                alt={ar ? flagshipEdition.title : flagshipEdition.titleEn || flagshipEdition.title}
                className="aspect-[4/5] h-full w-full object-cover md:max-h-[420px]"
              />
            </div>
            <div className="flex flex-col justify-center p-6 md:col-span-7 md:p-10">
              <div className="mb-2 inline-flex items-center gap-2 text-[11px] font-ui font-semibold text-[#D4AF37]">
                <BookOpen className="h-4 w-4" />
                <span>{ar ? "الإصدار الرقمي الرئيسي" : "Flagship Digital Edition"}</span>
              </div>
              <h2 className="font-display text-[24px] font-bold leading-snug text-[#F2EDE3] md:text-[32px]">
                {ar ? flagshipEdition.title : flagshipEdition.titleEn || flagshipEdition.title}
              </h2>
              <p className="mt-3 text-[14px] leading-[1.85] text-[#C9C3B6]">
                {flagshipEdition.subtitle || flagshipEdition.description}
              </p>
              <div className="mt-5 flex flex-wrap items-center gap-4">
                <span className="tabular-nums text-[24px] font-bold text-[#D4AF37]">
                  {formatMinor(flagshipEdition.priceEGPMinor, "EGP")} ج.م
                </span>
                <button
                  type="button"
                  onClick={() => onNavigate(`/p/${flagshipEdition.slug}`)}
                  className="midad-gold-btn min-h-[46px] cursor-pointer px-7 font-ui text-[13px] font-semibold"
                >
                  {ar ? "اشترِ الآن" : "Buy Now"}
                </button>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* 3. AI Band */}
      <section className="mx-auto max-w-[1280px] px-4 pt-8 sm:px-5">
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
                {ar ? "مساعد مداد الذكي" : "MIDAD Smart Assistant"}
              </h2>
              <p className="mt-1 text-[13px] text-[#C9C3B6]">
                {ar
                  ? "اسأل عن أي منتج، وسيقترح الأنسب لاحتياجك"
                  : "Ask about any product to find the best match for your needs."}
              </p>
              <div className="mt-3 flex flex-wrap gap-2" data-testid="ai-band-chips">
                {AI_CHIPS.map((chip) => (
                  <button
                    key={chip.ar}
                    type="button"
                    data-ai-chip="true"
                    onClick={() => onOpenAssistant(ar ? chip.ar : chip.en)}
                    className="min-h-[38px] cursor-pointer rounded-[999px] border border-[rgba(212,175,55,0.22)] bg-[#0F1420] px-3.5 py-1.5 font-ui text-[11px] text-[#C9C3B6] transition-colors hover:border-[#D4AF37] hover:text-[#F2EDE3] whitespace-nowrap"
                  >
                    {ar ? chip.ar : chip.en}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="shrink-0">
            <button
              type="button"
              onClick={() => onOpenAssistant()}
              className="midad-gold-btn inline-flex min-h-[44px] cursor-pointer items-center gap-2 px-6 font-ui text-[12px] font-semibold whitespace-nowrap shrink-0"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>{ar ? "ابدأ المحادثة الآن" : "Start Chat"}</span>
            </button>
          </div>
        </div>
      </section>

      {/* 4. Category rail with real local photography & live counts */}
      <section className="mx-auto max-w-[1280px] px-4 pt-12 sm:px-5">
        <div className="mb-5 flex items-center justify-between gap-4">
          <h2 className="midad-section-heading text-[20px] md:text-[22px]">
            {ar ? "تصفح حسب الفئة" : "Browse by Category"}
          </h2>
          <div className="hidden items-center gap-2 md:flex">
            <button
              type="button"
              aria-label={ar ? "السابق" : "Previous"}
              onClick={() => scrollByDir(catScrollRef.current, -1)}
              className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-[10px] border border-[rgba(212,175,55,0.18)] bg-[#0F1420] text-[#D4AF37] hover:border-[#D4AF37]"
            >
              {ar ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
            </button>
            <button
              type="button"
              aria-label={ar ? "التالي" : "Next"}
              onClick={() => scrollByDir(catScrollRef.current, 1)}
              className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-[10px] border border-[rgba(212,175,55,0.18)] bg-[#0F1420] text-[#D4AF37] hover:border-[#D4AF37]"
            >
              {ar ? <ChevronLeft className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
            </button>
          </div>
        </div>

        <div
          ref={catScrollRef}
          className="no-scrollbar flex gap-4 overflow-x-auto pb-2 snap-x snap-mandatory"
        >
          {STORE_CATEGORIES.map((cat) => {
            const selected = activeCategory === cat.key;
            const count = categoryCounts[cat.key] || 0;
            return (
              <button
                key={cat.key}
                type="button"
                onClick={() => setActiveCategory(selected ? "all" : cat.key)}
                className="group flex w-[144px] shrink-0 snap-start cursor-pointer flex-col items-center sm:w-[172px]"
              >
                <div
                  className={`relative aspect-square w-full overflow-hidden rounded-[14px] border bg-[#0F1420] transition-colors ${
                    selected
                      ? "border-[#D4AF37]"
                      : "border-[rgba(212,175,55,0.18)] group-hover:border-[#D4AF37]/60"
                  }`}
                >
                  <img
                    src={cat.image}
                    alt={ar ? cat.ar : cat.en}
                    loading="lazy"
                    className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                  />
                </div>
                <span className="mt-2.5 text-center font-ui text-[12px] font-semibold text-[#F2EDE3]">
                  {ar ? cat.ar : cat.en}
                </span>
                <span className="mt-0.5 tabular-nums text-[11px] text-[#8A93A5]">
                  {count} {ar ? "منتج" : "items"}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* 5. Featured Row */}
      <section id="products" className="mx-auto max-w-[1280px] px-4 pt-12 sm:px-5">
        <div className="mb-5 flex items-center justify-between gap-4">
          <h2 className="midad-section-heading text-[20px] md:text-[22px]">
            {ar ? "إصدارات ومنتجات مختارة" : "Featured Products"}
          </h2>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() =>
                onNavigate(
                  activeCategory !== "all" ? `/products?cat=${activeCategory}` : "/products"
                )
              }
              className="min-h-[40px] cursor-pointer font-ui text-[12px] font-semibold text-[#D4AF37] underline underline-offset-4 hover:text-[#E8C766]"
            >
              {ar ? "عرض الكل" : "View all"}
            </button>
            <div className="hidden items-center gap-2 md:flex">
              <button
                type="button"
                aria-label={ar ? "السابق" : "Previous"}
                onClick={() => scrollByDir(featScrollRef.current, -1)}
                className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-[10px] border border-[rgba(212,175,55,0.18)] bg-[#0F1420] text-[#D4AF37] hover:border-[#D4AF37]"
              >
                {ar ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
              </button>
              <button
                type="button"
                aria-label={ar ? "التالي" : "Next"}
                onClick={() => scrollByDir(featScrollRef.current, 1)}
                className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-[10px] border border-[rgba(212,175,55,0.18)] bg-[#0F1420] text-[#D4AF37] hover:border-[#D4AF37]"
              >
                {ar ? <ChevronLeft className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
              </button>
            </div>
          </div>
        </div>

        {filteredEditions.length > 0 ? (
          <div
            ref={featScrollRef}
            className="no-scrollbar flex gap-4 overflow-x-auto pb-3 snap-x snap-mandatory"
          >
            {filteredEditions.slice(0, 12).map((ed) => {
              const saved = wishlist.includes(ed.slug);
              const physical = isPhysicalItem(ed);
              const mode = settings.currencyMode || "EGP";
              const egpText = `${formatMinor(ed.priceEGPMinor, "EGP")} ج.م`;
              const usdText =
                ed.priceUSDMinor > 0 ? `$${formatMinor(ed.priceUSDMinor, "USD")}` : null;
              return (
                <article
                  key={ed.slug}
                  className="midad-card flex w-[72vw] max-w-[290px] shrink-0 snap-start flex-col overflow-hidden md:w-[calc(25%-12px)]"
                >
                  <div className="relative aspect-[4/5] w-full overflow-hidden bg-[#131A28]">
                    <button
                      type="button"
                      onClick={() => onNavigate(`/p/${ed.slug}`)}
                      className="block h-full w-full cursor-pointer text-start"
                    >
                      <img
                        src={
                          ed.coverImageUrl ||
                          (physical ? "/images/cat-daywear.jpg" : "/images/cat-digital.jpg")
                        }
                        alt={ar ? ed.title : ed.titleEn || ed.title}
                        loading="lazy"
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover transition-transform duration-300 hover:scale-[1.03]"
                      />
                    </button>
                    <button
                      type="button"
                      onClick={() => onToggleWishlist(ed.slug)}
                      aria-label={ar ? "حفظ في المفضلة" : "Toggle wishlist"}
                      className="absolute top-2.5 flex h-11 w-11 cursor-pointer items-center justify-center rounded-full border border-[rgba(212,175,55,0.28)] bg-[#070A12]/80 text-[#F2EDE3] hover:border-[#D4AF37]"
                      style={{ insetInlineEnd: "10px" }}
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
                        {ar ? ed.title : ed.titleEn || ed.title}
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
                        onClick={() => onNavigate(`/p/${ed.slug}`)}
                        className="midad-gold-btn min-h-[42px] cursor-pointer px-4 font-ui text-[12px] font-semibold whitespace-nowrap"
                      >
                        {ar ? "اشترِ الآن" : "Buy Now"}
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <div className="midad-card flex flex-col items-start justify-between gap-4 p-6 md:p-8">
            <div>
              <h3 className="font-display text-[20px] font-bold text-[#F2EDE3]">
                {ar ? "لا توجد نتائج مطابقة حالياً" : "No matching results yet"}
              </h3>
              <p className="mt-1 text-[13px] text-[#C9C3B6]">
                {ar
                  ? "جرّب تصفح أحد الأقسام التالية أو افتح مصنع أمون لإضافة إصدار جديد."
                  : "Browse one of the categories below or open Amun Studio to create a new edition."}
              </p>
            </div>
            <div className="flex flex-wrap gap-2.5">
              {quickEmptyCategories.map((cat) => (
                <button
                  key={cat.key}
                  type="button"
                  onClick={() => setActiveCategory(cat.key)}
                  className="midad-gold-btn min-h-[44px] cursor-pointer px-5 font-ui text-[12px] font-semibold"
                >
                  {ar ? cat.ar : cat.en}
                </button>
              ))}
              <a
                href={AMUN_STUDIO_URL}
                target="_blank"
                rel="noreferrer"
                className="inline-flex min-h-[44px] items-center rounded-[999px] border border-[rgba(212,175,55,0.35)] px-5 font-ui text-[12px] text-[#F2EDE3] hover:border-[#D4AF37]"
              >
                {ar ? "إنشاء منتج في أمون" : "Create in Amun"}
              </a>
            </div>
          </div>
        )}
      </section>

      {/* 6. Bulk Orders Banner */}
      <section id="custom" className="mx-auto max-w-[1280px] px-4 pt-12 sm:px-5">
        <div className="midad-card grid overflow-hidden md:grid-cols-2 items-stretch">
          <div className="relative aspect-[16/9] md:aspect-auto md:min-h-[300px]">
            <img
              src={SERVICE_BANNER}
              alt={ar ? "طلبات الجملة للمحلات والفنادق" : "Bulk orders for shops and hotels"}
              loading="lazy"
              className="h-full w-full object-cover"
            />
          </div>
          <div className="flex flex-col justify-center p-6 md:p-10">
            <h2 className="font-display text-[24px] font-bold text-[#F2EDE3] md:text-[28px]">
              {ar ? "طلبات الجملة والمحلات" : "Bulk Orders for Shops and Hotels"}
            </h2>
            <p className="mt-3 text-[14px] leading-[1.8] text-[#C9C3B6]">
              {ar
                ? "عندنا طلبات بالجملة وأطقم كاملة للمحلات والفنادق والمناسبات، بأسعار ومواعيد تسليم متفق عليها قبل الشحن."
                : "Bulk orders and full sets for shops, hotels and occasions, with prices and delivery dates agreed before shipping."}
            </p>
            <div className="mt-6">
              <button
                type="button"
                onClick={onOpenCustomRequest}
                className="midad-gold-btn min-h-[46px] cursor-pointer px-6 font-ui text-[12px] font-semibold whitespace-nowrap"
              >
                {ar ? "اطلب عرض جملة" : "Request a Bulk Quote"}
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* 7. Trust bar */}
      <section
        id="trust"
        className="mt-14 border-t border-[rgba(212,175,55,0.18)] bg-[#070A12]"
        data-testid="trust-bar"
      >
        <div className="mx-auto grid min-h-[84px] max-w-[1280px] grid-cols-2 gap-4 px-4 py-5 sm:grid-cols-3 sm:px-5 lg:grid-cols-5">
          {trustItems.map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.ar}
                data-trust-item="true"
                className="flex items-center justify-center gap-2.5 text-[13px] text-[#F2EDE3]"
              >
                <Icon className="h-[18px] w-[18px] shrink-0 text-[#D4AF37]" />
                <span className="whitespace-nowrap">{ar ? item.ar : item.en}</span>
              </div>
            );
          })}
        </div>
      </section>
    </main>
  );
}
