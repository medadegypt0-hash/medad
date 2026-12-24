import type { ReactNode } from "react";
import { LogOut, Plus, Store } from "lucide-react";

interface StudioShellProps {
  lang: "ar" | "en";
  currentPath: string;
  ownerEmail: string | null;
  onNavigate: (path: string) => void;
  onSignOut: () => void;
  children: ReactNode;
}

export function StudioShell({
  lang,
  currentPath,
  ownerEmail,
  onNavigate,
  onSignOut,
  children,
}: StudioShellProps) {
  const tabs = [
    { path: "/app/studio", ar: "استوديو المالك", en: "Owner Studio" },
    { path: "/app/today", ar: "اليوم", en: "Today" },
    { path: "/app/orders", ar: "الطلبات", en: "Orders" },
    { path: "/app/products", ar: "المنتجات", en: "Products" },
    { path: "/app/files", ar: "ملفات الإصدارات", en: "Edition files" },
    { path: "/app/copilot", ar: "مساعد الردود", en: "Reply Copilot" },
    { path: "/app/settings", ar: "الإعدادات", en: "Settings" },
  ];

  const isActive = (p: string) => {
    if (p === "/app/make/new") return currentPath.startsWith("/app/make/");
    return currentPath === p;
  };

  return (
    <div className="min-h-[70vh] bg-[#070A12]">
      <div className="border-b border-[rgba(212,175,55,0.18)] bg-[#0F1420]">
        <div className="mx-auto flex max-w-[1280px] flex-wrap items-center justify-between gap-4 px-5 py-3">
          <div className="flex items-center gap-6 overflow-x-auto no-scrollbar">
            <span className="font-display text-[18px] font-bold text-[#D4AF37] whitespace-nowrap shrink-0">
              {lang === "ar" ? "استوديو مداد" : "MIDAD Studio"}
            </span>
            <nav className="flex items-center gap-5">
              {tabs.map((tab) => (
                <button
                  key={tab.path}
                  type="button"
                  onClick={() => onNavigate(tab.path)}
                  className={`relative cursor-pointer py-2 font-ui text-[12px] whitespace-nowrap shrink-0 transition-colors ${
                    isActive(tab.path)
                      ? "text-[#F2EDE3]"
                      : "text-[#8A93A5] hover:text-[#C9C3B6]"
                  }`}
                >
                  {lang === "ar" ? tab.ar : tab.en}
                  {isActive(tab.path) && (
                    <span
                      className="absolute bottom-0 h-[2px] w-full bg-[#D4AF37]"
                      style={{ insetInlineStart: 0 }}
                    />
                  )}
                </button>
              ))}
            </nav>
          </div>

          <div className="flex items-center gap-3 text-[12px]">
            {ownerEmail && (
              <span className="hidden text-[#8A93A5] sm:inline">{ownerEmail}</span>
            )}
            <a
              href="https://amun-1.onrender.com/app/studio-v2"
              target="_blank"
              rel="noreferrer"
              className="midad-gold-btn hidden sm:inline-flex cursor-pointer items-center gap-1.5 px-4 py-1.5 font-ui text-[11px] font-semibold whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{lang === "ar" ? "اصنع في آمون" : "Make in AMUN"}</span>
            </a>
            <button
              type="button"
              onClick={() => onNavigate("/")}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-[10px] border border-[rgba(255,255,255,0.08)] bg-[#131A28] px-3 py-1.5 text-[#C9C3B6] hover:text-[#F2EDE3] whitespace-nowrap"
            >
              <Store className="h-3.5 w-3.5 text-[#D4AF37]" />
              <span>{lang === "ar" ? "المتجر" : "Store"}</span>
            </button>
            <button
              type="button"
              onClick={onSignOut}
              aria-label={lang === "ar" ? "خروج" : "Sign out"}
              className="inline-flex cursor-pointer items-center justify-center rounded-[10px] border border-[rgba(255,255,255,0.08)] bg-[#131A28] p-2 text-[#8A93A5] hover:text-[#E8C766]"
            >
              <LogOut className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>

      <div className="mx-auto max-w-[1280px] px-5 py-8">{children}</div>
    </div>
  );
}
