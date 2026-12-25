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

const GUMROAD_API_BASE = "https://api.gumroad.com/v2";

function mapGumroadNativeType(type: Product["type"]): string {
  switch (type) {
    case "ebook":
      return "ebook";
    case "course":
      return "course";
    case "bundle":
      return "bundle";
    default:
      return "digital";
  }
}

/**
 * Official Gumroad API v2 adapter (POST /v2/products, PUT /v2/products/:id, enable/disable, GET /v2/sales).
 * Also ships a manual export ZIP fallback if the owner prefers manual upload or has no token yet.
 */
export class GumroadChannelAdapter implements ChannelAdapter {
  readonly id = "gumroad" as const;
  readonly labelAr = "جم رود (Gumroad)";
  readonly labelEn = "Gumroad";
  readonly mode = "api" as const;
  readonly requiredEnvVars = ["GUMROAD_ACCESS_TOKEN"];
  private readonly fetchImpl: typeof fetch;
  private readonly baseUrl: string;

  constructor(opts?: { fetchImpl?: typeof fetch; baseUrl?: string }) {
    this.fetchImpl = opts?.fetchImpl ?? fetch;
    this.baseUrl = (opts?.baseUrl || GUMROAD_API_BASE).replace(/\/+$/, "");
  }

  private getToken(): string {
    return (process.env.GUMROAD_ACCESS_TOKEN || "").trim();
  }

  isConfigured(): boolean {
    return Boolean(this.getToken());
  }

  getConnectionState() {
    return this.isConfigured() ? ("connected" as const) : ("disconnected" as const);
  }

  validate(product: Product): ChannelValidationResult {
    const issues: string[] = [];
    if (!(product.titleEn || product.title).trim()) issues.push("العنوان مطلوب.");
    if (product.priceUSDMinor <= 0) issues.push("سعر USD مطلوب لنشر المنتج على Gumroad.");
    if (!product.description && !product.descriptionEn) issues.push("الوصف مطلوب.");
    return { ok: issues.length === 0, issues };
  }

  async createDraft(product: Product): Promise<ChannelActionResult> {
    if (!this.isConfigured()) {
      return {
        ok: false,
        status: "غير متصل",
        message: "غير متصل",
        error: `المفتاح المطلوب غير مضاف: ${this.requiredEnvVars.join(", ")}`,
      };
    }
    const v = this.validate(product);
    if (!v.ok) {
      return { ok: false, status: "error", message: "بيانات المنتج غير مكتملة", error: v.issues.join(" ") };
    }
    const params = new URLSearchParams({
      access_token: this.getToken(),
      name: (product.titleEn || product.title).slice(0, 140),
      price: String(product.priceUSDMinor),
      price_currency_type: "usd",
      native_type: mapGumroadNativeType(product.type),
      description: product.descriptionEn || product.description,
    });
    for (const tag of (product.features || []).slice(0, 5)) {
      params.append("tags[]", tag);
    }
    const resp = await this.fetchImpl(`${this.baseUrl}/products`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: params.toString(),
    });
    const data = (await resp.json().catch(() => ({}))) as {
      success?: boolean;
      message?: string;
      product?: { id?: string; url?: string; short_url?: string };
    };
    if (!resp.ok || !data.success || !data.product?.id) {
      return {
        ok: false,
        status: "error",
        message: "فشل إنشاء مسودة Gumroad",
        error: data.message || `HTTP ${resp.status}`,
      };
    }
    return {
      ok: true,
      status: "draft",
      externalListingId: data.product.id,
      externalUrl: data.product.short_url || data.product.url,
      message: "تم إنشاء مسودة غير منشورة على Gumroad.",
    };
  }

  async publish(product: Product, existing?: ChannelListingRecord | null): Promise<ChannelActionResult> {
    if (!this.isConfigured()) {
      return {
        ok: false,
        status: "غير متصل",
        message: "غير متصل",
        error: `المفتاح المطلوب غير مضاف: ${this.requiredEnvVars.join(", ")}`,
      };
    }
    const pid = existing?.externalListingId;
    if (!pid) {
      return this.createDraft(product);
    }
    const resp = await this.fetchImpl(`${this.baseUrl}/products/${encodeURIComponent(pid)}/enable`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ access_token: this.getToken() }).toString(),
    });
    const data = (await resp.json().catch(() => ({}))) as { success?: boolean; message?: string };
    if (!resp.ok || !data.success) {
      return {
        ok: false,
        status: "error",
        message: "فشل تفعيل المنتج على Gumroad",
        error: data.message || `HTTP ${resp.status}`,
      };
    }
    return {
      ok: true,
      status: "published",
      externalListingId: pid,
      externalUrl: existing?.externalUrl,
      message: "تم نشر المنتج على Gumroad.",
    };
  }

  async update(product: Product, existing: ChannelListingRecord): Promise<ChannelActionResult> {
    if (!this.isConfigured()) {
      return {
        ok: false,
        status: "غير متصل",
        message: "غير متصل",
        error: `المفتاح المطلوب غير مضاف: ${this.requiredEnvVars.join(", ")}`,
      };
    }
    if (!existing.externalListingId) {
      return { ok: false, status: "error", message: "لا يوجد معرف منتج على Gumroad" };
    }
    const params = new URLSearchParams({
      access_token: this.getToken(),
      name: (product.titleEn || product.title).slice(0, 140),
      price: String(product.priceUSDMinor),
      description: product.descriptionEn || product.description,
    });
    const resp = await this.fetchImpl(
      `${this.baseUrl}/products/${encodeURIComponent(existing.externalListingId)}`,
      {
        method: "PUT",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: params.toString(),
      }
    );
    const data = (await resp.json().catch(() => ({}))) as { success?: boolean; message?: string };
    if (!resp.ok || !data.success) {
      return {
        ok: false,
        status: "error",
        message: "فشل تحديث المنتج على Gumroad",
        error: data.message || `HTTP ${resp.status}`,
      };
    }
    return {
      ok: true,
      status: existing.status,
      externalListingId: existing.externalListingId,
      externalUrl: existing.externalUrl,
      message: "تم تحديث المنتج على Gumroad.",
    };
  }

  async unpublish(_product: Product, existing: ChannelListingRecord): Promise<ChannelActionResult> {
    if (!this.isConfigured()) {
      return {
        ok: false,
        status: "غير متصل",
        message: "غير متصل",
        error: `المفتاح المطلوب غير مضاف: ${this.requiredEnvVars.join(", ")}`,
      };
    }
    if (!existing.externalListingId) {
      return { ok: false, status: "error", message: "لا يوجد معرف منتج على Gumroad" };
    }
    const resp = await this.fetchImpl(
      `${this.baseUrl}/products/${encodeURIComponent(existing.externalListingId)}/disable`,
      {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ access_token: this.getToken() }).toString(),
      }
    );
    const data = (await resp.json().catch(() => ({}))) as { success?: boolean; message?: string };
    if (!resp.ok || !data.success) {
      return {
        ok: false,
        status: "error",
        message: "فشل إيقاف المنتج على Gumroad",
        error: data.message || `HTTP ${resp.status}`,
      };
    }
    return {
      ok: true,
      status: "unpublished",
      externalListingId: existing.externalListingId,
      message: "تم إلغاء نشر المنتج على Gumroad.",
    };
  }

  async syncSales(): Promise<ChannelSalesSyncResult> {
    if (!this.isConfigured()) {
      return {
        ok: false,
        salesCount: 0,
        salesGrossMinor: 0,
        currency: "USD",
        message: "غير متصل",
        error: `المفتاح المطلوب غير مضاف: ${this.requiredEnvVars.join(", ")}`,
      };
    }
    const resp = await this.fetchImpl(
      `${this.baseUrl}/sales?access_token=${encodeURIComponent(this.getToken())}`,
      { method: "GET" }
    );
    const data = (await resp.json().catch(() => ({}))) as {
      success?: boolean;
      sales?: Array<{ price?: number; refunded?: boolean }>;
      message?: string;
    };
    if (!resp.ok || !data.success) {
      return {
        ok: false,
        salesCount: 0,
        salesGrossMinor: 0,
        currency: "USD",
        message: "فشل مزامنة مبيعات Gumroad",
        error: data.message || `HTTP ${resp.status}`,
      };
    }
    const activeSales = (data.sales || []).filter((s) => !s.refunded);
    const gross = activeSales.reduce((sum, s) => sum + Number(s.price || 0), 0);
    return {
      ok: true,
      salesCount: activeSales.length,
      salesGrossMinor: gross,
      currency: "USD",
      message: "تمت مزامنة مبيعات Gumroad الحقيقية.",
    };
  }

  async buildManualExport(product: Product): Promise<ChannelManualExport> {
    const zip = new JSZip();
    zip.file(
      "gumroad-listing.json",
      JSON.stringify(
        {
          name: product.titleEn || product.title,
          native_type: mapGumroadNativeType(product.type),
          price_usd_cents: product.priceUSDMinor,
          description: product.descriptionEn || product.description,
          tags: (product.features || []).slice(0, 5),
        },
        null,
        2
      )
    );
    zip.file(
      "GUMROAD_CHECKLIST.md",
      [
        `# Gumroad Manual Upload Checklist — ${product.title}`,
        ``,
        `1. افتح لوحة Gumroad → Products → New product`,
        `2. النوع: ${mapGumroadNativeType(product.type)}`,
        `3. السعر: $${(product.priceUSDMinor / 100).toFixed(2)}`,
        `4. ارفع ملف الإصدار من S3 أو إعادة البناء`,
        `5. ارفع الغلاف وصور المعاينة`,
        `6. راجع الوصف والكلمات المفتاحية ثم اضغط Publish`,
      ].join("\n")
    );
    const buf = await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
    return {
      buffer: buf,
      filename: `gumroad-export-${product.slug || product.id}.zip`,
      contentType: "application/zip",
    };
  }
}
