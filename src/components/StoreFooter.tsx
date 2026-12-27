import { MessageCircle } from "lucide-react";
import { buildWhatsappHref, type PublicSettings } from "../shared/types";

interface StoreFooterProps {
  lang: "ar" | "en";
  settings: PublicSettings;
  onNavigate: (path: string) => void;
}

export function StoreFooter({ lang, settings, onNavigate }: StoreFooterProps) {
  const ar = lang === "ar";
  const waHref = buildWhatsappHref(
    settings.whatsappNumber,
    ar ? "مرحباً مداد، أحتاج مساعدة." : "Hello MIDAD, I need help."
  );
  // A real support address or nothing: the footer never advertises a missing email.
  const supportEmail = String(settings.supportEmail || "").trim();

  const cols: Array<{
    title: string;
    links: Array<{ label: string; path?: string; href?: string }>;
  }> = [
    {
      title: ar ? "الأقسام" : "Catalog",
      links: [
        { label: ar ? "كل المنتجات" : "All Products", path: "/products" },
        { label: ar ? "قمصان نوم وبيجامات" : "Nightwear & Pyjamas", path: "/products?cat=nightwear" },
        { label: ar ? "رجالي" : "Men's Sets", path: "/products?cat=men" },
      ],
    },
    {
      title: ar ? "مداد" : "MIDAD",
      links: [
        { label: ar ? "تتبّع طلبك" : "Track Order", path: "/track" },
        { label: ar ? "طلبات الجملة" : "Bulk Orders", path: "/#custom" },
        { label: ar ? "عن مداد" : "About", path: "/#trust" },
        { label: ar ? "استوديو المالك" : "Owner Studio", path: "/app/today" },
      ],
    },
    {
      title: ar ? "السياسات" : "Policies",
      links: [
        { label: ar ? "الاستبدال والاسترجاع" : "Returns & Refunds", path: "/returns" },
        { label: ar ? "الشحن والتوصيل" : "Shipping & Delivery", path: "/shipping" },
        { label: ar ? "الشروط والأحكام" : "Terms & Conditions", path: "/terms" },
        { label: ar ? "سياسة الخصوصية" : "Privacy Policy", path: "/privacy" },
      ],
    },
    {
      title: ar ? "التواصل والدعم" : "Contact & Support",
      links: [
        { label: ar ? "مركز الدعم" : "Support Center", path: "/support" },
        ...(supportEmail
          ? [{ label: supportEmail, href: `mailto:${supportEmail}` }]
          : []),
      ],
    },
  ];

  return (
    <footer
      id="footer"
      className="mt-16 border-t border-[rgba(212,175,55,0.18)] bg-[#070A12]"
    >
      <div className="mx-auto max-w-[1280px] px-4 py-12 sm:px-5">
        <div className="grid grid-cols-2 gap-8 md:grid-cols-4">
          {cols.map((col) => (
            <div key={col.title}>
              <h3 className="mb-4 font-ui text-[11px] font-semibold tracking-[0.12em] text-[#D4AF37]">
                {col.title}
              </h3>
              <ul className="space-y-1.5">
                {col.links.map((link) => (
                  <li key={link.label}>
                    {link.href ? (
                      <a
                        href={link.href}
                        className="flex min-h-[36px] items-center break-all text-start text-[13px] text-[#C9C3B6] transition-colors hover:text-[#F2EDE3]"
                      >
                        {link.label}
                      </a>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onNavigate(link.path || "/")}
                        className="min-h-[36px] cursor-pointer text-start text-[13px] text-[#C9C3B6] transition-colors hover:text-[#F2EDE3]"
                      >
                        {link.label}
                      </button>
                    )}
                  </li>
                ))}
                {col.title === (ar ? "التواصل والدعم" : "Contact & Support") && waHref && (
                  <li className="pt-1">
                    <a
                      href={waHref}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-[10px] border border-[rgba(212,175,55,0.35)] bg-[#0F1420] px-3.5 text-[12px] text-[#D4AF37] transition-colors hover:border-[#D4AF37]"
                    >
                      <MessageCircle className="h-3.5 w-3.5" />
                      <span>{settings.whatsappNumber}</span>
                    </a>
                  </li>
                )}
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
            {settings.legalName && (
              <p className="mt-2 text-[11px] text-[#8A93A5]">
                {settings.legalName}
                {settings.commercialRegister ? ` · س.ت: ${settings.commercialRegister}` : ""}
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3 text-[12px] text-[#C9C3B6]">
            <span className="rounded-[10px] border border-[rgba(212,175,55,0.18)] bg-[#0F1420] px-3.5 py-1.5 font-ui text-[11px]">
              {ar ? "الدفع عند الاستلام" : "Cash on Delivery"}
            </span>
            {settings.cardEnabled === true && (
              <span className="rounded-[10px] border border-[rgba(255,255,255,0.06)] bg-[#0F1420] px-3.5 py-1.5 font-ui text-[11px] text-[#8A93A5]">
                {ar ? "بطاقة" : "Card"}
              </span>
            )}
            {settings.instapayHandle?.trim() && (
              <span className="rounded-[10px] border border-[rgba(212,175,55,0.18)] bg-[#0F1420] px-3.5 py-1.5 font-ui text-[11px]">
                {ar ? "إنستاباي" : "InstaPay"}
              </span>
            )}
          </div>
        </div>
      </div>
    </footer>
  );
}
