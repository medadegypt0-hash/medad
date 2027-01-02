import { useEffect, useState } from "react";
import { CheckCircle2, Download, MessageCircle, Package, RefreshCw, Search } from "lucide-react";
import {
  apiGetOrderStatus,
  apiResendOrderDownloadLink,
  type OrderStatusResponse,
} from "../lib/api";
import { formatMinor } from "../shared/money";
import { buildWhatsappHref, type PublicSettings } from "../shared/types";

interface TrackOrderPageProps {
  lang: "ar" | "en";
  initialCode?: string;
  settings: PublicSettings;
  onNavigate: (path: string) => void;
}

const TIMELINE_ORDER: Array<{ key: string; ar: string; en: string }> = [
  { key: "created", ar: "تم تسجيل الطلب", en: "Order created" },
  { key: "approved", ar: "تم تأكيد الطلب", en: "Order confirmed" },
  { key: "paid", ar: "تم تأكيد الدفع", en: "Payment confirmed" },
  { key: "delivered", ar: "تم التسليم", en: "Delivered" },
];

export function TrackOrderPage({
  lang,
  initialCode = "",
  settings,
  onNavigate,
}: TrackOrderPageProps) {
  const ar = lang === "ar";
  const [code, setCode] = useState(initialCode);
  const [phone, setPhone] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<OrderStatusResponse | null>(null);
  const [resending, setResending] = useState(false);
  const [resendMsg, setResendMsg] = useState<string | null>(null);

  const lookup = async (targetCode: string, targetPhone?: string) => {
    const clean = targetCode.trim().toUpperCase();
    if (!clean) {
      setError(ar ? "اكتب كود الطلب أولاً." : "Enter your order code.");
      return;
    }
    setLoading(true);
    setError(null);
    setResendMsg(null);
    try {
      const data = await apiGetOrderStatus(clean, targetPhone);
      setResult(data);
    } catch (err) {
      // A transient backend blip is not "no order found": keep the last status
      // on screen and let the customer retry instead of blanking the page.
      const retryable = Boolean((err as { retry?: boolean }).retry);
      if (!retryable) setResult(null);
      setError(
        err instanceof Error
          ? err.message
          : ar
            ? "لم نعثر على طلب بهذا الكود."
            : "No order found with this code."
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (initialCode.trim()) {
      void lookup(initialCode);
    }
  }, [initialCode]);

  const handleResend = async () => {
    if (!result) return;
    if (!phone.trim()) {
      setResendMsg(
        ar
          ? "اكتب رقم الموبايل أو الواتساب المسجّل في الطلب لتجديد رابط التحميل."
          : "Enter the phone number used on the order to regenerate the link."
      );
      return;
    }
    setResending(true);
    setResendMsg(null);
    try {
      const res = await apiResendOrderDownloadLink(result.code, phone.trim());
      if (res.downloadUrl) {
        setResult({ ...result, downloadUrl: res.downloadUrl });
      }
      setResendMsg(
        res.message ||
          (ar ? "تم تجديد رابط التحميل لمدة 7 أيام." : "Download link renewed for 7 days.")
      );
    } catch (err) {
      setResendMsg(
        err instanceof Error
          ? err.message
          : ar
            ? "تعذر تجديد الرابط، تأكد من تطابق رقم الهاتف."
            : "Could not renew link; verify the phone number matches."
      );
    } finally {
      setResending(false);
    }
  };

  const waHref = buildWhatsappHref(
    settings.whatsappNumber,
    result
      ? `مرحباً مداد، أستفسر عن طلبي رقم: ${result.code}`
      : code
        ? `مرحباً مداد، أستفسر عن طلبي رقم: ${code}`
        : "مرحباً مداد، أحتاج مساعدة في تتبّع طلبي."
  );

  const isDigitalReady =
    result &&
    !result.isPhysical &&
    (result.status === "paid" || result.status === "delivered");

  const doneSteps = new Set<string>(["created"]);
  if (result) {
    if (["paid", "delivered"].includes(result.status)) {
      doneSteps.add("approved");
      doneSteps.add("paid");
    }
    if (result.status === "delivered") {
      doneSteps.add("delivered");
    }
  }

  return (
    <main className="mx-auto max-w-[760px] px-4 py-10 sm:px-5">
      <div className="mb-6">
        <h1 className="midad-section-heading text-[24px] md:text-[30px]">
          {ar ? "تتبّع طلبك" : "Track Your Order"}
        </h1>
        <p className="mt-1.5 text-[13px] text-[#C9C3B6]">
          {ar
            ? "أدخل كود الطلب (مثل MD-123456) لمعرفة حالة الشحن أو تحميل نسختك الرقمية."
            : "Enter your order code to check shipping status or access your digital download."}
        </p>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void lookup(code, phone);
        }}
        className="midad-card space-y-4 p-5 sm:p-6"
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block">
            <span className="mb-1.5 block font-ui text-[11px] text-[#C9C3B6]">
              {ar ? "كود الطلب" : "Order code"}
            </span>
            <input
              type="text"
              dir="ltr"
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              placeholder="MD-123456"
              className="min-h-[46px] w-full rounded-[10px] border border-[rgba(212,175,55,0.22)] bg-[#131A28] px-4 font-ui text-[14px] uppercase text-[#F2EDE3] placeholder:text-[#8A93A5] focus:border-[#D4AF37] focus:outline-none tabular-nums"
            />
          </label>

          <label className="block">
            <span className="mb-1.5 block font-ui text-[11px] text-[#C9C3B6]">
              {ar
                ? "رقم الهاتف / واتساب (مطلوب لتجديد رابط التحميل)"
                : "Phone / WhatsApp (required to reissue download)"}
            </span>
            <input
              type="tel"
              dir="ltr"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="01XXXXXXXXX"
              className="min-h-[46px] w-full rounded-[10px] border border-[rgba(255,255,255,0.08)] bg-[#131A28] px-4 text-[14px] text-[#F2EDE3] placeholder:text-[#8A93A5] focus:border-[#D4AF37] focus:outline-none tabular-nums"
            />
          </label>
        </div>

        <button
          type="submit"
          disabled={loading}
          className="midad-gold-btn inline-flex min-h-[46px] w-full cursor-pointer items-center justify-center gap-2 px-6 font-ui text-[13px] font-semibold sm:w-auto"
        >
          <Search className="h-4 w-4" />
          <span>{loading ? (ar ? "جارٍ البحث…" : "Searching…") : ar ? "عرض حالة الطلب" : "Check Order"}</span>
        </button>

        {error && (
          <div className="rounded-[10px] border border-[rgba(212,175,55,0.35)] bg-[#131A28] px-4 py-3 text-[13px] text-[#E8C766]">
            {error}
          </div>
        )}
      </form>

      {result && (
        <section className="midad-card mt-6 space-y-6 p-5 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[rgba(255,255,255,0.06)] pb-4">
            <div>
              <p className="font-ui text-[11px] text-[#8A93A5]">
                {ar ? "كود الطلب" : "Order code"}
              </p>
              <p
                dir="ltr"
                className="mt-0.5 tabular-nums font-ui text-[20px] font-bold tracking-[0.06em] text-[#D4AF37]"
              >
                {result.code}
              </p>
              <p className="mt-1 font-display text-[18px] font-bold text-[#F2EDE3]">
                {result.editionTitle}
              </p>
            </div>
            <span className="rounded-[999px] border border-[rgba(212,175,55,0.45)] bg-[#131A28] px-4 py-1.5 font-ui text-[12px] text-[#D4AF37]">
              {result.statusLabelAr}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-4 text-[13px] sm:grid-cols-3">
            {typeof result.totalEGPMinor === "number" && (
              <div>
                <p className="text-[#8A93A5]">{ar ? "الإجمالي" : "Total"}</p>
                <p className="mt-1 tabular-nums text-[16px] font-bold text-[#F2EDE3]">
                  {formatMinor(result.totalEGPMinor, "EGP")} ج.م
                </p>
              </div>
            )}
            {result.size && (
              <div>
                <p className="text-[#8A93A5]">{ar ? "المقاس" : "Size"}</p>
                <p className="mt-1 font-semibold text-[#F2EDE3]">{result.size}</p>
              </div>
            )}
            {result.governorate && (
              <div>
                <p className="text-[#8A93A5]">{ar ? "المحافظة" : "Governorate"}</p>
                <p className="mt-1 font-semibold text-[#F2EDE3]">{result.governorate}</p>
              </div>
            )}
          </div>

          {/* Timeline */}
          <div className="space-y-3 border-t border-[rgba(255,255,255,0.06)] pt-5">
            <h2 className="font-display text-[18px] font-bold text-[#F2EDE3]">
              {ar ? "مسار الطلب" : "Order Timeline"}
            </h2>
            <ol className="space-y-2.5">
              {TIMELINE_ORDER.map((step) => {
                const active = doneSteps.has(step.key);
                return (
                  <li key={step.key} className="flex items-center gap-3 text-[13px]">
                    {active ? (
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-[#D4AF37]" />
                    ) : (
                      <Package className="h-4 w-4 shrink-0 text-[#8A93A5]/50" />
                    )}
                    <span className={active ? "text-[#F2EDE3]" : "text-[#8A93A5]"}>
                      {ar ? step.ar : step.en}
                    </span>
                  </li>
                );
              })}
            </ol>
          </div>

          {/* Digital download section */}
          {isDigitalReady && (
            <div className="space-y-3 rounded-[12px] border border-[rgba(212,175,55,0.3)] bg-[#131A28] p-4">
              <p className="font-display text-[17px] font-bold text-[#F2EDE3]">
                {ar ? "نسختك الرقمية جاهزة" : "Your digital copy is ready"}
              </p>
              <div className="flex flex-wrap gap-3">
                {result.downloadUrl && (
                  <a
                    href={result.downloadUrl}
                    className="midad-gold-btn inline-flex min-h-[44px] items-center gap-2 px-5 font-ui text-[12px] font-semibold"
                  >
                    <Download className="h-4 w-4" />
                    <span>{ar ? "تحميل الملف" : "Download File"}</span>
                  </a>
                )}
                <button
                  type="button"
                  disabled={resending}
                  onClick={() => void handleResend()}
                  className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-[999px] border border-[rgba(212,175,55,0.35)] bg-[#0F1420] px-5 font-ui text-[12px] text-[#F2EDE3] hover:border-[#D4AF37]"
                >
                  <RefreshCw className="h-4 w-4 text-[#D4AF37]" />
                  <span>
                    {resending
                      ? ar
                        ? "جارٍ التجديد…"
                        : "Renewing…"
                      : ar
                        ? "إعادة إرسال رابط التحميل"
                        : "Resend Download Link"}
                  </span>
                </button>
              </div>
              {resendMsg && (
                <p className="text-[12px] text-[#E8C766]">{resendMsg}</p>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3 border-t border-[rgba(255,255,255,0.06)] pt-4">
            {waHref && (
              <a
                href={waHref}
                target="_blank"
                rel="noreferrer"
                className="inline-flex min-h-[44px] items-center gap-2 rounded-[999px] border border-[rgba(212,175,55,0.35)] bg-[#131A28] px-5 font-ui text-[12px] text-[#D4AF37] hover:border-[#D4AF37]"
              >
                <MessageCircle className="h-4 w-4" />
                <span>{ar ? "مساعدة عبر واتساب" : "WhatsApp Support"}</span>
              </a>
            )}
            <button
              type="button"
              onClick={() => onNavigate(`/p/${result.editionSlug}`)}
              className="min-h-[44px] cursor-pointer rounded-[999px] border border-[rgba(255,255,255,0.1)] px-5 font-ui text-[12px] text-[#C9C3B6] hover:text-[#F2EDE3]"
            >
              {ar ? "عرض صفحة المنتج" : "View Product"}
            </button>
          </div>
        </section>
      )}
    </main>
  );
}
