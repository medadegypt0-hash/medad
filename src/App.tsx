import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import type { User } from "firebase/auth";
import { ExternalLink, Heart, MessageSquareText, X } from "lucide-react";
import {
  DEFAULT_PUBLIC_SETTINGS,
  type Edition,
  type Product,
  type PublicSettings,
} from "./shared/types";
import { formatDisplayPrice } from "./shared/money";
import { applyDocumentSeo } from "./lib/seo";
import {
  apiGetStudioSummary,
  apiListProducts,
  fetchPublicConfig,
  fetchPublicEditions,
  pingHealth,
  withRetry,
  type PublicConfigResponse,
} from "./lib/api";
import { isFirebaseClientConfigured, type PublicFirebaseConfig } from "./lib/firebaseConfig";
import { StoreHeader, type StoreNavKey } from "./components/StoreHeader";
import { StoreFooter } from "./components/StoreFooter";
import { InstallAppBanner } from "./components/InstallAppBanner";
import { HomeStorefront } from "./components/HomeStorefront";
import { ProductsCatalogPage } from "./components/ProductsCatalogPage";
import { TrackOrderPage } from "./components/TrackOrderPage";
import { EditionPage } from "./components/EditionPage";
import { CheckoutPage } from "./components/CheckoutPage";
import { PolicyPage, type PolicyPageKey } from "./components/PolicyPage";
import { OrderDonePage } from "./components/OrderDonePage";
import { AssistantSheet } from "./components/AssistantSheet";
import { ColdStartLoader } from "./components/ColdStartLoader";
const AuthGate = lazy(() => import("./components/AuthGate").then((m) => ({ default: m.AuthGate })));
const StudioShell = lazy(() => import("./components/studio/StudioShell").then((m) => ({ default: m.StudioShell })));
const TodayView = lazy(() => import("./components/studio/TodayView").then((m) => ({ default: m.TodayView })));
const ProductsListView = lazy(() => import("./components/studio/ProductsListView").then((m) => ({ default: m.ProductsListView })));
const MakeProductView = lazy(() => import("./components/studio/MakeProductView").then((m) => ({ default: m.MakeProductView })));
const PreparePublishView = lazy(() => import("./components/studio/PreparePublishView").then((m) => ({ default: m.PreparePublishView })));
const OrdersQueueView = lazy(() => import("./components/studio/OrdersQueueView").then((m) => ({ default: m.OrdersQueueView })));
const CopilotView = lazy(() => import("./components/studio/CopilotView").then((m) => ({ default: m.CopilotView })));
const SettingsView = lazy(() => import("./components/studio/SettingsView").then((m) => ({ default: m.SettingsView })));
const EditionFilesView = lazy(() => import("./components/studio/EditionFilesView").then((m) => ({ default: m.EditionFilesView })));
const OwnerStudioView = lazy(() => import("./components/studio/OwnerStudioView").then((m) => ({ default: m.OwnerStudioView })));

const WISHLIST_STORAGE_KEY = "medad_wishlist_v1";
const AMUN_STUDIO_URL = "https://amun-1.onrender.com/app/studio-v2";

function loadInitialWishlist(): string[] {
  try {
    const raw = window.localStorage.getItem(WISHLIST_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((x): x is string => typeof x === "string")
      : [];
  } catch {
    return [];
  }
}

const BOOT_CACHE_KEY = "medad_boot_cache_v2";
const BOOT_CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

/**
 * The catalogue of the last visit. A free Render instance sleeps when nobody visits and can hold
 * the first byte for a minute while it wakes; without this the shopper stares at a skeleton and
 * gives up. Cached prices are display-only — the server prices every order from Firestore.
 */
function readBootCache(): { config: PublicConfigResponse; editions: Edition[] } | null {
  try {
    const raw = window.localStorage.getItem(BOOT_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {
      at?: number;
      config?: PublicConfigResponse;
      editions?: Edition[];
    };
    if (!parsed?.at || Date.now() - parsed.at > BOOT_CACHE_MAX_AGE_MS) return null;
    if (!parsed.config || !Array.isArray(parsed.editions) || parsed.editions.length === 0) return null;
    return { config: parsed.config, editions: parsed.editions };
  } catch {
    return null;
  }
}

function writeBootCache(config: PublicConfigResponse, editions: Edition[]): void {
  try {
    window.localStorage.setItem(
      BOOT_CACHE_KEY,
      JSON.stringify({ at: Date.now(), config, editions })
    );
  } catch {
    /* private mode or quota — the store still works, it just boots from the network */
  }
}

export default function App() {
  const [lang, setLang] = useState<"ar" | "en">("ar");
  const [path, setPath] = useState<string>(() => window.location.pathname || "/");
  const [searchParamsStr, setSearchParamsStr] = useState<string>(
    () => window.location.search || ""
  );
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
  const firebaseInitRef = useRef<string>("");

  // Auth state
  const [user, setUser] = useState<User | null>(null);
  const [idToken, setIdToken] = useState<string>("");
  const [inboxCount, setInboxCount] = useState(0);

  // Storefront state (wishlist persisted in localStorage, synced across tabs)
  const [wishlist, setWishlist] = useState<string[]>(() => loadInitialWishlist());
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
    const onPop = () => {
      setPath(window.location.pathname || "/");
      setSearchParamsStr(window.location.search || "");
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  // Cross-tab wishlist persistence sync
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === WISHLIST_STORAGE_KEY) {
        setWishlist(loadInitialWishlist());
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  const navigate = useCallback((to: string) => {
    if (to.startsWith("/#")) {
      const hash = to.slice(2);
      if (window.location.pathname !== "/") {
        window.history.pushState({}, "", "/");
        setPath("/");
        setSearchParamsStr("");
      }
      window.setTimeout(() => {
        document.getElementById(hash)?.scrollIntoView({ behavior: "smooth" });
      }, 60);
      return;
    }
    const qIdx = to.indexOf("?");
    const nextPath = qIdx >= 0 ? to.slice(0, qIdx) : to;
    const nextSearch = qIdx >= 0 ? to.slice(qIdx) : "";
    window.history.pushState({}, "", to);
    setPath(nextPath || "/");
    setSearchParamsStr(nextSearch);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, []);

  const applyBootConfig = useCallback((cfg: PublicConfigResponse) => {
    setFirebaseCfg(cfg.firebase);
    setOwnerEmails(cfg.ownerEmails.map((e) => e.toLowerCase()));
    setSettings(cfg.settings);
    setCredentialsMissing(cfg.credentials === "missing");
  }, []);

  // The auth SDK plus Firestore is ~170 kB of JavaScript. Shoppers never need it; the owner only
  // needs it inside /app/*. Loading it at boot cost every phone visitor a second of download.
  const ensureAuthListener = useCallback((cfg: PublicFirebaseConfig) => {
    if (!isFirebaseClientConfigured(cfg)) return;
    if (firebaseInitRef.current === cfg.projectId) return;
    firebaseInitRef.current = cfg.projectId;
    void Promise.all([import("./lib/firebase"), import("firebase/auth")]).then(
      ([fb, authMod]) => {
        const { auth } = fb.initFirebaseClient(cfg);
        authMod.onAuthStateChanged(auth, async (u) => {
          setUser(u);
          if (u) {
            const t = await u.getIdToken();
            setIdToken(t);
          } else {
            setIdToken("");
          }
        });
      }
    );
  }, []);

  useEffect(() => {
    if (!firebaseCfg || !path.startsWith("/app/")) return;
    ensureAuthListener(firebaseCfg);
  }, [path, firebaseCfg, ensureAuthListener]);

  const boot = useCallback(async () => {
    setBootLoading(true);
    setBootFailed(false);
    setBootError("");
    // Paint the last catalogue first: a waking free instance must not mean a blank storefront.
    let paintedFromCache = false;
    const cached = readBootCache();
    if (cached) {
      applyBootConfig(cached.config);
      setEditions(cached.editions);
      paintedFromCache = true;
      setBootLoading(false);
    }
    try {
      // No serial health gate: /api/config/public and /api/editions already prove the server is
      // up, and one extra round trip on a cold instance is one extra wait for the shopper.
      const [cfg, pubEditions] = await withRetry(() =>
        Promise.all([fetchPublicConfig(25_000), fetchPublicEditions(25_000)])
      );
      applyBootConfig(cfg);
      setEditions(pubEditions.editions);
      writeBootCache(cfg, pubEditions.editions);
    } catch (err) {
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
      if (!paintedFromCache) setBootFailed(true);
    } finally {
      setBootLoading(false);
    }
  }, [applyBootConfig, lang]);

  useEffect(() => {
    void boot();
  }, [boot]);

  // Keep-warm health ping every 5 minutes
  useEffect(() => {
    const id = window.setInterval(() => {
      void pingHealth(15_000).catch(() => undefined);
    }, 5 * 60_000);
    return () => window.clearInterval(id);
  }, []);

  // One real visit per browser session
  useEffect(() => {
    try {
      if (sessionStorage.getItem("medad_visit_sent") === "1") return;
      sessionStorage.setItem("medad_visit_sent", "1");
    } catch {
      return;
    }
    void fetch("/api/track/visit", { method: "POST" }).catch(() => undefined);
  }, []);

  // Dynamic per-route SEO tags
  useEffect(() => {
    const edMatch = path.match(/^\/p\/([^/]+)$/);
    if (edMatch) {
      const slug = decodeURIComponent(edMatch[1]);
      const found = editions.find((e) => e.slug === slug);
      applyDocumentSeo({
        title: found ? `${found.title} | مداد` : "تفاصيل المنتج | مداد",
        description:
          found?.subtitle ||
          found?.description?.slice(0, 155) ||
          "تصفّح واشترِ من متجر مداد للملابس والإصدارات الرقمية في مصر.",
        ogImage: found?.coverImageUrl || undefined,
      });
      return;
    }
    if (path === "/products") {
      applyDocumentSeo({
        title: "كل المنتجات | مداد",
        description: "تصفّح كتالوج مداد من الملابس المنزلية والرجالية والأطفال والإصدارات الرقمية.",
      });
    } else if (path === "/track") {
      applyDocumentSeo({
        title: "تتبّع طلبك | مداد",
        description: "تابع حالة طلبك في متجر مداد وحمّل نسختك الرقمية بكود الطلب.",
      });
    } else if (path === "/returns" || path === "/policy/returns") {
      applyDocumentSeo({
        title: "الاستبدال والاسترجاع | مداد",
        description: "سياسة الاستبدال والاسترجاع في متجر مداد وفق قانون حماية المستهلك المصري.",
      });
    } else if (path === "/shipping") {
      applyDocumentSeo({
        title: "الشحن والتوصيل | مداد",
        description: "أسعار ومدة الشحن لجميع محافظات مصر والدفع عند الاستلام للملابس.",
      });
    } else if (path === "/terms") {
      applyDocumentSeo({
        title: "الشروط والأحكام | مداد",
        description: "الشروط والأحكام المنظمة للبيع والشراء في متجر مداد.",
      });
    } else if (path === "/privacy") {
      applyDocumentSeo({
        title: "سياسة الخصوصية | مداد",
        description: "كيف يحمي متجر مداد بيانات عملائه ويستخدمها لتنفيذ الطلبات فقط.",
      });
    } else if (path === "/support") {
      applyDocumentSeo({
        title: "الدعم والتواصل | مداد",
        description: "تواصل مع فريق دعم متجر مداد عبر واتساب أو البريد الإلكتروني.",
      });
    } else {
      applyDocumentSeo({
        title: "مداد | متجر ملابس أونلاين في مصر",
        description:
          "قمصان نوم وبيجامات وأطقم رجالية بأسعار واضحة، توصيل لكل مصر والدفع عند الاستلام.",
        ogImage: `${window.location.origin}/images/hero-midad.jpg`,
      });
    }
  }, [path, editions]);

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

  const handleToggleWishlist = (slug: string) => {
    setWishlist((prev) => {
      const next = prev.includes(slug)
        ? prev.filter((x) => x !== slug)
        : [...prev, slug];
      try {
        window.localStorage.setItem(WISHLIST_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage quota errors
      }
      return next;
    });
  };

  const isStudioRoute = path.startsWith("/app/");
  const makeMatch = path.match(/^\/app\/make\/([^/]+)$/);
  const prepareMatch = path.match(/^\/app\/prepare\/([^/]+)$/);
  const doneMatch = path.match(/^\/p\/([^/]+)\/done\/([^/]+)$/);
  const buyMatch = path.match(/^\/p\/([^/]+)\/buy$/);
  const editionMatch = path.match(/^\/p\/([^/]+)$/);

  const policyRouteMap: Record<string, PolicyPageKey> = {
    "/returns": "returns",
    "/policy/returns": "returns",
    "/shipping": "shipping",
    "/terms": "terms",
    "/privacy": "privacy",
    "/support": "support",
  };
  const policyKey = policyRouteMap[path] || null;

  const activeNav: StoreNavKey =
    path === "/products"
      ? "products"
      : path === "/track"
        ? "track"
        : path === "/support"
          ? "support"
          : isStudioRoute
            ? "custom"
            : "home";

  const hideInstallBanner = Boolean(isStudioRoute || buyMatch || doneMatch);
  const queryParams = new URLSearchParams(searchParamsStr);
  const initialCat = queryParams.get("cat") || "all";
  const initialTrackCode = queryParams.get("code") || "";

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
        wishlistCount={wishlist.length}
        onOpenWishlist={() => setWishlistOpen(true)}
        ownerSignedIn={ownerAuthorized}
        ownerEmail={ownerEmail}
        inboxCount={ownerAuthorized ? inboxCount : 0}
        whatsappNumber={settings.whatsappNumber}
      />

      <InstallAppBanner lang={lang} hidden={hideInstallBanner} />

      {bootLoading || bootFailed ? (
        <ColdStartLoader
          lang={lang}
          failed={bootFailed}
          errorMessage={bootError || undefined}
          onRetry={boot}
          variant={path === "/products" ? "catalog" : "default"}
        />
      ) : isStudioRoute ? (
        <Suspense fallback={<ColdStartLoader lang={lang} variant="catalog" />}>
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
              void import("./lib/firebase").then((fb) => fb.signOutOwner());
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
                token={idToken}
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
            ) : makeMatch && makeMatch[1] === "new" ? (
              <div className="midad-card space-y-4 p-8 text-center">
                <h1 className="font-display text-[24px] font-bold text-[#F2EDE3]">
                  {lang === "ar"
                    ? "إنشاء المنتجات الجديدة يتم في مصنع أمون"
                    : "New products are created in Amun Studio"}
                </h1>
                <p className="mx-auto max-w-[48ch] text-[14px] leading-[1.8] text-[#C9C3B6]">
                  {lang === "ar"
                    ? "مداد مخصص للبيع والتسليم فقط. أنشئ المنتج في أمون ثم يصل تلقائياً هنا للمراجعة والنشر."
                    : "MIDAD is dedicated to selling and fulfillment. Create products in Amun and they sync here automatically."}
                </p>
                <div className="flex flex-wrap justify-center gap-3 pt-2">
                  <a
                    href={AMUN_STUDIO_URL}
                    target="_blank"
                    rel="noreferrer"
                    className="midad-gold-btn inline-flex min-h-[46px] items-center gap-2 px-6 font-ui text-[13px] font-semibold"
                  >
                    <ExternalLink className="h-4 w-4" />
                    <span>{lang === "ar" ? "فتح مصنع أمون" : "Open Amun Studio"}</span>
                  </a>
                  <button
                    type="button"
                    onClick={() => navigate("/app/products")}
                    className="min-h-[46px] cursor-pointer rounded-[999px] border border-[rgba(212,175,55,0.3)] px-6 font-ui text-[12px] text-[#F2EDE3]"
                  >
                    {lang === "ar" ? "العودة للمنتجات" : "Back to Products"}
                  </button>
                </div>
              </div>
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
                token={idToken}
                credentialsMissing={credentialsMissing}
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
        </Suspense>
      ) : policyKey ? (
        <PolicyPage
          lang={lang}
          page={policyKey}
          settings={settings}
          onNavigate={navigate}
        />
      ) : path === "/products" ? (
        <ProductsCatalogPage
          lang={lang}
          editions={editions}
          settings={settings}
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          initialCategory={initialCat}
          wishlist={wishlist}
          onToggleWishlist={handleToggleWishlist}
          onNavigate={navigate}
        />
      ) : path === "/track" ? (
        <TrackOrderPage
          lang={lang}
          initialCode={initialTrackCode}
          settings={settings}
          onNavigate={navigate}
        />
      ) : doneMatch ? (
        <OrderDonePage
          lang={lang}
          slug={decodeURIComponent(doneMatch[1])}
          code={decodeURIComponent(doneMatch[2])}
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
          onOpenAssistant={(prompt) => {
            setAssistantPrompt(prompt || "");
            setAssistantOpen(true);
          }}
          onNavigate={navigate}
          onOpenCustomRequest={() => setCustomOpen(true)}
        />
      )}

      <StoreFooter lang={lang} settings={settings} onNavigate={navigate} />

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
                className="cursor-pointer p-2 text-[#8A93A5] hover:text-[#F2EDE3]"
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
                      className="flex items-center justify-between gap-3 rounded-[10px] border border-[rgba(255,255,255,0.06)] bg-[#131A28] p-3"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setWishlistOpen(false);
                          navigate(`/p/${slug}`);
                        }}
                        className="cursor-pointer text-start"
                      >
                        <p className="text-[13px] font-semibold text-[#F2EDE3] hover:text-[#D4AF37]">
                          {ed?.title || slug}
                        </p>
                        {ed && (
                          <p className="tabular-nums text-[12px] text-[#D4AF37]">
                            {formatDisplayPrice(ed.priceEGPMinor, "EGP", lang)}
                          </p>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleToggleWishlist(slug)}
                        className="min-h-[36px] cursor-pointer text-[11px] text-[#8A93A5] hover:text-[#E8C766]"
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
          className="fixed bottom-24 z-40 flex h-12 w-12 cursor-pointer items-center justify-center rounded-full border border-[#D4AF37] bg-[#0F1420] text-[#D4AF37] shadow-[0_8px_24px_rgba(7,10,18,0.65)] transition-transform hover:scale-105 md:bottom-6"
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

      {/* Bulk Quote Request Modal */}
      {customOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#070A12]/75 p-5">
          <div className="midad-panel-2 w-full max-w-[480px] p-6">
            <div className="flex items-center justify-between border-b border-[rgba(255,255,255,0.06)] pb-4">
              <h2 className="font-display text-[20px] font-bold text-[#F2EDE3]">
                {lang === "ar" ? "طلب عرض جملة" : "Request a Bulk Quote"}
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
                  ? `لطلبات الجملة والمحلات راسلنا عبر: ${settings.supportEmail}`
                  : `For bulk quotes email: ${settings.supportEmail}`
                : lang === "ar"
                  ? "يمكنك التواصل معنا عبر صفحة الدعم لإرسال تفاصيل طلب الجملة."
                  : "Visit the Support page to send us your bulk order details."}
            </p>
            <div className="mt-6 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setCustomOpen(false);
                  navigate("/support");
                }}
                className="min-h-[42px] cursor-pointer rounded-[999px] border border-[rgba(212,175,55,0.35)] px-5 font-ui text-[12px] text-[#D4AF37]"
              >
                {lang === "ar" ? "صفحة الدعم" : "Support Page"}
              </button>
              <button
                type="button"
                onClick={() => setCustomOpen(false)}
                className="midad-gold-btn min-h-[42px] cursor-pointer px-5 font-ui text-[12px] font-semibold"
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
