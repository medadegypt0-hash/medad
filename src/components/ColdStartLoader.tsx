import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";

interface ColdStartLoaderProps {
  lang: "ar" | "en";
  onRetry?: () => void;
  failed?: boolean;
  errorMessage?: string;
  /** Which page shape to hold open while the data arrives. */
  variant?: "default" | "catalog";
}

export function ColdStartLoader({
  lang,
  onRetry,
  failed = false,
  errorMessage,
  variant = "default",
}: ColdStartLoaderProps) {
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    if (failed) return;
    const t = window.setInterval(() => setElapsed((s) => s + 1), 1000);
    return () => window.clearInterval(t);
  }, [failed]);

  const showWakeup = elapsed >= 8 && !failed;
  const showTimeoutFail = elapsed >= 75 || failed;

  // The grid holds its shape from the first paint: an empty catalogue area for two seconds
  // reads as a broken store, and the old 2s blank delay was exactly that gap.
  if (variant === "catalog" && !failed) {
    return (
      <main
        className="mx-auto w-full max-w-[1280px] px-4 py-8 sm:px-5"
        role="status"
        aria-live="polite"
        aria-busy="true"
      >
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
          <div>
            <div className="midad-skeleton h-8 w-48 rounded-[10px]" />
            <div className="midad-skeleton mt-2 h-4 w-24 rounded-[8px]" />
          </div>
          <div className="midad-skeleton h-[44px] w-[120px] rounded-[10px]" />
        </div>
        <div className="midad-skeleton mb-5 h-[46px] w-full rounded-[999px]" />
        <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="midad-card overflow-hidden p-0">
              <div className="midad-skeleton aspect-[4/5] w-full rounded-none border-0" />
              <div className="space-y-2 p-3">
                <div className="midad-skeleton h-4 w-full rounded-[8px]" />
                <div className="midad-skeleton h-4 w-2/3 rounded-[8px]" />
              </div>
            </div>
          ))}
        </div>
        <span className="sr-only">{lang === "ar" ? "جارٍ تحميل المنتجات" : "Loading products"}</span>
      </main>
    );
  }

  return (
    <div className="mx-auto w-full max-w-[1200px] px-5 py-12" role="status" aria-live="polite">
      <div className="midad-card p-6 md:p-8">
        <div className="mb-6 grid gap-4">
          <div className="midad-skeleton h-6 w-48 rounded-[10px]" />
          <div className="midad-skeleton h-4 w-full max-w-xl rounded-[10px]" />
          <div className="grid grid-cols-1 gap-4 pt-2 sm:grid-cols-2 lg:grid-cols-4">
            <div className="midad-skeleton aspect-[4/5] rounded-[12px]" />
            <div className="midad-skeleton hidden aspect-[4/5] rounded-[12px] sm:block" />
            <div className="midad-skeleton hidden aspect-[4/5] rounded-[12px] lg:block" />
            <div className="midad-skeleton hidden aspect-[4/5] rounded-[12px] lg:block" />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 border-t border-[rgba(212,175,55,0.18)] pt-4">
          <div className="text-sm text-[#C9C3B6]">
            {showTimeoutFail ? (
              <span className="text-[#E8C766]">
                {errorMessage ||
                  (lang === "ar"
                    ? "تعذر الاتصال بالخادم بعد 75 ثانية. يرجى المحاولة مرة أخرى."
                    : "Unable to reach the server after 75 seconds. Please retry.")}
              </span>
            ) : showWakeup ? (
              <span className="text-[#E8C766]">
                {lang === "ar"
                  ? "الخادم يستيقظ، قد يستغرق دقيقة"
                  : "Server is waking up, this may take up to a minute"}
              </span>
            ) : (
              <span>{lang === "ar" ? "جارٍ التحميل…" : "Loading…"}</span>
            )}
          </div>

          {(showWakeup || showTimeoutFail) && onRetry && (
            <button
              type="button"
              onClick={() => {
                setElapsed(0);
                onRetry();
              }}
              className="midad-gold-btn inline-flex items-center gap-2 px-5 py-2 text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>{lang === "ar" ? "إعادة المحاولة" : "Retry"}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
