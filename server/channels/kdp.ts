import JSZip from "jszip";
import type { Product } from "../../src/shared/types.ts";
import type {
  ChannelActionResult,
  ChannelAdapter,
  ChannelListingRecord,
  ChannelManualExport,
  ChannelSalesSyncResult,
  ChannelValidationResult,
} from "./types.ts";

/**
 * Amazon KDP manual export package ONLY — NO browser automation or scraping bots.
 * Includes a structured AI-disclosure checklist aligned with KDP guidelines.
 */
export class KdpChannelAdapter implements ChannelAdapter {
  readonly id = "kdp" as const;
  readonly labelAr = "أمازون KDP (تصدير يدوي)";
  readonly labelEn = "Amazon KDP (Manual Export)";
  readonly mode = "manual_export" as const;
  readonly requiredEnvVars: string[] = [];

  isConfigured(): boolean {
    return true;
  }

  getConnectionState() {
    return "manual_export" as const;
  }

  validate(product: Product): ChannelValidationResult {
    const issues: string[] = [];
    if (!product.title.trim() && !product.titleEn.trim()) issues.push("العنوان مطلوب.");
    if (!product.description.trim() && !product.descriptionEn.trim()) issues.push("الوصف مطلوب.");
    if (product.priceUSDMinor <= 0) issues.push("سعر USD مطلوب لإعداد تسعير KDP.");
    return { ok: issues.length === 0, issues };
  }

  async createDraft(): Promise<ChannelActionResult> {
    return {
      ok: true,
      status: "manual_export",
      message: "Amazon KDP لا يتيح نشراً برمجياً مباشراً — نزّل حزمة التصدير اليدوية وقائمة الإفصاح عن الذكاء الاصطناعي.",
    };
  }

  async publish(): Promise<ChannelActionResult> {
    return {
      ok: false,
      status: "manual_export",
      message: "النشر على Amazon KDP يتم يدوياً فقط من حساب المالك (بدون بوتات متصفح).",
      error: "استخدم زر تحميل حزمة KDP لرفع الملف يدوياً.",
    };
  }

  async update(): Promise<ChannelActionResult> {
    return {
      ok: true,
      status: "manual_export",
      message: "تم تحديث بيانات حزمة التصدير اليدوية لـ KDP.",
    };
  }

  async unpublish(_product: Product, _existing: ChannelListingRecord): Promise<ChannelActionResult> {
    return {
      ok: false,
      status: "manual_export",
      message: "إلغاء النشر على KDP يتم يدوياً من لوحة kdp.amazon.com.",
    };
  }

  async syncSales(): Promise<ChannelSalesSyncResult> {
    return {
      ok: false,
      salesCount: 0,
      salesGrossMinor: 0,
      currency: "USD",
      message: "تُراجع مبيعات KDP يدوياً من لوحة KDP Reports (لا يوجد API رسمي).",
    };
  }

  async buildManualExport(product: Product): Promise<ChannelManualExport> {
    const disclosure = product.aiDisclosure ?? {
      text: "غير محدد — يجب مراجعة المالك قبل الرفع",
      images: "غير محدد — يجب مراجعة المالك قبل الرفع",
      translation: "غير محدد — يجب مراجعة المالك قبل الرفع",
    };

    const metadata = {
      platform: "Amazon KDP",
      exportMode: "manual_only_no_bots",
      productId: product.id,
      slug: product.slug || "",
      language: product.language,
      title: product.title,
      titleEn: product.titleEn,
      subtitle: product.subtitle || "",
      description: product.description,
      descriptionEn: product.descriptionEn,
      keywords: (product.features || []).slice(0, 7),
      suggestedPriceUSD: Number((product.priceUSDMinor / 100).toFixed(2)),
      aiDisclosure: disclosure,
      generatedAt: new Date().toISOString(),
    };

    const checklistLines = [
      `# Amazon KDP Manual Upload & AI Disclosure Checklist`,
      ``,
      `المنتج: ${product.title}${product.titleEn ? ` (${product.titleEn})` : ""}`,
      `السعر المقترح (USD): $${(product.priceUSDMinor / 100).toFixed(2)}`,
      `الكلمات المفتاحية (بحد أقصى 7 في KDP):`,
      ...(product.features || []).slice(0, 7).map((k, i) => `  ${i + 1}. ${k}`),
      ``,
      `## قائمة الإفصاح الإلزامية عن الذكاء الاصطناعي (KDP AI-Generated vs AI-Assisted)`,
      `- النصوص (Text): ${String(disclosure.text)}`,
      `- الصور والغلاف (Images): ${String(disclosure.images)}`,
      `- الترجمة (Translation): ${String(disclosure.translation)}`,
      ``,
      `## خطوات الرفع اليدوي (ممنوع استخدام بوتات متصفح)`,
      `1. افتح https://kdp.amazon.com → Create → Kindle eBook`,
      `2. انسخ العنوان والوصف والكلمات المفتاحية من metadata.json`,
      `3. أجب بصدق على قسم "AI-generated content" وفق القيم أعلاه`,
      `4. ارفع ملف الكتاب (PDF/EPUB) وصورة الغلاف`,
      `5. حدد خيار حقوق الملكية والنسبة (35% أو 70%) والسعر بالدولار`,
      `6. راجع المعاينة ثم اضغط Publish Your Kindle eBook يدوياً`,
    ];

    const zip = new JSZip();
    zip.file("metadata.json", JSON.stringify(metadata, null, 2));
    zip.file("description.txt", [product.title, product.subtitle || "", "", product.description, "", product.descriptionEn].join("\n"));
    zip.file("KDP_AI_DISCLOSURE_CHECKLIST.md", checklistLines.join("\n"));

    const buffer = await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
    return {
      buffer,
      filename: `kdp-export-${product.slug || product.id}.zip`,
      contentType: "application/zip",
    };
  }
}
