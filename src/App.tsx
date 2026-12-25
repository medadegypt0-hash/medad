import { useCallback, useEffect, useState } from "react";
import { onAuthStateChanged, type User } from "firebase/auth";
import { X, ShoppingBag, Heart, MessageSquareText } from "lucide-react";
import {
  DEFAULT_PUBLIC_SETTINGS,
  type Edition,
  type Product,
  type PublicSettings,
} from "./shared/types";
import { formatDisplayPrice } from "./shared/money";
import {
  apiGetStudioSummary,
  apiListProducts,
  fetchPublicConfig,
  fetchPublicEditions,
  pingHealth,
} from "./lib/api";
import {
  initFirebaseClient,
  isFirebaseClientConfigured,
  signOutOwner,
  type PublicFirebaseConfig,
} from "./lib/firebase";
import { StoreHeader, type StoreNavKey } from "./components/StoreHeader";
import { StoreFooter } from "./components/StoreFooter";
import { InstallAppBanner } from "./components/InstallAppBanner";
import { HomeStorefront } from "./components/HomeStorefront";
import { EditionPage } from "./components/EditionPage";
import { CheckoutPage } from "./components/CheckoutPage";
import { PolicyPage } from "./components/PolicyPage";
import { OrderDonePage } from "./components/OrderDonePage";
import { AssistantSheet } from "./components/AssistantSheet";
import { ColdStartLoader } from "./components/ColdStartLoader";
import { AuthGate } from "./components/AuthGate";
import { StudioShell } from "./components/studio/StudioShell";
import { TodayView } from "./components/studio/TodayView";
import { ProductsListView } from "./components/studio/ProductsListView";
import { MakeProductView } from "./components/studio/MakeProductView";
import { PreparePublishView } from "./components/studio/PreparePublishView";
import { OrdersQueueView } from "./components/studio/OrdersQueueView";
import { CopilotView } from "./components/studio/CopilotView";
import { SettingsView } from "./components/studio/SettingsView";
import { EditionFilesView } from "./components/studio/EditionFilesView";
import { OwnerStudioView } from "./components/studio/OwnerStudioView";

export default function App() {
  const [lang, setLang] = useState<"ar" | "en">("ar");
  const [path, setPath] = useState<string>(() => window.location.pathname || "/");
  const [searchQuery, setSearchQuery] = useState("");

  // Boot / cold-start state
  const [bootLoading, setBootLoading] = useState(true);
  const [bootFailed, setBootFailed] = useState(false);
  const [bootError, setBootError] = useState("");
  const [credentialsMissing, setCredentialsMissing] = useState(false);
  const [firebaseCfg, setFirebaseCfg] = useState<PublicFirebaseConfig | null>(null);
  const [ownerEmails, setOwnerEmails] = useState<string[]>([]);
  const [settings, setSettings] = useState<PublicSettings>(DEFAULT_PUBLIC_SETTINGS);
  const [editions, setEditions] = useState<Edition[]>([]);

  // Auth state
  const [user, setUser] = useState<User | null>(null);
  const [idToken, setIdToken] = useState<string>("");
  const [inboxCount, setInboxCount] = useState(0);

  // Storefront drawers
  const [cart, setCart] = useState<Edition[]>([]);
  const [wishlist, setWishlist] = useState<string[]>([]);
  const [cartOpen, setCartOpen] = useState(false);
  const [wishlistOpen, setWishlistOpen] = useState(false);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [assistantPrompt, setAssistantPrompt] = useState("");
  const [customOpen, setCustomOpen] = useState(false);

  // Studio data
  const [studioLoading, setStudioLoading] = useState(false);
  const [studioError, setStudioError] = useState<string | null>(null);
  const [studioSummary, setStudioSummary] = useState<Awaited<
    ReturnType<typeof apiGetStudioSummary>
  > | null>(null);
  const [products, setProducts] = useState<Product[]>([]);

  useEffect(() => {
    document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
    document.documentElement.lang = lang;
  }, [lang]);

  useEffect(() => {
    const onPop = () => setPath(window.location.pathname || "/");
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const navigate = useCallback((to: string) => {
    if (to.startsWith("/#")) {
      const hash = to.slice(2);
      if (window.location.pathname !== "/") {
        window.history.pushState({}, "", "/");
        setPath("/");
      }
      window.setTimeout(() => {
        document.getElementById(hash)?.scrollIntoView({ behavior: "smooth" });
      }, 60);
      return;
    }
    window.history.pushState({}, "", to);
    setPath(to);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, []);

  const boot = useCallback(async () => {
    setBootLoading(true);
    setBootFailed(false);
    setBootError("");
    try {
      // First paint pings /api/health with 75s timeout to wake Render free tier
      await pingHealth(75_000);
      const [cfg, pubEditions] = await Promise.all([
        fetchPublicConfig(),
        fetchPublicEditions(),
      ]);
      setFirebaseCfg(cfg.firebase);
      setOwnerEmails(cfg.ownerEmails.map((e) => e.toLowerCase()));
      setSettings(cfg.settings);
      setCredentialsMissing(cfg.credentials === "missing");
      setEditions(pubEditions.editions);

      if (isFirebaseClientConfigured(cfg.firebase)) {
        const { auth } = initFirebaseClient(cfg.firebase);
        onAuthStateChanged(auth, async (u) => {
          setUser(u);
          if (u) {
            const t = await u.getIdToken();
            setIdToken(t);
          } else {
            setIdToken("");
          }
        });
      }
    } catch (err) {
      // Say what actually happened. The loader used to claim a 75-second timeout for every
      // failure, including a server that answered with an error in 200 ms.
      const status = Number((err as { status?: number } | null)?.status ?? 0);
      const isTimeout = (err as { name?: string } | null)?.name === "AbortError";
      setBootError(
        isTimeout
          ? lang === "ar"
            ? "الخادم اتأخر في الرد. جرّب تاني."
            : "The server took too long to answer. Please retry."
          : status >= 500
            ? lang === "ar"
              ? "الخادم مش قادر يجيب المنتجات دلوقتي. جرّب تاني بعد شوية."
              : "The server cannot load the products right now. Please retry shortly."
            : lang === "ar"
              ? "تعذر تحميل المتجر. جرّب تاني."
              : "The store could not load. Please retry."
      );
      setBootFailed(true);
    } finally {
      setBootLoading(false);
    }
  }, [lang]);

  useEffect(() => {
    void boot();
  }, [boot]);

  // One real visit per browser session, counted by the server (no analytics SDK).
  useEffect(() => {
    try {
      if (sessionStorage.getItem("medad_visit_sent") === "1") return;
      sessionStorage.setItem("medad_visit_sent", "1");
    } catch {
      return;
    }
    void fetch("/api/track/visit", { method: "POST" }).catch(() => undefined);
  }, []);

  const ownerEmail = user?.email?.toLowerCase() ?? null;
  const ownerAuthorized = Boolean(
    user && user.emailVerified && ownerEmail && ownerEmails.includes(ownerEmail)
  );

  const loadStudioData = useCallback(async () => {
    if (!idToken || !ownerAuthorized || credentialsMissing) return;
    setStudioLoading(true);
    setStudioError(null);
    try {
      const [sum, prds] = await Promise.all([
        apiGetStudioSummary(idToken),
        apiListProducts(idToken),
      ]);
      setStudioSummary(sum);
      setProducts(prds);
    } catch (err) {
      setStudioError(err instanceof Error ? err.message : "Failed to load studio");
    } finally {
      setStudioLoading(false);
    }
  }, [idToken, ownerAuthorized, credentialsMissing]);

  useEffect(() => {
    if (!idToken || !ownerAuthorized || credentialsMissing) {
      setInboxCount(0);
      return;
    }
    let cancelled = false;
    fetch("/api/owner/inbox/count", { headers: { Authorization: `Bearer ${idToken}` } })
      .then((res) => (res.ok ? res.json() : { count: 0 }))
      .then((data: { count?: number }) => {
        if (!cancelled) setInboxCount(Number(data.count) || 0);
      })
      .catch(() => {
        if (!cancelled) setInboxCount(0);
      });
    return () => {
      cancelled = true;
    };
  }, [idToken, ownerAuthorized, credentialsMissing, path]);

  useEffect(() => {
    if (path.startsWith("/app/") && ownerAuthorized && idToken && !credentialsMissing) {
      void loadStudioData();
    }
  }, [path, ownerAuthorized, idToken, credentialsMissing, loadStudioData]);

  const activeNav: StoreNavKey = path.startsWith("/app/") ? "custom" : "home";

  const handleAddToCart = (ed: Edition) => {
    setCart((prev) => (prev.some((x) => x.slug === ed.slug) ? prev : [...prev, ed]));
    setCartOpen(true);
  };

  const handleToggleWishlist = (slug: string) => {
    setWishlist((prev) =>
      prev.includes(slug) ? prev.filter((x) => x !== slug) : [...prev, slug]
    );
  };

  const isStudioRoute = path.startsWith("/app/");
  const makeMatch = path.match(/^\/app\/make\/([^/]+)$/);
  const prepareMatch = path.match(/^\/app\/prepare\/([^/]+)$/);
  const doneMatch = path.match(/^\/p\/([^/]+)\/done\/([^/]+)$/);
  const buyMatch = path.match(/^\/p\/([^/]+)\/buy$/);
  const editionMatch = path.match(/^\/p\/([^/]+)$/);
  const policyMatch = path.match(/^\/(?:policy\/)?returns$/);
  const currentProductId = makeMatch?.[1] || prepareMatch?.[1] || "";
  const activeProduct =
    currentProductId && currentProductId !== "new"
      ? products.find((p) => p.id === currentProductId) ?? null
      : null;

  return (
    <div className="min-h-screen bg-[#070A12] text-[#F2EDE3]">
      <StoreHeader
        lang={lang}
        onToggleLang={setLang}
        activeNav={activeNav}
        onNavigate={navigate}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        cartCount={cart.length}
        wishlistCount={wishlist.length}
        onOpenCart={() => setCartOpen(true)}
        onOpenWishlist={() => setWishlistOpen(true)}
        ownerSignedIn={ownerAuthorized}
        ownerEmail={ownerEmail}
        inboxCount={ownerAuthorized ? inboxCount : 0}
      />

      <InstallAppBanner lang={lang} />

      {bootLoading || bootFailed ? (
        <ColdStartLoader
          lang={lang}
          failed={bootFailed}
          errorMessage={bootError || undefined}
          onRetry={boot}
        />
      ) : isStudioRoute ? (
        <AuthGate
          lang={lang}
          firebaseConfig={firebaseCfg}
          ownerSignedIn={Boolean(user)}
          ownerEmail={ownerEmail}
          ownerAuthorized={ownerAuthorized}
          credentialsMissing={credentialsMissing}
          onNavigateHome={() => navigate("/")}
        >
          <StudioShell
            lang={lang}
            currentPath={path}
            ownerEmail={ownerEmail}
            onNavigate={navigate}
            onSignOut={() => {
              void signOutOwner();
              navigate("/");
            }}
          >
            {path === "/app/studio" ? (
              <OwnerStudioView
                lang={lang}
                token={idToken}
                credentialsMissing={credentialsMissing}
              />
            ) : path === "/app/orders" ? (
              <OrdersQueueView
                lang={lang}
                token={idToken}
                credentialsMissing={credentialsMissing}
              />
            ) : path === "/app/copilot" ? (
              <CopilotView
                lang={lang}
                token={idToken}
                credentialsMissing={credentialsMissing}
              />
            ) : path === "/app/products" ? (
              <ProductsListView
                lang={lang}
                loading={studioLoading}
                error={studioError}
                products={products}
                onRetry={loadStudioData}
                onNavigate={navigate}
              />
            ) : path === "/app/files" ? (
              <EditionFilesView
                lang={lang}
                token={idToken}
                credentialsMissing={credentialsMissing}
              />
            ) : path === "/app/settings" ? (
              <SettingsView
                lang={lang}
                firebaseConfig={firebaseCfg}
                settings={settings}
                onSaved={(next) => setSettings(next)}
              />
            ) : makeMatch ? (
              <MakeProductView
                lang={lang}
                token={idToken}
                initialProduct={activeProduct}
                credentialsMissing={credentialsMissing}
                onProductSaved={(saved) =>
                  setProducts((prev) =>
                    prev.some((p) => p.id === saved.id)
                      ? prev.map((p) => (p.id === saved.id ? saved : p))
                      : [saved, ...prev]
                  )
                }
                onPublished={(ed) => {
                  setEditions((prev) =>
                    prev.some((x) => x.slug === ed.slug)
                      ? prev.map((x) => (x.slug === ed.slug ? ed : x))
                      : [ed, ...prev]
                  );
                }}
                onNavigate={navigate}
              />
            ) : prepareMatch ? (
              <PreparePublishView
                lang={lang}
                token={idToken}
                product={activeProduct}
                onPublished={(ed) => {
                  setEditions((prev) =>
                    prev.some((x) => x.slug === ed.slug)
                      ? prev.map((x) => (x.slug === ed.slug ? ed : x))
                      : [ed, ...prev]
                  );
                }}
                onNavigate={navigate}
              />
            ) : (
              <TodayView
                lang={lang}
                loading={studioLoading}
                error={studioError}
                summary={studioSummary}
                onRetry={loadStudioData}
                onNavigate={navigate}
                onOpenAssistant={() => navigate("/app/copilot")}
              />
            )}
          </StudioShell>
        </AuthGate>
      ) : policyMatch ? (
        <PolicyPage lang={lang} onNavigate={navigate} />
      ) : doneMatch ? (
        <OrderDonePage
          lang={lang}
          slug={decodeURIComponent(doneMatch[1])}
          code={decodeURIComponent(doneMatch[2])}
          firebaseCfg={firebaseCfg}
          settings={settings}
          onNavigate={navigate}
        />
      ) : buyMatch ? (
        <CheckoutPage
          lang={lang}
          slug={decodeURIComponent(buyMatch[1])}
          firebaseCfg={firebaseCfg}
          settings={settings}
          credentialsMissing={credentialsMissing}
          onNavigate={navigate}
        />
      ) : editionMatch ? (
        <EditionPage
          lang={lang}
          slug={decodeURIComponent(editionMatch[1])}
          firebaseCfg={firebaseCfg}
          settings={settings}
          allEditions={editions}
          credentialsMissing={credentialsMissing}
          onNavigate={navigate}
        />
      ) : (
        <HomeStorefront
          lang={lang}
          editions={editions}
          settings={settings}
          searchQuery={searchQuery}
          wishlist={wishlist}
          onToggleWishlist={handleToggleWishlist}
          onAddToCart={handleAddToCart}
          onOpenAssistant={(prompt) => {
            setAssistantPrompt(prompt || "");
            setAssistantOpen(true);
          }}
          onNavigate={navigate}
          onOpenCustomRequest={() => setCustomOpen(true)}
        />
      )}

      <StoreFooter lang={lang} settings={settings} onNavigate={navigate} />

      {/* Cart Slide-over */}
      {cartOpen && (
        <div className="fixed inset-0 z-50 flex justify-end bg-[#070A12]/70">
          <div className="flex h-full w-full max-w-[380px] flex-col border-s border-[rgba(212,175,55,0.2)] bg-[#0F1420] p-6">
            <div className="flex items-center justify-between border-b border-[rgba(255,255,255,0.06)] pb-4">
              <div className="flex items-center gap-2 font-display text-[20px] font-bold">
                <ShoppingBag className="h-5 w-5 text-[#D4AF37]" />
                <span>{lang === "ar" ? "سلة المشتريات" : "Cart"}</span>
              </div>
              <button
                type="button"
                onClick={() => setCartOpen(false)}
                className="cursor-pointer p-1 text-[#8A93A5] hover:text-[#F2EDE3]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="mt-5 flex-1 space-y-3 overflow-y-auto">
              {cart.length === 0 ? (
                <p className="text-[13px] text-[#8A93A5]">
                  {lang === "ar" ? "السلة فارغة حالياً." : "Your cart is currently empty."}
                </p>
              ) : (
                cart.map((item) => (
                  <div
                    key={item.slug}
                    className="flex items-center justify-between gap-3 rounded-[10px] border border-[rgba(255,255,255,0.06)] bg-[#131A28] p-3"
                  >
                    <div>
                      <button
                        type="button"
                        onClick={() => {
                          setCartOpen(false);
                          navigate(`/p/${item.slug}`);
                        }}
                        className="cursor-pointer text-start text-[13px] font-semibold text-[#F2EDE3] hover:text-[#D4AF37]"
                      >
                        {item.title}
                      </button>
                      <p className="tabular-nums text-[12px] text-[#D4AF37]">
                        {formatDisplayPrice(item.priceEGPMinor, "EGP", lang)}
                      </p>
                    </div>
                    <div className="flex flex-col items-end gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setCartOpen(false);
                          navigate(`/p/${item.slug}/buy`);
                        }}
                        className="midad-gold-btn cursor-pointer px-3 py-1 font-ui text-[10px] font-semibold whitespace-nowrap"
                      >
                        {lang === "ar" ? "اشترِ الآن" : "Buy Now"}
                      </button>
                      <button
                        type="button"
                        onClick={() => setCart((p) => p.filter((x) => x.slug !== item.slug))}
                        className="cursor-pointer text-[11px] text-[#8A93A5] hover:text-[#E8C766]"
                      >
                        {lang === "ar" ? "حذف" : "Remove"}
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Wishlist Slide-over */}
      {wishlistOpen && (
        <div className="fixed inset-0 z-50 flex justify-end bg-[#070A12]/70">
          <div className="flex h-full w-full max-w-[380px] flex-col border-s border-[rgba(212,175,55,0.2)] bg-[#0F1420] p-6">
            <div className="flex items-center justify-between border-b border-[rgba(255,255,255,0.06)] pb-4">
              <div className="flex items-center gap-2 font-display text-[20px] font-bold">
                <Heart className="h-5 w-5 text-[#D4AF37]" />
                <span>{lang === "ar" ? "المفضلة" : "Wishlist"}</span>
              </div>
              <button
                type="button"
                onClick={() => setWishlistOpen(false)}
                className="cursor-pointer p-1 text-[#8A93A5] hover:text-[#F2EDE3]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="mt-5 flex-1 space-y-3 overflow-y-auto">
              {wishlist.length === 0 ? (
                <p className="text-[13px] text-[#8A93A5]">
                  {lang === "ar" ? "لا توجد عناصر محفوظة بعد." : "No saved items yet."}
                </p>
              ) : (
                wishlist.map((slug) => {
                  const ed = editions.find((x) => x.slug === slug);
                  return (
                    <div
                      key={slug}
                      className="flex items-center justify-between rounded-[10px] border border-[rgba(255,255,255,0.06)] bg-[#131A28] p-3"
                    >
                      <span className="text-[13px] text-[#F2EDE3]">{ed?.title || slug}</span>
                      <button
                        type="button"
                        onClick={() => handleToggleWishlist(slug)}
                        className="cursor-pointer text-[11px] text-[#8A93A5]"
                      >
                        {lang === "ar" ? "إزالة" : "Remove"}
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* Floating Assistant Button on public pages */}
      {!isStudioRoute && !assistantOpen && !bootLoading && !bootFailed && (
        <button
          type="button"
          onClick={() => {
            setAssistantPrompt("");
            setAssistantOpen(true);
          }}
          aria-label={lang === "ar" ? "مساعد مداد الذكي" : "MIDAD Smart Assistant"}
          className="fixed bottom-20 z-40 flex h-12 w-12 cursor-pointer items-center justify-center rounded-full border border-[#D4AF37] bg-[#0F1420] text-[#D4AF37] shadow-[0_8px_24px_rgba(7,10,18,0.65)] transition-transform hover:scale-105 md:bottom-6"
          style={{ insetInlineEnd: "20px" }}
        >
          <MessageSquareText className="h-5 w-5" />
        </button>
      )}

      {/* Live Customer Assistant Sheet */}
      <AssistantSheet
        lang={lang}
        open={assistantOpen}
        onClose={() => setAssistantOpen(false)}
        initialPrompt={assistantPrompt}
        currentPage={path}
        whatsappNumber={settings.whatsappNumber || ""}
        onNavigate={navigate}
      />

      {/* Custom Branding Request Modal */}
      {customOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#070A12]/75 p-5">
          <div className="midad-panel-2 w-full max-w-[480px] p-6">
            <div className="flex items-center justify-between border-b border-[rgba(255,255,255,0.06)] pb-4">
              <h2 className="font-display text-[20px] font-bold text-[#F2EDE3]">
                {lang === "ar" ? "طلب تخصيص للعلامة التجارية" : "Request Brand Customization"}
              </h2>
              <button
                type="button"
                onClick={() => setCustomOpen(false)}
                className="cursor-pointer p-1 text-[#8A93A5] hover:text-[#F2EDE3]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="mt-4 text-[13px] leading-[1.8] text-[#C9C3B6]">
              {settings.supportEmail
                ? lang === "ar"
                  ? `للطلبات المخصصة راسلنا عبر: ${settings.supportEmail}`
                  : `For custom brand projects email: ${settings.supportEmail}`
                : lang === "ar"
                  ? "يتم تفعيل نموذج طلبات التخصيص ونظام الطلبات في المرحلة الثانية، ويمكن إضافة بريد الدعم في settings/public."
                  : "Support email can be set in settings/public. Full order & custom quote intake arrives in Prompt 2."}
            </p>
            <div className="mt-6 flex justify-end">
              <button
                type="button"
                onClick={() => setCustomOpen(false)}
                className="midad-gold-btn cursor-pointer px-5 py-2 font-ui text-[12px] font-semibold"
              >
                {lang === "ar" ? "حسناً" : "OK"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
