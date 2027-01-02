import { useEffect, useRef, useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  FileCheck2,
  Headphones,
  MessageCircle,
  RefreshCcw,
  Ruler,
  ShieldCheck,
  X,
  Zap,
} from "lucide-react";
import { formatMinor, stripPriceTail } from "../shared/money";
import { shippingSummaryAr } from "../shared/shipping";
import { arabicDigits, deliveryWindow } from "../shared/delivery";
import {
  CLOTHING_SIZES,
  PRODUCT_TYPE_META,
  buildWhatsappHref,
  isPhysicalItem,
  requiresSize,
  type Edition,
  type PublicSettings,
  type SizeChartRow,
} from "../shared/types";
import { apiGetEditionGallery, apiGetPublicEdition } from "../lib/api";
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

// The product page paints its shape immediately: a buyer never looks at an empty card while
// the edition and its photos travel over the network.
function EditionSkeleton({ ar }: { ar: boolean }) {
  return (
    <main className="w-full bg-[#070A12] pb-24 md:pb-8" aria-busy="true" aria-live="polite">
      <div className="mx-auto max-w-[1200px] px-4 pt-6 sm:px-5">
        <div className="mb-6 flex items-center gap-2">
          <div className="midad-skeleton h-3 w-16 rounded-[6px]" />
          <div className="midad-skeleton h-3 w-3 rounded-[6px]" />
          <div className="midad-skeleton h-3 w-24 rounded-[6px]" />
          <div className="midad-skeleton h-3 w-3 rounded-[6px]" />
          <div className="midad-skeleton h-3 w-32 rounded-[6px]" />
        </div>
        <section className="grid items-start gap-8 md:grid-cols-12 md:gap-12">
          <div className="md:col-span-5">
            <div className="midad-skeleton aspect-[4/5] w-full rounded-[14px]" />
            <div className="mt-3 flex gap-2">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="midad-skeleton h-[74px] w-[58px] rounded-[8px]" />
              ))}
            </div>
          </div>
          <div className="md:col-span-7">
            <div className="midad-skeleton h-6 w-40 rounded-[999px]" />
            <div className="midad-skeleton mt-4 h-8 w-[92%] rounded-[10px]" />
            <div className="midad-skeleton mt-2 h-8 w-[68%] rounded-[10px]" />
            <div className="midad-skeleton mt-5 h-7 w-32 rounded-[10px]" />
            <div className="midad-skeleton mt-3 h-4 w-60 rounded-[8px]" />
            <div className="mt-5 flex flex-wrap gap-2">
              {[0, 1, 2, 3, 4, 5].map((i) => (
                <div key={i} className="midad-skeleton h-[44px] w-[56px] rounded-[10px]" />
              ))}
            </div>
            <div className="midad-skeleton mt-6 h-4 w-full rounded-[8px]" />
            <div className="midad-skeleton mt-2 h-4 w-[88%] rounded-[8px]" />
            <div className="midad-skeleton mt-7 h-12 w-40 rounded-[999px]" />
          </div>
        </section>
        <span className="sr-only">{ar ? "جارٍ تحميل المنتج" : "Loading product"}</span>
      </div>
    </main>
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
  const ar = lang === "ar";
  const [edition, setEdition] = useState<Edition | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [selectedSize, setSelectedSize] = useState("");
  const [sizeErr, setSizeErr] = useState<string | null>(null);
  const [lightboxIdx, setLightboxIdx] = useState<number | null>(null);
  const [showStickyBar, setShowStickyBar] = useState(false);
  const [gallery, setGallery] = useState<string[]>([]);
  const [activeImage, setActiveImage] = useState(0);
  const [sizeGuideOpen, setSizeGuideOpen] = useState(true);
  const [sizeChart, setSizeChart] = useState<SizeChartRow[]>([]);
  const [sizeNote, setSizeNote] = useState("");
  const heroRef = useRef<HTMLDivElement>(null);
  const previewSectionRef = useRef<HTMLElement>(null);
  const touchStartX = useRef<number | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setNotFound(false);
    setSelectedSize("");
    setSizeErr(null);
    setActiveImage(0);
    setSizeGuideOpen(true);

    (async () => {
      // The Firestore SDK is ~100 kB gzipped and only needed when the server read fails, so it is
      // fetched on demand instead of riding along in the entry bundle every shopper downloads.
      // The server holds this product in its own cache, so opening the page costs no Firestore
      // read and no download of the Firestore SDK. The browser copy stays as a last resort for
      // when the server itself cannot answer.
      let found = null;
      if (!credentialsMissing) {
        try {
          found = await apiGetPublicEdition(slug);
        } catch {
          found = null;
        }
      }
      if (!found && firebaseCfg) {
        try {
          const { readPublicEditionFromFirestore } = await import("../lib/clientFirestore");
          found = await readPublicEditionFromFirestore(firebaseCfg, slug);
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

  useEffect(() => {
    const el = heroRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const obs = new IntersectionObserver(
      (entries) => setShowStickyBar(!entries[0].isIntersecting),
      { threshold: 0.05 }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [edition]);

  const previews = edition?.previewImages ?? [];
  const isPhysicalEdition = Boolean(edition && isPhysicalItem(edition));
  // A size is a clothing question. Bags and accessories in the same catalogue are physical
  // too, and asking for S-3XL on a handbag stops the order before it starts.
  const needsSize = Boolean(edition && requiresSize(edition));
  const transferFirst = edition?.paymentFlow === "transfer_then_ship";
  const payLabelAr = transferFirst ? "تحويل إنستاباي أو بنكي" : "الدفع عند الاستلام";
  const payLabelEn = transferFirst ? "InstaPay or bank transfer" : "Cash on Delivery";
  const availableSizes = needsSize
    ? edition?.sizes && edition.sizes.length > 0
      ? edition.sizes
      : CLOTHING_SIZES
    : [];

  // Every photo the supplier has for this product, plus the supplier's own sizing data.
  // The edition document only carries the cover, so the gallery comes from the server.
  useEffect(() => {
    if (!edition) return;
    let active = true;
    const fallback = [edition.coverImageUrl, ...(edition.previewImages ?? [])].filter(
      (url): url is string => Boolean(url)
    );
    // Every edition gets a gallery from its own cover and previews. Before this, only physical
    // items did, so a digital book opened on an empty black panel where its cover should be.
    setGallery(fallback);
    if (!isPhysicalItem(edition)) {
      return () => {
        active = false;
      };
    }
    apiGetEditionGallery(edition.slug)
      .then((data) => {
        if (!active) return;
        if (data.images.length > 0) setGallery(data.images);
        setSizeChart(data.sizeChart ?? []);
        setSizeNote(data.sizeNote || "");
      })
      .catch(() => {
        if (!active) return;
        setSizeChart([]);
        setSizeNote("");
      });
    return () => {
      active = false;
    };
  }, [edition]);

  const delivery = deliveryWindow();
  const galleryImages = gallery.length > 0 ? gallery : [];
  const heroImage = galleryImages[Math.min(activeImage, Math.max(galleryImages.length - 1, 0))] || "";

  useEffect(() => {
    if (lightboxIdx === null || previews.length === 0) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setLightboxIdx(null);
      } else if (e.key === "ArrowLeft") {
        setLightboxIdx((cur) =>
          cur === null ? null : ar ? (cur + 1) % previews.length : (cur - 1 + previews.length) % previews.length
        );
      } else if (e.key === "ArrowRight") {
        setLightboxIdx((cur) =>
          cur === null ? null : ar ? (cur - 1 + previews.length) % previews.length : (cur + 1) % previews.length
        );
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKey);
    };
  }, [lightboxIdx, previews.length, ar]);

  const handleBuy = () => {
    if (!edition) return;
    if (needsSize && !selectedSize) {
      setSizeErr(ar ? "اختر المقاس أولاً قبل المتابعة للطلب." : "Please select a size first.");
      return;
    }
    const qs = isPhysicalEdition ? `?size=${encodeURIComponent(selectedSize)}` : "";
    onNavigate(`/p/${edition.slug}/buy${qs}`);
  };

  if (loading) return <EditionSkeleton ar={ar} />;

  if (notFound || !edition) {
    return (
      <main className="mx-auto max-w-[680px] px-5 py-20 text-center" data-testid="edition-404">
        <div className="midad-card p-10">
          <p className="font-ui text-[12px] tracking-[0.2em] text-[#D4AF37] tabular-nums">404</p>
          <h1 className="mt-3 font-display text-[30px] font-bold text-[#F2EDE3]">
            {ar ? "هذا المنتج غير متاح" : "This product is unavailable"}
          </h1>
          <p className="mt-2 text-[14px] text-[#C9C3B6]">
            {ar
              ? "قد يكون المنتج في حالة مسودة أو تم نقله."
              : "This edition may be unpublished or unavailable."}
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <button
              type="button"
              onClick={() => onNavigate("/products")}
              className="midad-gold-btn min-h-[44px] cursor-pointer px-6 font-ui text-[12px] font-semibold"
            >
              {ar ? "تصفّح المنتجات" : "Browse Products"}
            </button>
            <button
              type="button"
              onClick={() => onNavigate("/")}
              className="min-h-[44px] cursor-pointer rounded-[999px] border border-[rgba(212,175,55,0.3)] px-6 font-ui text-[12px] text-[#F2EDE3]"
            >
              {ar ? "الرئيسية" : "Home"}
            </button>
          </div>
        </div>
      </main>
    );
  }

  const meta = PRODUCT_TYPE_META[edition.type] || PRODUCT_TYPE_META.physical;
  const waHref = buildWhatsappHref(
    settings.whatsappNumber,
    `مرحباً مداد، أستفسر عن المنتج: ${edition.title}${selectedSize ? ` (مقاس ${selectedSize})` : ""}`
  );

  const related = allEditions
    .filter((e) => e.slug !== edition.slug && e.status === "published")
    .slice(0, 2);

  const trustItems = [
    { icon: Zap, ar: isPhysicalEdition ? "توصيل ٣-٥ أيام" : "تسليم رقمي محمي", en: isPhysicalEdition ? "3-5 Day Delivery" : "Protected Digital Link" },
    { icon: ShieldCheck, ar: isPhysicalEdition ? payLabelAr : "دفع إلكتروني موثّق", en: isPhysicalEdition ? payLabelEn : "Verified Payment" },
    { icon: RefreshCcw, ar: isPhysicalEdition ? "استبدال ١٤ يوم" : "دعم فني بعد الشراء", en: isPhysicalEdition ? "14-Day Exchange" : "Post-Sale Support" },
    { icon: Headphones, ar: "دعم بالعربي", en: "Arabic Support" },
    { icon: FileCheck2, ar: isPhysicalEdition ? "توصيل لكل مصر" : "ملف عالي الجودة", en: isPhysicalEdition ? "All Egypt" : "High-Quality File" },
  ];

  return (
    <main className="w-full bg-[#070A12] pb-24 md:pb-8">
      <div className="mx-auto max-w-[1200px] px-4 pt-6 sm:px-5">
        {/* Breadcrumb */}
        <nav className="mb-6 flex flex-wrap items-center gap-2 text-[12px] text-[#8A93A5]">
          <button
            type="button"
            onClick={() => onNavigate("/")}
            className="min-h-[32px] cursor-pointer hover:text-[#D4AF37]"
          >
            {ar ? "الرئيسية" : "Home"}
          </button>
          <span aria-hidden="true">/</span>
          <button
            type="button"
            onClick={() => onNavigate("/products")}
            className="min-h-[32px] cursor-pointer hover:text-[#D4AF37]"
          >
            {isPhysicalEdition
              ? needsSize
                ? ar
                  ? "ملابس"
                  : "Clothing"
                : ar
                  ? "منتج فيزيائي"
                  : "Physical product"
              : ar
                ? meta.labelAr
                : meta.labelEn}
          </button>
          <span aria-hidden="true">/</span>
          <span className="max-w-[240px] truncate text-[#F2EDE3]">{edition.title}</span>
        </nav>

        {/* Hero */}
        <section ref={heroRef} className="grid items-start gap-8 md:grid-cols-12 md:gap-12">
          <div className="md:col-span-5">
            <div
              className="relative overflow-hidden rounded-[14px] border border-[rgba(212,175,55,0.45)] bg-[#0F1420]"
              style={{
                boxShadow: "0 0 42px rgba(212,175,55,0.12), 0 30px 60px rgba(7,10,18,0.65)",
              }}
            >
              {heroImage ? (
                <img
                  src={heroImage}
                  alt={edition.title}
                  referrerPolicy="no-referrer"
                  className="aspect-[4/5] w-full bg-[#131A28] object-cover"
                />
              ) : (
                <div className="midad-skeleton aspect-[4/5] w-full" />
              )}
            </div>

            {galleryImages.length > 1 && (
              <div
                className="no-scrollbar mt-3 flex gap-2 overflow-x-auto pb-1"
                data-testid="product-gallery-thumbs"
              >
                {galleryImages.map((src, idx) => (
                  <button
                    key={`${src}-${idx}`}
                    type="button"
                    onClick={() => setActiveImage(idx)}
                    aria-label={ar ? `صورة ${idx + 1}` : `Photo ${idx + 1}`}
                    aria-current={idx === activeImage}
                    className={`h-[74px] w-[58px] shrink-0 cursor-pointer overflow-hidden rounded-[8px] border bg-[#131A28] transition-opacity ${
                      idx === activeImage
                        ? "border-[#D4AF37] opacity-100"
                        : "border-[rgba(212,175,55,0.22)] opacity-75 hover:opacity-100"
                    }`}
                  >
                    <img
                      src={src}
                      alt=""
                      loading="lazy"
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover"
                    />
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="flex flex-col justify-center md:col-span-7">
            <span className="mb-2 inline-flex w-fit items-center gap-2 rounded-[999px] border border-[rgba(212,175,55,0.35)] bg-[#0F1420] px-3 py-1 font-ui text-[11px] text-[#D4AF37]">
              {isPhysicalEdition
                ? ar
                  ? `${needsSize ? "ملابس" : "منتج فيزيائي"} · ${payLabelAr}`
                  : `${needsSize ? "Clothing" : "Physical product"} · ${payLabelEn}`
                : `${ar ? meta.labelAr : meta.labelEn} · ${edition.format || "PDF"}`}
            </span>

            <h1 className="font-display text-[28px] font-bold leading-[1.35] text-[#F2EDE3] md:text-[34px]">
              {ar ? edition.title : edition.titleEn || edition.title}
            </h1>

            {stripPriceTail(edition.subtitle) && (
              <p className="mt-2.5 text-[15px] leading-[1.8] text-[#C9C3B6]">
                {stripPriceTail(edition.subtitle)}
              </p>
            )}

            <div className="mt-5">{renderEditionPrice(edition, settings, "text-[26px]")}</div>

            {isPhysicalEdition && (
              <p
                className="mt-2 text-[12px] leading-[1.7] text-[#C9C3B6] tabular-nums"
                data-testid="delivery-window"
              >
                {ar ? delivery.ar : delivery.en}
              </p>
            )}

            {/* Required size selector for clothing */}
            {needsSize && (
              <div className="mt-5">
                <p className="mb-2 font-ui text-[12px] font-semibold text-[#F2EDE3]">
                  {ar ? "اختر المقاس (مطلوب)" : "Select size (required)"}
                </p>
                <div className="flex flex-wrap gap-2">
                  {availableSizes.map((sz) => {
                    const active = selectedSize === sz;
                    return (
                      <button
                        key={sz}
                        type="button"
                        onClick={() => {
                          setSelectedSize(sz);
                          setSizeErr(null);
                        }}
                        className={`min-h-[44px] min-w-[56px] cursor-pointer rounded-[10px] border px-3 font-ui text-[13px] font-semibold transition-colors ${
                          active
                            ? "border-[#D4AF37] bg-[#D4AF37] text-[#070A12]"
                            : "border-[rgba(212,175,55,0.28)] bg-[#0F1420] text-[#F2EDE3] hover:border-[#D4AF37]"
                        }`}
                      >
                        {sz}
                      </button>
                    );
                  })}
                </div>
                {sizeErr && (
                  <p className="mt-2 text-[12px] text-[#E8C766]">{sizeErr}</p>
                )}

                {/* Size guide: real supplier measurements only, opened inline. */}
                <div className="mt-3">
                  <button
                    type="button"
                    onClick={() => setSizeGuideOpen((v) => !v)}
                    aria-expanded={sizeGuideOpen}
                    aria-controls="size-guide-panel"
                    className="inline-flex min-h-[40px] cursor-pointer items-center gap-2 rounded-[10px] border border-[rgba(212,175,55,0.28)] bg-[#0F1420] px-3.5 font-ui text-[12px] text-[#D4AF37] transition-colors hover:border-[#D4AF37]"
                  >
                    <Ruler className="h-4 w-4" />
                    <span>{ar ? "دليل المقاسات" : "Size guide"}</span>
                    <ChevronDown
                      className={`h-4 w-4 transition-transform ${sizeGuideOpen ? "rotate-180" : ""}`}
                    />
                  </button>

                  {sizeGuideOpen && (
                    <div
                      id="size-guide-panel"
                      data-testid="size-guide"
                      className="mt-3 rounded-[12px] border border-[rgba(212,175,55,0.22)] bg-[#0F1420] p-4"
                    >
                      {sizeChart.length > 0 ? (
                        <>
                          <div className="overflow-x-auto">
                            <table className="w-full min-w-[320px] text-[12px] text-[#F2EDE3] tabular-nums">
                              <thead>
                                <tr className="text-[#8A93A5]">
                                  <th className="py-1.5 text-start font-ui">{ar ? "المقاس" : "Size"}</th>
                                  <th className="py-1.5 text-start font-ui">{ar ? "الصدر" : "Bust"}</th>
                                  <th className="py-1.5 text-start font-ui">{ar ? "الوسط" : "Waist"}</th>
                                  <th className="py-1.5 text-start font-ui">{ar ? "الأرداف" : "Hips"}</th>
                                  <th className="py-1.5 text-start font-ui">{ar ? "الطول" : "Length"}</th>
                                </tr>
                              </thead>
                              <tbody>
                                {sizeChart.map((row) => (
                                  <tr key={row.size} className="border-t border-[rgba(255,255,255,0.06)]">
                                    <td className="py-1.5">{row.size}</td>
                                    <td className="py-1.5">{row.bust ?? "—"}</td>
                                    <td className="py-1.5">{row.waist ?? "—"}</td>
                                    <td className="py-1.5">{row.hips ?? "—"}</td>
                                    <td className="py-1.5">{row.length ?? "—"}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                          <p className="mt-3 text-[11px] leading-[1.7] text-[#8A93A5]">
                            {ar
                              ? "كل القياسات بالسنتيمتر، من قياسات المورد."
                              : "All measurements in centimetres, from the supplier."}
                          </p>
                        </>
                      ) : (
                        <>
                          <dl className="space-y-2.5 text-[13px]">
                            <div className="flex items-start justify-between gap-4">
                              <dt className="text-[#8A93A5]">
                                {ar ? "المقاسات المتاحة" : "Available sizes"}
                              </dt>
                              <dd className="text-end text-[#F2EDE3]">
                                {availableSizes.join(" · ")}
                              </dd>
                            </div>
                            {sizeNote && (
                              <div className="flex items-start justify-between gap-4">
                                <dt className="text-[#8A93A5]">
                                  {ar ? "المقاس بيغطي" : "Fits"}
                                </dt>
                                <dd className="text-end text-[#F2EDE3]">
                                  {ar ? arabicDigits(sizeNote) : sizeNote}
                                </dd>
                              </div>
                            )}
                          </dl>
                          <p className="mt-3 text-[12px] leading-[1.8] text-[#C9C3B6]">
                            {ar
                              ? "بنتصل بيك على رقمك لتأكيد المقاس قبل الشحن، ولو المقاس مش مناسب بنستبدله."
                              : "We call you to confirm the size before dispatch, and a wrong size is exchanged."}
                          </p>
                          {waHref && (
                            <a
                              href={waHref}
                              target="_blank"
                              rel="noreferrer"
                              className="mt-3 inline-flex min-h-[40px] items-center gap-2 rounded-[999px] border border-[rgba(212,175,55,0.3)] bg-[#0F1420] px-4 font-ui text-[12px] text-[#D4AF37] hover:border-[#D4AF37]"
                            >
                              <MessageCircle className="h-4 w-4" />
                              <span>{ar ? "اسأل عن المقاس" : "Ask about sizing"}</span>
                            </a>
                          )}
                        </>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* One clean selling description */}
            <p className="mt-5 text-[14px] leading-[1.85] text-[#C9C3B6]">
              {edition.description}
            </p>

            {/* Primary CTAs */}
            <div className="mt-7 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={handleBuy}
                className="midad-gold-btn min-h-[48px] cursor-pointer px-8 font-ui text-[13px] font-semibold whitespace-nowrap"
              >
                {ar ? "اشترِ الآن" : "Buy Now"}
              </button>

              {previews.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    previewSectionRef.current?.scrollIntoView({ behavior: "smooth" })
                  }
                  className="min-h-[48px] cursor-pointer rounded-[999px] border border-[rgba(212,175,55,0.4)] bg-transparent px-6 font-ui text-[12px] text-[#F2EDE3] transition-colors hover:border-[#D4AF37] whitespace-nowrap"
                >
                  {ar ? "اقرأ عيّنة" : "Preview Sample"}
                </button>
              )}

              {waHref && (
                <a
                  href={waHref}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex min-h-[48px] items-center gap-2 rounded-[999px] border border-[rgba(212,175,55,0.3)] bg-[#0F1420] px-5 font-ui text-[12px] text-[#D4AF37] hover:border-[#D4AF37]"
                >
                  <MessageCircle className="h-4 w-4" />
                  <span>{ar ? "اسأل على واتساب" : "Ask on WhatsApp"}</span>
                </a>
              )}
            </div>
          </div>
        </section>

        {/* Preview strip (only rendered when real previews exist) */}
        {previews.length > 0 && (
          <section ref={previewSectionRef} className="mt-14">
            <h2 className="midad-section-heading mb-5 text-[20px] md:text-[22px]">
              {ar ? "معاينة من الداخل" : "Preview Inside"}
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
                    alt={`${edition.title} — ${ar ? "معاينة" : "Preview"} ${idx + 1}`}
                    referrerPolicy="no-referrer"
                    className="aspect-[3/4] w-full object-cover transition-transform duration-300 group-hover:scale-105"
                  />
                </button>
              ))}
            </div>
          </section>
        )}

        {/* Specs / Contents table + Single Delivery & Returns block */}
        <section className="mt-12 grid gap-6 md:grid-cols-12">
          <div className="midad-card p-6 md:col-span-7">
            <h2 className="midad-section-heading mb-4 text-[20px]">
              {isPhysicalEdition
                ? ar
                  ? "المواصفات والمقاسات"
                  : "Specifications"
                : ar
                  ? "محتويات الإصدار"
                  : "What's Inside"}
            </h2>

            {isPhysicalEdition ? (
              <dl className="divide-y divide-[rgba(255,255,255,0.06)] text-[13px]">
                <div className="flex justify-between gap-4 py-2.5">
                  <dt className="text-[#8A93A5]">{ar ? "النوع" : "Type"}</dt>
                  <dd className="text-[#F2EDE3]">
                    {needsSize ? (ar ? "ملابس" : "Clothing") : ar ? "منتج فيزيائي" : "Physical product"}
                  </dd>
                </div>
                {needsSize && (
                  <div className="flex justify-between gap-4 py-2.5">
                    <dt className="text-[#8A93A5]">{ar ? "المقاسات المتاحة" : "Available sizes"}</dt>
                    <dd className="text-[#F2EDE3]">{availableSizes.join(" · ")}</dd>
                  </div>
                )}
                {edition.fabric && (
                  <div className="flex justify-between gap-4 py-2.5">
                    <dt className="text-[#8A93A5]">{ar ? "الخامة" : "Fabric"}</dt>
                    <dd className="text-[#F2EDE3]">{edition.fabric}</dd>
                  </div>
                )}
                {edition.care && (
                  <div className="flex justify-between gap-4 py-2.5">
                    <dt className="text-[#8A93A5]">{ar ? "العناية" : "Care"}</dt>
                    <dd className="text-[#F2EDE3]">{edition.care}</dd>
                  </div>
                )}
                <div className="flex justify-between gap-4 py-2.5">
                  <dt className="text-[#8A93A5]">{ar ? "تأكيد الطلب" : "Confirmation"}</dt>
                  <dd className="text-[#F2EDE3]">
                    {ar ? "اتصال هاتفي قبل الشحن لتأكيد المقاس" : "Phone call before dispatch"}
                  </dd>
                </div>
              </dl>
            ) : (
              <ul className="space-y-3">
                {(edition.features && edition.features.length > 0
                  ? edition.features
                  : [`${edition.pages || 1} ${ar ? "صفحة / عنصر" : "pages / items"}`]
                ).map((feat, i) => (
                  <li key={i} className="flex items-start gap-3 text-[14px] text-[#C9C3B6]">
                    <Check className="mt-1 h-4 w-4 shrink-0 text-[#D4AF37]" />
                    <span>{feat}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="midad-panel-2 flex flex-col justify-between p-6 md:col-span-5">
            <div>
              <h2 className="midad-section-heading mb-4 text-[20px]">
                {ar ? "التسليم والاسترجاع" : "Delivery & Returns"}
              </h2>
              <p className="text-[14px] leading-[1.85] text-[#F2EDE3]">
                {isPhysicalEdition
                  ? ar
                    ? transferFirst
                      ? `التوصيل من ٣ إلى ٥ أيام عمل حسب المحافظة. الدفع بتحويل إنستاباي أو بنكي، والشحن بعد تأكيد التحويل: ${shippingSummaryAr()}.`
                      : `التوصيل من ٣ إلى ٥ أيام عمل حسب المحافظة. الدفع كاش للمندوب عند الاستلام، والشحن: ${shippingSummaryAr()}.`
                    : transferFirst
                      ? "Delivery in 3 to 5 working days. Pay by InstaPay or bank transfer; we ship once the transfer is confirmed."
                      : "Delivery in 3 to 5 working days. Cash on delivery paid to the courier."
                  : ar
                    ? "لا يوجد شحن. بمجرد اعتماد التحويل، يظهر رابط تحميل محمي مباشر داخل صفحة تتبّع طلبك."
                    : "Instant protected download link once payment is confirmed."}
              </p>
              <button
                type="button"
                onClick={() => onNavigate("/returns")}
                className="mt-4 min-h-[40px] cursor-pointer text-[12px] text-[#D4AF37] underline underline-offset-4"
              >
                {ar
                  ? "سياسة الاستبدال والاسترجاع (١٤ يوم)"
                  : "Returns & Refunds Policy (14 days)"}
              </button>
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
                  <span className="whitespace-nowrap">{ar ? item.ar : item.en}</span>
                </div>
              );
            })}
          </div>
        </section>

        {/* Related */}
        {related.length > 0 && (
          <section className="mt-12">
            <h2 className="midad-section-heading mb-5 text-[20px]">
              {ar ? "منتجات قد تعجبك" : "Related Products"}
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
                    src={ed.coverImageUrl || "/images/cat-daywear.jpg"}
                    alt={ed.title}
                    referrerPolicy="no-referrer"
                    className="h-24 w-[76px] shrink-0 rounded-[8px] object-cover"
                  />
                  <div>
                    <h3 className="font-display text-[17px] font-bold text-[#F2EDE3]">
                      {ar ? ed.title : ed.titleEn || ed.title}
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
            aria-label={ar ? "إغلاق" : "Close"}
            onClick={() => setLightboxIdx(null)}
            className="absolute top-5 flex h-11 w-11 cursor-pointer items-center justify-center rounded-full border border-[rgba(212,175,55,0.4)] bg-[#0F1420] text-[#F2EDE3]"
            style={{ insetInlineEnd: "20px" }}
          >
            <X className="h-5 w-5" />
          </button>

          <img
            src={previews[lightboxIdx]}
            alt={`Preview ${lightboxIdx + 1}`}
            className="max-h-[84vh] w-auto rounded-[12px] border border-[#D4AF37] object-contain"
          />

          <div className="absolute bottom-5 inset-x-0 flex items-center justify-center gap-6">
            <button
              type="button"
              aria-label={ar ? "السابق" : "Previous"}
              onClick={() =>
                setLightboxIdx((lightboxIdx - 1 + previews.length) % previews.length)
              }
              className="flex h-11 w-11 cursor-pointer items-center justify-center rounded-full border border-[rgba(212,175,55,0.35)] bg-[#0F1420] text-[#D4AF37]"
            >
              {ar ? <ChevronRight className="h-5 w-5" /> : <ChevronLeft className="h-5 w-5" />}
            </button>
            <span className="tabular-nums font-ui text-[13px] text-[#F2EDE3]">
              {lightboxIdx + 1} / {previews.length}
            </span>
            <button
              type="button"
              aria-label={ar ? "التالي" : "Next"}
              onClick={() => setLightboxIdx((lightboxIdx + 1) % previews.length)}
              className="flex h-11 w-11 cursor-pointer items-center justify-center rounded-full border border-[rgba(212,175,55,0.35)] bg-[#0F1420] text-[#D4AF37]"
            >
              {ar ? <ChevronLeft className="h-5 w-5" /> : <ChevronRight className="h-5 w-5" />}
            </button>
          </div>
        </div>
      )}

      {/* Mobile sticky buy bar */}
      {showStickyBar && (
        <div
          data-testid="sticky-buy-bar"
          className="fixed bottom-0 inset-x-0 z-40 flex h-[70px] items-center justify-between border-t border-[rgba(212,175,55,0.3)] bg-[#0F1420]/95 px-4 md:hidden"
        >
          <div>{renderEditionPrice(edition, settings, "text-[18px]")}</div>
          <button
            type="button"
            onClick={handleBuy}
            className="midad-gold-btn min-h-[46px] cursor-pointer px-6 font-ui text-[13px] font-semibold whitespace-nowrap"
          >
            {ar ? "اشترِ الآن" : "Buy Now"}
          </button>
        </div>
      )}
    </main>
  );
}
