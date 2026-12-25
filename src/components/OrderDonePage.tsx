import { useEffect, useState } from "react";
import { Check, CheckCircle2, Copy, MessageCircle } from "lucide-react";
import { formatMinor } from "../shared/money";
import { ORDER_STATUS_LABELS, type Order, type PublicSettings } from "../shared/types";
import { ColdStartLoader } from "./ColdStartLoader";
import { readOrderByCodeFromFirestore } from "../lib/clientFirestore";
import type { PublicFirebaseConfig } from "../lib/firebase";

interface OrderDonePageProps {
  lang: "ar" | "en";
  slug: string;
  code: string;
  firebaseCfg: PublicFirebaseConfig | null;
  settings: PublicSettings;
  onNavigate: (path: string) => void;
}

export function OrderDonePage({
  lang,
  slug,
  code,
  firebaseCfg,
  settings,
  onNavigate,
}: OrderDonePageProps) {
  const [order, setOrder] = useState<Order | null>(null);
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    (async () => {
      const found = await readOrderByCodeFromFirestore(firebaseCfg, code);
      if (!active) return;
      setOrder(found);
      setLoading(false);
    })();
    return () => {
      active = false;
    };
  }, [firebaseCfg, code]);

  const copyCode = () => {
    navigator.clipboard?.writeText(code).catch(() => {});
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  if (loading) return <ColdStartLoader lang={lang} />;

  const waClean = (settings.whatsappNumber || "").replace(/[^\d]/g, "");
  const waText = encodeURIComponent(`مرحباً مداد، أرسل لكم مرجع طلبي: ${code}`);
  const waHref = waClean ? `https://wa.me/${waClean}?text=${waText}` : "";
  const statusLabel = order
    ? ORDER_STATUS_LABELS[order.status]?.ar || order.status
    : "قيد المراجعة";
  // COD is the physical flow. Anything paid by transfer is a digital file and must not be told
  // that a courier will call and collect cash.
  const isDigitalOrder = Boolean(order && order.paymentMethod && order.paymentMethod !== "cod");

  return (
    <main className="mx-auto max-w-[680px] px-5 py-12">
      <div className="midad-card p-8 text-center">
        <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-full border border-[#D4AF37] bg-[#131A28] text-[#D4AF37]">
          <CheckCircle2 className="h-7 w-7" />
        </div>

        <h1 className="font-display text-[28px] font-bold text-[#F2EDE3]">
          تم تسجيل طلبك بنجاح
        </h1>
        {isDigitalOrder ? (
          <p className="mt-2 text-[14px] leading-[1.8] text-[#C9C3B6]">
            طلبك اتسجل، وإحنا بنراجع التحويل. أول ما الدفع يتعتمد، الملف بيبقى متاح على رابط تحميل محمي
            بنفس كود الطلب. احتفظ بالكود التالي كمرجع دائم.
          </p>
        ) : (
          <p className="mt-2 text-[14px] leading-[1.8] text-[#C9C3B6]">
            طلبك اتسجل. بنتصل بك على رقمك لتأكيد المقاس والعنوان قبل الشحن، والدفع كاش للمندوب عند
            الاستلام. احتفظ بكود الطلب التالي كمرجع دائم.
          </p>
        )}

        {/* Order code in large tabular figures */}
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3 rounded-[12px] border border-[rgba(212,175,55,0.35)] bg-[#070A12] px-5 py-4">
          <span className="tabular-nums font-ui text-[22px] font-semibold tracking-[0.06em] text-[#D4AF37]">
            {code}
          </span>
          <button
            type="button"
            onClick={copyCode}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-[10px] border border-[rgba(212,175,55,0.28)] bg-[#0F1420] px-3 py-1.5 font-ui text-[11px] text-[#F2EDE3] hover:border-[#D4AF37]"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-[#D4AF37]" /> : <Copy className="h-3.5 w-3.5" />}
            <span>{copied ? "تم النسخ" : "نسخ الكود"}</span>
          </button>
        </div>

        {order && (
          <div className="mt-6 grid grid-cols-2 gap-4 rounded-[12px] border border-[rgba(255,255,255,0.06)] bg-[#131A28] p-4 text-[13px]">
            <div>
              <p className="text-[#8A93A5]">المبلغ</p>
              <p className="mt-1 tabular-nums text-[16px] font-bold text-[#D4AF37]">
                {formatMinor(order.totalEGPMinor, "EGP")} ج.م
              </p>
            </div>
            <div>
              <p className="text-[#8A93A5]">الحالة</p>
              <p className="mt-1 font-semibold text-[#F2EDE3]">{statusLabel}</p>
            </div>
          </div>
        )}

        {order && (order.status === "paid" || order.status === "delivered") &&
          (order.downloadUrl || (order as { editCode?: string }).editCode) && (
          <div className="mt-4 rounded-[12px] border border-[rgba(212,175,55,0.25)] bg-[#131A28] p-4 text-[13px]">
            {order.downloadUrl && (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span className="text-[#F2EDE3]">نسختك جاهزة</span>
                <a
                  href={order.downloadUrl}
                  className="midad-gold-btn inline-flex items-center gap-2 px-6 py-3 font-ui text-[12px] font-semibold"
                >
                  <span>نزّل نسختك</span>
                </a>
              </div>
            )}
            {(order as { editCode?: string }).editCode && (
              <div className={order.downloadUrl ? "mt-4 border-t border-[rgba(255,255,255,0.06)] pt-4" : ""}>
                <p className="text-[#8A93A5]">وكود نسختك القابلة للتعديل</p>
                <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
                  <span
                    dir="ltr"
                    className="tabular-nums text-[20px] font-bold tracking-[0.14em] text-[#D4AF37]"
                  >
                    {(order as { editCode?: string }).editCode}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      const c = (order as { editCode?: string }).editCode || "";
                      navigator.clipboard?.writeText(c).catch(() => {});
                    }}
                    className="cursor-pointer rounded-[999px] border border-[rgba(212,175,55,0.3)] px-4 py-2 font-ui text-[12px] text-[#F2EDE3] hover:border-[#D4AF37]"
                  >
                    نسخ الكود
                  </button>
                </div>
                <p className="mt-2 leading-relaxed text-[#8A93A5]">
                  افتح محرّر النسخة، اكتب الكود، غيّر الاسم والألوان والكلام، ونزّل الـPDF باسمك.
                </p>
                <a
                  href={`/edit.html?p=${encodeURIComponent((order as { editProduct?: string }).editProduct || "ramadan")}`}
                  className="mt-3 inline-flex items-center gap-2 rounded-[999px] border border-[rgba(212,175,55,0.35)] px-5 py-2.5 font-ui text-[12px] text-[#F2EDE3] hover:border-[#D4AF37]"
                >
                  <span>افتح محرّر نسختي</span>
                </a>
              </div>
            )}
          </div>
        )}

        <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
          {waHref && (
            <a
              href={waHref}
              target="_blank"
              rel="noreferrer"
              className="midad-gold-btn inline-flex items-center gap-2 px-6 py-3 font-ui text-[12px] font-semibold"
            >
              <MessageCircle className="h-4 w-4" />
              <span>تواصل عبر واتساب بالمرجع</span>
            </a>
          )}
          <button
            type="button"
            onClick={() => onNavigate(`/p/${slug}`)}
            className="cursor-pointer rounded-[999px] border border-[rgba(212,175,55,0.3)] px-6 py-3 font-ui text-[12px] text-[#F2EDE3] hover:border-[#D4AF37]"
          >
            العودة إلى الإصدار
          </button>
        </div>
      </div>
    </main>
  );
}
