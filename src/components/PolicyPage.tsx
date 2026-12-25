import { ArrowRight, Mail, MessageCircle, ShieldCheck, Truck } from "lucide-react";
import { shippingSummaryAr } from "../shared/shipping";
import { DEFAULT_PUBLIC_SETTINGS, buildWhatsappHref, type PublicSettings } from "../shared/types";

export type PolicyPageKey = "returns" | "terms" | "privacy" | "shipping" | "support";

interface PolicyPageProps {
  lang: "ar" | "en";
  page?: PolicyPageKey;
  settings?: PublicSettings;
  onNavigate: (path: string) => void;
}

const TITLES: Record<PolicyPageKey, { ar: string; en: string }> = {
  returns: { ar: "الاستبدال والاسترجاع", en: "Returns and Exchanges" },
  terms: { ar: "الشروط والأحكام", en: "Terms and Conditions" },
  privacy: { ar: "سياسة الخصوصية", en: "Privacy Policy" },
  shipping: { ar: "الشحن والتوصيل", en: "Shipping and Delivery" },
  support: { ar: "الدعم والتواصل", en: "Support and Contact" },
};

export function PolicyPage({
  lang,
  page = "returns",
  settings = DEFAULT_PUBLIC_SETTINGS,
  onNavigate,
}: PolicyPageProps) {
  const ar = lang === "ar";
  const refundDays = Number(settings.refundWindowDays) || 14;
  const waHref = buildWhatsappHref(
    settings.whatsappNumber,
    ar ? "مرحباً مداد، أحتاج مساعدة بخصوص المتجر." : "Hello MIDAD, I need help."
  );

  const tabs: Array<{ key: PolicyPageKey; path: string }> = [
    { key: "returns", path: "/returns" },
    { key: "shipping", path: "/shipping" },
    { key: "terms", path: "/terms" },
    { key: "privacy", path: "/privacy" },
    { key: "support", path: "/support" },
  ];

  const hasLegalMeta = Boolean(
    settings.legalName?.trim() ||
      settings.commercialRegister?.trim() ||
      settings.taxId?.trim() ||
      settings.returnAddress?.trim()
  );

  return (
    <main className="mx-auto max-w-[840px] px-4 py-10 sm:px-5">
      <button
        type="button"
        onClick={() => onNavigate("/")}
        className="mb-5 inline-flex min-h-[44px] cursor-pointer items-center gap-2 text-[12px] text-[#C9C3B6] hover:text-[#D4AF37]"
      >
        <ArrowRight className="h-4 w-4 rotate-180" />
        {ar ? "العودة للمتجر" : "Back to store"}
      </button>

      {/* Policy navigation tabs */}
      <nav className="no-scrollbar mb-6 flex gap-2 overflow-x-auto pb-1">
        {tabs.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => onNavigate(t.path)}
            className={`min-h-[40px] shrink-0 cursor-pointer rounded-[999px] border px-4 font-ui text-[12px] whitespace-nowrap transition-colors ${
              page === t.key
                ? "border-[#D4AF37] bg-[#D4AF37] font-semibold text-[#070A12]"
                : "border-[rgba(212,175,55,0.22)] bg-[#0F1420] text-[#C9C3B6] hover:border-[#D4AF37]"
            }`}
          >
            {ar ? TITLES[t.key].ar : TITLES[t.key].en}
          </button>
        ))}
      </nav>

      <h1 className="midad-section-heading text-[26px] md:text-[32px]">
        {ar ? TITLES[page].ar : TITLES[page].en}
      </h1>

      <div className="mt-6 space-y-5 text-[14px] leading-[1.9] text-[#C9C3B6]">
        {page === "returns" && (
          <>
            <section className="midad-card p-6">
              <h2 className="mb-3 font-display text-[19px] font-bold text-[#F2EDE3]">
                {ar
                  ? `${refundDays} يوم استبدال أو استرجاع من غير سبب`
                  : `${refundDays} days, no reason needed`}
              </h2>
              <p>
                {ar
                  ? `عندك ${refundDays} يوماً من يوم الاستلام لاستبدال المنتج أو إرجاعه واسترداد المبلغ كاملاً بدون سبب، وفق الحد الذي يضمنه قانون حماية المستهلك المصري في البيع عن بُعد. تواصل معنا برقم الطلب عبر واتساب أو البريد لنرتّب الاستلام خلال أسبوع.`
                  : `You have ${refundDays} days from delivery to exchange or return an eligible item for a full refund under Egyptian distance-selling law. Contact us with your order code and we will arrange collection within a week.`}
              </p>
            </section>
            <section className="midad-card p-6">
              <h2 className="mb-3 font-display text-[19px] font-bold text-[#F2EDE3]">
                {ar ? "٣٠ يوم لو المنتج فيه عيب" : "30 days for a defect"}
              </h2>
              <p>
                {ar
                  ? "لو ظهر عيب بالمنتج، عندك 30 يوماً من الاستلام للاستبدال أو الاسترجاع بدون تكلفة إضافية. وفي حالة الخلاف يحق لك التقدّم بشكوى لجهاز حماية المستهلك على رقم 19588."
                  : "If an item is defective, you have 30 days from delivery for a free exchange or refund. Disputes may be referred to the Egyptian Consumer Protection Agency (19588)."}
              </p>
            </section>
            <section className="midad-card p-6">
              <h2 className="mb-3 font-display text-[19px] font-bold text-[#F2EDE3]">
                {ar ? "الاستثناءات القانونية" : "Legal exceptions"}
              </h2>
              <ul className="list-disc space-y-1.5 ps-5">
                <li>
                  {ar
                    ? "الملابس الداخلية وقمصان النوم واللانجيري إذا تم فتح الغلاف الأصلي (نقبل استبدال المقاس إذا لم تُلبس والغلاف سليم)."
                    : "Underwear and nightwear once original packaging is opened (size exchanges accepted if unworn and sealed)."}
                </li>
                <li>
                  {ar
                    ? "المنتجات الرقمية القابلة للتحميل الفوري بعد تسليم الملف (ما لم يكن الملف تالفاً أو مختلفاً عن الوصف)."
                    : "Downloadable digital files after delivery unless corrupted or materially misdescribed."}
                </li>
                <li>
                  {ar
                    ? "المنتجات المخصصة أو التي تعرّضت لسوء استخدام بعد الاستلام."
                    : "Custom-made products or items damaged by customer misuse."}
                </li>
              </ul>
            </section>
          </>
        )}

        {page === "shipping" && (
          <>
            <section className="midad-card p-6">
              <div className="mb-3 flex items-center gap-2 text-[#D4AF37]">
                <Truck className="h-5 w-5" />
                <h2 className="font-display text-[19px] font-bold text-[#F2EDE3]">
                  {ar ? "أسعار ومدة الشحن للملابس" : "Clothing shipping rates & timeframe"}
                </h2>
              </div>
              <p>
                {ar
                  ? settings.deliveryTimeNote?.trim() ||
                    "التوصيل من 3 إلى 5 أيام عمل حسب المحافظة. بنتصل بك هاتفياً لتأكيد المقاس والعنوان قبل خروج الشحنة."
                  : "Delivery takes 3 to 5 working days depending on governorate. We confirm size and address by phone before dispatch."}
              </p>
              <p className="mt-3 rounded-[10px] border border-[rgba(212,175,55,0.22)] bg-[#131A28] px-4 py-3 text-[13px] text-[#E8C766]">
                {ar
                  ? `شرائح الشحن: ${shippingSummaryAr()}`
                  : "Shipping fees are calculated automatically at checkout based on your governorate (95–105 EGP)."}
              </p>
            </section>
            <section className="midad-card p-6">
              <h2 className="mb-2 font-display text-[19px] font-bold text-[#F2EDE3]">
                {ar ? "تسليم المنتجات الرقمية" : "Digital edition delivery"}
              </h2>
              <p>
                {ar
                  ? "المنتجات الرقمية (PDF / حزم / كورسات) لا تحتاج شحن ولا مندوب. بمجرد اعتماد التحويل، يظهر رابط تحميل محمي في صفحة تتبّع طلبك."
                  : "Digital editions require no shipping. Once payment is verified, a signed download link appears on your order tracking page."}
              </p>
            </section>
          </>
        )}

        {page === "terms" && (
          <>
            <section className="midad-card p-6">
              <h2 className="mb-3 font-display text-[19px] font-bold text-[#F2EDE3]">
                {ar ? "أحكام البيع والأسعار" : "Sales & pricing"}
              </h2>
              <p>
                {ar
                  ? "جميع الأسعار معروضة بالجنيه المصري وتشمل المنتج فقط؛ رسوم الشحن للملابس تُحسب وتُعرض بوضوح قبل تأكيد الطلب. الطلبات الرقمية تُسدّد بالتحويل الإلكتروني وتُسلّم بعد المراجعة."
                  : "Prices are shown in EGP for the item itself. Shipping fees for physical clothing are displayed clearly at checkout before confirming your order."}
              </p>
            </section>
            <section className="midad-card p-6">
              <h2 className="mb-3 font-display text-[19px] font-bold text-[#F2EDE3]">
                {ar ? "حقوق الملكية والاستخدام" : "Licensing & usage"}
              </h2>
              <p>
                {ar
                  ? "المنتجات الرقمية مخصصة للاستخدام الشخصي أو التجاري المحدد في صفحة كل إصدار، ولا يجوز إعادة بيعها أو توزيع روابط التحميل الخاصة."
                  : "Digital editions are licensed for the personal or commercial use specified on each product page and may not be redistributed."}
              </p>
            </section>
          </>
        )}

        {page === "privacy" && (
          <>
            <section className="midad-card p-6">
              <h2 className="mb-3 font-display text-[19px] font-bold text-[#F2EDE3]">
                {ar ? "البيانات التي نجمعها" : "Data we collect"}
              </h2>
              <p>
                {ar
                  ? "نجمع فقط البيانات اللازمة لتنفيذ طلبك: الاسم، رقم الهاتف أو واتساب، البريد الإلكتروني (اختياري)، المحافظة والمقاس للملابس، أو إيصال التحويل للمنتجات الرقمية."
                  : "We collect only the details needed to fulfill your order: name, phone/WhatsApp number, optional email, governorate and size for clothing, or transfer receipt for digital items."}
              </p>
            </section>
            <section className="midad-card p-6">
              <h2 className="mb-3 font-display text-[19px] font-bold text-[#F2EDE3]">
                {ar ? "حماية البيانات وعدم بيعها" : "Data protection"}
              </h2>
              <p>
                {ar
                  ? "لا نبيع بياناتك لأي طرف ثالث، ولا نشاركها إلا مع شركة الشحن/المورد لتسليم طلبك فقط. يمكنك طلب حذف بيانات تواصلك عبر صفحة الدعم."
                  : "We never sell your data. Contact details are shared only with our fulfillment courier to deliver your order."}
              </p>
            </section>
          </>
        )}

        {page === "support" && (
          <section className="midad-card space-y-4 p-6">
            <h2 className="font-display text-[19px] font-bold text-[#F2EDE3]">
              {ar ? "كيف تتواصل معنا" : "How to reach us"}
            </h2>
            <div className="flex flex-wrap gap-3">
              {waHref && (
                <a
                  href={waHref}
                  target="_blank"
                  rel="noreferrer"
                  className="midad-gold-btn inline-flex min-h-[46px] items-center gap-2 px-5 font-ui text-[13px] font-semibold"
                >
                  <MessageCircle className="h-4 w-4" />
                  <span>{ar ? `واتساب: ${settings.whatsappNumber}` : `WhatsApp: ${settings.whatsappNumber}`}</span>
                </a>
              )}
              {settings.supportEmail && (
                <a
                  href={`mailto:${settings.supportEmail}`}
                  className="inline-flex min-h-[46px] items-center gap-2 rounded-[999px] border border-[rgba(212,175,55,0.35)] bg-[#131A28] px-5 font-ui text-[13px] text-[#F2EDE3] hover:border-[#D4AF37]"
                >
                  <Mail className="h-4 w-4 text-[#D4AF37]" />
                  <span>{settings.supportEmail}</span>
                </a>
              )}
            </div>
            {!waHref && !settings.supportEmail && (
              <p className="text-[13px] text-[#E8C766]">
                {ar
                  ? "بيانات التواصل المباشر لم تُضَف بعد في إعدادات المتجر."
                  : "Direct contact details have not been configured in store settings yet."}
              </p>
            )}
            <p className="text-[13px] text-[#8A93A5]">
              {ar
                ? "لو لديك كود طلب، يمكنك تتبّع حالته أو إعادة إصدار رابط التحميل من صفحة تتبّع الطلب."
                : "If you have an order code, check its status on the Track Order page."}
            </p>
            <button
              type="button"
              onClick={() => onNavigate("/track")}
              className="min-h-[44px] cursor-pointer rounded-[999px] border border-[rgba(212,175,55,0.3)] px-5 font-ui text-[12px] text-[#F2EDE3] hover:border-[#D4AF37]"
            >
              {ar ? "افتح صفحة تتبّع الطلب" : "Open Track Order"}
            </button>
          </section>
        )}

        {/* Legal identity card from settings */}
        {hasLegalMeta && (
          <section className="midad-panel-2 p-5 text-[12px] text-[#C9C3B6]">
            <h2 className="mb-2 font-ui text-[11px] font-semibold text-[#D4AF37]">
              {ar ? "بيانات البائع القانونية" : "Legal Seller Identity"}
            </h2>
            <ul className="space-y-1">
              {settings.legalName && <li>{ar ? "الاسم القانوني:" : "Legal name:"} {settings.legalName}</li>}
              {settings.commercialRegister && <li>{ar ? "السجل التجاري:" : "Commercial register:"} {settings.commercialRegister}</li>}
              {settings.taxId && <li>{ar ? "البطاقة الضريبية:" : "Tax ID:"} {settings.taxId}</li>}
              {settings.returnAddress && <li>{ar ? "عنوان الاسترجاع:" : "Return address:"} {settings.returnAddress}</li>}
            </ul>
          </section>
        )}
      </div>

      <div className="mt-8 flex items-center gap-2 text-[12px] text-[#8A93A5]">
        <ShieldCheck className="h-4 w-4 text-[#D4AF37]" />
        <span>{ar ? "جهاز حماية المستهلك المصري: ١٩٥٨٨" : "Egyptian Consumer Protection Agency: 19588"}</span>
      </div>
    </main>
  );
}
