import { useState } from "react";
import { ChevronLeft, ChevronRight, Heart, Menu, MessageCircle, Search, User, Layers, X } from "lucide-react";
import { buildWhatsappHref } from "../shared/types";

export type StoreNavKey =
  | "home"
  | "products"
  | "track"
  | "custom"
  | "about"
  | "support";

interface StoreHeaderProps {
  lang: "ar" | "en";
  onToggleLang: (lang: "ar" | "en") => void;
  activeNav: StoreNavKey;
  onNavigate: (path: string) => void;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  wishlistCount: number;
  onOpenWishlist: () => void;
  ownerSignedIn: boolean;
  ownerEmail?: string | null;
  inboxCount?: number;
  whatsappNumber?: string;
}

const NAV_ITEMS: Array<{
  key: StoreNavKey;
  path: string;
  ar: string;
  en: string;
}> = [
  { key: "home", path: "/", ar: "الرئيسية", en: "Home" },
  { key: "products", path: "/products", ar: "المنتجات", en: "Products" },
  { key: "track", path: "/track", ar: "تتبّع طلبك", en: "Track Order" },
  { key: "custom", path: "/#custom", ar: "طلبات الجملة", en: "Bulk Orders" },
  { key: "about", path: "/#trust", ar: "من نحن", en: "About" },
  { key: "support", path: "/support", ar: "الدعم", en: "Support" },
];

export function StoreHeader({
  lang,
  onToggleLang,
  activeNav,
  onNavigate,
  searchQuery,
  onSearchChange,
  wishlistCount,
  onOpenWishlist,
  ownerSignedIn,
  inboxCount,
  whatsappNumber,
}: StoreHeaderProps) {
  const waHref = buildWhatsappHref(
    whatsappNumber,
    lang === "ar" ? "مرحباً مداد، أريد الاستفسار عن منتج." : "Hello MIDAD, I have a question about a product."
  );
  const [menuOpen, setMenuOpen] = useState(false);
  const ar = lang === "ar";

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (window.location.pathname !== "/products") {
      onNavigate("/products");
    }
  };

  return (
    <header className="w-full bg-[#070A12]">
      {/* 1. Utility bar */}
      <div className="min-h-[38px] border-b border-[rgba(255,255,255,0.06)] bg-[#070A12]">
        <div className="mx-auto flex h-full max-w-[1280px] items-center justify-between gap-3 px-4 py-1 sm:px-5">
          <div className="flex items-center gap-2 text-[11px] font-ui">
            <button
              type="button"
              onClick={() => onToggleLang("ar")}
              className={`min-h-[32px] cursor-pointer px-1 whitespace-nowrap shrink-0 transition-colors ${
                lang === "ar"
                  ? "text-[#D4AF37]"
                  : "text-[#8A93A5] hover:text-[#F2EDE3]"
              }`}
            >
              AR
            </button>
            <span className="text-[#8A93A5]" aria-hidden="true">
              |
            </span>
            <button
              type="button"
              onClick={() => onToggleLang("en")}
              className={`min-h-[32px] cursor-pointer px-1 whitespace-nowrap shrink-0 transition-colors ${
                lang === "en"
                  ? "text-[#D4AF37]"
                  : "text-[#8A93A5] hover:text-[#F2EDE3]"
              }`}
            >
              EN
            </button>
          </div>

          <div className="flex items-center gap-3 text-[11px] text-[#C9C3B6] sm:gap-4">
            {waHref && (
              <a
                href={waHref}
                target="_blank"
                rel="noreferrer"
                className="inline-flex min-h-[32px] items-center gap-1.5 whitespace-nowrap shrink-0 text-[#D4AF37] transition-colors hover:text-[#E8C766]"
              >
                <MessageCircle className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">
                  {lang === "ar" ? "واتساب" : "WhatsApp"}
                </span>
              </a>
            )}

            <button
              type="button"
              onClick={() => onNavigate("/app/today")}
              className="inline-flex min-h-[32px] cursor-pointer items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors hover:text-[#D4AF37]"
            >
              <User className="h-3.5 w-3.5 text-[#D4AF37]" />
              <span>
                {ownerSignedIn
                  ? lang === "ar"
                    ? "استوديو مداد"
                    : "Studio"
                  : lang === "ar"
                    ? "حساب المالك"
                    : "Owner"}
              </span>
            </button>
          </div>
        </div>
      </div>

      {/* 2. Header */}
      <div className="mx-auto flex min-h-[68px] max-w-[1280px] items-center justify-between gap-3 px-4 sm:gap-4 sm:px-5">
        <button
          type="button"
          onClick={() => onNavigate("/")}
          className="flex min-h-[44px] cursor-pointer flex-col items-start justify-center leading-none shrink-0 whitespace-nowrap"
        >
          <span className="font-display text-[24px] font-bold leading-none text-[#D4AF37]">
            مداد
          </span>
          <span className="midad-wordmark-latin mt-1">MEDAD</span>
        </button>

        <form onSubmit={handleSearchSubmit} className="relative hidden max-w-[520px] flex-1 md:block">
          <Search
            className="pointer-events-none absolute top-1/2 -translate-y-1/2 h-4 w-4 text-[#8A93A5]"
            style={{ insetInlineStart: "14px" }}
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder={
              lang === "ar" ? "ابحث عن منتج…" : "Search for a product…"
            }
            className="h-[44px] w-full rounded-[999px] border border-[rgba(212,175,55,0.18)] bg-[#0F1420] text-[13px] text-[#F2EDE3] placeholder:text-[#8A93A5] transition-colors focus:border-[#D4AF37] focus:outline-none"
            style={{ paddingInlineStart: "40px", paddingInlineEnd: "16px" }}
          />
        </form>

        <div className="flex items-center gap-2 shrink-0">
          {/* On phones the whole navigation lives behind this button, so no item is ever clipped. */}
          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            aria-expanded={menuOpen}
            aria-controls="mobile-nav-panel"
            aria-label={ar ? "القائمة" : "Menu"}
            title={ar ? "القائمة" : "Menu"}
            className="flex h-[44px] w-[44px] cursor-pointer items-center justify-center rounded-[10px] border border-[rgba(212,175,55,0.28)] bg-[#0F1420] text-[#D4AF37] transition-colors hover:border-[#D4AF37] md:hidden"
          >
            {menuOpen ? <X className="h-[18px] w-[18px]" /> : <Menu className="h-[18px] w-[18px]" />}
          </button>
          {waHref && (
            <a
              href={waHref}
              target="_blank"
              rel="noreferrer"
              aria-label={lang === "ar" ? "تواصل عبر واتساب" : "WhatsApp"}
              title={lang === "ar" ? "تواصل عبر واتساب" : "WhatsApp"}
              className="flex h-[44px] w-[44px] items-center justify-center rounded-[10px] border border-[rgba(212,175,55,0.28)] bg-[#0F1420] text-[#D4AF37] transition-colors hover:border-[#D4AF37] sm:hidden"
            >
              <MessageCircle className="h-[18px] w-[18px]" />
            </a>
          )}

          <button
            type="button"
            onClick={() => onNavigate("/app/today")}
            aria-label={lang === "ar" ? "استوديو مداد" : "MIDAD Studio"}
            title={lang === "ar" ? "استوديو مداد" : "MIDAD Studio"}
            className="relative flex h-[44px] w-[44px] cursor-pointer items-center justify-center rounded-[10px] border border-[rgba(212,175,55,0.18)] bg-[#0F1420] text-[#D4AF37] transition-colors hover:border-[#D4AF37]"
          >
            <Layers className="h-[18px] w-[18px]" />
            {ownerSignedIn && (inboxCount ?? 0) > 0 ? (
              <span className="absolute -top-1.5 -left-1.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-[#D4AF37] px-1 font-ui text-[10px] font-bold text-[#070A12]">
                {inboxCount}
              </span>
            ) : null}
          </button>

          <button
            type="button"
            onClick={onOpenWishlist}
            aria-label={lang === "ar" ? "المفضلة" : "Wishlist"}
            className="relative flex h-[44px] cursor-pointer items-center gap-1.5 rounded-[10px] border border-[rgba(212,175,55,0.22)] bg-[#0F1420] px-3 text-[#C9C3B6] transition-colors hover:border-[#D4AF37] hover:text-[#D4AF37]"
          >
            <Heart className="h-[18px] w-[18px]" />
            <span className="tabular-nums text-[12px] font-semibold">
              {wishlistCount}
            </span>
          </button>
        </div>
      </div>

      {/* Mobile navigation panel */}
      {menuOpen && (
        <div
          id="mobile-nav-panel"
          className="border-t border-[rgba(212,175,55,0.18)] bg-[#0F1420] px-4 pb-3 pt-1 md:hidden"
        >
          <ul className="flex flex-col">
            {NAV_ITEMS.map((item) => {
              const active = activeNav === item.key;
              return (
                <li key={item.key}>
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onNavigate(item.path);
                    }}
                    className={`flex min-h-[48px] w-full cursor-pointer items-center justify-between border-b border-[rgba(255,255,255,0.06)] text-start font-ui text-[14px] ${
                      active ? "text-[#D4AF37]" : "text-[#F2EDE3]"
                    }`}
                  >
                    <span>{ar ? item.ar : item.en}</span>
                    {ar ? (
                      <ChevronLeft className="h-4 w-4 text-[#8A93A5]" />
                    ) : (
                      <ChevronRight className="h-4 w-4 text-[#8A93A5]" />
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {/* Mobile search bar */}
      <form onSubmit={handleSearchSubmit} className="px-4 pb-3 md:hidden">
        <div className="relative">
          <Search
            className="pointer-events-none absolute top-1/2 h-4 w-4 -translate-y-1/2 text-[#8A93A5]"
            style={{ insetInlineStart: "14px" }}
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder={lang === "ar" ? "ابحث عن منتج…" : "Search for a product…"}
            className="h-[44px] w-full rounded-[999px] border border-[rgba(212,175,55,0.18)] bg-[#0F1420] text-[13px] text-[#F2EDE3] placeholder:text-[#8A93A5] focus:border-[#D4AF37] focus:outline-none"
            style={{ paddingInlineStart: "40px", paddingInlineEnd: "16px" }}
          />
        </div>
      </form>

      {/* 3. Nav row */}
      <nav
        aria-label={lang === "ar" ? "التنقل الرئيسي" : "Main navigation"}
        className="hidden h-[46px] border-t border-b border-[rgba(212,175,55,0.18)] bg-[#070A12] md:block"
      >
        <div className="no-scrollbar mx-auto flex h-full max-w-[1280px] items-center gap-5 overflow-x-auto px-4 sm:gap-6 sm:px-5">
          {NAV_ITEMS.map((item) => {
            const active = activeNav === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => onNavigate(item.path)}
                className={`relative flex h-full min-h-[44px] cursor-pointer items-center whitespace-nowrap shrink-0 font-ui text-[12px] transition-colors ${
                  active
                    ? "text-[#F2EDE3]"
                    : "text-[#8A93A5] hover:text-[#C9C3B6]"
                }`}
              >
                <span>{lang === "ar" ? item.ar : item.en}</span>
                {active && (
                  <span
                    className="absolute bottom-0 h-[2px] w-full bg-[#D4AF37]"
                    style={{ insetInlineStart: 0 }}
                  />
                )}
              </button>
            );
          })}
        </div>
      </nav>
    </header>
  );
}
