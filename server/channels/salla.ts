import type { Product } from "../../src/shared/types.ts";
import type {
  ChannelActionResult,
  ChannelAdapter,
  ChannelListingRecord,
  ChannelSalesSyncResult,
  ChannelValidationResult,
} from "./types.ts";

const SALLA_API_BASE = "https://api.salla.dev/admin/v2";

export class SallaChannelAdapter implements ChannelAdapter {
  readonly id = "salla" as const;
  readonly labelAr = "سلة (Salla)";
  readonly labelEn = "Salla";
  readonly mode = "api" as const;
  readonly requiredEnvVars = ["SALLA_ACCESS_TOKEN"];
  private readonly fetchImpl: typeof fetch;
  private readonly baseUrl: string;

  constructor(opts?: { fetchImpl?: typeof fetch; baseUrl?: string }) {
    this.fetchImpl = opts?.fetchImpl ?? fetch;
    this.baseUrl = (opts?.baseUrl || SALLA_API_BASE).replace(/\/+$/, "");
  }

  private getToken(): string {
    return (process.env.SALLA_ACCESS_TOKEN || "").trim();
  }

  isConfigured(): boolean {
    return Boolean(this.getToken());
  }

  getConnectionState() {
    return this.isConfigured() ? ("connected" as const) : ("disconnected" as const);
  }

  validate(product: Product): ChannelValidationResult {
    const issues: string[] = [];
    if (!product.title.trim()) issues.push("العنوان العربي مطلوب.");
    if (product.priceEGPMinor <= 0 && product.priceUSDMinor <= 0) issues.push("السعر مطلوب.");
    if (!product.description.trim()) issues.push("الوصف مطلوب.");
    return { ok: issues.length === 0, issues };
  }

  private headers() {
    return {
      Authorization: `Bearer ${this.getToken()}`,
      "Content-Type": "application/json",
    };
  }

  private sarPrice(product: Product): number {
    // Convert USD minor to SAR (pegged 3.75 SAR/USD) or fallback to EGP/13.
    if (product.priceUSDMinor > 0) {
      return Number(((product.priceUSDMinor * 3.75) / 100).toFixed(2));
    }
    return Number((product.priceEGPMinor / 1300).toFixed(2));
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
    const resp = await this.fetchImpl(`${this.baseUrl}/products`, {
      method: "POST",
      headers: this.headers(),
      body: JSON.stringify({
        name: product.title.slice(0, 120),
        price: this.sarPrice(product),
        status: "hidden",
        product_type: "digital",
        description: product.description.slice(0, 4000),
      }),
    });
    if (!resp.ok) {
      const txt = await resp.text().catch(() => "");
      return { ok: false, status: "error", message: "فشل إنشاء مسودة سلة", error: `${resp.status}: ${txt.slice(0, 180)}` };
    }
    const data = (await resp.json()) as { data?: { id?: number | string; urls?: { customer?: string } } };
    return {
      ok: true,
      status: "draft",
      externalListingId: data.data?.id ? String(data.data.id) : undefined,
      externalUrl: data.data?.urls?.customer,
      message: "تم إنشاء مسودة على سلة.",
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
    if (!existing?.externalListingId) {
      return this.createDraft(product);
    }
    const resp = await this.fetchImpl(
      `${this.baseUrl}/products/${encodeURIComponent(existing.externalListingId)}`,
      {
        method: "PUT",
        headers: this.headers(),
        body: JSON.stringify({ status: "sale" }),
      }
    );
    if (!resp.ok) {
      const txt = await resp.text().catch(() => "");
      return { ok: false, status: "error", message: "فشل نشر سلة", error: `${resp.status}: ${txt.slice(0, 180)}` };
    }
    return {
      ok: true,
      status: "published",
      externalListingId: existing.externalListingId,
      externalUrl: existing.externalUrl,
      message: "تم نشر المنتج على سلة.",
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
      return { ok: false, status: "error", message: "لا يوجد معرف منتج على سلة" };
    }
    const resp = await this.fetchImpl(
      `${this.baseUrl}/products/${encodeURIComponent(existing.externalListingId)}`,
      {
        method: "PUT",
        headers: this.headers(),
        body: JSON.stringify({
          name: product.title.slice(0, 120),
          price: this.sarPrice(product),
          description: product.description.slice(0, 4000),
        }),
      }
    );
    if (!resp.ok) {
      const txt = await resp.text().catch(() => "");
      return { ok: false, status: "error", message: "فشل تحديث سلة", error: `${resp.status}: ${txt.slice(0, 180)}` };
    }
    return {
      ok: true,
      status: existing.status,
      externalListingId: existing.externalListingId,
      externalUrl: existing.externalUrl,
      message: "تم تحديث المنتج على سلة.",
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
      return { ok: false, status: "error", message: "لا يوجد معرف منتج على سلة" };
    }
    const resp = await this.fetchImpl(
      `${this.baseUrl}/products/${encodeURIComponent(existing.externalListingId)}`,
      {
        method: "PUT",
        headers: this.headers(),
        body: JSON.stringify({ status: "hidden" }),
      }
    );
    if (!resp.ok) {
      const txt = await resp.text().catch(() => "");
      return { ok: false, status: "error", message: "فشل إخفاء المنتج من سلة", error: `${resp.status}: ${txt.slice(0, 180)}` };
    }
    return {
      ok: true,
      status: "unpublished",
      externalListingId: existing.externalListingId,
      message: "تم إلغاء نشر المنتج على سلة.",
    };
  }

  async syncSales(): Promise<ChannelSalesSyncResult> {
    if (!this.isConfigured()) {
      return {
        ok: false,
        salesCount: 0,
        salesGrossMinor: 0,
        currency: "SAR",
        message: "غير متصل",
        error: `المفتاح المطلوب غير مضاف: ${this.requiredEnvVars.join(", ")}`,
      };
    }
    const resp = await this.fetchImpl(`${this.baseUrl}/orders?per_page=50`, {
      method: "GET",
      headers: this.headers(),
    });
    if (!resp.ok) {
      const txt = await resp.text().catch(() => "");
      return {
        ok: false,
        salesCount: 0,
        salesGrossMinor: 0,
        currency: "SAR",
        message: "فشل مزامنة مبيعات سلة",
        error: `${resp.status}: ${txt.slice(0, 180)}`,
      };
    }
    const data = (await resp.json()) as {
      data?: Array<{ amounts?: { total?: { amount?: number } } }>;
    };
    const rows = data.data || [];
    const grossMinor = rows.reduce((sum, r) => sum + Math.round(Number(r.amounts?.total?.amount || 0) * 100), 0);
    return {
      ok: true,
      salesCount: rows.length,
      salesGrossMinor: grossMinor,
      currency: "SAR",
      message: "تمت مزامنة مبيعات سلة الحقيقية.",
    };
  }
}
