import type { Product } from "../../src/shared/types.ts";
import type {
  ChannelActionResult,
  ChannelAdapter,
  ChannelListingRecord,
  ChannelSalesSyncResult,
  ChannelValidationResult,
} from "./types.ts";

const ETSY_API_BASE = "https://openapi.etsy.com/v3/application";

export class EtsyChannelAdapter implements ChannelAdapter {
  readonly id = "etsy" as const;
  readonly labelAr = "إتسي (Etsy)";
  readonly labelEn = "Etsy";
  readonly mode = "api" as const;
  readonly requiredEnvVars = ["ETSY_API_KEY", "ETSY_ACCESS_TOKEN", "ETSY_SHOP_ID"];
  private readonly fetchImpl: typeof fetch;
  private readonly baseUrl: string;

  constructor(opts?: { fetchImpl?: typeof fetch; baseUrl?: string }) {
    this.fetchImpl = opts?.fetchImpl ?? fetch;
    this.baseUrl = (opts?.baseUrl || ETSY_API_BASE).replace(/\/+$/, "");
  }

  private getCreds() {
    const apiKey = (process.env.ETSY_API_KEY || "").trim();
    const accessToken = (process.env.ETSY_ACCESS_TOKEN || "").trim();
    const shopId = (process.env.ETSY_SHOP_ID || "").trim();
    return { apiKey, accessToken, shopId };
  }

  isConfigured(): boolean {
    const { apiKey, accessToken, shopId } = this.getCreds();
    return Boolean(apiKey && accessToken && shopId);
  }

  getConnectionState() {
    return this.isConfigured() ? ("connected" as const) : ("disconnected" as const);
  }

  validate(product: Product): ChannelValidationResult {
    const issues: string[] = [];
    if (!(product.titleEn || product.title).trim()) issues.push("العنوان مطلوب.");
    if (product.priceUSDMinor <= 0) issues.push("سعر USD مطلوب لنشر المنتج على Etsy.");
    if (!product.descriptionEn && !product.description) issues.push("الوصف مطلوب.");
    if (!product.designConfig?.coverImageUrl) issues.push("صورة الغلاف مطلوبة.");
    return { ok: issues.length === 0, issues };
  }

  private headers() {
    const { apiKey, accessToken } = this.getCreds();
    return {
      "x-api-key": apiKey,
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    };
  }

  async createDraft(product: Product): Promise<ChannelActionResult> {
    if (!this.isConfigured()) {
      return {
        ok: false,
        status: "غير متصل",
        message: "غير متصل",
        error: `المفاتيح المطلوبة غير مضافة: ${this.requiredEnvVars.join(", ")}`,
      };
    }
    const v = this.validate(product);
    if (!v.ok) {
      return { ok: false, status: "error", message: "بيانات المنتج غير مكتملة", error: v.issues.join(" ") };
    }
    const { shopId } = this.getCreds();
    const resp = await this.fetchImpl(`${this.baseUrl}/shops/${encodeURIComponent(shopId)}/listings`, {
      method: "POST",
      headers: this.headers(),
      body: JSON.stringify({
        quantity: 999,
        title: (product.titleEn || product.title).slice(0, 140),
        description: (product.descriptionEn || product.description).slice(0, 4000),
        price: product.priceUSDMinor / 100,
        who_made: "i_did",
        when_made: "2020_2026",
        taxonomy_id: Number(process.env.ETSY_TAXONOMY_ID || 2078),
        type: "download",
        tags: (product.features || []).slice(0, 13).map((t) => t.slice(0, 20)),
      }),
    });
    if (!resp.ok) {
      const txt = await resp.text().catch(() => "");
      return { ok: false, status: "error", message: "فشل إنشاء مسودة Etsy", error: `${resp.status}: ${txt.slice(0, 180)}` };
    }
    const data = (await resp.json()) as { listing_id?: number | string; url?: string };
    return {
      ok: true,
      status: "draft",
      externalListingId: data.listing_id ? String(data.listing_id) : undefined,
      externalUrl: data.url,
      message: "تم إنشاء مسودة على Etsy.",
    };
  }

  async publish(product: Product, existing?: ChannelListingRecord | null): Promise<ChannelActionResult> {
    if (!this.isConfigured()) {
      return {
        ok: false,
        status: "غير متصل",
        message: "غير متصل",
        error: `المفاتيح المطلوبة غير مضافة: ${this.requiredEnvVars.join(", ")}`,
      };
    }
    const listingId = existing?.externalListingId;
    if (!listingId) {
      return this.createDraft(product);
    }
    const { shopId } = this.getCreds();
    const resp = await this.fetchImpl(
      `${this.baseUrl}/shops/${encodeURIComponent(shopId)}/listings/${encodeURIComponent(listingId)}`,
      {
        method: "PATCH",
        headers: this.headers(),
        body: JSON.stringify({ state: "active" }),
      }
    );
    if (!resp.ok) {
      const txt = await resp.text().catch(() => "");
      return { ok: false, status: "error", message: "فشل نشر Etsy", error: `${resp.status}: ${txt.slice(0, 180)}` };
    }
    const data = (await resp.json()) as { listing_id?: number | string; url?: string };
    return {
      ok: true,
      status: "published",
      externalListingId: listingId,
      externalUrl: data.url || existing?.externalUrl,
      message: "تم النشر على Etsy.",
    };
  }

  async update(product: Product, existing: ChannelListingRecord): Promise<ChannelActionResult> {
    if (!this.isConfigured()) {
      return {
        ok: false,
        status: "غير متصل",
        message: "غير متصل",
        error: `المفاتيح المطلوبة غير مضافة: ${this.requiredEnvVars.join(", ")}`,
      };
    }
    if (!existing.externalListingId) {
      return { ok: false, status: "error", message: "لا يوجد listing_id على Etsy" };
    }
    const { shopId } = this.getCreds();
    const resp = await this.fetchImpl(
      `${this.baseUrl}/shops/${encodeURIComponent(shopId)}/listings/${encodeURIComponent(existing.externalListingId)}`,
      {
        method: "PATCH",
        headers: this.headers(),
        body: JSON.stringify({
          title: (product.titleEn || product.title).slice(0, 140),
          description: (product.descriptionEn || product.description).slice(0, 4000),
          price: product.priceUSDMinor / 100,
        }),
      }
    );
    if (!resp.ok) {
      const txt = await resp.text().catch(() => "");
      return { ok: false, status: "error", message: "فشل تحديث Etsy", error: `${resp.status}: ${txt.slice(0, 180)}` };
    }
    return {
      ok: true,
      status: existing.status,
      externalListingId: existing.externalListingId,
      externalUrl: existing.externalUrl,
      message: "تم تحديث المنتج على Etsy.",
    };
  }

  async unpublish(_product: Product, existing: ChannelListingRecord): Promise<ChannelActionResult> {
    if (!this.isConfigured()) {
      return {
        ok: false,
        status: "غير متصل",
        message: "غير متصل",
        error: `المفاتيح المطلوبة غير مضافة: ${this.requiredEnvVars.join(", ")}`,
      };
    }
    if (!existing.externalListingId) {
      return { ok: false, status: "error", message: "لا يوجد listing_id على Etsy" };
    }
    const { shopId } = this.getCreds();
    const resp = await this.fetchImpl(
      `${this.baseUrl}/shops/${encodeURIComponent(shopId)}/listings/${encodeURIComponent(existing.externalListingId)}`,
      {
        method: "PATCH",
        headers: this.headers(),
        body: JSON.stringify({ state: "inactive" }),
      }
    );
    if (!resp.ok) {
      const txt = await resp.text().catch(() => "");
      return { ok: false, status: "error", message: "فشل إلغاء نشر Etsy", error: `${resp.status}: ${txt.slice(0, 180)}` };
    }
    return {
      ok: true,
      status: "unpublished",
      externalListingId: existing.externalListingId,
      message: "تم إلغاء نشر المنتج على Etsy.",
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
        error: `المفاتيح المطلوبة غير مضافة: ${this.requiredEnvVars.join(", ")}`,
      };
    }
    const { shopId } = this.getCreds();
    const resp = await this.fetchImpl(
      `${this.baseUrl}/shops/${encodeURIComponent(shopId)}/receipts?was_paid=true&limit=100`,
      { method: "GET", headers: this.headers() }
    );
    if (!resp.ok) {
      const txt = await resp.text().catch(() => "");
      return {
        ok: false,
        salesCount: 0,
        salesGrossMinor: 0,
        currency: "USD",
        message: "فشل مزامنة مبيعات Etsy",
        error: `${resp.status}: ${txt.slice(0, 180)}`,
      };
    }
    const data = (await resp.json()) as {
      count?: number;
      results?: Array<{ grandtotal?: { amount?: number; divisor?: number } }>;
    };
    const results = data.results || [];
    const gross = results.reduce((sum, r) => {
      const amt = Number(r.grandtotal?.amount || 0);
      const div = Number(r.grandtotal?.divisor || 100);
      return sum + (div === 100 ? amt : Math.round((amt / div) * 100));
    }, 0);
    return {
      ok: true,
      salesCount: data.count ?? results.length,
      salesGrossMinor: gross,
      currency: "USD",
      message: "تمت مزامنة مبيعات Etsy الحقيقية.",
    };
  }
}
