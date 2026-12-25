import { useMemo, useState } from "react";
import { Heart, Search, SlidersHorizontal, X } from "lucide-react";
import { formatMinor } from "../shared/money";
import {
  CLOTHING_SIZES,
  PRODUCT_TYPE_META,
  isPhysicalItem,
  type Edition,
  type PublicSettings,
} from "../shared/types";
import {
  STORE_CATEGORIES,
  detectCategoryKey,
  matchesNormalizedSearch,
} from "../shared/arabicSearch";

interface ProductsCatalogPageProps {
  lang: "ar" | "en";
  editions: Edition[];
  settings: PublicSettings;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  initialCategory?: string;
  wishlist: string[];
  onToggleWishlist: (slug: string) => void;
  onNavigate: (path: string) => void;
}

type SortKey = "newest" | "price_asc" | "price_desc";
type TypeFilter = "all" | "physical" | "digital";
type PriceFilter = "all" | "under_300" | "300_700" | "over_700";

const PAGE_SIZE = 12;

export function ProductsCatalogPage({
  lang,
  editions,
  settings,
  searchQuery,
  onSearchChange,
  initialCategory = "all",
  wishlist,
  onToggleWishlist,
  onNavigate,
}: ProductsCatalogPageProps) {
  const ar = lang === "ar";
  const [category, setCategory] = useState<string>(initialCategory || "all");
  const [typeFilter, setTypeFilter] = useState<TypeFilter>("all");
  const [sizeFilter, setSizeFilter] = useState<string>("all");
  const [priceFilter, setPriceFilter] = useState<PriceFilter>("all");
  const [sort, setSort] = useState<SortKey>("newest");
  const [page, setPage] = useState(1);
  const [filtersOpen, setFiltersOpen] = useState(false);

  const resetPage = () => setPage(1);

  const filtered = useMemo(() => {
    const list = editions.filter((ed) => {
      if (!matchesNormalizedSearch(ed, searchQuery)) return false;

      const physical = isPhysicalItem(ed);
      if (typeFilter === "physical" && !physical) return false;
      if (typeFilter === "digital" && physical) return false;

      if (category !== "all" && detectCategoryKey(ed) !== category) return false;

      if (sizeFilter !== "all") {
        if (!physical) return false;
        const sizes: string[] = ed.sizes && ed.sizes.length > 0 ? ed.sizes : [...CLOTHING_SIZES];
        if (!sizes.includes(sizeFilter)) return false;
      }

      if (priceFilter === "under_300" && ed.priceEGPMinor >= 30000) return false;
      if (
        priceFilter === "300_700" &&
        (ed.priceEGPMinor < 30000 || ed.priceEGPMinor > 70000)
      ) {
        return false;
      }
      if (priceFilter === "over_700" && ed.priceEGPMinor <= 70000) return false;

      return true;
    });

    const sorted = [...list];
    if (sort === "price_asc") {
      sorted.sort((a, b) => a.priceEGPMinor - b.priceEGPMinor);
    } else if (sort === "price_desc") {
      sorted.sort((a, b) => b.priceEGPMinor - a.priceEGPMinor);
    } else {
      sorted.sort((a, b) => {
        if (Boolean(b.flagship) !== Boolean(a.flagship)) {
          return b.flagship ? 1 : -1;
        }
        return String(b.createdAt || "").localeCompare(String(a.createdAt || ""));
      });
    }
    return sorted;
  }, [editions, searchQuery, typeFilter, category, sizeFilter, priceFilter, sort]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageItems = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const hasActiveFilters =
    category !== "all" ||
    typeFilter !== "all" ||
    sizeFilter !== "all" ||
    priceFilter !== "all" ||
    Boolean(searchQuery.trim());

  const clearAll = () => {
    setCategory("all");
    setTypeFilter("all");
    setSizeFilter("all");
    setPriceFilter("all");
    onSearchChange("");
    setPage(1);
  };

  const quickCategories = STORE_CATEGORIES.slice(0, 3);

  return (
    <main className="mx-auto w-full max-w-[1280px] px-4 py-8 sm:px-5">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="midad-section-heading text-[24px] md:text-[30px]">
            {ar ? "كل المنتجات" : "All Products"}
          </h1>
          <p className="mt-1 text-[13px] text-[#8A93A5]">
            <span className="tabular-nums">{filtered.length}</span>{" "}
            {ar ? "منتج متاح" : "items available"}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setFiltersOpen((v) => !v)}
            className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-[10px] border border-[rgba(212,175,55,0.28)] bg-[#0F1420] px-4 font-ui text-[12px] text-[#F2EDE3] hover:border-[#D4AF37] md:hidden"
          >
            <SlidersHorizontal className="h-4 w-4 text-[#D4AF37]" />
            <span>{ar ? "تصفية" : "Filters"}</span>
          </button>

          <select
            aria-label={ar ? "ترتيب المنتجات" : "Sort products"}
            value={sort}
            onChange={(e) => {
              setSort(e.target.value as SortKey);
              resetPage();
            }}
            className="min-h-[44px] rounded-[10px] border border-[rgba(212,175,55,0.25)] bg-[#0F1420] px-3 font-ui text-[12px] text-[#F2EDE3] focus:border-[#D4AF37] focus:outline-none"
          >
            <option value="newest">{ar ? "الأحدث" : "Newest"}</option>
            <option value="price_asc">{ar ? "السعر: الأقل للأعلى" : "Price: Low to High"}</option>
            <option value="price_desc">{ar ? "السعر: الأعلى للأقل" : "Price: High to Low"}</option>
          </select>
        </div>
      </div>

      {/* Mobile-visible search input */}
      <div className="relative mb-5">
        <Search
          className="pointer-events-none absolute top-1/2 h-4 w-4 -translate-y-1/2 text-[#8A93A5]"
          style={{ insetInlineStart: "14px" }}
        />
        <input
          type="search"
          value={searchQuery}
          onChange={(e) => {
            onSearchChange(e.target.value);
            resetPage();
          }}
          placeholder={
            ar
              ? "ابحث بالاسم أو النوع (مثلاً: بيجامة، قميص نوم، دفتر ميزانية)…"
              : "Search by name or category…"
          }
          className="min-h-[46px] w-full rounded-[999px] border border-[rgba(212,175,55,0.22)] bg-[#0F1420] text-[13px] text-[#F2EDE3] placeholder:text-[#8A93A5] focus:border-[#D4AF37] focus:outline-none"
          style={{ paddingInlineStart: "42px", paddingInlineEnd: "42px" }}
        />
        {searchQuery && (
          <button
            type="button"
            onClick={() => {
              onSearchChange("");
              resetPage();
            }}
            aria-label={ar ? "مسح البحث" : "Clear search"}
            className="absolute top-1/2 flex h-9 w-9 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full text-[#8A93A5] hover:text-[#F2EDE3]"
            style={{ insetInlineEnd: "6px" }}
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Filter panel */}
      <div
        className={`midad-card mb-6 space-y-4 p-4 md:block ${
          filtersOpen ? "block" : "hidden"
        }`}
      >
        {/* Type filter */}
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-ui text-[11px] text-[#8A93A5] me-1">
            {ar ? "النوع:" : "Type:"}
          </span>
          {(
            [
              { key: "all", ar: "الكل", en: "All" },
              { key: "physical", ar: "ملابس", en: "Clothing" },
              { key: "digital", ar: "إصدارات رقمية", en: "Digital" },
            ] as Array<{ key: TypeFilter; ar: string; en: string }>
          ).map((opt) => (
            <button
              key={opt.key}
              type="button"
              onClick={() => {
                setTypeFilter(opt.key);
                if (opt.key === "digital") setSizeFilter("all");
                resetPage();
              }}
              className={`min-h-[40px] cursor-pointer rounded-[999px] border px-4 font-ui text-[12px] transition-colors ${
                typeFilter === opt.key
                  ? "border-[#D4AF37] bg-[#D4AF37] font-semibold text-[#070A12]"
                  : "border-[rgba(212,175,55,0.22)] bg-[#131A28] text-[#C9C3B6] hover:border-[#D4AF37]"
              }`}
            >
              {ar ? opt.ar : opt.en}
            </button>
          ))}
        </div>

        {/* Category chips */}
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-ui text-[11px] text-[#8A93A5] me-1">
            {ar ? "القسم:" : "Category:"}
          </span>
          <button
            type="button"
            onClick={() => {
              setCategory("all");
              resetPage();
            }}
            className={`min-h-[40px] cursor-pointer rounded-[999px] border px-3.5 font-ui text-[12px] ${
              category === "all"
                ? "border-[#D4AF37] text-[#D4AF37]"
                : "border-[rgba(255,255,255,0.08)] text-[#C9C3B6] hover:border-[#D4AF37]/60"
            }`}
          >
            {ar ? "الكل" : "All"}
          </button>
          {STORE_CATEGORIES.map((cat) => (
            <button
              key={cat.key}
              type="button"
              onClick={() => {
                setCategory(category === cat.key ? "all" : cat.key);
                resetPage();
              }}
              className={`min-h-[40px] cursor-pointer rounded-[999px] border px-3.5 font-ui text-[12px] ${
                category === cat.key
                  ? "border-[#D4AF37] text-[#D4AF37]"
                  : "border-[rgba(255,255,255,0.08)] text-[#C9C3B6] hover:border-[#D4AF37]/60"
              }`}
            >
              {ar ? cat.ar : cat.en}
            </button>
          ))}
        </div>

        {/* Price + Size row */}
        <div className="flex flex-wrap items-center gap-3">
          <select
            aria-label={ar ? "السعر" : "Price range"}
            value={priceFilter}
            onChange={(e) => {
              setPriceFilter(e.target.value as PriceFilter);
              resetPage();
            }}
            className="min-h-[42px] rounded-[10px] border border-[rgba(212,175,55,0.2)] bg-[#131A28] px-3 font-ui text-[12px] text-[#F2EDE3] focus:border-[#D4AF37] focus:outline-none"
          >
            <option value="all">{ar ? "كل الأسعار" : "Any price"}</option>
            <option value="under_300">{ar ? "أقل من ٣٠٠ ج.م" : "Under 300 EGP"}</option>
            <option value="300_700">{ar ? "٣٠٠ – ٧٠٠ ج.م" : "300 – 700 EGP"}</option>
            <option value="over_700">{ar ? "أكثر من ٧٠٠ ج.م" : "Over 700 EGP"}</option>
          </select>

          {typeFilter !== "digital" && (
            <select
              aria-label={ar ? "المقاس" : "Size"}
              value={sizeFilter}
              onChange={(e) => {
                setSizeFilter(e.target.value);
                resetPage();
              }}
              className="min-h-[42px] rounded-[10px] border border-[rgba(212,175,55,0.2)] bg-[#131A28] px-3 font-ui text-[12px] text-[#F2EDE3] focus:border-[#D4AF37] focus:outline-none"
            >
              <option value="all">{ar ? "كل المقاسات" : "All sizes"}</option>
              {CLOTHING_SIZES.map((sz) => (
                <option key={sz} value={sz}>
                  {sz}
                </option>
              ))}
            </select>
          )}

          {hasActiveFilters && (
            <button
              type="button"
              onClick={clearAll}
              className="min-h-[42px] cursor-pointer px-3 font-ui text-[12px] text-[#D4AF37] underline underline-offset-4"
            >
              {ar ? "مسح الكل" : "Clear all"}
            </button>
          )}
        </div>
      </div>

      {/* Product Grid: 2 cols phone, 3 tablet, 4 desktop */}
      {pageItems.length > 0 ? (
        <>
          <div className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 lg:grid-cols-4">
            {pageItems.map((ed) => {
              const saved = wishlist.includes(ed.slug);
              const physical = isPhysicalItem(ed);
              const meta = PRODUCT_TYPE_META[ed.type] || PRODUCT_TYPE_META.physical;
              const mode = settings.currencyMode || "EGP";
              const egpText = `${formatMinor(ed.priceEGPMinor, "EGP")} ج.م`;
              const usdText =
                ed.priceUSDMinor > 0 ? `$${formatMinor(ed.priceUSDMinor, "USD")}` : null;

              return (
                <article
                  key={ed.slug}
                  className="midad-card flex flex-col overflow-hidden"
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

                    <span
                      className="pointer-events-none absolute top-2.5 rounded-[999px] border border-[rgba(212,175,55,0.4)] bg-[#070A12]/85 px-2.5 py-1 font-ui text-[10px] text-[#D4AF37]"
                      style={{ insetInlineStart: "8px" }}
                    >
                      {physical ? (ar ? "ملابس" : "Clothing") : ar ? meta.labelAr : meta.labelEn}
                    </span>

                    <button
                      type="button"
                      onClick={() => onToggleWishlist(ed.slug)}
                      aria-label={ar ? "حفظ في المفضلة" : "Save to wishlist"}
                      className="absolute top-2 flex h-11 w-11 cursor-pointer items-center justify-center rounded-full border border-[rgba(212,175,55,0.28)] bg-[#070A12]/80 text-[#F2EDE3] hover:border-[#D4AF37]"
                      style={{ insetInlineEnd: "8px" }}
                    >
                      <Heart
                        className={`h-4 w-4 ${saved ? "fill-[#D4AF37] text-[#D4AF37]" : ""}`}
                      />
                    </button>
                  </div>

                  <div className="flex flex-1 flex-col justify-between p-3 sm:p-4">
                    <button
                      type="button"
                      onClick={() => onNavigate(`/p/${ed.slug}`)}
                      className="cursor-pointer text-start"
                    >
                      <h2 className="line-clamp-2 font-display text-[15px] font-bold leading-snug text-[#F2EDE3] hover:text-[#D4AF37] sm:text-[17px]">
                        {ar ? ed.title : ed.titleEn || ed.title}
                      </h2>
                    </button>

                    <div className="mt-3 flex flex-col gap-2.5 sm:mt-4">
                      <div className="tabular-nums">
                        {mode === "USD" && usdText ? (
                          <span className="text-[15px] font-semibold text-[#D4AF37]">
                            {usdText}
                          </span>
                        ) : mode === "both" && usdText ? (
                          <div className="leading-tight">
                            <span className="text-[15px] font-semibold text-[#D4AF37]">
                              {egpText}
                            </span>
                            <span className="ms-2 text-[11px] text-[#8A93A5]">{usdText}</span>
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
                        className="midad-gold-btn min-h-[44px] w-full cursor-pointer px-3 font-ui text-[12px] font-semibold whitespace-nowrap"
                      >
                        {ar ? "اشترِ الآن" : "Buy Now"}
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>

          {totalPages > 1 && (
            <div className="mt-8 flex items-center justify-center gap-2">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="min-h-[44px] cursor-pointer rounded-[10px] border border-[rgba(212,175,55,0.28)] bg-[#0F1420] px-4 font-ui text-[12px] text-[#F2EDE3] disabled:opacity-40"
              >
                {ar ? "السابق" : "Previous"}
              </button>
              <span className="px-3 font-ui text-[12px] text-[#C9C3B6] tabular-nums">
                {safePage} / {totalPages}
              </span>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="min-h-[44px] cursor-pointer rounded-[10px] border border-[rgba(212,175,55,0.28)] bg-[#0F1420] px-4 font-ui text-[12px] text-[#F2EDE3] disabled:opacity-40"
              >
                {ar ? "التالي" : "Next"}
              </button>
            </div>
          )}
        </>
      ) : (
        <div className="midad-card p-8 text-center">
          <h2 className="font-display text-[22px] font-bold text-[#F2EDE3]">
            {ar ? "لا توجد نتائج مطابقة" : "No matching results"}
          </h2>
          <p className="mt-2 text-[13px] text-[#C9C3B6]">
            {ar
              ? "جرّب كلمة بحث أبسط أو اختر أحد الأقسام التالية:"
              : "Try a shorter keyword or browse one of these categories:"}
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
            {quickCategories.map((cat) => (
              <button
                key={cat.key}
                type="button"
                onClick={() => {
                  onSearchChange("");
                  setTypeFilter("all");
                  setSizeFilter("all");
                  setPriceFilter("all");
                  setCategory(cat.key);
                  setPage(1);
                }}
                className="midad-gold-btn min-h-[44px] cursor-pointer px-5 font-ui text-[12px] font-semibold"
              >
                {ar ? cat.ar : cat.en}
              </button>
            ))}
          </div>
        </div>
      )}
    </main>
  );
}
