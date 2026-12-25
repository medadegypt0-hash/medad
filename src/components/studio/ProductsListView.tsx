import { useMemo, useState } from "react";
import { ExternalLink, Search } from "lucide-react";
import {
  PRODUCT_TYPES,
  PRODUCT_TYPE_META,
  STATUS_LABELS,
  TARGET_MARKET_LABELS,
  isPhysicalItem,
  type Product,
  type ProductStatus,
  type ProductType,
} from "../../shared/types";
import { matchesNormalizedSearch } from "../../shared/arabicSearch";
import { formatDisplayPrice } from "../../shared/money";
import { apiBulkUpdateProductStatus } from "../../lib/api";
import { ColdStartLoader } from "../ColdStartLoader";

const AMUN_STUDIO_URL = "https://amun-1.onrender.com/app/studio-v2";

interface ProductsListViewProps {
  lang: "ar" | "en";
  token?: string;
  loading: boolean;
  error: string | null;
  products: Product[];
  onRetry: () => void;
  onNavigate: (path: string) => void;
}

type SortKey = "newest" | "price_asc" | "price_desc";

export function ProductsListView({
  lang,
  token,
  loading,
  error,
  products,
  onRetry,
  onNavigate,
}: ProductsListViewProps) {
  const ar = lang === "ar";
  const [typeFilter, setTypeFilter] = useState<ProductType | "all">("all");
  const [statusFilter, setStatusFilter] = useState<ProductStatus | "all">("all");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<SortKey>("newest");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [actionBusy, setActionBusy] = useState(false);
  const [actionMsg, setActionMsg] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const list = products.filter((p) => {
      const physical = isPhysicalItem(p);
      const effectiveType: ProductType = physical ? "physical" : p.type;
      const okType = typeFilter === "all" || effectiveType === typeFilter;
      const okStatus = statusFilter === "all" || p.status === statusFilter;
      const okSearch = matchesNormalizedSearch(p, search);
      return okType && okStatus && okSearch;
    });
    const sorted = [...list];
    if (sort === "price_asc") {
      sorted.sort((a, b) => (a.priceEGPMinor || 0) - (b.priceEGPMinor || 0));
    } else if (sort === "price_desc") {
      sorted.sort((a, b) => (b.priceEGPMinor || 0) - (a.priceEGPMinor || 0));
    } else {
      sorted.sort((a, b) => String(b.updatedAt || b.createdAt || "").localeCompare(String(a.updatedAt || a.createdAt || "")));
    }
    return sorted;
  }, [products, typeFilter, statusFilter, search, sort]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const toggleSelectAll = () => {
    if (selectedIds.length === filtered.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(filtered.map((p) => p.id));
    }
  };

  const runBulkStatus = async (status: ProductStatus) => {
    if (!token || selectedIds.length === 0) return;
    if (status === "published") {
      const zeroSelected = products.filter(
        (p) => selectedIds.includes(p.id) && (p.priceEGPMinor || 0) <= 0
      );
      if (zeroSelected.length > 0 && zeroSelected.length === selectedIds.length) {
        setActionMsg(
          ar
            ? "لا يمكن نشر منتج بسعر 0.00 ج.م. عدّل السعر أولاً."
            : "Cannot publish products with 0.00 price."
        );
        return;
      }
    }
    setActionBusy(true);
    setActionMsg(null);
    try {
      const res = await apiBulkUpdateProductStatus(token, selectedIds, status);
      const skippedText =
        res.skipped.length > 0
          ? ar
            ? ` (تم تخطي ${res.skipped.length}: سعر 0.00 أو بيانات ناقصة)`
            : ` (${res.skipped.length} skipped)`
          : "";
      setActionMsg(
        ar
          ? `تم تحديث ${res.updated} منتج${skippedText}.`
          : `Updated ${res.updated} products${skippedText}.`
      );
      setSelectedIds([]);
      onRetry();
    } catch (err) {
      setActionMsg(err instanceof Error ? err.message : "فشل التحديث الجماعي.");
    } finally {
      setActionBusy(false);
    }
  };

  const runStudioMaintenance = async (
    endpoint: string,
    labelAr: string
  ) => {
    if (!token) return;
    setActionBusy(true);
    setActionMsg(null);
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setActionMsg(`${labelAr}: ${data.message || JSON.stringify(data)}`);
      onRetry();
    } catch (err) {
      setActionMsg(err instanceof Error ? err.message : `فشل: ${labelAr}`);
    } finally {
      setActionBusy(false);
    }
  };

  if (loading) {
    return <ColdStartLoader lang={lang} onRetry={onRetry} />;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="midad-section-heading text-[22px]">
          {ar ? "منتجات مداد" : "MIDAD Products"}
        </h1>
        <a
          href={AMUN_STUDIO_URL}
          target="_blank"
          rel="noreferrer"
          className="midad-gold-btn inline-flex min-h-[44px] items-center gap-2 px-5 font-ui text-[12px] font-semibold"
        >
          <ExternalLink className="h-4 w-4" />
          <span>{ar ? "إنشاء منتج في استوديو أمون" : "Create in Amun Studio"}</span>
        </a>
      </div>

      {error && (
        <div className="rounded-[10px] border border-[rgba(212,175,55,0.28)] bg-[#131A28] px-4 py-3 text-[13px] text-[#E8C766]">
          {error}
        </div>
      )}

      {actionMsg && (
        <div className="rounded-[10px] border border-[rgba(212,175,55,0.35)] bg-[#131A28] px-4 py-3 text-[13px] text-[#D4AF37]">
          {actionMsg}
        </div>
      )}

      {/* Owner catalog maintenance actions */}
      {token && (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={actionBusy}
            onClick={() => void runStudioMaintenance("/api/studio/migrate-physical", "ترحيل الملابس")}
            className="min-h-[40px] cursor-pointer rounded-[10px] border border-[rgba(212,175,55,0.25)] bg-[#0F1420] px-3.5 font-ui text-[11px] text-[#F2EDE3] hover:border-[#D4AF37]"
          >
            {ar ? "ترحيل منتجات المورد إلى «ملابس»" : "Migrate supplier items to Clothing"}
          </button>
          <button
            type="button"
            disabled={actionBusy}
            onClick={() => void runStudioMaintenance("/api/studio/cleanup-zero-drafts", "تنظيف مسودات 0.00")}
            className="min-h-[40px] cursor-pointer rounded-[10px] border border-[rgba(212,175,55,0.25)] bg-[#0F1420] px-3.5 font-ui text-[11px] text-[#F2EDE3] hover:border-[#D4AF37]"
          >
            {ar ? "تنظيف مسودات 0.00 ج.م الفارغة" : "Cleanup empty 0.00 drafts"}
          </button>
          <button
            type="button"
            disabled={actionBusy}
            onClick={() => void runStudioMaintenance("/api/studio/seed-flagship", "نشر دفتر الميزانية")}
            className="min-h-[40px] cursor-pointer rounded-[10px] border border-[rgba(212,175,55,0.35)] bg-[#131A28] px-3.5 font-ui text-[11px] text-[#D4AF37] hover:border-[#D4AF37]"
          >
            {ar ? "نشر دفتر ميزانية البيت ٢٠٢٧ (199 ج.م)" : "Seed Flagship Budget Planner"}
          </button>
        </div>
      )}

      {/* Search & Sort */}
      <div className="flex flex-col gap-3 sm:flex-row">
        <div className="relative flex-1">
          <Search
            className="pointer-events-none absolute top-1/2 h-4 w-4 -translate-y-1/2 text-[#8A93A5]"
            style={{ insetInlineStart: "12px" }}
          />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={ar ? "ابحث في المنتجات…" : "Search products…"}
            className="min-h-[42px] w-full rounded-[10px] border border-[rgba(212,175,55,0.2)] bg-[#0F1420] text-[13px] text-[#F2EDE3] placeholder:text-[#8A93A5] focus:border-[#D4AF37] focus:outline-none"
            style={{ paddingInlineStart: "36px", paddingInlineEnd: "12px" }}
          />
        </div>
        <select
          value={sort}
          onChange={(e) => setSort(e.target.value as SortKey)}
          className="min-h-[42px] rounded-[10px] border border-[rgba(212,175,55,0.2)] bg-[#0F1420] px-3 font-ui text-[12px] text-[#F2EDE3]"
        >
          <option value="newest">{ar ? "الأحدث" : "Newest"}</option>
          <option value="price_asc">{ar ? "السعر: الأقل" : "Price: Low"}</option>
          <option value="price_desc">{ar ? "السعر: الأعلى" : "Price: High"}</option>
        </select>
      </div>

      {/* Filter bars */}
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div className="no-scrollbar flex items-center gap-2 overflow-x-auto">
          <button
            type="button"
            onClick={() => setTypeFilter("all")}
            className={`min-h-[38px] cursor-pointer rounded-[10px] border px-3.5 font-ui text-[11px] whitespace-nowrap shrink-0 ${
              typeFilter === "all"
                ? "border-[#D4AF37] bg-[#131A28] text-[#F2EDE3]"
                : "border-[rgba(255,255,255,0.06)] bg-[#0F1420] text-[#8A93A5]"
            }`}
          >
            {ar ? "الكل" : "All Types"}
          </button>
          {PRODUCT_TYPES.map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTypeFilter(t)}
              className={`min-h-[38px] cursor-pointer rounded-[10px] border px-3.5 font-ui text-[11px] whitespace-nowrap shrink-0 ${
                typeFilter === t
                  ? "border-[#D4AF37] bg-[#131A28] text-[#F2EDE3]"
                  : "border-[rgba(255,255,255,0.06)] bg-[#0F1420] text-[#8A93A5]"
              }`}
            >
              {ar ? PRODUCT_TYPE_META[t].labelAr : PRODUCT_TYPE_META[t].labelEn}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(["all", "draft", "ready", "published"] as const).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setStatusFilter(s)}
              className={`min-h-[38px] cursor-pointer rounded-[10px] border px-3 font-ui text-[11px] whitespace-nowrap ${
                statusFilter === s
                  ? "border-[#D4AF37] bg-[#131A28] text-[#D4AF37]"
                  : "border-[rgba(255,255,255,0.06)] bg-[#0F1420] text-[#8A93A5]"
              }`}
            >
              {s === "all"
                ? ar
                  ? "كل الحالات"
                  : "All"
                : ar
                  ? STATUS_LABELS[s].ar
                  : STATUS_LABELS[s].en}
            </button>
          ))}
        </div>
      </div>

      {/* Bulk actions bar */}
      {token && filtered.length > 0 && (
        <div className="midad-panel-2 flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-[12px]">
          <label className="inline-flex cursor-pointer items-center gap-2 text-[#C9C3B6]">
            <input
              type="checkbox"
              checked={selectedIds.length === filtered.length && filtered.length > 0}
              onChange={toggleSelectAll}
              className="h-4 w-4 accent-[#D4AF37]"
            />
            <span>
              {ar
                ? `تحديد الكل (${selectedIds.length} محدد)`
                : `Select all (${selectedIds.length} selected)`}
            </span>
          </label>
          {selectedIds.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={actionBusy}
                onClick={() => void runBulkStatus("draft")}
                className="min-h-[36px] cursor-pointer rounded-[8px] border border-[rgba(255,255,255,0.12)] px-3 font-ui text-[11px] text-[#C9C3B6]"
              >
                {ar ? "تحويل لمسودة" : "Set Draft"}
              </button>
              <button
                type="button"
                disabled={actionBusy}
                onClick={() => void runBulkStatus("ready")}
                className="min-h-[36px] cursor-pointer rounded-[8px] border border-[rgba(212,175,55,0.28)] px-3 font-ui text-[11px] text-[#F2EDE3]"
              >
                {ar ? "جاهز للنشر" : "Set Ready"}
              </button>
              <button
                type="button"
                disabled={actionBusy}
                onClick={() => void runBulkStatus("published")}
                className="midad-gold-btn min-h-[36px] cursor-pointer px-3 font-ui text-[11px] font-semibold"
              >
                {ar ? "نشر المحدد" : "Publish Selected"}
              </button>
            </div>
          )}
        </div>
      )}

      {filtered.length === 0 ? (
        <div className="midad-card p-8 text-center text-[13px] text-[#C9C3B6]">
          {ar
            ? "لا توجد منتجات تطابق التصفية الحالية."
            : "No products match the selected filters."}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {filtered.map((p) => {
            const physical = isPhysicalItem(p);
            const meta = PRODUCT_TYPE_META[physical ? "physical" : p.type] || PRODUCT_TYPE_META.physical;
            const st = STATUS_LABELS[p.status];
            const mk = TARGET_MARKET_LABELS[p.targetMarket];
            const isZeroPrice = (p.priceEGPMinor || 0) <= 0;
            const checked = selectedIds.includes(p.id);
            return (
              <article key={p.id} className="midad-card flex flex-col justify-between p-5">
                <div>
                  <div className="mb-2 flex items-start justify-between gap-2 text-[11px] text-[#8A93A5]">
                    <div>
                      <span>{ar ? meta.labelAr : meta.labelEn}</span>
                      <span className="mx-1.5" aria-hidden="true">·</span>
                      <span>{ar ? mk.ar : mk.en}</span>
                      <span className="mx-1.5" aria-hidden="true">·</span>
                      <span className="text-[#D4AF37]">{ar ? st.ar : st.en}</span>
                    </div>
                    {token && (
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleSelect(p.id)}
                        aria-label={p.title}
                        className="h-4 w-4 shrink-0 accent-[#D4AF37]"
                      />
                    )}
                  </div>
                  <h2 className="font-display text-[19px] font-bold text-[#F2EDE3]">
                    {p.title}
                  </h2>
                  <p className="mt-1.5 line-clamp-2 text-[13px] text-[#C9C3B6]">
                    {p.description}
                  </p>
                </div>

                <div className="mt-5 flex items-center justify-between gap-3 border-t border-[rgba(255,255,255,0.06)] pt-4">
                  <div className={`tabular-nums text-[14px] font-semibold ${isZeroPrice ? "text-[#E05C5C]" : "text-[#D4AF37]"}`}>
                    {formatDisplayPrice(p.priceEGPMinor || 0, "EGP", lang)}
                    {isZeroPrice && (
                      <span className="ms-2 text-[10px]">
                        {ar ? "لا يُنشر قبل التسعير" : "Needs price"}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onNavigate(`/app/make/${p.id}`)}
                      className="min-h-[38px] cursor-pointer rounded-[10px] border border-[rgba(212,175,55,0.22)] bg-[#131A28] px-3 font-ui text-[11px] text-[#F2EDE3] hover:border-[#D4AF37]"
                    >
                      {ar ? "تعديل" : "Edit"}
                    </button>
                    <button
                      type="button"
                      onClick={() => onNavigate(`/app/prepare/${p.id}`)}
                      className="min-h-[38px] cursor-pointer rounded-[10px] border border-[rgba(255,255,255,0.08)] bg-[#0F1420] px-3 font-ui text-[11px] text-[#C9C3B6] hover:text-[#D4AF37]"
                    >
                      {ar ? "نشر" : "Publish"}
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
