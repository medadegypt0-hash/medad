import { useEffect, useState } from "react";
import { Download, X, Share } from "lucide-react";

type BipEvent = Event & { prompt: () => Promise<void>; userChoice?: Promise<{ outcome: string }> };

function isStandalone(): boolean {
  if (typeof window === "undefined") return false;
  const mq = window.matchMedia?.("(display-mode: standalone)").matches;
  const ios = (window.navigator as unknown as { standalone?: boolean }).standalone === true;
  return Boolean(mq || ios);
}

function isIos(): boolean {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent || "";
  const iosDevice = /iPad|iPhone|iPod/.test(ua);
  const ipadOs = navigator.platform === "MacIntel" && (navigator.maxTouchPoints || 0) > 1;
  return iosDevice || ipadOs;
}

export function InstallAppBanner({
  lang,
  hidden = false,
}: {
  lang: "ar" | "en";
  hidden?: boolean;
}) {
  const [installed, setInstalled] = useState<boolean>(() => isStandalone());
  const [dismissed, setDismissed] = useState(false);
  const [promptEvent, setPromptEvent] = useState<BipEvent | null>(null);
  const [showIosHelp, setShowIosHelp] = useState(false);

  useEffect(() => {
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setPromptEvent(e as BipEvent);
    };
    const onInstalled = () => {
      setInstalled(true);
      setPromptEvent(null);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  if (hidden || installed || dismissed) return null;

  const ios = isIos();
  const ar = lang === "ar";

  const handleInstall = async () => {
    if (promptEvent) {
      try {
        await promptEvent.prompt();
        const choice = await promptEvent.userChoice;
        if (choice?.outcome === "accepted") setInstalled(true);
      } catch {
        /* fall through to the instructions */
      }
      setPromptEvent(null);
      return;
    }
    setShowIosHelp(true);
  };

  return (
    <div className="relative z-30 w-full border-b border-[rgba(212,175,55,0.28)] bg-[#0B1120]">
      <div className="mx-auto flex max-w-[1200px] items-center gap-3 px-4 py-2.5">
        <button
          type="button"
          onClick={handleInstall}
          className="midad-gold-btn flex shrink-0 items-center gap-2 px-3.5 py-2 font-ui text-[12px] font-bold"
        >
          {ios && !promptEvent ? <Share size={14} /> : <Download size={14} />}
          {ar ? "ثبّت تطبيق مداد" : "Install MIDAD app"}
        </button>
        <p className="min-w-0 flex-1 truncate font-ui text-[11px] text-[#C9C3B6]">
          {ios && !promptEvent
            ? ar
              ? "من قائمة المشاركة اختار «إضافة إلى الشاشة الرئيسية»"
              : "Share → Add to Home Screen"
            : ar
              ? "ثبّت المتجر على شاشتك الرئيسية وافتحه بضغطة"
              : "Add the store to your home screen"}
        </p>
        <button
          type="button"
          aria-label={ar ? "إغلاق" : "Dismiss"}
          onClick={() => setDismissed(true)}
          className="shrink-0 cursor-pointer text-[#8A93A5] hover:text-[#D4AF37]"
        >
          <X size={16} />
        </button>
      </div>
      {showIosHelp && (
        <div className="border-t border-[rgba(212,175,55,0.25)] bg-[#131A28] px-4 py-2.5 font-ui text-[11px] leading-relaxed text-[#C9C3B6]">
          {ar
            ? "على الآيفون: اضغط زر المشاركة في سفاري، ثم «إضافة إلى الشاشة الرئيسية»، ثم «إضافة»."
            : "On iPhone: tap Share in Safari, choose “Add to Home Screen”, then “Add”."}
        </div>
      )}
    </div>
  );
}
