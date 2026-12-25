import { useState } from "react";
import { CheckCircle2, Info, Save } from "lucide-react";
import type { PublicSettings } from "../../shared/types";
import { savePublicSettings } from "../../lib/clientFirestore";
import type { PublicFirebaseConfig } from "../../lib/firebase";

interface SettingsViewProps {
  lang: "ar" | "en";
  firebaseConfig: PublicFirebaseConfig | null;
  settings: PublicSettings;
  onSaved: (next: PublicSettings) => void;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE_RE = /^[0-9+\s-]{6,20}$/;

type FormState = {
  brandName: string;
  supportEmail: string;
  supportHours: string;
  whatsappNumber: string;
  instapayHandle: string;
  walletNumber: string;
  bankNote: string;
  deliveryTimeNote: string;
  legalName: string;
  commercialRegister: string;
  taxId: string;
  returnAddress: string;
  refundWindowDays: string;
};

function toForm(settings: PublicSettings): FormState {
  return {
    brandName: settings.brandName || "",
    supportEmail: settings.supportEmail || "",
    supportHours: settings.supportHours || "",
    whatsappNumber: settings.whatsappNumber || "",
    instapayHandle: settings.instapayHandle || "",
    walletNumber: settings.walletNumber || "",
    bankNote: settings.bankNote || "",
    deliveryTimeNote: settings.deliveryTimeNote || "",
    legalName: settings.legalName || "",
    commercialRegister: settings.commercialRegister || "",
    taxId: settings.taxId || "",
    returnAddress: settings.returnAddress || "",
    refundWindowDays: settings.refundWindowDays ? String(settings.refundWindowDays) : "14",
  };
}

export function SettingsView({ lang, firebaseConfig, settings, onSaved }: SettingsViewProps) {
  const ar = lang === "ar";
  const [form, setForm] = useState<FormState>(toForm(settings));
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const set = (key: keyof FormState) => (value: string) =>
    setForm((prev) => ({ ...prev, [key]: value }));

  const validate = (): string | null => {
    if (form.supportEmail.trim() && !EMAIL_RE.test(form.supportEmail.trim())) {
      return ar ? "بريد الدعم غير صحيح." : "Support email is not valid.";
    }
    if (form.whatsappNumber.trim() && !PHONE_RE.test(form.whatsappNumber.trim())) {
      return ar ? "رقم واتساب غير صحيح." : "WhatsApp number is not valid.";
    }
    if (form.walletNumber.trim() && !PHONE_RE.test(form.walletNumber.trim())) {
      return ar ? "رقم المحفظة غير صحيح." : "Wallet number is not valid.";
    }
    if (form.instapayHandle.trim() && form.instapayHandle.trim().length < 3) {
      return ar ? "حساب إنستاباي غير صحيح." : "InstaPay handle is not valid.";
    }
    const days = Number(form.refundWindowDays || "14");
    if (!Number.isFinite(days) || days < 14 || days > 90) {
      return ar
        ? "مدة الاسترجاع يجب أن تكون ١٤ يوماً على الأقل وفق القانون المصري."
        : "Refund window must be at least 14 days.";
    }
    return null;
  };

  const handleSave = async () => {
    setError(null);
    setSavedAt(null);
    const problem = validate();
    if (problem) {
      setError(problem);
      return;
    }
    setSaving(true);
    try {
      const patch = {
        brandName: form.brandName.trim() || "مداد | MIDAD",
        supportEmail: form.supportEmail.trim(),
        supportHours: form.supportHours.trim(),
        whatsappNumber: form.whatsappNumber.trim(),
        instapayHandle: form.instapayHandle.trim(),
        walletNumber: form.walletNumber.trim(),
        bankNote: form.bankNote.trim(),
        deliveryTimeNote: form.deliveryTimeNote.trim(),
        legalName: form.legalName.trim(),
        commercialRegister: form.commercialRegister.trim(),
        taxId: form.taxId.trim(),
        returnAddress: form.returnAddress.trim(),
        refundWindowDays: String(Math.max(14, Math.round(Number(form.refundWindowDays || "14")))),
      };
      await savePublicSettings(firebaseConfig, patch);
      onSaved({ ...settings, ...patch });
      setSavedAt(
        new Date().toLocaleTimeString(ar ? "ar-EG" : "en-GB", {
          hour: "2-digit",
          minute: "2-digit",
        })
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : ar
            ? "تعذر حفظ الإعدادات."
            : "Could not save settings."
      );
    } finally {
      setSaving(false);
    }
  };

  const field = (
    key: keyof FormState,
    labelAr: string,
    labelEn: string,
    placeholder: string,
    hintAr?: string
  ) => {
    const value = form[key];
    const empty = !value.trim();
    return (
      <label className="block">
        <span className="mb-1.5 flex items-center justify-between gap-2">
          <span className="font-ui text-[12px] text-[#C9C3B6]">{ar ? labelAr : labelEn}</span>
          <span
            className={`rounded-[6px] px-2 py-0.5 text-[10px] ${
              empty ? "bg-[#131A28] text-[#8A93A5]" : "bg-[#D4AF37]/15 text-[#D4AF37]"
            }`}
          >
            {empty ? (ar ? "غير مُعد" : "Not set") : ar ? "مُعد" : "Set"}
          </span>
        </span>
        <input
          type="text"
          dir={key === "supportEmail" || key === "instapayHandle" ? "ltr" : "auto"}
          value={value}
          onChange={(e) => set(key)(e.target.value)}
          placeholder={placeholder}
          className="w-full rounded-[10px] border border-[rgba(212,175,55,0.2)] bg-[#070A12] px-3 py-2.5 text-[13px] text-[#F2EDE3] placeholder:text-[#8A93A5] focus:border-[#D4AF37] focus:outline-none"
        />
        {hintAr && (
          <span className="mt-1 block text-[11px] text-[#8A93A5]">{hintAr}</span>
        )}
      </label>
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="midad-section-heading text-[22px]">
            {ar ? "إعدادات المتجر" : "Store settings"}
          </h1>
          <p className="mt-1 text-[12px] text-[#8A93A5]">
            {ar
              ? "ما لا تكتبه هنا لا يظهر للعميل: وسائل الدفع والتواصل تُخفى تلقائياً من المتجر وصفحة الدفع."
              : "Anything left empty is hidden from buyers: payment and contact options disappear from the store and checkout."}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void handleSave()}
          disabled={saving}
          className="midad-gold-btn inline-flex cursor-pointer items-center gap-2 px-5 py-2.5 font-ui text-[12px] font-semibold"
        >
          <Save className="h-4 w-4" />
          <span>{saving ? (ar ? "جارٍ الحفظ…" : "Saving…") : ar ? "حفظ الإعدادات" : "Save"}</span>
        </button>
      </div>

      {savedAt && (
        <div className="flex items-center gap-3 rounded-[10px] border border-[rgba(212,175,55,0.28)] bg-[#131A28] px-4 py-3 text-[13px] text-[#E8C766]">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{ar ? `تم حفظ الإعدادات (${savedAt}).` : `Settings saved (${savedAt}).`}</span>
        </div>
      )}
      {error && (
        <div className="rounded-[10px] border border-[rgba(212,175,55,0.4)] bg-[#131A28] px-4 py-3 text-[13px] text-[#E8C766]">
          {error}
        </div>
      )}

      <section className="midad-card space-y-4 p-6">
        <h2 className="font-display text-[19px] font-bold text-[#F2EDE3]">
          {ar ? "الدفع" : "Payment"}
        </h2>
        <div className="grid gap-4 sm:grid-cols-2">
          {field(
            "instapayHandle",
            "حساب إنستاباي",
            "InstaPay handle",
            "name@instapay",
            ar
              ? "اكتبه كما يظهر في تطبيق إنستاباي. لو تركته فاضي يختفي إنستاباي من صفحة الدفع."
              : "Shown at checkout. Leave empty to hide InstaPay."
          )}
          {field(
            "walletNumber",
            "رقم المحفظة (فودافون كاش)",
            "Wallet number",
            "01000000000",
            ar
              ? "لو تركته فاضي يختفي فودافون كاش من صفحة الدفع."
              : "Leave empty to hide Vodafone Cash."
          )}
        </div>
        {field(
          "bankNote",
          "ملاحظة تحويل بنكي (اختياري)",
          "Bank transfer note (optional)",
          ar ? "اسم البنك ورقم الحساب" : "Bank name and account number",
          ar
            ? "تظهر للعميل كبديل للتحويل. اتركها فاضية لو مش عايزها."
            : "Shown as a transfer option. Leave empty to hide."
        )}
      </section>

      <section className="midad-card space-y-4 p-6">
        <h2 className="font-display text-[19px] font-bold text-[#F2EDE3]">
          {ar ? "التواصل والدعم" : "Support"}
        </h2>
        <div className="grid gap-4 sm:grid-cols-2">
          {field(
            "supportEmail",
            "بريد الدعم",
            "Support email",
            "support@example.com",
            ar
              ? "يظهر في الفوتر وصفحة المنتج. لو فاضي يظهر بدله «عبر صفحة الدعم»."
              : "Shown in the footer. Leave empty to hide."
          )}
          {field(
            "whatsappNumber",
            "رقم واتساب",
            "WhatsApp number",
            "201000000000",
            ar
              ? "بصيغة دولية بدون +. زر واتساب لا يظهر قبل إدخاله."
              : "International format without +. The WhatsApp button stays hidden until set."
          )}
        </div>
        {field(
          "supportHours",
          "مواعيد الدعم",
          "Support hours",
          ar ? "من 10 ص إلى 6 م" : "10 AM to 6 PM",
          ar ? "تظهر بجانب بيانات التواصل." : "Shown next to the contact details."
        )}
      </section>

      <section className="midad-card space-y-4 p-6">
        <h2 className="font-display text-[19px] font-bold text-[#F2EDE3]">
          {ar ? "التسليم والعلامة" : "Delivery & brand"}
        </h2>
        {field(
          "deliveryTimeNote",
          "مدة التسليم",
          "Delivery time",
          ar ? "التسليم خلال 24 ساعة من تأكيد الدفع" : "Delivered within 24 hours of payment",
          ar
            ? "تظهر في صفحة المنتج وصفحة الدفع. لو فاضية لا نَعِد بمدة."
            : "Shown on product and checkout pages."
        )}
        {field("brandName", "اسم المتجر", "Brand name", "مداد | MIDAD")}
      </section>

      <section className="midad-card space-y-4 p-6">
        <h2 className="font-display text-[19px] font-bold text-[#F2EDE3]">
          {ar ? "البيانات القانونية للمتجر" : "Legal seller identity"}
        </h2>
        <div className="grid gap-4 sm:grid-cols-2">
          {field(
            "legalName",
            "الاسم القانوني / اسم الشركة",
            "Legal name",
            ar ? "مثال: مؤسسة مداد للتجارة" : "Legal entity name",
            ar ? "يظهر في الفوتر وصفحات السياسات." : "Shown in footer and policy pages."
          )}
          {field(
            "commercialRegister",
            "رقم السجل التجاري",
            "Commercial register",
            "—",
            ar ? "يظهر للعميل في صفحات السياسات لرفع الثقة والالتزام القانوني." : "Shown on policy pages."
          )}
          {field(
            "taxId",
            "رقم البطاقة الضريبية",
            "Tax ID",
            "—"
          )}
          {field(
            "refundWindowDays",
            "مدة الاسترجاع (أيام)",
            "Refund window (days)",
            "14",
            ar ? "الحد الأدنى القانوني في مصر ١٤ يوماً." : "Minimum 14 days under Egyptian law."
          )}
        </div>
        {field(
          "returnAddress",
          "عنوان الاستبدال والاسترجاع",
          "Return address",
          ar ? "المدينة، الحي، الشارع" : "City, district, street"
        )}
      </section>

      <div className="flex items-start gap-2 rounded-[10px] border border-[rgba(255,255,255,0.06)] bg-[#0F1420] px-4 py-3 text-[12px] text-[#8A93A5]">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#D4AF37]" />
        <span>
          {ar
            ? "الإعدادات تُحفظ في قاعدة البيانات مباشرة بحسابك، وتظهر في المتجر بعد تحديث الصفحة. الدفع بالبطاقة يحتاج مزوّد مدفوعات مفعّل من الخادم قبل أن يظهر."
            : "Settings save straight to the database under your account and appear on the store after a refresh. Card payment needs a provider configured on the server before it can be shown."}
        </span>
      </div>
    </div>
  );
}
