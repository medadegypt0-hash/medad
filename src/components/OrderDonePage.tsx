import { useEffect, useState } from "react";
import { Check, CheckCircle2, Copy, MessageCircle, Search } from "lucide-react";
import { formatMinor } from "../shared/money";
import { buildWhatsappHref, type PublicSettings } from "../shared/types";
import { apiGetOrderDone, type OrderDoneSummary } from "../lib/api";
import { ColdStartLoader } from "./ColdStartLoader";

interface OrderDonePageProps {
  lang: "ar" | "en";
  slug: string;
  code: string;
  settings: PublicSettings;
  onNavigate: (path: string) => void;
}

export function OrderDonePage({
  lang,
  slug,
  code,
  settings,
  onNavigate,
}: OrderDonePageProps) {
  const ar = lang === "ar";
  const [order, setOrder] = useState<OrderDoneSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    (async () => {
      try {
        const found = await apiGetOrderDone(code);
        if (active) setOrder(found);
      } catch {
        if (active) setOrder(null);
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [code]);

  const copyCode = () => {
    navigator.clipboard?.writeText(code).catch(() => {});
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  if (loading) return <ColdStartLoader lang={lang} />;

  const waHref = buildWhatsappHref(
    settings.whatsappNumber,
    `مرحباً مداد، أرسل لكم مرجع طلبي: ${code}`
  );
  const statusLabel = order?.statusLabelAr || (ar ? "قيد المراجعة" : "Pending review");
  const isDigitalOrder = Boolean(
    order && (!order.isPhysical || (order.paymentMethod && order.paymentMethod !== "cod"))
  );

  return (
    <main className="mx-auto max-w-[680px] px-4 py-12 sm:px-5">
      <div className="midad-card p-6 text-center sm:p-8">
        <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-full border border-[#D4AF37] bg-[#131A28] text-[#D4AF37]">
          <CheckCircle2 className="h-7 w-7" />
        </div>

        <h1 className="font-display text-[26px] font-bold text-[#F2EDE3] sm:text-[28px]">
          {ar ? "تم تسجيل طلبك بنجاح" : "Order placed successfully"}
        </h1>
        <p className="mt-2 text-[14px] leading-[1.8] text-[#C9C3B6]">
          {isDigitalOrder
            ? ar
              ? "طلبك اتسجل وبنراجع التحويل. بمجرد اعتماد الدفع، يظهر رابط تحميل محمي بنفس كود الطلب."
              : "Your order is recorded and awaiting transfer verification."
            : ar
              ? "طلبك اتسجل. بنتصل بك على رقمك لتأكيد المقاس والعنوان قبل الشحن، والدفع كاش للمندوب عند الاستلام."
              : "We will call you to confirm your size and address before shipping. Cash on delivery."}
        </p>

        <div className="mt-6 flex flex-wrap items-center justify-center gap-3 rounded-[12px] border border-[rgba(212,175,55,0.35)] bg-[#070A12] px-5 py-4">
          <span
            dir="ltr"
            className="tabular-nums font-ui text-[22px] font-semibold tracking-[0.06em] text-[#D4AF37]"
          >
            {code}
          </span>
          <button
            type="button"
            onClick={copyCode}
            className="inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-[10px] border border-[rgba(212,175,55,0.28)] bg-[#0F1420] px-3.5 font-ui text-[12px] text-[#F2EDE3] hover:border-[#D4AF37]"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-[#D4AF37]" /> : <Copy className="h-3.5 w-3.5" />}
            <span>{copied ? (ar ? "تم النسخ" : "Copied") : ar ? "نسخ الكود" : "Copy code"}</span>
          </button>
        </div>

        {order && (
          <div className="mt-6 grid grid-cols-2 gap-4 rounded-[12px] border border-[rgba(255,255,255,0.06)] bg-[#131A28] p-4 text-[13px] sm:grid-cols-4">
            <div>
              <p className="text-[#8A93A5]">{ar ? "المبلغ" : "Total"}</p>
              <p className="mt-1 tabular-nums text-[15px] font-bold text-[#D4AF37]">
                {formatMinor(order.totalEGPMinor, "EGP")} ج.م
              </p>
            </div>
            <div>
              <p className="text-[#8A93A5]">{ar ? "الحالة" : "Status"}</p>
              <p className="mt-1 font-semibold text-[#F2EDE3]">{statusLabel}</p>
            </div>
            {order.size && (
              <div>
                <p className="text-[#8A93A5]">{ar ? "المقاس" : "Size"}</p>
                <p className="mt-1 font-semibold text-[#F2EDE3]">{order.size}</p>
              </div>
            )}
            {order.governorate && (
              <div>
                <p className="text-[#8A93A5]">{ar ? "المحافظة" : "Governorate"}</p>
                <p className="mt-1 font-semibold text-[#F2EDE3]">{order.governorate}</p>
              </div>
            )}
          </div>
        )}

        {order &&
          (order.status === "paid" || order.status === "delivered") &&
          (order.downloadUrl || order.editCode) && (
            <div className="mt-4 rounded-[12px] border border-[rgba(212,175,55,0.25)] bg-[#131A28] p-4 text-[13px]">
              {order.downloadUrl && (
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <span className="text-[#F2EDE3]">{ar ? "نسختك جاهزة" : "Your copy is ready"}</span>
                  <a
                    href={order.downloadUrl}
                    className="midad-gold-btn inline-flex min-h-[44px] items-center gap-2 px-6 font-ui text-[12px] font-semibold"
                  >
                    <span>{ar ? "نزّل نسختك" : "Download"}</span>
                  </a>
                </div>
              )}
              {order.editCode && (
                <div className={order.downloadUrl ? "mt-4 border-t border-[rgba(255,255,255,0.06)] pt-4" : ""}>
                  <p className="text-[#8A93A5]">{ar ? "كود نسختك القابلة للتعديل" : "Editable code"}</p>
                  <p
                    dir="ltr"
                    className="mt-1 tabular-nums text-[20px] font-bold tracking-[0.14em] text-[#D4AF37]"
                  >
                    {order.editCode}
                  </p>
                </div>
              )}
            </div>
          )}

        <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={() => onNavigate(`/track?code=${encodeURIComponent(code)}`)}
            className="midad-gold-btn inline-flex min-h-[46px] cursor-pointer items-center gap-2 px-6 font-ui text-[12px] font-semibold"
          >
            <Search className="h-4 w-4" />
            <span>{ar ? "تتبّع حالة الطلب" : "Track Order"}</span>
          </button>

          {waHref && (
            <a
              href={waHref}
              target="_blank"
              rel="noreferrer"
              className="inline-flex min-h-[46px] items-center gap-2 rounded-[999px] border border-[rgba(212,175,55,0.35)] bg-[#131A28] px-6 font-ui text-[12px] text-[#D4AF37] hover:border-[#D4AF37]"
            >
              <MessageCircle className="h-4 w-4" />
              <span>{ar ? "تواصل عبر واتساب" : "WhatsApp"}</span>
            </a>
          )}

          <button
            type="button"
            onClick={() => onNavigate(`/p/${slug}`)}
            className="min-h-[46px] cursor-pointer rounded-[999px] border border-[rgba(255,255,255,0.12)] px-6 font-ui text-[12px] text-[#F2EDE3] hover:border-[#D4AF37]"
          >
            {ar ? "العودة للمنتج" : "Back to product"}
          </button>
        </div>
      </div>
    </main>
  );
}
