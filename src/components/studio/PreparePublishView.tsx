import { useState } from "react";
import { CheckCircle2, FileCheck2 } from "lucide-react";
import { formatDisplayPrice, formatMinor, parsePriceToMinor } from "../../shared/money";
import { PRODUCT_TYPE_META, type Edition, type Product } from "../../shared/types";
import { generateAllProductVisuals } from "../../lib/coverCanvas";
import { apiPublishProduct } from "../../lib/api";

interface PreparePublishViewProps {
  lang: "ar" | "en";
  token: string;
  product: Product | null;
  onPublished: (edition: Edition) => void;
  onNavigate: (path: string) => void;
}

export function PreparePublishView({
  lang,
  token,
  product,
  onPublished,
  onNavigate,
}: PreparePublishViewProps) {
  const [priceEGP, setPriceEGP] = useState(
    product && product.priceEGPMinor > 0
      ? formatMinor(product.priceEGPMinor, "EGP")
      : "299.00"
  );
  const [priceUSD, setPriceUSD] = useState(
    product && product.priceUSDMinor > 0
      ? formatMinor(product.priceUSDMinor, "USD")
      : "6.00"
  );
  const [confirmed, setConfirmed] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [publishedEdition, setPublishedEdition] = useState<Edition | null>(null);

  if (!product) {
    return (
      <div className="midad-card p-8 text-center text-[13px] text-[#C9C3B6]">
        {lang === "ar" ? "اختر منتجاً من القائمة أولاً." : "Select a product first."}
      </div>
    );
  }

  const meta = PRODUCT_TYPE_META[product.type];
  let parsedEGP = 0;
  let priceError: string | null = null;
  try {
    parsedEGP = parsePriceToMinor(priceEGP);
  } catch (err) {
    priceError = err instanceof Error ? err.message : "Invalid price";
  }

  const coverUrl = product.designConfig?.coverImageUrl || "";
  const previewUrls = product.designConfig?.previewImages ?? [];

  const handlePublish = async () => {
    setError(null);
    if (!confirmed) {
      setError(
        lang === "ar"
          ? "يجب تأكيد الموافقة على السعر والمحتوى قبل النشر."
          : "You must confirm the price and content before publishing."
      );
      return;
    }
    if (priceError || parsedEGP <= 0) {
      setError(priceError || "السعر يجب أن يكون أكبر من صفر");
      return;
    }

    setPublishing(true);
    try {
      let finalCover = coverUrl;
      let finalPreviews = previewUrls;
      if (!finalCover || finalPreviews.length !== 3) {
        const gen = generateAllProductVisuals({
          title: product.title,
          subtitle: product.subtitle || product.designConfig?.coverSubtitle,
          formatLabel: product.language === "ar" ? meta.formatLabelAr : meta.formatLabelEn,
          itemCountLabel: `${product.items.length} ${product.language === "ar" ? "عنصر" : "items"}`,
          language: product.language,
          items: product.items,
        });
        finalCover = gen.coverImageUrl;
        finalPreviews = gen.previewImages;
      }

      const res = await apiPublishProduct(token, product.id, {
        confirmed: true,
        priceEGPString: priceEGP,
        priceUSDString: priceUSD,
        coverImageUrl: finalCover,
        previewImages: finalPreviews,
      });
      setPublishedEdition(res.edition);
      onPublished(res.edition);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Publish failed");
    } finally {
      setPublishing(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="midad-section-heading text-[22px]">
          {lang === "ar" ? "مراجعة واعتماد النشر" : "Review & Publish"}
        </h1>
        <button
          type="button"
          onClick={() => onNavigate(`/app/make/${product.id}`)}
          className="cursor-pointer rounded-[10px] border border-[rgba(212,175,55,0.22)] bg-[#131A28] px-4 py-2 font-ui text-[11px] text-[#F2EDE3]"
        >
          {lang === "ar" ? "العودة للمحرر" : "Back to Editor"}
        </button>
      </div>

      {publishedEdition && (
        <div className="midad-panel-2 flex flex-wrap items-center justify-between gap-4 p-5">
          <div className="flex items-center gap-3 text-[#E8C766]">
            <CheckCircle2 className="h-5 w-5 shrink-0" />
            <span className="text-[14px]">
              {lang === "ar"
                ? `تم نشر الإصدار بنجاح (${publishedEdition.slug}) — ${formatDisplayPrice(
                    publishedEdition.priceEGPMinor,
                    "EGP",
                    lang
                  )}`
                : `Published edition ${publishedEdition.slug} — ${formatDisplayPrice(
                    publishedEdition.priceEGPMinor,
                    "EGP",
                    lang
                  )}`}
            </span>
          </div>
          <button
            type="button"
            onClick={() => onNavigate("/")}
            className="midad-gold-btn cursor-pointer px-4 py-2 font-ui text-[11px] font-semibold"
          >
            {lang === "ar" ? "عرض في المتجر" : "View in Store"}
          </button>
        </div>
      )}

      {error && (
        <div className="rounded-[10px] border border-[rgba(212,175,55,0.3)] bg-[#131A28] px-4 py-3 text-[13px] text-[#E8C766]">
          {error}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        <div className="midad-card p-6 lg:col-span-5">
          {coverUrl ? (
            <img
              src={coverUrl}
              alt={product.title}
              className="aspect-[4/5] w-full rounded-[10px] object-cover"
            />
          ) : (
            <div className="flex aspect-[4/5] w-full items-center justify-center rounded-[10px] bg-[#131A28] text-[13px] text-[#8A93A5]">
              {lang === "ar"
                ? "سيتم توليد الغلاف تلقائياً عند النشر"
                : "Cover will be generated automatically on publish"}
            </div>
          )}
          {previewUrls.length > 0 && (
            <div className="mt-4 grid grid-cols-3 gap-2">
              {previewUrls.map((u, idx) => (
                <img
                  key={idx}
                  src={u}
                  alt={`Preview ${idx + 1}`}
                  className="aspect-[3/4] w-full rounded-[8px] border border-[rgba(255,255,255,0.06)] object-cover"
                />
              ))}
            </div>
          )}
        </div>

        <div className="midad-card flex flex-col justify-between p-6 lg:col-span-7">
          <div className="space-y-5">
            <div>
              <p className="text-[11px] text-[#8A93A5]">
                <span>{lang === "ar" ? meta.labelAr : meta.labelEn}</span>
                <span className="mx-2">·</span>
                <span>{meta.deliveryKind}</span>
                <span className="mx-2">·</span>
                <span className="tabular-nums">{product.items.length}</span>
              </p>
              <h2 className="mt-1 font-display text-[28px] font-bold text-[#F2EDE3]">
                {product.title}
              </h2>
              <p className="mt-2 text-[14px] text-[#C9C3B6]">{product.description}</p>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block">
                <span className="mb-1.5 block font-ui text-[11px] text-[#C9C3B6]">
                  {lang === "ar" ? "السعر بالجنيه المصري (EGP)" : "Price (EGP)"}
                </span>
                <input
                  type="text"
                  value={priceEGP}
                  onChange={(e) => setPriceEGP(e.target.value)}
                  className="tabular-nums w-full rounded-[10px] border border-[rgba(212,175,55,0.22)] bg-[#131A28] px-3.5 py-2.5 text-[#F2EDE3] focus:border-[#D4AF37] focus:outline-none"
                />
                {priceError ? (
                  <span className="mt-1 block text-[11px] text-[#E8C766]">{priceError}</span>
                ) : (
                  <span className="mt-1 block tabular-nums text-[11px] text-[#8A93A5]">
                    {formatMinor(parsedEGP, "EGP")} EGP ({parsedEGP} minor)
                  </span>
                )}
              </label>

              <label className="block">
                <span className="mb-1.5 block font-ui text-[11px] text-[#C9C3B6]">
                  {lang === "ar" ? "السعر بالدولار (USD)" : "Price (USD)"}
                </span>
                <input
                  type="text"
                  value={priceUSD}
                  onChange={(e) => setPriceUSD(e.target.value)}
                  className="tabular-nums w-full rounded-[10px] border border-[rgba(212,175,55,0.22)] bg-[#131A28] px-3.5 py-2.5 text-[#F2EDE3] focus:border-[#D4AF37] focus:outline-none"
                />
              </label>
            </div>

            <label className="flex cursor-pointer items-start gap-3 rounded-[10px] border border-[rgba(212,175,55,0.2)] bg-[#131A28] p-4">
              <input
                type="checkbox"
                checked={confirmed}
                onChange={(e) => setConfirmed(e.target.checked)}
                className="mt-1 h-4 w-4 accent-[#D4AF37]"
              />
              <span className="text-[13px] text-[#F2EDE3]">
                أوافق على السعر والمحتوى وأعتمد النشر
              </span>
            </label>
          </div>

          <div className="mt-6 flex items-center justify-end gap-3 border-t border-[rgba(255,255,255,0.06)] pt-5">
            <button
              type="button"
              disabled={publishing || !confirmed || Boolean(priceError) || parsedEGP <= 0}
              onClick={handlePublish}
              className="midad-gold-btn inline-flex cursor-pointer items-center gap-2 px-7 py-3 font-ui text-[12px] font-semibold disabled:cursor-not-allowed disabled:opacity-50"
            >
              <FileCheck2 className="h-4 w-4" />
              <span>
                {publishing
                  ? lang === "ar"
                    ? "جارٍ توليد الملف والنشر…"
                    : "Building artifact & publishing…"
                  : lang === "ar"
                    ? "اعتماد ونشر الإصدار"
                    : "Approve & Publish"}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
