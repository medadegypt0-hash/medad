import { Heart, Search, ShoppingBag, User, Layers } from "lucide-react";

export type StoreNavKey =
  | "home"
  | "products"
  | "custom"
  | "business"
  | "about"
  | "support";

interface StoreHeaderProps {
  lang: "ar" | "en";
  onToggleLang: (lang: "ar" | "en") => void;
  activeNav: StoreNavKey;
  onNavigate: (path: string) => void;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  cartCount: number;
  wishlistCount: number;
  onOpenCart: () => void;
  onOpenWishlist: () => void;
  ownerSignedIn: boolean;
  ownerEmail?: string | null;
  inboxCount?: number;
}

const NAV_ITEMS: Array<{
  key: StoreNavKey;
  path: string;
  ar: string;
  en: string;
}> = [
  { key: "home", path: "/", ar: "الرئيسية", en: "Home" },
  { key: "products", path: "/#products", ar: "المنتجات", en: "Products" },
  { key: "custom", path: "/#custom", ar: "طلبات الجملة", en: "Bulk Orders" },
  { key: "about", path: "/#trust", ar: "من نحن", en: "About" },
  { key: "support", path: "/#footer", ar: "الدعم", en: "Support" },
];

export function StoreHeader({
  lang,
  onToggleLang,
  activeNav,
  onNavigate,
  searchQuery,
  onSearchChange,
  cartCount,
  wishlistCount,
  onOpenCart,
  onOpenWishlist,
  ownerSignedIn,
  inboxCount,
}: StoreHeaderProps) {
  return (
    <header className="w-full bg-[#070A12]">
      {/* 1. Utility bar, 34px */}
      <div className="h-[34px] border-b border-[rgba(255,255,255,0.06)] bg-[#070A12]">
        <div className="mx-auto flex h-full max-w-[1280px] items-center justify-between gap-3 px-5">
          <div className="flex items-center gap-2 text-[11px] font-ui">
            <button
              type="button"
              onClick={() => onToggleLang("ar")}
              className={`cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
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
              className={`cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                lang === "en"
                  ? "text-[#D4AF37]"
                  : "text-[#8A93A5] hover:text-[#F2EDE3]"
              }`}
            >
              EN
            </button>
          </div>

          <div className="flex items-center gap-4 text-[11px] text-[#C9C3B6]">
            <button
              type="button"
              onClick={() => onNavigate("/app/today")}
              className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors hover:text-[#D4AF37]"
            >
              <User className="h-3.5 w-3.5 text-[#D4AF37]" />
              <span>
                {ownerSignedIn
                  ? lang === "ar"
                    ? "استوديو مداد"
                    : "Studio"
                  : lang === "ar"
                    ? "تسجيل / حسابي"
                    : "Sign in / Account"}
              </span>
            </button>

            <button
              type="button"
              onClick={onOpenWishlist}
              aria-label={lang === "ar" ? "المفضلة" : "Wishlist"}
              className="inline-flex cursor-pointer items-center gap-1 text-[#C9C3B6] transition-colors hover:text-[#D4AF37] shrink-0"
            >
              <Heart className="h-3.5 w-3.5" />
              <span className="tabular-nums">{wishlistCount}</span>
            </button>

            <button
              type="button"
              onClick={onOpenCart}
              aria-label={lang === "ar" ? "السلة" : "Cart"}
              className="inline-flex cursor-pointer items-center gap-1 text-[#C9C3B6] transition-colors hover:text-[#D4AF37] shrink-0"
            >
              <ShoppingBag className="h-3.5 w-3.5" />
              <span className="tabular-nums">{cartCount}</span>
            </button>
          </div>
        </div>
      </div>

      {/* 2. Header, 64px */}
      <div className="mx-auto flex h-[64px] max-w-[1280px] items-center justify-between gap-4 px-5">
        <button
          type="button"
          onClick={() => onNavigate("/")}
          className="flex cursor-pointer flex-col items-start leading-none shrink-0 whitespace-nowrap"
        >
          <span className="font-display text-[24px] font-bold leading-none text-[#D4AF37]">
            مداد
          </span>
          <span className="midad-wordmark-latin mt-1">MEDAD</span>
        </button>

        <div className="relative hidden max-w-[520px] flex-1 md:block">
          <Search
            className="pointer-events-none absolute top-1/2 -translate-y-1/2 h-4 w-4 text-[#8A93A5]"
            style={{ insetInlineStart: "14px" }}
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder={
              lang === "ar"
                ? "ابحث عن منتج…"
                : "Search for a product…"
            }
            className="h-[40px] w-full rounded-[999px] border border-[rgba(212,175,55,0.18)] bg-[#0F1420] text-[13px] text-[#F2EDE3] placeholder:text-[#8A93A5] transition-colors focus:border-[#D4AF37] focus:outline-none"
            style={{ paddingInlineStart: "40px", paddingInlineEnd: "16px" }}
          />
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onNavigate("/app/today")}
            aria-label={lang === "ar" ? "استوديو مداد" : "MIDAD Studio"}
            title={lang === "ar" ? "استوديو مداد" : "MIDAD Studio"}
            className="relative flex h-[40px] w-[40px] cursor-pointer items-center justify-center rounded-[10px] border border-[rgba(212,175,55,0.18)] bg-[#0F1420] text-[#D4AF37] transition-colors hover:border-[#D4AF37]"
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
            className="relative flex h-[40px] w-[40px] cursor-pointer items-center justify-center rounded-[10px] border border-[rgba(255,255,255,0.06)] bg-[#0F1420] text-[#C9C3B6] transition-colors hover:text-[#D4AF37]"
          >
            <Heart className="h-[18px] w-[18px]" />
          </button>

          <button
            type="button"
            onClick={onOpenCart}
            aria-label={lang === "ar" ? "سلة المشتريات" : "Shopping Cart"}
            className="relative flex h-[40px] cursor-pointer items-center gap-1.5 rounded-[10px] border border-[rgba(212,175,55,0.28)] bg-[#0F1420] px-3 text-[#D4AF37] transition-colors hover:bg-[#131A28]"
          >
            <ShoppingBag className="h-[18px] w-[18px]" />
            <span className="tabular-nums text-[12px] font-semibold">
              {cartCount}
            </span>
          </button>
        </div>
      </div>

      {/* 3. Nav row, 44px */}
      <nav
        aria-label={lang === "ar" ? "التنقل الرئيسي" : "Main navigation"}
        className="h-[44px] border-t border-b border-[rgba(212,175,55,0.18)] bg-[#070A12]"
      >
        <div className="no-scrollbar mx-auto flex h-full max-w-[1280px] items-center gap-6 overflow-x-auto px-5">
          {NAV_ITEMS.map((item) => {
            const active = activeNav === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => onNavigate(item.path)}
                className={`relative flex h-full cursor-pointer items-center whitespace-nowrap shrink-0 font-ui text-[12px] transition-colors ${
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
