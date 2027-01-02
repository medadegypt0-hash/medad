import { useState, type ReactNode } from "react";
import { Shield, LogIn, ExternalLink } from "lucide-react";
import { useEffect } from "react";
import {
  PREVIEW_ORIGIN_AUTH_ERROR,
  completeRedirectSignIn,
  isFirebaseClientConfigured,
  signInWithGoogleOwner,
  type PublicFirebaseConfig,
} from "../lib/firebase";
interface AuthBrowserHandoff {
  href: string;
  label: string;
  message: string;
}

function getAuthBrowserHandoff(lang: "ar" | "en"): AuthBrowserHandoff | null {
  if (typeof window === "undefined" || typeof navigator === "undefined") return null;

  const ua = navigator.userAgent || "";
  const isAndroid = /Android/i.test(ua);
  const isIOS = /iPhone|iPad|iPod/i.test(ua) ||
    (navigator.platform === "MacIntel" && (navigator.maxTouchPoints || 0) > 1);
  const androidWebView = isAndroid &&
    (/\bwv\b/i.test(ua) || /Version\/[\d.]+.*Chrome\/[\d.]+.*Mobile Safari/i.test(ua));
  const iosWebView = isIOS &&
    /(iPhone|iPad|iPod).*AppleWebKit(?!.*Safari)/i.test(ua) &&
    !/CriOS|FxiOS|EdgiOS/i.test(ua);
  const knownInAppBrowser =
    /FBAN|FBAV|Instagram|Line\/|TikTok|Twitter|Snapchat|WhatsApp|Telegram|Pinterest/i.test(ua);

  if (!androidWebView && !iosWebView && !knownInAppBrowser) return null;

  const destination = new URL(window.location.href);
  destination.hostname = "medad-5xq1.onrender.com";
  destination.protocol = "https:";
  destination.port = "";
  const pageUrl = destination.toString();

  if (isAndroid) {
    const intentPath = `${destination.host}${destination.pathname}${destination.search}${destination.hash}`;
    return {
      href: `intent://${intentPath}#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=${encodeURIComponent(pageUrl)};end`,
      label: lang === "ar" ? "فتح في Chrome" : "Open in Chrome",
      message: lang === "ar"
        ? "تسجيل الدخول بحساب Google لا يعمل داخل المتصفح المضمّن في التطبيقات. افتح مداد في Chrome للمتابعة."
        : "Google sign-in is not supported inside an app's embedded browser. Open MIDAD in Chrome to continue.",
    };
  }

  return {
    href: pageUrl,
    label: lang === "ar"
      ? isIOS ? "فتح في Safari" : "فتح في المتصفح"
      : isIOS ? "Open in Safari" : "Open in browser",
    message: lang === "ar"
      ? "تسجيل الدخول بحساب Google لا يعمل داخل المتصفح المضمّن في التطبيقات. افتح مداد في المتصفح الخارجي للمتابعة."
      : "Google sign-in is not supported inside an app's embedded browser. Open MIDAD in your browser to continue.",
  };
}

interface AuthGateProps {
  lang: "ar" | "en";
  firebaseConfig: PublicFirebaseConfig | null;
  ownerSignedIn: boolean;
  ownerEmail: string | null;
  ownerAuthorized: boolean;
  credentialsMissing: boolean;
  children: ReactNode;
  onNavigateHome: () => void;
}

export function AuthGate({
  lang,
  firebaseConfig,
  ownerSignedIn,
  ownerEmail,
  ownerAuthorized,
  credentialsMissing,
  children,
  onNavigateHome,
}: AuthGateProps) {
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const browserHandoff = getAuthBrowserHandoff(lang);

  // The redirect flow only completes when the page asks for its result on load: without this
  // the owner comes back from Google to a page that still says "sign in".
  useEffect(() => {
    if (!firebaseConfig || !isFirebaseClientConfigured(firebaseConfig)) return;
    void completeRedirectSignIn(firebaseConfig).then(({ user, errorCode }) => {
      if (!user && errorCode) {
        // Show the real code instead of guessing why the owner came back signed out.
        setAuthError(
          lang === "ar"
            ? `تعذر إكمال الدخول (${errorCode}). جرّب تاني، ولو تكرر ابعت الكود ده.`
            : `Sign-in could not be completed (${errorCode}). Try again; send this code if it repeats.`
        );
      }
    });
  }, [firebaseConfig, lang]);

  const handleSignIn = async () => {
    setAuthError(null);
    if (!firebaseConfig || !isFirebaseClientConfigured(firebaseConfig)) {
      setAuthError(PREVIEW_ORIGIN_AUTH_ERROR);
      return;
    }
    setSigningIn(true);
    try {
      await signInWithGoogleOwner(firebaseConfig);
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : PREVIEW_ORIGIN_AUTH_ERROR
      );
    } finally {
      setSigningIn(false);
    }
  };

  if (ownerSignedIn && ownerAuthorized) {
    return (
      <>
        {credentialsMissing && (
          <div className="mx-auto max-w-[1280px] px-5 pt-4">
            <div className="rounded-[10px] border border-[rgba(212,175,55,0.28)] bg-[#131A28] px-4 py-3 text-[13px] text-[#E8C766]">
              {lang === "ar"
                ? "الخادم يعمل في الوضع المقيّد حالياً: بيانات حساب الخدمة غير مضافة (credentials: missing). يمكنك التصميم وتوليد المسودات والمعاينات؛ عمليات الحفظ تعيد 503."
                : "Server is running in degraded mode (credentials: missing). Saves return 503 until FIREBASE_SERVICE_ACCOUNT_JSON is configured."}
            </div>
          </div>
        )}
        {children}
      </>
    );
  }

  return (
    <div className="mx-auto flex min-h-[60vh] max-w-[540px] items-center justify-center px-5 py-12">
      <div className="midad-card w-full p-8 text-center">
        <div className="mx-auto mb-5 flex h-12 w-12 items-center justify-center rounded-full border border-[#D4AF37] bg-[#131A28] text-[#D4AF37]">
          <Shield className="h-5 w-5" />
        </div>

        <h1 className="font-display text-[26px] font-bold text-[#F2EDE3]">
          {lang === "ar" ? "استوديو مداد — للمالك فقط" : "MIDAD Studio — Owner Only"}
        </h1>

        <p className="mt-2 text-[13px] text-[#C9C3B6]">
          {ownerSignedIn && !ownerAuthorized
            ? lang === "ar"
              ? `الحساب الحالي (${ownerEmail || ""}) غير مصرح له بالدخول إلى الاستوديو.`
              : `The signed-in account (${ownerEmail || ""}) is not listed in OWNER_EMAILS.`
            : lang === "ar"
              ? "سجّل الدخول بحساب Google المعتمد للوصول إلى استوديو مداد والنشر."
              : "Sign in with your verified owner Google account to access the product studio."}
        </p>

        {browserHandoff && (
          <div className="mt-5 rounded-[10px] border border-[rgba(212,175,55,0.3)] bg-[#131A28] px-4 py-4 text-[13px] text-[#E8C766]">
            <p>{browserHandoff.message}</p>
            <a
              href={browserHandoff.href}
              target="_blank"
              rel="noopener noreferrer"
              className="midad-gold-btn mt-4 inline-flex items-center gap-2 px-5 py-2.5 font-ui text-[12px] font-semibold"
            >
              <ExternalLink className="h-4 w-4" />
              {browserHandoff.label}
            </a>
          </div>
        )}

        {authError && (
          <div className="mt-5 rounded-[10px] border border-[rgba(212,175,55,0.3)] bg-[#131A28] px-4 py-3 text-[13px] text-[#E8C766]">
            {authError}
          </div>
        )}

        <div className="mt-6 flex flex-col items-center gap-3">
          {!browserHandoff && (
            <button
              type="button"
              onClick={handleSignIn}
              disabled={signingIn}
              className="midad-gold-btn inline-flex cursor-pointer items-center gap-2 px-6 py-2.5 font-ui text-[12px] font-semibold"
            >
              <LogIn className="h-4 w-4" />
              <span>
                {signingIn
                  ? lang === "ar"
                    ? "جارٍ تسجيل الدخول…"
                    : "Signing in…"
                  : lang === "ar"
                    ? "الدخول بحساب Google"
                    : "Sign in with Google"}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={onNavigateHome}
            className="cursor-pointer text-[12px] text-[#8A93A5] hover:text-[#F2EDE3]"
          >
            {lang === "ar" ? "العودة إلى المتجر" : "Back to storefront"}
          </button>
        </div>
      </div>
    </div>
  );
}
