import { useEffect, useRef, useState } from "react";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  FileCheck2,
  Headphones,
  RefreshCcw,
  ShieldCheck,
  X,
  Zap,
} from "lucide-react";
import { formatMinor } from "../shared/money";
import { shippingSummaryAr } from "../shared/shipping";
import { PRODUCT_TYPE_META, type Edition, type PublicSettings } from "../shared/types";
import { ColdStartLoader } from "./ColdStartLoader";
import { readPublicEditionFromFirestore } from "../lib/clientFirestore";
import { apiGetPublicEdition } from "../lib/api";
import type { PublicFirebaseConfig } from "../lib/firebase";

interface EditionPageProps {
  lang: "ar" | "en";
  slug: string;
  firebaseCfg: PublicFirebaseConfig | null;
  settings: PublicSettings;
  allEditions: Edition[];
  credentialsMissing: boolean;
  onNavigate: (path: string) => void;
}

function renderEditionPrice(
  ed: Edition,
  settings: PublicSettings,
  sizeClass = "text-[26px]"
) {
  const mode = settings.currencyMode || "EGP";
  const egp = `${formatMinor(ed.priceEGPMinor, "EGP")} ج.م`;
  const usd = ed.priceUSDMinor > 0 ? `$${formatMinor(ed.priceUSDMinor, "USD")}` : null;

  if (mode === "USD" && usd) {
    return (
      <div className="tabular-nums font-bold text-[#D4AF37]">
        <span className={sizeClass}>{usd}</span>
      </div>
    );
  }
  if (mode === "both" && usd) {
    return (
      <div className="tabular-nums">
        <div className={`font-bold text-[#D4AF37] ${sizeClass}`}>{egp}</div>
        <div className="mt-0.5 text-[12px] text-[#8A93A5]">{usd}</div>
      </div>
    );
  }
  return (
    <div className={`tabular-nums font-bold text-[#D4AF37] ${sizeClass}`}>{egp}</div>
  );
}

export function EditionPage({
  lang,
  slug,
  firebaseCfg,
  settings,
  allEditions,
  credentialsMissing,
  onNavigate,
}: EditionPageProps) {
  const [edition, setEdition] = useState<Edition | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [lightboxIdx, setLightboxIdx] = useState<number | null>(null);
  const [showStickyBar, setShowStickyBar] = useState(false);
  const heroRef = useRef<HTMLDivElement>(null);
  const previewSectionRef = useRef<HTMLElement>(null);
  const touchStartX = useRef<number | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setNotFound(false);

    (async () => {
      // Try direct Firestore read first per Part 1, then fallback to public API
      let found = await readPublicEditionFromFirestore(firebaseCfg, slug);
      if (!found && !credentialsMissing) {
        try {
          found = await apiGetPublicEdition(slug);
        } catch {
          found = null;
        }
      }
      if (!active) return;
      if (!found) {
        setEdition(null);
        setNotFound(true);
      } else {
        setEdition(found);
        setNotFound(false);
      }
      setLoading(false);
    })();

    return () => {
      active = false;
    };
  }, [slug, firebaseCfg, credentialsMissing]);

  // Sticky mobile buy bar appears after hero scrolls away
  useEffect(() => {
    const el = heroRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const obs = new IntersectionObserver(
      (entries) => {
        setShowStickyBar(!entries[0].isIntersecting);
      },
      { threshold: 0.05 }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [edition]);

  // Lightbox scroll lock + keyboard navigation
  const previews = edition?.previewImages ?? [];
  // A shipped product is not a page count: the item chip only makes sense for digital editions.
  const isPhysicalEdition = (edition as { physical?: boolean } | null)?.physical === true;
  useEffect(() => {
    if (lightboxIdx === null) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setLightboxIdx(null);
      } else if (e.key === "ArrowLeft") {
        setLightboxIdx((cur) =>
          cur === null ? null : lang === "ar" ? (cur + 1) % previews.length : (cur - 1 + previews.length) % previews.length
        );
      } else if (e.key === "ArrowRight") {
        setLightboxIdx((cur) =>
          cur === null ? null : lang === "ar" ? (cur - 1 + previews.length) % previews.length : (cur + 1) % previews.length
        );
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKey);
    };
  }, [lightboxIdx, previews.length, lang]);

  if (loading) {
    return <ColdStartLoader lang={lang} />;
  }

  if (notFound || !edition) {
    return (
      <main className="mx-auto max-w-[680px] px-5 py-20 text-center" data-testid="edition-404">
        <div className="midad-card p-10">
          <p className="font-ui text-[12px] tracking-[0.2em] text-[#D4AF37] tabular-nums">404</p>
          <h1 className="mt-3 font-display text-[30px] font-bold text-[#F2EDE3]">
            هذا المنتج غير متاح
          </h1>
          <p className="mt-2 text-[14px] text-[#C9C3B6]">
            {lang === "ar"
              ? "قد يكون الإصدار في حالة مسودة أو تم نقله."
              : "This edition may be unpublished or unavailable."}
          </p>
          <div className="mt-6">
            <button
              type="button"
              onClick={() => onNavigate("/")}
              className="midad-gold-btn cursor-pointer px-6 py-2.5 font-ui text-[12px] font-semibold"
            >
              {lang === "ar" ? "العودة إلى المتجر" : "Back to store"}
            </button>
          </div>
        </div>
      </main>
    );
  }

  const meta = PRODUCT_TYPE_META[edition.type];
  // The settings note is a shipping promise. It belongs on physical products only: a PDF must
  // not sit under "3 to 5 working days".
  const deliveryLine = !isPhysicalEdition
    ? ""
    : settings.deliveryTimeNote?.trim()
      ? settings.deliveryTimeNote.trim()
      : "التوصيل من ٣ إلى ٥ أيام عمل من الطلب، حسب المحافظة";

  const related = allEditions
    .filter((e) => e.slug !== edition.slug && e.status === "published")
    .slice(0, 2);

  const trustItems = [
    { icon: Zap, ar: "توصيل ٣-٥ أيام", en: "3-5 Day Delivery" },
    { icon: ShieldCheck, ar: "الدفع عند الاستلام", en: "Cash on Delivery" },
    { icon: RefreshCcw, ar: "تأكيد المقاس بالتليفون", en: "Size Confirmed by Phone" },
    { icon: Headphones, ar: "دعم بالعربي", en: "Arabic Support" },
    { icon: FileCheck2, ar: "توصيل لكل مصر", en: "Delivery Across Egypt" },
  ];

  const faqItems = [
    {
      q: lang === "ar" ? "الدفع" : "Payment",
      a:
        lang === "ar"
          ? "الدفع كاش للمندوب عند الاستلام. مفيش أي تحويل قبل الشحن، والشحن حسب المحافظة بيتضاف على سعر المنتج."
          : "Cash to the courier on delivery. No transfer before shipping; shipping by governorate is added to the product price.",
    },
    {
      q: lang === "ar" ? "التسليم" : "Delivery",
      a: deliveryLine,
    },
    {
      q: lang === "ar" ? "الاسترداد" : "Refunds",
      a: settings.refundPolicy || "تُطبّق سياسة الاسترداد المعتمدة في إعدادات المتجر.",
    },
  ];

  return (
    <main className="w-full bg-[#070A12] pb-20 md:pb-8">
      <div className="mx-auto max-w-[1200px] px-5 pt-6">
        {/* Breadcrumb */}
        <nav className="mb-6 flex flex-wrap items-center gap-2 text-[12px] text-[#8A93A5]">
          <button
            type="button"
            onClick={() => onNavigate("/")}
            className="cursor-pointer hover:text-[#D4AF37]"
          >
            {lang === "ar" ? "الرئيسية" : "Home"}
          </button>
          <span aria-hidden="true">/</span>
          <span>{isPhysicalEdition ? (lang === "ar" ? "ملابس" : "Clothing") : lang === "ar" ? meta.labelAr : meta.labelEn}</span>
          <span aria-hidden="true">/</span>
          <span className="text-[#F2EDE3] truncate max-w-[260px]">{edition.title}</span>
        </nav>

        {/* Two-column Hero */}
        <section
          ref={heroRef}
          className="grid items-start gap-8 md:grid-cols-12 md:gap-12"
        >
          <div className="md:col-span-5">
            <div
              className="overflow-hidden rounded-[14px] border border-[rgba(212,175,55,0.45)] bg-[#0F1420]"
              style={{
                boxShadow:
                  "0 0 42px rgba(212,175,55,0.12), 0 30px 60px rgba(7,10,18,0.65)",
              }}
            >
              <img
                src={edition.coverImageUrl}
                alt={edition.title}
                referrerPolicy="no-referrer"
                className="aspect-[4/5] w-full object-cover"
              />
            </div>
          </div>

          <div className="flex flex-col justify-center md:col-span-7">
            <h1 className="font-display text-[30px] font-bold leading-[1.35] text-[#F2EDE3] md:text-[34px]">
              {lang === "ar" ? edition.title : edition.titleEn || edition.title}
            </h1>

            {edition.subtitle && (
              <p className="mt-3 text-[15px] leading-[1.8] text-[#C9C3B6]">
                {edition.subtitle}
              </p>
            )}

            <div className="mt-5">{renderEditionPrice(edition, settings, "text-[26px]")}</div>

            {/* Small gold-dot metadata chips */}
            <div className="mt-4 flex flex-wrap items-center gap-3 text-[12px] text-[#C9C3B6]">
              {isPhysicalEdition ? (
                <span className="inline-flex items-center gap-2 rounded-[999px] border border-[rgba(212,175,55,0.22)] bg-[#0F1420] px-3.5 py-1">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#D4AF37]" aria-hidden="true" />
                  <span>{lang === "ar" ? "الشحن حسب المحافظة" : "shipping by governorate"}</span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-2 rounded-[999px] border border-[rgba(212,175,55,0.22)] bg-[#0F1420] px-3.5 py-1">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#D4AF37]" aria-hidden="true" />
                  <span className="tabular-nums">{edition.pages}</span>
                  <span>{lang === "ar" ? "صفحة / عنصر" : "items"}</span>
                </span>
              )}
              <span className="inline-flex items-center gap-2 rounded-[999px] border border-[rgba(212,175,55,0.22)] bg-[#0F1420] px-3.5 py-1">
                <span className="h-1.5 w-1.5 rounded-full bg-[#D4AF37]" aria-hidden="true" />
                <span>{edition.format}</span>
              </span>
            </div>

            <p className="mt-5 text-[14px] leading-[1.8] text-[#C9C3B6]">
              {edition.description}
            </p>

            {isPhysicalEdition && (
              <p className="mt-3 text-[12px] leading-[1.8] text-[#8A93A5]">
                <button
                  type="button"
                  onClick={() => onNavigate("/returns")}
                  className="cursor-pointer text-[#D4AF37] underline decoration-[rgba(212,175,55,0.4)] underline-offset-4"
                >
                  {lang === "ar" ? "الاستبدال والاسترجاع خلال ١٤ يوم من الاستلام" : "Returns and exchanges within 14 days"}
                </button>
                <br />
              </p>
            )}
            {isPhysicalEdition && (
              <p className="mt-1 text-[12px] leading-[1.8] text-[#8A93A5]">
                {lang === "ar"
                  ? `الشحن يُضاف عند إتمام الطلب حسب المحافظة ويُدفع للمندوب عند الاستلام: ${shippingSummaryAr()}`
                  : "Shipping is added at checkout by governorate and paid to the courier on delivery."}
              </p>
            )}

            <div className="mt-7 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => onNavigate(`/p/${edition.slug}/buy`)}
                className="midad-gold-btn cursor-pointer px-8 py-3 font-ui text-[13px] font-semibold whitespace-nowrap"
              >
                اشترِ الآن
              </button>
              <button
                type="button"
                onClick={() => {
                  previewSectionRef.current?.scrollIntoView({ behavior: "smooth" });
                }}
                className="cursor-pointer rounded-[999px] border border-[rgba(212,175,55,0.4)] bg-transparent px-6 py-3 font-ui text-[12px] text-[#F2EDE3] transition-colors hover:border-[#D4AF37] whitespace-nowrap"
              >
                اقرأ عيّنة
              </button>
            </div>
          </div>
        </section>

        {/* Preview Strip: 3 real preview pages */}
        {previews.length > 0 && (
          <section ref={previewSectionRef} className="mt-14">
            <h2 className="midad-section-heading mb-5 text-[20px] md:text-[22px]">
              {lang === "ar" ? "معاينة من الداخل" : "Preview Inside"}
            </h2>
            <div className="no-scrollbar flex gap-4 overflow-x-auto pb-3 snap-x snap-mandatory">
              {previews.slice(0, 3).map((src, idx) => (
                <button
                  key={idx}
                  type="button"
                  data-preview-thumb="true"
                  onClick={() => setLightboxIdx(idx)}
                  className="group relative w-[46vw] max-w-[220px] shrink-0 snap-start cursor-pointer overflow-hidden rounded-[12px] border border-[rgba(212,175,55,0.22)] bg-[#0F1420] md:w-[200px]"
                >
                  <img
                    src={src}
                    alt={`${edition.title} — ${lang === "ar" ? "معاينة" : "Preview"} ${idx + 1}`}
                    referrerPolicy="no-referrer"
                    className="aspect-[3/4] w-full object-cover transition-transform duration-300 group-hover:scale-105"
                  />
                  <span
                    className="absolute top-2.5 rounded-[999px] border border-[rgba(212,175,55,0.45)] bg-[#070A12]/85 px-2.5 py-0.5 font-ui text-[10px] text-[#D4AF37]"
                    style={{ insetInlineStart: "10px" }}
                  >
                    معاينة
                  </span>
                </button>
              ))}
            </div>
          </section>
        )}

        {/* What is inside */}
        <section className="mt-14 grid gap-6 md:grid-cols-12">
          <div className="midad-card p-6 md:col-span-7">
            <h2 className="midad-section-heading mb-4 text-[20px]">
              {lang === "ar" ? "ماذا ستحصل عليه" : "What's Inside"}
            </h2>
            <ul className="space-y-3">
              {(edition.features ?? []).map((feat, i) => (
                <li key={i} className="flex items-start gap-3 text-[14px] text-[#C9C3B6]">
                  <Check className="mt-1 h-4 w-4 shrink-0 text-[#D4AF37]" />
                  <span>{feat}</span>
                </li>
              ))}
            </ul>
          </div>

          {/* Delivery block */}
          <div className="midad-panel-2 flex flex-col justify-between p-6 md:col-span-5">
            <div>
              <h2 className="midad-section-heading mb-4 text-[20px]">
                {lang === "ar" ? "التسليم" : "Delivery"}
              </h2>
              <p className="text-[14px] leading-[1.8] text-[#F2EDE3]">
                {isPhysicalEdition
                  ? lang === "ar"
                    ? "التوصيل من ٣ إلى ٥ أيام عمل من الطلب، حسب المحافظة. بتدفع للمندوب عند الاستلام، والشحن حسب المحافظة. بنتأكد من المقاس والعنوان بالتليفون قبل الشحن."
                    : "Delivery in 3 to 5 working days from the order, depending on governorate. You pay the courier on delivery. We confirm size and address by phone before shipping."
                  : edition.deliveryKind === "course"
                  ? lang === "ar"
                    ? "تُفتح دروس الكورس باستخدام كود الطلب الخاص بك."
                    : "Course lessons unlock using your order code."
                  : edition.deliveryKind === "bundle"
                    ? lang === "ar"
                      ? "رابط تحميل مباشر لحزمة ZIP كاملة تتضمن ملفات المنتج والترخيص."
                      : "Signed ZIP download link containing all bundle files and license."
                    : lang === "ar"
                      ? "رابط تحميل محمي لملف الإصدار الرسمي بعد اعتماد الدفع."
                      : "Protected signed download link for the official edition file."}
              </p>
              {deliveryLine ? (
                <p className="mt-3 text-[13px] text-[#D4AF37]">{deliveryLine}</p>
              ) : null}
            </div>
          </div>
        </section>

        {/* Trust bar */}
        <section className="mt-12 border-t border-b border-[rgba(212,175,55,0.18)] py-5">
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
            {trustItems.map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.ar}
                  className="flex items-center justify-center gap-2.5 text-[13px] text-[#F2EDE3]"
                >
                  <Icon className="h-[18px] w-[18px] shrink-0 text-[#D4AF37]" />
                  <span className="whitespace-nowrap">
                    {lang === "ar" ? item.ar : item.en}
                  </span>
                </div>
              );
            })}
          </div>
        </section>

        {/* Three FAQ rows from settings */}
        <section className="mt-12">
          <h2 className="midad-section-heading mb-5 text-[20px]">
            {lang === "ar" ? "أسئلة شائعة" : "FAQ"}
          </h2>
          <div className="midad-card divide-y divide-[rgba(255,255,255,0.06)] overflow-hidden">
            {faqItems.map((f) => (
              <div key={f.q} className="p-5">
                <h3 className="font-display text-[17px] font-bold text-[#F2EDE3]">
                  {f.q}
                </h3>
                <p className="mt-1.5 text-[13px] leading-[1.8] text-[#C9C3B6]">{f.a}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Related row: two other published editions */}
        {related.length > 0 && (
          <section className="mt-12">
            <h2 className="midad-section-heading mb-5 text-[20px]">
              {lang === "ar" ? "إصدارات قد تعجبك" : "Related Editions"}
            </h2>
            <div className="grid gap-4 sm:grid-cols-2">
              {related.map((ed) => (
                <button
                  key={ed.slug}
                  type="button"
                  onClick={() => onNavigate(`/p/${ed.slug}`)}
                  className="midad-card flex cursor-pointer items-center gap-4 p-4 text-start transition-colors hover:border-[#D4AF37]"
                >
                  <img
                    src={ed.coverImageUrl}
                    alt={ed.title}
                    referrerPolicy="no-referrer"
                    className="h-24 w-[76px] shrink-0 rounded-[8px] object-cover"
                  />
                  <div>
                    <h3 className="font-display text-[17px] font-bold text-[#F2EDE3]">
                      {lang === "ar" ? ed.title : ed.titleEn || ed.title}
                    </h3>
                    <div className="mt-1">
                      {renderEditionPrice(ed, settings, "text-[15px]")}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          </section>
        )}
      </div>

      {/* Lightbox */}
      {lightboxIdx !== null && previews[lightboxIdx] && (
        <div
          role="dialog"
          aria-modal="true"
          data-testid="preview-lightbox"
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ backgroundColor: "rgba(7, 10, 18, 0.92)" }}
          onTouchStart={(e) => {
            touchStartX.current = e.touches[0]?.clientX ?? null;
          }}
          onTouchEnd={(e) => {
            if (touchStartX.current === null) return;
            const dx = (e.changedTouches[0]?.clientX ?? 0) - touchStartX.current;
            touchStartX.current = null;
            if (Math.abs(dx) > 40) {
              setLightboxIdx((cur) =>
                cur === null
                  ? null
                  : dx > 0
                    ? (cur - 1 + previews.length) % previews.length
                    : (cur + 1) % previews.length
              );
            }
          }}
        >
          <button
            type="button"
            aria-label={lang === "ar" ? "إغلاق" : "Close"}
            onClick={() => setLightboxIdx(null)}
            className="absolute top-5 flex h-10 w-10 cursor-pointer items-center justify-center rounded-full border border-[rgba(212,175,55,0.4)] bg-[#0F1420] text-[#F2EDE3]"
            style={{ insetInlineEnd: "20px" }}
          >
            <X className="h-5 w-5" />
          </button>

          <button
            type="button"
            aria-label={lang === "ar" ? "السابق" : "Previous"}
            onClick={() =>
              setLightboxIdx((lightboxIdx - 1 + previews.length) % previews.length)
            }
            className="absolute top-1/2 -translate-y-1/2 flex h-11 w-11 cursor-pointer items-center justify-center rounded-full border border-[rgba(212,175,55,0.35)] bg-[#0F1420] text-[#D4AF37]"
            style={{ insetInlineStart: "16px" }}
          >
            {lang === "ar" ? (
              <ChevronRight className="h-5 w-5" />
            ) : (
              <ChevronLeft className="h-5 w-5" />
            )}
          </button>

          <div className="relative max-h-[86vh] max-w-[92vw]">
            <img
              src={previews[lightboxIdx]}
              alt={`Preview ${lightboxIdx + 1}`}
              className="max-h-[84vh] w-auto rounded-[12px] border border-[#D4AF37] object-contain"
              style={{ boxShadow: "0 30px 60px rgba(7,10,18,0.8)" }}
            />
            <span
              className="absolute top-3 rounded-[999px] border border-[rgba(212,175,55,0.55)] bg-[#070A12]/90 px-3 py-1 font-ui text-[11px] text-[#D4AF37]"
              style={{ insetInlineStart: "12px" }}
            >
              معاينة
            </span>
          </div>

          <button
            type="button"
            aria-label={lang === "ar" ? "التالي" : "Next"}
            onClick={() => setLightboxIdx((lightboxIdx + 1) % previews.length)}
            className="absolute top-1/2 -translate-y-1/2 flex h-11 w-11 cursor-pointer items-center justify-center rounded-full border border-[rgba(212,175,55,0.35)] bg-[#0F1420] text-[#D4AF37]"
            style={{ insetInlineEnd: "16px" }}
          >
            {lang === "ar" ? (
              <ChevronLeft className="h-5 w-5" />
            ) : (
              <ChevronRight className="h-5 w-5" />
            )}
          </button>

          <div className="absolute bottom-5 inset-x-0 text-center tabular-nums font-ui text-[13px] text-[#F2EDE3]">
            {lightboxIdx + 1} / {previews.length}
          </div>
        </div>
      )}

      {/* Mobile-only sticky buy bar (64px) after hero scrolls away */}
      {showStickyBar && (
        <div
          data-testid="sticky-buy-bar"
          className="fixed bottom-0 inset-x-0 z-40 flex h-[64px] items-center justify-between border-t border-[rgba(212,175,55,0.3)] bg-[#0F1420]/95 px-5 md:hidden"
        >
          <div>{renderEditionPrice(edition, settings, "text-[18px]")}</div>
          <button
            type="button"
            onClick={() => onNavigate(`/p/${edition.slug}/buy`)}
            className="midad-gold-btn cursor-pointer px-6 py-2.5 font-ui text-[12px] font-semibold whitespace-nowrap"
          >
            اشترِ الآن
          </button>
        </div>
      )}
    </main>
  );
}
