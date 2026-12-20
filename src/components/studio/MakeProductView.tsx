import { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, CheckCircle2, Image as ImageIcon, RefreshCw, Sparkles, Upload } from "lucide-react";
import {
  PRODUCT_TYPES,
  PRODUCT_TYPE_META,
  TARGET_MARKET_LABELS,
  countWords,
  isContentChapterItem,
  isValidImageUrl,
  type Edition,
  type Product,
  type ProductItem,
  type ProductLanguage,
  type ProductType,
  type TargetMarket,
} from "../../shared/types";
import { formatDisplayPrice, formatMinor, parsePriceToMinor } from "../../shared/money";
import { generateAllProductVisuals } from "../../lib/coverCanvas";
import {
  apiCreateProduct,
  apiGenerateProduct,
  apiPatchProduct,
  apiPublishProduct,
} from "../../lib/api";

interface MakeProductViewProps {
  lang: "ar" | "en";
  token: string;
  initialProduct: Product | null;
  credentialsMissing: boolean;
  onProductSaved: (p: Product) => void;
  onPublished: (ed: Edition) => void;
  onNavigate: (path: string) => void;
}

type StepKey = 1 | 2 | 3 | 4;

function dataUrlKb(url: string): number {
  const idx = url.indexOf(",");
  if (idx === -1) return 0;
  return Math.round(((url.length - idx - 1) * 3) / 4 / 1024);
}

export function MakeProductView({
  lang,
  token,
  initialProduct,
  credentialsMissing,
  onProductSaved,
  onPublished,
  onNavigate,
}: MakeProductViewProps) {
  const [step, setStep] = useState<StepKey>(initialProduct?.items?.length ? 2 : 1);
  const [product, setProduct] = useState<Product | null>(initialProduct);

  // Step 1: Description
  const [type, setType] = useState<ProductType>(initialProduct?.type || "ebook");
  const [title, setTitle] = useState(initialProduct?.title || "");
  const [titleEn, setTitleEn] = useState(initialProduct?.titleEn || "");
  const [subtitle, setSubtitle] = useState(initialProduct?.subtitle || "");
  const [description, setDescription] = useState(initialProduct?.description || "");
  const [language, setLanguage] = useState<ProductLanguage>(initialProduct?.language || "ar");
  const [targetMarket, setTargetMarket] = useState<TargetMarket>(
    initialProduct?.targetMarket || "EG"
  );
  const [itemCount, setItemCount] = useState<number>(
    initialProduct?.items?.length || 4
  );

  // Step 2: Content
  const [items, setItems] = useState<ProductItem[]>(initialProduct?.items || []);
  const [features, setFeatures] = useState<string[]>(initialProduct?.features || []);
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Step 3: Cover & 3 Previews
  const [coverUrl, setCoverUrl] = useState<string>(
    initialProduct?.designConfig?.coverImageUrl || ""
  );
  const [previewUrls, setPreviewUrls] = useState<string[]>(
    initialProduct?.designConfig?.previewImages || []
  );

  // Step 4: Publish
  const [priceEGP, setPriceEGP] = useState(
    initialProduct && initialProduct.priceEGPMinor > 0
      ? formatMinor(initialProduct.priceEGPMinor, "EGP")
      : "299.00"
  );
  const [priceUSD, setPriceUSD] = useState(
    initialProduct && initialProduct.priceUSDMinor > 0
      ? formatMinor(initialProduct.priceUSDMinor, "USD")
      : "6.00"
  );
  const [confirmed, setConfirmed] = useState(false);
  const [publishedEdition, setPublishedEdition] = useState<Edition | null>(null);

  // Status / progress
  const [generating, setGenerating] = useState(false);
  const [progressMsg, setProgressMsg] = useState<string | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (initialProduct) {
      setProduct(initialProduct);
      setType(initialProduct.type);
      setTitle(initialProduct.title);
      setTitleEn(initialProduct.titleEn);
      setSubtitle(initialProduct.subtitle || "");
      setDescription(initialProduct.description);
      setLanguage(initialProduct.language);
      setTargetMarket(initialProduct.targetMarket);
      setItems(initialProduct.items || []);
      setFeatures(initialProduct.features || []);
      setCoverUrl(initialProduct.designConfig?.coverImageUrl || "");
      setPreviewUrls(initialProduct.designConfig?.previewImages || []);
      if (initialProduct.priceEGPMinor > 0) {
        setPriceEGP(formatMinor(initialProduct.priceEGPMinor, "EGP"));
      }
      if (initialProduct.priceUSDMinor > 0) {
        setPriceUSD(formatMinor(initialProduct.priceUSDMinor, "USD"));
      }
    }
  }, [initialProduct?.id]);

  const meta = PRODUCT_TYPE_META[type];

  const steps: Array<{ num: StepKey; ar: string; en: string }> = [
    { num: 1, ar: "الوصف", en: "Brief" },
    { num: 2, ar: "المحتوى", en: "Content" },
    { num: 3, ar: "الغلاف", en: "Cover" },
    { num: 4, ar: "النشر", en: "Publish" },
  ];

  const autosave = async (patch: Record<string, unknown>) => {
    if (!product || credentialsMissing) return;
    setSaving(true);
    try {
      const updated = await apiPatchProduct(token, product.id, patch);
      setProduct(updated);
      onProductSaved(updated);
      setLastSavedAt(
        new Date().toLocaleTimeString(lang === "ar" ? "ar-EG" : "en-US", {
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
        })
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Autosave failed");
    } finally {
      setSaving(false);
    }
  };

  const handleGenerateDraft = async () => {
    setError(null);
    setProgressMsg(null);
    if (!title.trim() || description.trim().length < 4) {
      setError(
        lang === "ar"
          ? "أدخل عنوان المنتج ووصفاً مختصراً واضحاً قبل التوليد."
          : "Enter a product title and short description before generating."
      );
      return;
    }

    setGenerating(true);
    setProgressMsg(
      lang === "ar"
        ? "جارٍ الاتصال بالخادم لتوليد المسودة والتحقق من المخطط…"
        : "Calling server to generate and validate draft…"
    );

    try {
      let targetProductId = product?.id;
      if (!targetProductId && !credentialsMissing) {
        const created = await apiCreateProduct(token, {
          type,
          title: title.trim(),
          description: description.trim(),
          language,
          targetMarket,
          priceEGPString: priceEGP,
          priceUSDString: priceUSD,
        });
        setProduct(created);
        onProductSaved(created);
        targetProductId = created.id;
      }

      const res = await apiGenerateProduct(token, {
        productId: targetProductId,
        type,
        title: title.trim(),
        description: description.trim(),
        language,
        targetMarket,
        itemCount,
      });

      const gen = res.generated;
      setTitle(gen.title);
      setTitleEn(gen.titleEn);
      setSubtitle(gen.subtitle);
      setDescription(gen.description);
      setFeatures(gen.features || []);
      setItems(gen.items || []);
      if (res.product) {
        setProduct(res.product);
        onProductSaved(res.product);
        setLastSavedAt(
          new Date().toLocaleTimeString(lang === "ar" ? "ar-EG" : "en-US", {
            hour: "2-digit",
            minute: "2-digit",
            second: "2-digit",
          })
        );
      }
      setProgressMsg(res.progress || "تم إنشاء المسودة بنجاح.");
      setStep(2);
    } catch (err) {
      setError(err instanceof Error ? err.message : "فشل توليد المسودة");
      setProgressMsg(null);
    } finally {
      setGenerating(false);
    }
  };

  const handleGenerateVisuals = async () => {
    setError(null);
    try {
      await document.fonts?.ready;
      const visuals = generateAllProductVisuals({
        title: title || "مداد",
        subtitle,
        formatLabel: language === "ar" ? meta.formatLabelAr : meta.formatLabelEn,
        itemCountLabel: `${items.length} ${language === "ar" ? "عنصر" : "items"}`,
        language,
        items,
      });
      setCoverUrl(visuals.coverImageUrl);
      setPreviewUrls(visuals.previewImages);
      await autosave({
        designConfig: {
          theme: "navy-gold",
          coverTitle: title,
          coverSubtitle: subtitle,
          coverFormatLabel: language === "ar" ? meta.formatLabelAr : meta.formatLabelEn,
          coverImageUrl: visuals.coverImageUrl,
          previewImages: visuals.previewImages,
        },
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to generate visuals");
    }
  };

  const handleReplaceCoverUpload = (file: File) => {
    if (!/^image\/(jpeg|png)$/i.test(file.type)) {
      setError(
        lang === "ar"
          ? "يُقبل فقط ملفات JPEG أو PNG. صور SVG مرفوضة."
          : "Only JPEG or PNG images are allowed. SVG files are rejected."
      );
      return;
    }
    const reader = new FileReader();
    reader.onload = async () => {
      const url = String(reader.result || "");
      if (!isValidImageUrl(url)) {
        setError(
          lang === "ar"
            ? "تعذر اعتماد الصورة أو حجمها أكبر من الحد المسموح (350 KB)."
            : "Image failed sanitization or exceeded 350 KB."
        );
        return;
      }
      setCoverUrl(url);
      await autosave({
        designConfig: {
          theme: "navy-gold",
          coverImageUrl: url,
          previewImages: previewUrls,
        },
      });
    };
    reader.readAsDataURL(file);
  };

  const moveItem = async (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= items.length) return;
    const next = [...items];
    const tmp = next[idx];
    next[idx] = next[target];
    next[target] = tmp;
    setItems(next);
    await autosave({ items: next });
  };

  const updateItemField = (idx: number, field: string, value: string) => {
    setItems((prev) => {
      const next = [...prev];
      const updated = { ...(next[idx] as unknown as Record<string, string>), [field]: value };
      next[idx] = updated as unknown as ProductItem;
      return next;
    });
  };

  let parsedEGP = 0;
  let priceError: string | null = null;
  try {
    parsedEGP = parsePriceToMinor(priceEGP);
  } catch (err) {
    priceError = err instanceof Error ? err.message : "Invalid price";
  }

  const handlePublish = async () => {
    setError(null);
    if (!product) {
      setError(
        lang === "ar"
          ? "احفظ المنتج أولاً (يتطلب إعداد بيانات حساب الخدمة على الخادم)."
          : "Save the product first (requires server credentials)."
      );
      return;
    }
    if (!confirmed) {
      setError("يجب تأكيد الموافقة على السعر والمحتوى قبل النشر");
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
        await document.fonts?.ready;
        const v = generateAllProductVisuals({
          title,
          subtitle,
          formatLabel: language === "ar" ? meta.formatLabelAr : meta.formatLabelEn,
          itemCountLabel: `${items.length} ${language === "ar" ? "عنصر" : "items"}`,
          language,
          items,
        });
        finalCover = v.coverImageUrl;
        finalPreviews = v.previewImages;
        setCoverUrl(finalCover);
        setPreviewUrls(finalPreviews);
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
      {/* Four steps on one line, always visible */}
      <div className="midad-card flex items-center justify-between gap-2 overflow-x-auto px-5 py-3 no-scrollbar">
        <div className="flex items-center gap-3 sm:gap-5">
          {steps.map((s, idx) => (
            <div key={s.num} className="flex items-center gap-3 sm:gap-5 shrink-0">
              <button
                type="button"
                onClick={() => setStep(s.num)}
                className={`inline-flex cursor-pointer items-center gap-2 font-ui text-[12px] whitespace-nowrap transition-colors ${
                  step === s.num
                    ? "text-[#D4AF37]"
                    : "text-[#8A93A5] hover:text-[#F2EDE3]"
                }`}
              >
                <span
                  className={`flex h-6 w-6 items-center justify-center rounded-full border tabular-nums text-[11px] ${
                    step === s.num
                      ? "border-[#D4AF37] bg-[#D4AF37] text-[#070A12] font-bold"
                      : "border-[rgba(255,255,255,0.14)]"
                  }`}
                >
                  {s.num}
                </span>
                <span>{lang === "ar" ? s.ar : s.en}</span>
              </button>
              {idx < steps.length - 1 && (
                <span className="text-[#8A93A5]/50" aria-hidden="true">
                  {lang === "ar" ? "←" : "→"}
                </span>
              )}
            </div>
          ))}
        </div>

        <div className="text-[11px] text-[#8A93A5] whitespace-nowrap shrink-0">
          {saving
            ? lang === "ar"
              ? "جارٍ الحفظ…"
              : "Saving…"
            : lastSavedAt
              ? `${lang === "ar" ? "آخر حفظ" : "Last saved"}: ${lastSavedAt}`
              : ""}
        </div>
      </div>

      {error && (
        <div className="rounded-[10px] border border-[rgba(212,175,55,0.3)] bg-[#131A28] px-4 py-3 text-[13px] text-[#E8C766]">
          {error}
        </div>
      )}

      {progressMsg && !error && (
        <div className="rounded-[10px] border border-[rgba(212,175,55,0.2)] bg-[#131A28] px-4 py-3 text-[13px] text-[#C9C3B6]">
          {progressMsg}
        </div>
      )}

      {/* STEP 1: الوصف */}
      {step === 1 && (
        <section className="midad-card space-y-6 p-6 md:p-8">
          <h1 className="midad-section-heading text-[22px]">
            {lang === "ar" ? "وصف المنتج الرقمي" : "Product Brief"}
          </h1>

          <div>
            <p className="mb-2.5 font-ui text-[11px] text-[#C9C3B6]">
              {lang === "ar" ? "نوع المنتج" : "Product Type"}
            </p>
            <div className="flex flex-wrap gap-2">
              {PRODUCT_TYPES.map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setType(t)}
                  className={`cursor-pointer rounded-[999px] border px-4 py-2 font-ui text-[12px] transition-colors ${
                    type === t
                      ? "border-[#D4AF37] bg-[#D4AF37] text-[#070A12] font-semibold"
                      : "border-[rgba(212,175,55,0.2)] bg-[#131A28] text-[#C9C3B6] hover:border-[#D4AF37]"
                  }`}
                >
                  {lang === "ar" ? PRODUCT_TYPE_META[t].labelAr : PRODUCT_TYPE_META[t].labelEn}
                </button>
              ))}
            </div>
          </div>

          <div className="grid gap-5 md:grid-cols-2">
            <label className="block">
              <span className="mb-1.5 block font-ui text-[11px] text-[#C9C3B6]">
                {lang === "ar" ? "العنوان" : "Title"}
              </span>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                onBlur={() => autosave({ title })}
                placeholder={
                  lang === "ar"
                    ? "مثال: دليل إطلاق المتاجر الرقمية"
                    : "e.g. Digital Storefront Launch Guide"
                }
                className="w-full rounded-[10px] border border-[rgba(212,175,55,0.18)] bg-[#131A28] px-4 py-2.5 text-[#F2EDE3] placeholder:text-[#8A93A5] focus:border-[#D4AF37] focus:outline-none"
              />
            </label>

            <label className="block">
              <span className="mb-1.5 block font-ui text-[11px] text-[#C9C3B6]">
                {lang === "ar" ? "عدد العناصر / الفصول" : "Item Count"}
              </span>
              <input
                type="number"
                min={3}
                max={20}
                value={itemCount}
                onChange={(e) =>
                  setItemCount(Math.min(20, Math.max(3, Number(e.target.value) || 4)))
                }
                className="tabular-nums w-full rounded-[10px] border border-[rgba(212,175,55,0.18)] bg-[#131A28] px-4 py-2.5 text-[#F2EDE3] focus:border-[#D4AF37] focus:outline-none"
              />
            </label>
          </div>

          <label className="block">
            <span className="mb-1.5 block font-ui text-[11px] text-[#C9C3B6]">
              {lang === "ar" ? "وصف مختصر لما يقدمه المنتج" : "Short Description"}
            </span>
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              onBlur={() => autosave({ description })}
              placeholder={
                lang === "ar"
                  ? "اشرح الفئة المستهدفة والنتيجة العملية التي سيحصل عليها المشتري…"
                  : "Describe the target buyer and practical outcome…"
              }
              className="w-full rounded-[10px] border border-[rgba(212,175,55,0.18)] bg-[#131A28] px-4 py-2.5 text-[#F2EDE3] placeholder:text-[#8A93A5] focus:border-[#D4AF37] focus:outline-none"
            />
          </label>

          <div className="grid gap-5 sm:grid-cols-2">
            <div>
              <p className="mb-2 font-ui text-[11px] text-[#C9C3B6]">
                {lang === "ar" ? "اللغة" : "Language"}
              </p>
              <div className="flex gap-2">
                {(["ar", "en"] as const).map((l) => (
                  <button
                    key={l}
                    type="button"
                    onClick={() => setLanguage(l)}
                    className={`cursor-pointer rounded-[10px] border px-4 py-2 font-ui text-[12px] ${
                      language === l
                        ? "border-[#D4AF37] bg-[#131A28] text-[#D4AF37]"
                        : "border-[rgba(255,255,255,0.08)] bg-[#0F1420] text-[#8A93A5]"
                    }`}
                  >
                    {l === "ar" ? "العربية (فصحى)" : "English"}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <p className="mb-2 font-ui text-[11px] text-[#C9C3B6]">
                {lang === "ar" ? "السوق المستهدف" : "Target Market"}
              </p>
              <div className="flex flex-wrap gap-2">
                {(["EG", "GULF", "WORLD"] as const).map((mk) => (
                  <button
                    key={mk}
                    type="button"
                    onClick={() => setTargetMarket(mk)}
                    className={`cursor-pointer rounded-[10px] border px-4 py-2 font-ui text-[12px] ${
                      targetMarket === mk
                        ? "border-[#D4AF37] bg-[#131A28] text-[#D4AF37]"
                        : "border-[rgba(255,255,255,0.08)] bg-[#0F1420] text-[#8A93A5]"
                    }`}
                  >
                    {lang === "ar" ? TARGET_MARKET_LABELS[mk].ar : TARGET_MARKET_LABELS[mk].en}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 border-t border-[rgba(255,255,255,0.06)] pt-5">
            <button
              type="button"
              disabled={generating}
              onClick={handleGenerateDraft}
              className="midad-gold-btn inline-flex cursor-pointer items-center gap-2 px-7 py-3 font-ui text-[12px] font-semibold"
            >
              <Sparkles className="h-4 w-4" />
              <span>
                {generating
                  ? lang === "ar"
                    ? "جارٍ صناعة المسودة…"
                    : "Generating draft…"
                  : "اصنع المسودة"}
              </span>
            </button>
          </div>
        </section>
      )}

      {/* STEP 2: المحتوى */}
      {step === 2 && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h1 className="midad-section-heading text-[22px]">
              {lang === "ar" ? "تحرير المحتوى" : "Edit Content"}
            </h1>
            <button
              type="button"
              onClick={() => setStep(3)}
              className="midad-gold-btn cursor-pointer px-5 py-2 font-ui text-[12px] font-semibold"
            >
              {lang === "ar" ? "التالي: الغلاف" : "Next: Cover"}
            </button>
          </div>

          {items.length === 0 ? (
            <div className="midad-card p-8 text-center text-[13px] text-[#C9C3B6]">
              {lang === "ar"
                ? "لا يوجد محتوى مولّد بعد. عد إلى خطوة «الوصف» واضغط «اصنع المسودة»."
                : "No generated content yet. Return to Brief and generate a draft."}
            </div>
          ) : (
            <div className="space-y-4">
              {items.map((item, idx) => (
                <div key={idx} className="midad-card p-5 space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <span className="font-ui text-[11px] text-[#D4AF37] tabular-nums">
                      #{idx + 1}
                      {isContentChapterItem(item) && (
                        <span className="ms-3 text-[#8A93A5]">
                          {countWords(item.body)} {lang === "ar" ? "كلمة" : "words"}
                        </span>
                      )}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => moveItem(idx, -1)}
                        className="cursor-pointer rounded-[8px] border border-[rgba(255,255,255,0.08)] p-1.5 text-[#C9C3B6] disabled:opacity-30"
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === items.length - 1}
                        onClick={() => moveItem(idx, 1)}
                        className="cursor-pointer rounded-[8px] border border-[rgba(255,255,255,0.08)] p-1.5 text-[#C9C3B6] disabled:opacity-30"
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  {isContentChapterItem(item) ? (
                    <>
                      <input
                        type="text"
                        value={item.title}
                        onChange={(e) => updateItemField(idx, "title", e.target.value)}
                        onBlur={() => autosave({ items })}
                        className="w-full rounded-[10px] border border-[rgba(212,175,55,0.18)] bg-[#131A28] px-3.5 py-2 font-display text-[18px] font-bold text-[#F2EDE3] focus:border-[#D4AF37] focus:outline-none"
                      />
                      <textarea
                        rows={4}
                        value={item.body}
                        onChange={(e) => updateItemField(idx, "body", e.target.value)}
                        onBlur={() => autosave({ items })}
                        className="w-full rounded-[10px] border border-[rgba(255,255,255,0.08)] bg-[#131A28] px-3.5 py-2.5 text-[13px] leading-[1.8] text-[#C9C3B6] focus:border-[#D4AF37] focus:outline-none"
                      />
                      <input
                        type="text"
                        value={item.keyTakeaway}
                        onChange={(e) => updateItemField(idx, "keyTakeaway", e.target.value)}
                        onBlur={() => autosave({ items })}
                        placeholder={lang === "ar" ? "الخلاصة العملية" : "Key takeaway"}
                        className="w-full rounded-[10px] border border-[rgba(212,175,55,0.18)] bg-[#0F1420] px-3.5 py-2 text-[12px] text-[#E8C766] focus:border-[#D4AF37] focus:outline-none"
                      />
                    </>
                  ) : (
                    <>
                      <input
                        type="text"
                        value={item.name}
                        onChange={(e) => updateItemField(idx, "name", e.target.value)}
                        onBlur={() => autosave({ items })}
                        className="w-full rounded-[10px] border border-[rgba(212,175,55,0.18)] bg-[#131A28] px-3.5 py-2 font-display text-[17px] font-bold text-[#F2EDE3] focus:border-[#D4AF37] focus:outline-none"
                      />
                      <textarea
                        rows={2}
                        value={item.note}
                        onChange={(e) => updateItemField(idx, "note", e.target.value)}
                        onBlur={() => autosave({ items })}
                        className="w-full rounded-[10px] border border-[rgba(255,255,255,0.08)] bg-[#131A28] px-3.5 py-2 text-[13px] text-[#C9C3B6] focus:border-[#D4AF37] focus:outline-none"
                      />
                    </>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* STEP 3: الغلاف + 3 صور معاينة */}
      {step === 3 && (
        <section className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <h1 className="midad-section-heading text-[22px]">
              {lang === "ar" ? "الغلاف وصفحات المعاينة" : "Cover & Preview Pages"}
            </h1>
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={handleGenerateVisuals}
                className="inline-flex cursor-pointer items-center gap-2 rounded-[999px] border border-[#D4AF37] bg-[#131A28] px-5 py-2 font-ui text-[12px] text-[#D4AF37] hover:bg-[#D4AF37]/10"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>{lang === "ar" ? "توليد الغلاف والصفحات" : "Generate Cover & Previews"}</span>
              </button>
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-[999px] border border-[rgba(255,255,255,0.12)] bg-[#0F1420] px-4 py-2 font-ui text-[11px] text-[#C9C3B6] hover:border-[#D4AF37]">
                <Upload className="h-3.5 w-3.5" />
                <span>{lang === "ar" ? "استبدال الغلاف (JPEG/PNG)" : "Replace Cover"}</span>
                <input
                  type="file"
                  accept="image/jpeg,image/png"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleReplaceCoverUpload(f);
                  }}
                />
              </label>
              <button
                type="button"
                onClick={() => setStep(4)}
                className="midad-gold-btn cursor-pointer px-5 py-2 font-ui text-[12px] font-semibold"
              >
                {lang === "ar" ? "التالي: النشر" : "Next: Publish"}
              </button>
            </div>
          </div>

          <div className="grid gap-6 lg:grid-cols-12">
            <div className="midad-card p-5 lg:col-span-5">
              <div className="mb-3 flex items-center justify-between text-[11px] text-[#8A93A5]">
                <span>900×1125 (4:5 JPEG)</span>
                {coverUrl && <span className="tabular-nums">{dataUrlKb(coverUrl)} KB</span>}
              </div>
              {coverUrl ? (
                <img
                  src={coverUrl}
                  alt={title}
                  className="aspect-[4/5] w-full rounded-[10px] object-cover"
                />
              ) : (
                <div className="flex aspect-[4/5] w-full flex-col items-center justify-center gap-3 rounded-[10px] border border-dashed border-[rgba(212,175,55,0.28)] bg-[#131A28] text-[#8A93A5]">
                  <ImageIcon className="h-8 w-8 text-[#D4AF37]/70" />
                  <span className="text-[13px]">
                    {lang === "ar"
                      ? "اضغط «توليد الغلاف والصفحات» لإنشاء الغلاف تلقائياً"
                      : "Click Generate Cover & Previews"}
                  </span>
                </div>
              )}
            </div>

            <div className="midad-card p-5 lg:col-span-7">
              <p className="mb-3 text-[11px] text-[#8A93A5]">
                800×1066 · {lang === "ar" ? "3 صفحات معاينة" : "3 preview pages"}
              </p>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="space-y-2">
                    {previewUrls[i] ? (
                      <img
                        src={previewUrls[i]}
                        alt={`Preview ${i + 1}`}
                        className="aspect-[3/4] w-full rounded-[10px] border border-[rgba(255,255,255,0.06)] object-cover"
                      />
                    ) : (
                      <div className="flex aspect-[3/4] w-full items-center justify-center rounded-[10px] border border-dashed border-[rgba(255,255,255,0.1)] bg-[#131A28] text-[12px] text-[#8A93A5]">
                        {lang === "ar" ? `صفحة ${i + 1}` : `Page ${i + 1}`}
                      </div>
                    )}
                    {previewUrls[i] && (
                      <p className="text-center tabular-nums text-[11px] text-[#8A93A5]">
                        {dataUrlKb(previewUrls[i])} KB
                      </p>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>
      )}

      {/* STEP 4: النشر */}
      {step === 4 && (
        <section className="midad-card space-y-6 p-6 md:p-8">
          <h1 className="midad-section-heading text-[22px]">
            {lang === "ar" ? "مراجعة واعتماد النشر" : "Review & Publish"}
          </h1>

          {publishedEdition && (
            <div className="midad-panel-2 flex flex-wrap items-center justify-between gap-4 p-4">
              <div className="flex items-center gap-3 text-[#E8C766]">
                <CheckCircle2 className="h-5 w-5 shrink-0" />
                <span className="text-[13px]">
                  {lang === "ar"
                    ? `تم النشر بنجاح (${publishedEdition.slug}) بسعر ${formatDisplayPrice(
                        publishedEdition.priceEGPMinor,
                        "EGP",
                        lang
                      )}`
                    : `Published (${publishedEdition.slug}) at ${formatDisplayPrice(
                        publishedEdition.priceEGPMinor,
                        "EGP",
                        lang
                      )}`}
                </span>
              </div>
              <button
                type="button"
                onClick={() => onNavigate("/")}
                className="midad-gold-btn cursor-pointer px-4 py-1.5 font-ui text-[11px] font-semibold"
              >
                {lang === "ar" ? "افتح المتجر" : "Open Store"}
              </button>
            </div>
          )}

          <div className="grid gap-5 md:grid-cols-2">
            <label className="block">
              <span className="mb-1.5 block font-ui text-[11px] text-[#C9C3B6]">
                {lang === "ar" ? "السعر بالجنيه المصري (EGP)" : "Price (EGP)"}
              </span>
              <input
                type="text"
                value={priceEGP}
                onChange={(e) => setPriceEGP(e.target.value)}
                onBlur={() => {
                  if (!priceError) autosave({ priceEGPString: priceEGP });
                }}
                className="tabular-nums w-full rounded-[10px] border border-[rgba(212,175,55,0.22)] bg-[#131A28] px-4 py-2.5 text-[#F2EDE3] focus:border-[#D4AF37] focus:outline-none"
              />
              {priceError ? (
                <span className="mt-1 block text-[11px] text-[#E8C766]">{priceError}</span>
              ) : (
                <span className="mt-1 block tabular-nums text-[11px] text-[#8A93A5]">
                  formatMinor: {formatMinor(parsedEGP, "EGP")} · {parsedEGP} minor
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
                className="tabular-nums w-full rounded-[10px] border border-[rgba(212,175,55,0.22)] bg-[#131A28] px-4 py-2.5 text-[#F2EDE3] focus:border-[#D4AF37] focus:outline-none"
              />
            </label>
          </div>

          <div className="rounded-[10px] border border-[rgba(255,255,255,0.06)] bg-[#131A28] p-4 text-[13px] text-[#C9C3B6]">
            <div>
              <span className="text-[#8A93A5]">{lang === "ar" ? "العنوان: " : "Title: "}</span>
              <span className="text-[#F2EDE3] font-semibold">{title}</span>
            </div>
            <div className="mt-1">
              <span className="text-[#8A93A5]">
                {lang === "ar" ? "نوع التسليم: " : "Delivery kind: "}
              </span>
              <span className="text-[#D4AF37]">{meta.deliveryKind}</span>
            </div>
            <div className="mt-1">
              <span className="text-[#8A93A5]">
                {lang === "ar" ? "العناصر: " : "Items: "}
              </span>
              <span className="tabular-nums text-[#F2EDE3]">{items.length}</span>
            </div>
          </div>

          <label className="flex cursor-pointer items-start gap-3 rounded-[10px] border border-[rgba(212,175,55,0.22)] bg-[#131A28] p-4">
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

          <div className="flex items-center justify-end gap-3 border-t border-[rgba(255,255,255,0.06)] pt-5">
            <button
              type="button"
              disabled={publishing || !confirmed || Boolean(priceError) || credentialsMissing}
              onClick={handlePublish}
              className="midad-gold-btn cursor-pointer px-7 py-3 font-ui text-[12px] font-semibold"
            >
              {publishing
                ? lang === "ar"
                  ? "جارٍ التوليد والنشر…"
                  : "Generating & Publishing…"
                : lang === "ar"
                  ? "اعتماد ونشر الإصدار"
                  : "Approve & Publish Edition"}
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
