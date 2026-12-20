import { useState } from "react";
import { Plus } from "lucide-react";
import {
  PRODUCT_TYPES,
  PRODUCT_TYPE_META,
  STATUS_LABELS,
  TARGET_MARKET_LABELS,
  type Product,
  type ProductStatus,
  type ProductType,
} from "../../shared/types";
import { formatDisplayPrice } from "../../shared/money";
import { ColdStartLoader } from "../ColdStartLoader";

interface ProductsListViewProps {
  lang: "ar" | "en";
  loading: boolean;
  error: string | null;
  products: Product[];
  onRetry: () => void;
  onNavigate: (path: string) => void;
}

export function ProductsListView({
  lang,
  loading,
  error,
  products,
  onRetry,
  onNavigate,
}: ProductsListViewProps) {
  const [typeFilter, setTypeFilter] = useState<ProductType | "all">("all");
  const [statusFilter, setStatusFilter] = useState<ProductStatus | "all">("all");

  if (loading) {
    return <ColdStartLoader lang={lang} onRetry={onRetry} />;
  }

  const filtered = products.filter((p) => {
    const okType = typeFilter === "all" || p.type === typeFilter;
    const okStatus = statusFilter === "all" || p.status === statusFilter;
    return okType && okStatus;
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="midad-section-heading text-[22px]">
          {lang === "ar" ? "مصنع المنتجات" : "Factory Products"}
        </h1>
        <button
          type="button"
          onClick={() => onNavigate("/app/make/new")}
          className="midad-gold-btn inline-flex cursor-pointer items-center gap-2 px-5 py-2.5 font-ui text-[12px] font-semibold"
        >
          <Plus className="h-4 w-4" />
          <span>{lang === "ar" ? "إنشاء منتج جديد" : "Create Product"}</span>
        </button>
      </div>

      {error && (
        <div className="rounded-[10px] border border-[rgba(212,175,55,0.28)] bg-[#131A28] px-4 py-3 text-[13px] text-[#E8C766]">
          {error}
        </div>
      )}

      {/* Filter bars */}
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div className="no-scrollbar flex items-center gap-2 overflow-x-auto">
          <button
            type="button"
            onClick={() => setTypeFilter("all")}
            className={`cursor-pointer rounded-[10px] px-3.5 py-1.5 font-ui text-[11px] whitespace-nowrap shrink-0 border ${
              typeFilter === "all"
                ? "border-[#D4AF37] bg-[#131A28] text-[#F2EDE3]"
                : "border-[rgba(255,255,255,0.06)] bg-[#0F1420] text-[#8A93A5]"
            }`}
          >
            {lang === "ar" ? "الكل" : "All Types"}
          </button>
          {PRODUCT_TYPES.map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTypeFilter(t)}
              className={`cursor-pointer rounded-[10px] px-3.5 py-1.5 font-ui text-[11px] whitespace-nowrap shrink-0 border ${
                typeFilter === t
                  ? "border-[#D4AF37] bg-[#131A28] text-[#F2EDE3]"
                  : "border-[rgba(255,255,255,0.06)] bg-[#0F1420] text-[#8A93A5]"
              }`}
            >
              {lang === "ar" ? PRODUCT_TYPE_META[t].labelAr : PRODUCT_TYPE_META[t].labelEn}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          {(["all", "draft", "ready", "published"] as const).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setStatusFilter(s)}
              className={`cursor-pointer rounded-[10px] px-3 py-1.5 font-ui text-[11px] whitespace-nowrap border ${
                statusFilter === s
                  ? "border-[#D4AF37] bg-[#131A28] text-[#D4AF37]"
                  : "border-[rgba(255,255,255,0.06)] bg-[#0F1420] text-[#8A93A5]"
              }`}
            >
              {s === "all"
                ? lang === "ar"
                  ? "كل الحالات"
                  : "All"
                : lang === "ar"
                  ? STATUS_LABELS[s].ar
                  : STATUS_LABELS[s].en}
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="midad-card p-8 text-center text-[13px] text-[#C9C3B6]">
          {lang === "ar"
            ? "لا توجد منتجات تطابق التصفية الحالية."
            : "No products match the selected filters."}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {filtered.map((p) => {
            const meta = PRODUCT_TYPE_META[p.type];
            const st = STATUS_LABELS[p.status];
            const mk = TARGET_MARKET_LABELS[p.targetMarket];
            return (
              <article key={p.id} className="midad-card flex flex-col justify-between p-5">
                <div>
                  <div className="mb-2 text-[11px] text-[#8A93A5]">
                    <span>{lang === "ar" ? meta.labelAr : meta.labelEn}</span>
                    <span className="mx-1.5" aria-hidden="true">·</span>
                    <span>{lang === "ar" ? mk.ar : mk.en}</span>
                    <span className="mx-1.5" aria-hidden="true">·</span>
                    <span className="text-[#D4AF37]">{lang === "ar" ? st.ar : st.en}</span>
                  </div>
                  <h2 className="font-display text-[19px] font-bold text-[#F2EDE3]">
                    {p.title}
                  </h2>
                  <p className="mt-1.5 text-[13px] text-[#C9C3B6] line-clamp-2">
                    {p.description}
                  </p>
                </div>

                <div className="mt-5 flex items-center justify-between gap-3 border-t border-[rgba(255,255,255,0.06)] pt-4">
                  <div className="tabular-nums text-[14px] font-semibold text-[#D4AF37]">
                    {formatDisplayPrice(p.priceEGPMinor || 0, "EGP", lang)}
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onNavigate(`/app/make/${p.id}`)}
                      className="cursor-pointer rounded-[10px] border border-[rgba(212,175,55,0.22)] bg-[#131A28] px-3 py-1.5 font-ui text-[11px] text-[#F2EDE3] hover:border-[#D4AF37]"
                    >
                      {lang === "ar" ? "تعديل" : "Edit"}
                    </button>
                    <button
                      type="button"
                      onClick={() => onNavigate(`/app/prepare/${p.id}`)}
                      className="cursor-pointer rounded-[10px] border border-[rgba(255,255,255,0.08)] bg-[#0F1420] px-3 py-1.5 font-ui text-[11px] text-[#C9C3B6] hover:text-[#D4AF37]"
                    >
                      {lang === "ar" ? "نشر" : "Publish"}
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
