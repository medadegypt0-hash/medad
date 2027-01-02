import { useEffect, useState } from "react";
import { MessageCircle } from "lucide-react";
import { formatMinor } from "../shared/money";
import {
  CLOTHING_SIZES,
  buildWhatsappHref,
  generateOrderCode,
  isPhysicalItem,
  requiresSize,
  type Edition,
  type PaymentMethod,
  type PublicSettings,
} from "../shared/types";
import { ColdStartLoader } from "./ColdStartLoader";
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
  const ar = lang === "ar";
  const [edition, setEdition] = useState<Edition | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);

  // Panel 1: Buyer details
  const [name, setName] = useState("");
  const [contact, setContact] = useState("");
  const [email, setEmail] = useState("");
  const [governorate, setGovernorate] = useState("");
  const [size, setSize] = useState<string>(() => {
    if (typeof window === "undefined") return "";
    return (new URLSearchParams(window.location.search).get("size") || "").toUpperCase();
  });
  const [governorateErr, setGovernorateErr] = useState<string | null>(null);
  const [sizeErr, setSizeErr] = useState<string | null>(null);
  const [nameErr, setNameErr] = useState<string | null>(null);
  const [contactErr, setContactErr] = useState<string | null>(null);

  // Panel 2: Payment method & receipt
  const hasInstapay = Boolean(settings.instapayHandle?.trim());
  const hasWallet = Boolean(settings.walletNumber?.trim());
  const hasBank = Boolean(settings.bankNote?.trim());
  const [method, setMethod] = useState<PaymentMethod>(
    hasInstapay ? "instapay" : hasWallet ? "wallet" : hasBank ? "bank" : "instapay"
  );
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

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    (async () => {
      // The Firestore SDK is ~100 kB gzipped and only needed when the server read fails, so it is
      // fetched on demand instead of riding along in the entry bundle every shopper downloads.
      // The server holds this product in its own cache, so opening the page costs no Firestore
      // read and no download of the Firestore SDK. The browser copy stays as a last resort for
      // when the server itself cannot answer.
      let found = null;
      if (!credentialsMissing) {
        try {
          found = await apiGetPublicEdition(slug);
        } catch {
          found = null;
        }
      }
      if (!found && firebaseCfg) {
        try {
          const { readPublicEditionFromFirestore } = await import("../lib/clientFirestore");
          found = await readPublicEditionFromFirestore(firebaseCfg, slug);
        } catch {
          found = null;
        }
      }
      if (!active) return;
      if (!found) setNotFound(true);
      else setEdition(found);
      setLoading(false);
    })();
    return () => {
      active = false;
    };
  }, [slug, firebaseCfg, credentialsMissing]);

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
      setContactErr("رقم واتساب أو الهاتف مطلوب.");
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
    setSubmitError(null);
    const okName = validateName(name);
    const okContact = validateContact(contact);
    if (!okName || !okContact) return;

    const physical = isPhysicalItem(edition);
    const sizeNeeded = requiresSize(edition);
    if (physical && sizeNeeded && !size) {
      setSizeErr("اختر المقاس قبل تأكيد الطلب.");
      return;
    }
    if (physical && !governorate) {
      setGovernorateErr("اختر المحافظة لحساب الشحن.");
      return;
    }
    const codFlow = physical && edition.paymentFlow !== "transfer_then_ship";
    if (!codFlow && !(hasInstapay || hasWallet || hasBank)) {
      setSubmitError("وسائل التحويل الرقمي غير مفعّلة حالياً. تواصل معنا عبر واتساب.");
      return;
    }
    if (!codFlow && !receiptUrl) {
      setReceiptErr("ارفع صورة التحويل قبل تأكيد الطلب.");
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
        governorate: physical ? governorate : "",
        size: physical && sizeNeeded ? size : undefined,
        paymentMethod: codFlow ? "cod" : method,
        receiptUrl: codFlow ? undefined : receiptUrl || undefined,
        discountCode: appliedDiscountCode || undefined,
      });
      if (!created.ok) {
        throw new Error(created.reason || "تعذر إنشاء الطلب.");
      }
      onNavigate(`/p/${edition.slug}/done/${created.code || code}`);
    } catch (err) {
      setSubmitError(
        err instanceof Error
          ? err.message
          : "لم نتمكن من إتمام الطلب. أعد المحاولة أو تواصل معنا."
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
            {ar ? "هذا المنتج غير متاح" : "Product unavailable"}
          </h1>
          <button
            type="button"
            onClick={() => onNavigate("/products")}
            className="midad-gold-btn mt-6 min-h-[44px] cursor-pointer px-6 font-ui text-[12px] font-semibold"
          >
            {ar ? "العودة للمنتجات" : "Back to products"}
          </button>
        </div>
      </main>
    );
  }

  const isPhysicalEdition = isPhysicalItem(edition);
  // Bags and accessories are physical but carry no size, and some physical products are paid by
  // transfer before shipping instead of cash on delivery. Both come from the product itself.
  const needsSize = requiresSize(edition);
  const payCod = isPhysicalEdition && edition.paymentFlow !== "transfer_then_ship";
  const availableSizes = needsSize
    ? edition.sizes && edition.sizes.length > 0
      ? edition.sizes
      : CLOTHING_SIZES
    : [];
  const shippingMinor = isPhysicalEdition ? shippingFeeForGovernorate(governorate) : 0;
  const totalMinor = Math.max(
    0,
    edition.priceEGPMinor - (appliedDiscountCode ? discountAmountMinor : 0) + shippingMinor
  );
  const transferHandle =
    method === "wallet"
      ? settings.walletNumber?.trim()
      : method === "bank"
        ? settings.bankNote?.trim()
        : settings.instapayHandle?.trim();
  const digitalMethodAvailable = hasInstapay || hasWallet || hasBank;
  const waHref = buildWhatsappHref(
    settings.whatsappNumber,
    `مرحباً مداد، أحتاج مساعدة في إتمام طلب: ${edition.title}`
  );

  return (
    <main className="mx-auto max-w-[1200px] px-4 py-8 sm:px-5">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <h1 className="midad-section-heading text-[24px] md:text-[28px]">
          {ar ? "إتمام الطلب" : "Checkout"}
        </h1>
        <button
          type="button"
          onClick={() => onNavigate(`/p/${edition.slug}`)}
          className="min-h-[44px] cursor-pointer text-[12px] text-[#8A93A5] hover:text-[#D4AF37]"
        >
          {ar ? "العودة للمنتج" : "Back to product"}
        </button>
      </div>

      {submitError && (
        <div className="mb-6 rounded-[10px] border border-[rgba(212,175,55,0.4)] bg-[#131A28] px-4 py-3 text-[13px] text-[#E8C766]">
          {submitError}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        <div className="space-y-6 lg:col-span-7">
          <section className="midad-card space-y-4 p-5 sm:p-6">
            <h2 className="font-display text-[20px] font-bold text-[#F2EDE3]">
              1. {ar ? "بياناتك" : "Your details"}
            </h2>

            <label className="block">
              <span className="mb-1.5 block font-ui text-[11px] text-[#C9C3B6]">
                {ar ? "الاسم الكامل" : "Full name"}
              </span>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                onBlur={() => validateName(name)}
                maxLength={120}
                className="min-h-[46px] w-full rounded-[10px] border border-[rgba(212,175,55,0.2)] bg-[#131A28] px-4 text-[#F2EDE3] focus:border-[#D4AF37] focus:outline-none"
              />
              {nameErr && <p className="mt-1 text-[11px] text-[#E8C766]">{nameErr}</p>}
            </label>

            <label className="block">
              <span className="mb-1.5 block font-ui text-[11px] text-[#C9C3B6]">
                {ar ? "رقم الهاتف / واتساب" : "Phone / WhatsApp"}
              </span>
              <input
                type="tel"
                dir="ltr"
                value={contact}
                onChange={(e) => setContact(e.target.value)}
                onBlur={() => validateContact(contact)}
                maxLength={160}
                placeholder="01XXXXXXXXX"
                className="min-h-[46px] w-full rounded-[10px] border border-[rgba(212,175,55,0.2)] bg-[#131A28] px-4 text-[#F2EDE3] tabular-nums focus:border-[#D4AF37] focus:outline-none"
              />
              {contactErr && <p className="mt-1 text-[11px] text-[#E8C766]">{contactErr}</p>}
            </label>

            <label className="block">
              <span className="mb-1.5 block font-ui text-[11px] text-[#C9C3B6]">
                {ar ? "البريد الإلكتروني (اختياري)" : "Email (optional)"}
              </span>
              <input
                type="email"
                dir="ltr"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="min-h-[46px] w-full rounded-[10px] border border-[rgba(255,255,255,0.08)] bg-[#131A28] px-4 text-[#F2EDE3] focus:border-[#D4AF37] focus:outline-none"
              />
            </label>

            {isPhysicalEdition && (
              <>
                {needsSize && (
                <div>
                  <span className="mb-2 block font-ui text-[11px] text-[#C9C3B6]">
                    {ar ? "المقاس (مطلوب)" : "Size (required)"}
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {availableSizes.map((sz) => (
                      <button
                        key={sz}
                        type="button"
                        onClick={() => {
                          setSize(sz);
                          setSizeErr(null);
                        }}
                        className={`min-h-[44px] min-w-[54px] cursor-pointer rounded-[10px] border px-3 font-ui text-[13px] font-semibold ${
                          size === sz
                            ? "border-[#D4AF37] bg-[#D4AF37] text-[#070A12]"
                            : "border-[rgba(212,175,55,0.25)] bg-[#131A28] text-[#F2EDE3] hover:border-[#D4AF37]"
                        }`}
                      >
                        {sz}
                      </button>
                    ))}
                  </div>
                  {sizeErr && <p className="mt-1 text-[11px] text-[#E8C766]">{sizeErr}</p>}
                </div>
                )}

                <label className="block">
                  <span className="mb-1.5 block font-ui text-[11px] text-[#C9C3B6]">
                    {ar ? "المحافظة (لحساب الشحن)" : "Governorate"}
                  </span>
                  <select
                    value={governorate}
                    onChange={(e) => {
                      setGovernorate(e.target.value);
                      if (e.target.value) setGovernorateErr(null);
                    }}
                    className="min-h-[46px] w-full rounded-[10px] border border-[rgba(212,175,55,0.2)] bg-[#131A28] px-4 text-[#F2EDE3] focus:border-[#D4AF37] focus:outline-none"
                  >
                    <option value="">{ar ? "اختر المحافظة" : "Select governorate"}</option>
                    {GOVERNORATES.map((g) => (
                      <option key={g} value={g}>
                        {g}
                      </option>
                    ))}
                  </select>
                  {governorateErr && (
                    <p className="mt-1 text-[11px] text-[#E8C766]">{governorateErr}</p>
                  )}
                  <p className="mt-1.5 text-[11px] text-[#8A93A5]">
                    {ar ? `الشحن حسب المحافظة: ${shippingSummaryAr()}` : "Shipping calculated by governorate."}
                  </p>
                </label>
              </>
            )}
          </section>

          <section className="midad-card space-y-3 p-5 sm:p-6">
            <h2 className="font-display text-[20px] font-bold text-[#F2EDE3]">
              {payCod ? "2. الدفع عند الاستلام" : "2. الدفع"}
            </h2>
            {payCod ? (
              <div className="rounded-[10px] border border-[rgba(212,175,55,0.4)] bg-[#131A28] px-4 py-3 text-[13px] leading-[1.8] text-[#E8C766]">
                لا يوجد دفع مسبق. تدفع كاش للمندوب عند استلام الطلب، ونتصل بك لتأكيد {needsSize ? "المقاس و" : ""}العنوان قبل الشحن.
              </div>
            ) : digitalMethodAvailable ? (
              <div className="space-y-3">
                <div className="flex flex-wrap gap-2">
                  {hasInstapay && (
                    <button
                      type="button"
                      onClick={() => {
                        setMethod("instapay");
                        setReceiptErr(null);
                      }}
                      className={`min-h-[44px] cursor-pointer rounded-[10px] border px-4 font-ui text-[12px] ${
                        method === "instapay"
                          ? "border-[#D4AF37] text-[#D4AF37]"
                          : "border-[rgba(212,175,55,0.25)] text-[#C9C3B6]"
                      }`}
                    >
                      إنستاباي
                    </button>
                  )}
                  {hasWallet && (
                    <button
                      type="button"
                      onClick={() => {
                        setMethod("wallet");
                        setReceiptErr(null);
                      }}
                      className={`min-h-[44px] cursor-pointer rounded-[10px] border px-4 font-ui text-[12px] ${
                        method === "wallet"
                          ? "border-[#D4AF37] text-[#D4AF37]"
                          : "border-[rgba(212,175,55,0.25)] text-[#C9C3B6]"
                      }`}
                    >
                      محفظة إلكترونية
                    </button>
                  )}
                  {hasBank && (
                    <button
                      type="button"
                      onClick={() => {
                        setMethod("bank");
                        setReceiptErr(null);
                      }}
                      className={`min-h-[44px] cursor-pointer rounded-[10px] border px-4 font-ui text-[12px] ${
                        method === "bank"
                          ? "border-[#D4AF37] text-[#D4AF37]"
                          : "border-[rgba(212,175,55,0.25)] text-[#C9C3B6]"
                      }`}
                    >
                      تحويل بنكي
                    </button>
                  )}
                </div>

                <div className="rounded-[10px] border border-[rgba(212,175,55,0.4)] bg-[#131A28] px-4 py-3 text-[13px] leading-[1.8] text-[#E8C766]">
                  حوّل {formatMinor(totalMinor, "EGP")} ج.م على{" "}
                  {method === "wallet" ? "المحفظة" : method === "bank" ? "الحساب" : "إنستاباي"}:{" "}
                  <span className="tabular-nums font-semibold">{transferHandle || "—"}</span>
                  {transferHandle && (
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(transferHandle).catch(() => {});
                        setCopiedKey("handle");
                        window.setTimeout(() => setCopiedKey(null), 1800);
                      }}
                      className="ms-2 cursor-pointer text-[11px] text-[#D4AF37] underline underline-offset-4"
                    >
                      {copiedKey === "handle" ? "تم النسخ" : "نسخ"}
                    </button>
                  )}
                </div>

                <label className="block">
                  <span className="mb-1.5 block font-ui text-[11px] text-[#C9C3B6]">
                    ارفع صورة إيصال التحويل
                  </span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => void handleReceiptChange(e.target.files?.[0])}
                    className="w-full cursor-pointer rounded-[10px] border border-[rgba(212,175,55,0.2)] bg-[#131A28] px-4 py-3 text-[12px] text-[#C9C3B6] file:me-3 file:cursor-pointer file:rounded-[8px] file:border-0 file:bg-[#D4AF37] file:px-3 file:py-1.5 file:font-ui file:text-[11px] file:text-[#070A12]"
                  />
                  {receiptUrl && (
                    <p className="mt-1.5 text-[11px] text-[#D4AF37]">
                      تم تجهيز الصورة ({Math.max(1, Math.round(receiptBytes / 1024))} كيلوبايت)
                    </p>
                  )}
                  {receiptErr && <p className="mt-1 text-[11px] text-[#E8C766]">{receiptErr}</p>}
                </label>
              </div>
            ) : (
              <div className="rounded-[10px] border border-[rgba(212,175,55,0.4)] bg-[#131A28] px-4 py-3 text-[13px] text-[#E8C766]">
                وسائل التحويل الرقمي غير مفعّلة حالياً. تواصل معنا عبر واتساب لإتمام طلبك.
              </div>
            )}

            <button
              type="button"
              onClick={() => onNavigate("/returns")}
              className="min-h-[36px] cursor-pointer text-[12px] text-[#D4AF37] underline underline-offset-4"
            >
              الاستبدال والاسترجاع خلال ١٤ يوم — التفاصيل
            </button>
          </section>
        </div>

        <aside className="lg:col-span-5">
          <div className="midad-panel-2 sticky top-6 space-y-5 p-5 sm:p-6">
            <h2 className="font-display text-[20px] font-bold text-[#F2EDE3]">
              3. {ar ? "الملخص" : "Summary"}
            </h2>

            <div className="flex items-center gap-3 border-b border-[rgba(255,255,255,0.06)] pb-4">
              <img
                src={
                  edition.coverImageUrl ||
                  (isPhysicalEdition ? "/images/cat-daywear.jpg" : "/images/cat-digital.jpg")
                }
                alt={edition.title}
                className="h-20 w-16 shrink-0 rounded-[8px] object-cover"
              />
              <div>
                <p className="font-display text-[17px] font-bold text-[#F2EDE3]">
                  {edition.title}
                </p>
                {isPhysicalEdition && size && (
                  <p className="text-[12px] text-[#C9C3B6]">المقاس: {size}</p>
                )}
                <p className="tabular-nums text-[13px] text-[#D4AF37]">
                  {formatMinor(edition.priceEGPMinor, "EGP")} ج.م
                </p>
              </div>
            </div>

            <div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={discountInput}
                  onChange={(e) => setDiscountInput(e.target.value)}
                  placeholder="كود الخصم (اختياري)"
                  className="min-h-[44px] flex-1 rounded-[10px] border border-[rgba(212,175,55,0.2)] bg-[#070A12] px-3 text-[13px] uppercase text-[#F2EDE3] placeholder:normal-case placeholder:text-[#8A93A5] focus:border-[#D4AF37] focus:outline-none"
                />
                <button
                  type="button"
                  disabled={discountLoading}
                  onClick={() => void handleApplyDiscount()}
                  className="midad-gold-btn min-h-[44px] cursor-pointer px-4 font-ui text-[12px] font-semibold whitespace-nowrap"
                >
                  {discountLoading ? "…" : "تطبيق"}
                </button>
              </div>
              {discountMsg && <p className="mt-1.5 text-[12px] text-[#E8C766]">{discountMsg}</p>}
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
              {isPhysicalEdition && (
                <div className="flex justify-between text-[#C9C3B6]">
                  <span>الشحن {governorate ? `(${governorate})` : "(حسب المحافظة)"}</span>
                  <span className="tabular-nums">
                    {governorate ? `${formatMinor(shippingMinor, "EGP")} ج.م` : "—"}
                  </span>
                </div>
              )}
              <div className="flex justify-between border-t border-[rgba(212,175,55,0.2)] pt-3">
                <span className="font-semibold text-[#F2EDE3]">الإجمالي</span>
                <span className="tabular-nums text-[20px] font-bold text-[#D4AF37]">
                  {formatMinor(totalMinor, "EGP")} ج.م
                </span>
              </div>
            </div>

            <button
              type="button"
              disabled={submitting || (!payCod && !digitalMethodAvailable)}
              onClick={() => void handleSubmit()}
              className="midad-gold-btn min-h-[48px] w-full cursor-pointer font-ui text-[13px] font-semibold disabled:cursor-not-allowed disabled:opacity-50"
            >
              {submitting ? "جارٍ إرسال الطلب…" : "تأكيد وإرسال الطلب"}
            </button>

            {waHref && (
              <a
                href={waHref}
                target="_blank"
                rel="noreferrer"
                className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-[999px] border border-[rgba(212,175,55,0.3)] bg-[#0F1420] font-ui text-[12px] text-[#D4AF37] hover:border-[#D4AF37]"
              >
                <MessageCircle className="h-4 w-4" />
                <span>مساعدة عبر واتساب</span>
              </a>
            )}
          </div>
        </aside>
      </div>
    </main>
  );
}
