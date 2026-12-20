import { ArrowLeft, ArrowRight, Sparkles } from "lucide-react";
import { PRODUCT_TYPE_META, STATUS_LABELS, type Product } from "../../shared/types";
import { formatDisplayPrice } from "../../shared/money";
import { ColdStartLoader } from "../ColdStartLoader";

interface TodayViewProps {
  lang: "ar" | "en";
  loading: boolean;
  error: string | null;
  summary: {
    counts: {
      productsTotal: number;
      drafts: number;
      ready: number;
      published: number;
      waitingOrders: number;
    };
    dailyDecision: string;
    dailyActionHref: string;
    recentProducts: Product[];
  } | null;
  onRetry: () => void;
  onNavigate: (path: string) => void;
  onOpenAssistant: () => void;
}

export function TodayView({
  lang,
  loading,
  error,
  summary,
  onRetry,
  onNavigate,
  onOpenAssistant,
}: TodayViewProps) {
  if (loading) {
    return <ColdStartLoader lang={lang} onRetry={onRetry} />;
  }

  const counts = summary?.counts ?? {
    productsTotal: 0,
    drafts: 0,
    ready: 0,
    published: 0,
    waitingOrders: 0,
  };

  return (
    <div className="space-y-8">
      {error && (
        <div className="rounded-[10px] border border-[rgba(212,175,55,0.28)] bg-[#131A28] px-4 py-3 text-[13px] text-[#E8C766]">
          {error}
        </div>
      )}

      {/* One decision for the day */}
      <section className="midad-panel-2 flex flex-col justify-between gap-6 p-6 md:flex-row md:items-center md:p-8">
        <div>
          <p className="font-ui text-[11px] tracking-[0.12em] text-[#D4AF37]">
            {lang === "ar" ? "قرار اليوم الواحد" : "Today's Focus"}
          </p>
          <h1 className="mt-2 font-display text-[26px] font-bold text-[#F2EDE3] md:text-[32px]">
            {summary?.dailyDecision ||
              (lang === "ar"
                ? "ابدأ بإنشاء منتجك الرقمي الأول في الاستوديو."
                : "Start creating your first digital product in the Studio.")}
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => onNavigate(summary?.dailyActionHref || "/app/make/new")}
            className="midad-gold-btn inline-flex cursor-pointer items-center gap-2 px-6 py-3 font-ui text-[12px] font-semibold whitespace-nowrap"
          >
            <span>{lang === "ar" ? "تنفيذ القرار" : "Take Action"}</span>
            {lang === "ar" ? (
              <ArrowLeft className="h-4 w-4" />
            ) : (
              <ArrowRight className="h-4 w-4" />
            )}
          </button>
          <button
            type="button"
            onClick={onOpenAssistant}
            className="inline-flex cursor-pointer items-center gap-2 rounded-[999px] border border-[rgba(212,175,55,0.24)] bg-[#0F1420] px-5 py-2.5 font-ui text-[12px] text-[#C9C3B6] hover:border-[#D4AF37] hover:text-[#F2EDE3] whitespace-nowrap"
          >
            <Sparkles className="h-4 w-4 text-[#D4AF37]" />
            <span>{lang === "ar" ? "المساعد" : "Copilot"}</span>
          </button>
        </div>
      </section>

      {/* Three numbers */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="midad-card p-6">
          <p className="font-ui text-[11px] text-[#8A93A5]">
            {lang === "ar" ? "إجمالي المنتجات" : "Total Products"}
          </p>
          <p className="mt-2 tabular-nums font-display text-[36px] font-bold text-[#F2EDE3]">
            {counts.productsTotal}
          </p>
        </div>
        <div className="midad-card p-6">
          <p className="font-ui text-[11px] text-[#8A93A5]">
            {lang === "ar" ? "إصدارات منشورة" : "Published Editions"}
          </p>
          <p className="mt-2 tabular-nums font-display text-[36px] font-bold text-[#D4AF37]">
            {counts.published}
          </p>
        </div>
        <div className="midad-card p-6">
          <p className="font-ui text-[11px] text-[#8A93A5]">
            {lang === "ar" ? "قيد الانتظار (طلبات / جاهز)" : "Waiting (Orders / Ready)"}
          </p>
          <p className="mt-2 tabular-nums font-display text-[36px] font-bold text-[#F2EDE3]">
            {counts.waitingOrders + counts.ready}
          </p>
        </div>
      </section>

      {/* What is waiting */}
      <section>
        <div className="mb-4 flex items-center justify-between">
          <h2 className="midad-section-heading text-[20px]">
            {lang === "ar" ? "الأعمال الجارية" : "In Progress"}
          </h2>
          <button
            type="button"
            onClick={() => onNavigate("/app/products")}
            className="cursor-pointer font-ui text-[12px] text-[#D4AF37] hover:text-[#E8C766]"
          >
            {lang === "ar" ? "عرض الكل" : "View All"}
          </button>
        </div>

        {(summary?.recentProducts ?? []).length === 0 ? (
          <div className="midad-card p-6 text-[13px] text-[#C9C3B6]">
            {lang === "ar"
              ? "لا توجد مسودات بعد. اضغط «تنفيذ القرار» لبدء أول منتج رقمي."
              : "No products yet. Click Take Action to create your first digital product."}
          </div>
        ) : (
          <div className="divide-y divide-[rgba(255,255,255,0.06)] midad-card overflow-hidden">
            {summary!.recentProducts.map((p) => {
              const typeMeta = PRODUCT_TYPE_META[p.type];
              const statusMeta = STATUS_LABELS[p.status];
              return (
                <div
                  key={p.id}
                  className="flex flex-wrap items-center justify-between gap-4 px-5 py-4"
                >
                  <div>
                    <h3 className="font-display text-[17px] font-bold text-[#F2EDE3]">
                      {p.title}
                    </h3>
                    <p className="mt-0.5 text-[12px] text-[#8A93A5]">
                      <span>{lang === "ar" ? typeMeta.labelAr : typeMeta.labelEn}</span>
                      <span className="mx-2" aria-hidden="true">·</span>
                      <span>{lang === "ar" ? statusMeta.ar : statusMeta.en}</span>
                      <span className="mx-2" aria-hidden="true">·</span>
                      <span className="tabular-nums text-[#D4AF37]">
                        {formatDisplayPrice(p.priceEGPMinor || 0, "EGP", lang)}
                      </span>
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onNavigate(`/app/make/${p.id}`)}
                      className="cursor-pointer rounded-[10px] border border-[rgba(212,175,55,0.22)] bg-[#131A28] px-3.5 py-2 font-ui text-[11px] text-[#F2EDE3] hover:border-[#D4AF37]"
                    >
                      {lang === "ar" ? "تحرير" : "Edit"}
                    </button>
                    <button
                      type="button"
                      onClick={() => onNavigate(`/app/prepare/${p.id}`)}
                      className="cursor-pointer rounded-[10px] border border-[rgba(255,255,255,0.08)] bg-[#0F1420] px-3.5 py-2 font-ui text-[11px] text-[#C9C3B6] hover:text-[#D4AF37]"
                    >
                      {lang === "ar" ? "النشر" : "Prepare"}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
