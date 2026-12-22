import type { PublicSettings } from "../shared/types";

interface StoreFooterProps {
  lang: "ar" | "en";
  settings: PublicSettings;
  onNavigate: (path: string) => void;
}

export function StoreFooter({ lang, settings, onNavigate }: StoreFooterProps) {
  const cols = [
    {
      title: lang === "ar" ? "الأقسام" : "Catalog",
      links: [
        { label: lang === "ar" ? "قمصان نوم" : "Nightwear", path: "/#products" },
        { label: lang === "ar" ? "بيجامات" : "Pyjamas", path: "/#products" },
        { label: lang === "ar" ? "أطقم رجالية" : "Men's Sets", path: "/#products" },
        { label: lang === "ar" ? "كل المنتجات" : "All Products", path: "/#products" },
      ],
    },
    {
      title: lang === "ar" ? "مداد" : "MIDAD",
      links: [
        { label: lang === "ar" ? "عن مداد" : "About", path: "/#trust" },
        { label: lang === "ar" ? "طلبات الجملة" : "Bulk Orders", path: "/#custom" },
        { label: lang === "ar" ? "الدفع والتوصيل" : "Payment & Delivery", path: "/#footer" },
        { label: lang === "ar" ? "الاستوديو للمالك" : "Owner Studio", path: "/app/today" },
      ],
    },
    {
      title: lang === "ar" ? "السياسات" : "Policies",
      links: [
        { label: lang === "ar" ? "سياسة الاسترداد" : "Refund Policy", path: "/#footer" },
        { label: lang === "ar" ? "شروط الترخيص" : "License Terms", path: "/#footer" },
        { label: lang === "ar" ? "الخصوصية" : "Privacy", path: "/#footer" },
        { label: lang === "ar" ? "الدعم الفني" : "Support", path: "/#footer" },
      ],
    },
    {
      title: lang === "ar" ? "التواصل" : "Contact",
      links: [
        {
          label:
            settings.supportEmail ||
            (lang === "ar" ? "عبر صفحة الدعم" : "Via support page"),
          path: "/#footer",
        },
        {
          label:
            settings.whatsappNumber ||
            (lang === "ar" ? "خدمة عملاء بالعربي" : "Arabic & English support"),
          path: "/#footer",
        },
      ],
    },
  ];

  return (
    <footer
      id="footer"
      className="mt-16 border-t border-[rgba(212,175,55,0.18)] bg-[#070A12]"
    >
      <div className="mx-auto max-w-[1280px] px-5 py-12">
        <div className="grid grid-cols-2 gap-8 md:grid-cols-4">
          {cols.map((col) => (
            <div key={col.title}>
              <h3 className="mb-4 font-ui text-[11px] font-semibold tracking-[0.12em] text-[#D4AF37]">
                {col.title}
              </h3>
              <ul className="space-y-2.5">
                {col.links.map((link) => (
                  <li key={link.label}>
                    <button
                      type="button"
                      onClick={() => onNavigate(link.path)}
                      className="cursor-pointer text-[13px] text-[#C9C3B6] transition-colors hover:text-[#F2EDE3] text-start"
                    >
                      {link.label}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        <div className="mt-12 flex flex-wrap items-center justify-between gap-6 border-t border-[rgba(255,255,255,0.06)] pt-8">
          <div className="flex flex-col items-start leading-none">
            <span className="font-display text-[22px] font-bold text-[#D4AF37]">
              مداد
            </span>
            <span className="midad-wordmark-latin mt-1">MEDAD</span>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-[12px] text-[#C9C3B6]">
            {settings.instapayHandle?.trim() && (
              <span className="rounded-[10px] border border-[rgba(212,175,55,0.18)] bg-[#0F1420] px-3.5 py-1.5 font-ui text-[11px]">
                {lang === "ar" ? "إنستاباي" : "InstaPay"}
              </span>
            )}
            {settings.walletNumber?.trim() && (
              <span className="rounded-[10px] border border-[rgba(212,175,55,0.18)] bg-[#0F1420] px-3.5 py-1.5 font-ui text-[11px]">
                {lang === "ar" ? "فودافون كاش" : "Vodafone Cash"}
              </span>
            )}
            {settings.cardEnabled === true && (
              <span className="rounded-[10px] border border-[rgba(255,255,255,0.06)] bg-[#0F1420] px-3.5 py-1.5 font-ui text-[11px] text-[#8A93A5]">
                {lang === "ar" ? "بطاقة" : "Card"}
              </span>
            )}
            {settings.bankNote?.trim() && (
              <span className="rounded-[10px] border border-[rgba(212,175,55,0.18)] bg-[#0F1420] px-3.5 py-1.5 font-ui text-[11px]">
                {lang === "ar" ? "تحويل بنكي" : "Bank transfer"}
              </span>
            )}
          </div>
        </div>
      </div>
    </footer>
  );
}
