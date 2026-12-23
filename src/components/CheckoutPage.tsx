import { useEffect, useState } from "react";
import { Check, Copy, Upload } from "lucide-react";
import { formatMinor } from "../shared/money";
import {
  generateOrderCode,
  type Edition,
  type PaymentMethod,
  type PublicSettings,
} from "../shared/types";
import { ColdStartLoader } from "./ColdStartLoader";
import {
  createAnonOrderInFirestore,
  readPublicEditionFromFirestore,
} from "../lib/clientFirestore";
import { apiCheckDiscount, apiCreateOrder, apiGetPublicEdition } from "../lib/api";
import { GOVERNORATES, shippingFeeForGovernorate, shippingSummaryAr } from "../shared/shipping";
import { compressReceiptImage } from "../lib/imageCompress";
import type { PublicFirebaseConfig } from "../lib/firebase";

interface CheckoutPageProps {
  lang: "ar" | "en";
  slug: string;
  firebaseCfg: PublicFirebaseConfig | null;
  settings: PublicSettings;
  credentialsMissing: boolean;
  onNavigate: (path: string) => void;
}

export function CheckoutPage({
  lang,
  slug,
  firebaseCfg,
  settings,
  credentialsMissing,
  onNavigate,
}: CheckoutPageProps) {
  const [edition, setEdition] = useState<Edition | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);

  // Panel 1: Buyer details
  const [name, setName] = useState("");
  const [contact, setContact] = useState("");
  const [email, setEmail] = useState("");
  const [governorate, setGovernorate] = useState("");
  const [governorateErr, setGovernorateErr] = useState<string | null>(null);
  const [nameErr, setNameErr] = useState<string | null>(null);
  const [contactErr, setContactErr] = useState<string | null>(null);

  // Panel 2: Payment method & receipt
  // Only methods the owner has actually published are offered; nothing is advertised blind.
  const hasInstapay = Boolean(settings.instapayHandle?.trim());
  const hasWallet = Boolean(settings.walletNumber?.trim());
  const hasBank = Boolean(settings.bankNote?.trim());
  const hasCard = settings.cardEnabled === true;
  // Cash on delivery is the only payment flow: the courier collects product price plus shipping.
  const anyMethodAvailable = true;
  const [method, setMethod] = useState<PaymentMethod>(
    hasInstapay ? "instapay" : hasWallet ? "wallet" : hasBank ? "bank" : "instapay"
  );
  const isTransfer = method !== "card";
  const [receiptUrl, setReceiptUrl] = useState<string | null>(null);
  const [receiptBytes, setReceiptBytes] = useState<number>(0);
  const [receiptErr, setReceiptErr] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Panel 3: Discount & Summary
  const [discountInput, setDiscountInput] = useState("");
  const [appliedDiscountCode, setAppliedDiscountCode] = useState<string>("");
  const [discountAmountMinor, setDiscountAmountMinor] = useState<number>(0);
  const [discountMsg, setDiscountMsg] = useState<string | null>(null);
  const [discountLoading, setDiscountLoading] = useState(false);

  // Submit
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    (async () => {
      let found = await readPublicEditionFromFirestore(firebaseCfg, slug);
      if (!found && !credentialsMissing) {
        try {
          found = await apiGetPublicEdition(slug);
        } catch {
          found = null;
        }
      }
      if (!active) return;
      if (!found) {
        setNotFound(true);
      } else {
        setEdition(found);
      }
      setLoading(false);
    })();
    return () => {
      active = false;
    };
  }, [slug, firebaseCfg, credentialsMissing]);

  const copyText = (key: string, val: string) => {
    if (!val) return;
    navigator.clipboard?.writeText(val).catch(() => {});
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey(null), 1800);
  };

  const validateName = (val: string) => {
    const t = val.trim();
    if (t.length < 1 || t.length > 120) {
      setNameErr("الاسم مطلوب (من 1 إلى 120 حرفاً).");
      return false;
    }
    setNameErr(null);
    return true;
  };

  const validateContact = (val: string) => {
    const t = val.trim();
    if (t.length < 1 || t.length > 160) {
      setContactErr("رقم واتساب أو وسيلة التواصل مطلوبة (من 1 إلى 160 حرفاً).");
      return false;
    }
    setContactErr(null);
    return true;
  };

  const handleReceiptChange = async (file: File | undefined) => {
    if (!file) return;
    setReceiptErr(null);
    try {
      const res = await compressReceiptImage(file);
      setReceiptUrl(res.dataUrl);
      setReceiptBytes(res.bytes);
    } catch (err) {
      setReceiptUrl(null);
      setReceiptBytes(0);
      setReceiptErr(err instanceof Error ? err.message : "صيغة غير مدعومة");
    }
  };

  const handleApplyDiscount = async () => {
    if (!edition) return;
    const code = discountInput.trim().toUpperCase();
    if (!code) return;
    setDiscountLoading(true);
    setDiscountMsg(null);
    try {
      const res = await apiCheckDiscount(code, edition.slug);
      if (res.ok && typeof res.discountAmountEGPMinor === "number") {
        setAppliedDiscountCode(code);
        setDiscountAmountMinor(res.discountAmountEGPMinor);
        setDiscountMsg(`تم تطبيق الكود (${formatMinor(res.discountAmountEGPMinor, "EGP")} ج.م خصم).`);
      } else {
        setAppliedDiscountCode("");
        setDiscountAmountMinor(0);
        setDiscountMsg(res.reason || "كود الخصم غير صالح.");
      }
    } catch {
      setDiscountMsg("تعذر التحقق من الكود حالياً.");
    } finally {
      setDiscountLoading(false);
    }
  };

  const handleSubmit = async () => {
    if (!edition) return;
    if (!anyMethodAvailable) {
      setSubmitError("الدفع غير مُفعّل على هذا المتجر حالياً. تواصل معنا لإتمام الطلب.");
      return;
    }
    setSubmitError(null);
    const okName = validateName(name);
    const okContact = validateContact(contact);
    if (!okName || !okContact) return;
    if (!governorate) {
      setGovernorateErr("اختر المحافظة لحساب الشحن.");
      return;
    }

    setSubmitting(true);
    const code = generateOrderCode();
    try {
      const created = await apiCreateOrder({
        code,
        editionSlug: edition.slug,
        customerName: name,
        customerContact: contact,
        customerEmail: email,
        customerPhone: contact,
        governorate,
        paymentMethod: "cod",
        receiptUrl: undefined,
        discountCode: appliedDiscountCode || undefined,
      });
      if (!created.ok) {
        throw new Error(created.reason || "تعذر إنشاء الطلب.");
      }
      onNavigate(`/p/${edition.slug}/done/${code}`);
    } catch (err) {
      setSubmitError(
        err instanceof Error
          ? err.message
          : "لم نتمكن من إتمام الطلب: بيانات الطلب غير متطابقة. أعد المحاولة أو راسلنا."
      );
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) return <ColdStartLoader lang={lang} />;

  if (notFound || !edition) {
    return (
      <main className="mx-auto max-w-[680px] px-5 py-20 text-center">
        <div className="midad-card p-10">
          <h1 className="font-display text-[28px] font-bold text-[#F2EDE3]">
            هذا المنتج غير متاح
          </h1>
          <button
            type="button"
            onClick={() => onNavigate("/")}
            className="midad-gold-btn mt-6 cursor-pointer px-6 py-2.5 font-ui text-[12px] font-semibold"
          >
            {lang === "ar" ? "العودة للمتجر" : "Back to store"}
          </button>
        </div>
      </main>
    );
  }

  const shippingMinor = shippingFeeForGovernorate(governorate);
  const totalMinor = edition.priceEGPMinor - (appliedDiscountCode ? discountAmountMinor : 0) + shippingMinor;

  return (
    <main className="mx-auto max-w-[1200px] px-5 py-8">
      <div className="mb-6 flex items-center justify-between gap-4">
        <h1 className="midad-section-heading text-[24px] md:text-[28px]">
          {lang === "ar" ? "إتمام الطلب" : "Checkout"}
        </h1>
        <button
          type="button"
          onClick={() => onNavigate(`/p/${edition.slug}`)}
          className="cursor-pointer text-[12px] text-[#8A93A5] hover:text-[#D4AF37]"
        >
          {lang === "ar" ? "العودة للإصدار" : "Back to edition"}
        </button>
      </div>

      {submitError && (
        <div className="mb-6 rounded-[10px] border border-[rgba(212,175,55,0.4)] bg-[#131A28] px-4 py-3 text-[13px] text-[#E8C766]">
          {submitError}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        <div className="space-y-6 lg:col-span-7">
          {/* Panel 1 — بياناتك */}
          <section className="midad-card space-y-4 p-6">
            <h2 className="font-display text-[20px] font-bold text-[#F2EDE3]">
              1. بياناتك
            </h2>

            <label className="block">
              <span className="mb-1.5 block font-ui text-[11px] text-[#C9C3B6]">
                الاسم الكامل
              </span>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                onBlur={() => validateName(name)}
                maxLength={120}
                className="w-full rounded-[10px] border border-[rgba(212,175,55,0.2)] bg-[#131A28] px-4 py-2.5 text-[#F2EDE3] focus:border-[#D4AF37] focus:outline-none"
              />
              {nameErr && <p className="mt-1 text-[11px] text-[#E8C766]">{nameErr}</p>}
            </label>

            <label className="block">
              <span className="mb-1.5 block font-ui text-[11px] text-[#C9C3B6]">
                رقم واتساب
              </span>
              <input
                type="text"
                value={contact}
                onChange={(e) => setContact(e.target.value)}
                onBlur={() => validateContact(contact)}
                maxLength={160}
                placeholder="01XXXXXXXXX"
                className="tabular-nums w-full rounded-[10px] border border-[rgba(212,175,55,0.2)] bg-[#131A28] px-4 py-2.5 text-[#F2EDE3] focus:border-[#D4AF37] focus:outline-none"
              />
              {contactErr && <p className="mt-1 text-[11px] text-[#E8C766]">{contactErr}</p>}
            </label>

            <label className="block">
              <span className="mb-1.5 block font-ui text-[11px] text-[#C9C3B6]">
                البريد الإلكتروني (اختياري)
              </span>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full rounded-[10px] border border-[rgba(255,255,255,0.08)] bg-[#131A28] px-4 py-2.5 text-[#F2EDE3] focus:border-[#D4AF37] focus:outline-none"
              />
            </label>

            <label className="block">
              <span className="mb-1.5 block font-ui text-[11px] text-[#C9C3B6]">
                المحافظة (لحساب الشحن)
              </span>
              <select
                value={governorate}
                onChange={(e) => {
                  setGovernorate(e.target.value);
                  if (e.target.value) setGovernorateErr(null);
                }}
                className="w-full rounded-[10px] border border-[rgba(212,175,55,0.2)] bg-[#131A28] px-4 py-2.5 text-[#F2EDE3] focus:border-[#D4AF37] focus:outline-none"
              >
                <option value="">اختر المحافظة</option>
                {GOVERNORATES.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
              {governorateErr && <p className="mt-1 text-[11px] text-[#E8C766]">{governorateErr}</p>}
              <p className="mt-1.5 text-[11px] text-[#8A93A5]">
                الشحن بيتحسب حسب المحافظة ويُدفع للمندوب عند الاستلام: {shippingSummaryAr()}
              </p>
            </label>

            <p className="text-[12px] text-[#8A93A5]">
              بنتصل بك على الرقم ده لتأكيد المقاس والعنوان قبل الشحن.
            </p>
          </section>

          {/* Panel 2 — الدفع عند الاستلام */}
          <section className="midad-card space-y-3 p-6">
            <h2 className="font-display text-[20px] font-bold text-[#F2EDE3]">
              2. الدفع عند الاستلام
            </h2>
            <div className="rounded-[10px] border border-[rgba(212,175,55,0.4)] bg-[#131A28] px-4 py-3 text-[13px] leading-[1.8] text-[#E8C766]">
              مش محتاج تحوّل أي مبلغ دلوقتي. بتدفع كاش للمندوب لما الطلب يوصلك: سعر المنتج + الشحن حسب المحافظة.
            </div>
            <ul className="space-y-2 text-[13px] leading-[1.8] text-[#C9C3B6]">
              <li>بنتصل بك على الرقم اللي فوق لتأكيد المقاس والعنوان قبل الشحن.</li>
              <li>التوصيل من ٣ إلى ٥ أيام عمل من الطلب، حسب المحافظة.</li>
              <li>لو عندك أي استفسار عن الطلب، كلمنا على نفس الرقم.</li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate("/returns")}
                  className="cursor-pointer text-[#D4AF37] underline decoration-[rgba(212,175,55,0.4)] underline-offset-4"
                >
                  الاستبدال والاسترجاع خلال ١٤ يوم من الاستلام — التفاصيل
                </button>
              </li>
            </ul>
          </section>

        </div>

        {/* Panel 3 — الملخص */}
        <aside className="lg:col-span-5">
          <div className="midad-panel-2 sticky top-6 space-y-5 p-6">
            <h2 className="font-display text-[20px] font-bold text-[#F2EDE3]">
              3. الملخص
            </h2>

            <div className="flex items-center gap-3 border-b border-[rgba(255,255,255,0.06)] pb-4">
              {edition.coverImageUrl && (
                <img
                  src={edition.coverImageUrl}
                  alt={edition.title}
                  className="h-20 w-16 shrink-0 rounded-[8px] object-cover"
                />
              )}
              <div>
                <p className="font-display text-[17px] font-bold text-[#F2EDE3]">
                  {edition.title}
                </p>
                <p className="tabular-nums text-[13px] text-[#D4AF37]">
                  {formatMinor(edition.priceEGPMinor, "EGP")} ج.م
                </p>
              </div>
            </div>

            {/* Discount input */}
            <div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={discountInput}
                  onChange={(e) => setDiscountInput(e.target.value)}
                  placeholder="كود الخصم (اختياري)"
                  className="flex-1 rounded-[10px] border border-[rgba(212,175,55,0.2)] bg-[#070A12] px-3 py-2 text-[13px] uppercase text-[#F2EDE3] placeholder:normal-case placeholder:text-[#8A93A5] focus:border-[#D4AF37] focus:outline-none"
                />
                <button
                  type="button"
                  disabled={discountLoading}
                  onClick={handleApplyDiscount}
                  className="midad-gold-btn cursor-pointer px-4 py-2 font-ui text-[12px] font-semibold whitespace-nowrap"
                >
                  {discountLoading ? "…" : "تطبيق"}
                </button>
              </div>
              {discountMsg && (
                <p className="mt-1.5 text-[12px] text-[#E8C766]">{discountMsg}</p>
              )}
            </div>

            <div className="space-y-2 border-t border-[rgba(255,255,255,0.06)] pt-4 text-[13px]">
              <div className="flex justify-between text-[#C9C3B6]">
                <span>السعر</span>
                <span className="tabular-nums">
                  {formatMinor(edition.priceEGPMinor, "EGP")} ج.م
                </span>
              </div>
              {appliedDiscountCode && (
                <div className="flex justify-between text-[#D4AF37]">
                  <span>الخصم ({appliedDiscountCode})</span>
                  <span className="tabular-nums">
                    -{formatMinor(discountAmountMinor, "EGP")} ج.م
                  </span>
                </div>
              )}
              <div className="flex justify-between text-[#C9C3B6]">
                <span>الشحن {governorate ? `(${governorate})` : "(حسب المحافظة)"}</span>
                <span className="tabular-nums">
                  {governorate ? `${formatMinor(shippingMinor, "EGP")} ج.م` : "—"}
                </span>
              </div>
              <div className="flex justify-between border-t border-[rgba(212,175,55,0.2)] pt-3">
                <span className="font-semibold text-[#F2EDE3]">الإجمالي</span>
                <span className="tabular-nums text-[20px] font-bold text-[#D4AF37]">
                  {formatMinor(totalMinor, "EGP")} ج.م
                </span>
              </div>
            </div>

            <button
              type="button"
              disabled={submitting || !anyMethodAvailable}
              onClick={handleSubmit}
              className="midad-gold-btn w-full cursor-pointer py-3.5 font-ui text-[13px] font-semibold disabled:cursor-not-allowed disabled:opacity-50"
            >
              {submitting
                ? "جارٍ إرسال الطلب…"
                : anyMethodAvailable
                  ? "تأكيد وإرسال الطلب"
                  : "الدفع غير متاح حالياً"}
            </button>
          </div>
        </aside>
      </div>
    </main>
  );
}
