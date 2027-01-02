import type { Edition, Order, OrderStatus, OrderTimelineEntry, Product, ProductStatus, PublicSettings, SizeChartRow } from "../shared/types";
import type { PublicFirebaseConfig } from "./firebase";

export interface HealthResponse {
  ok: boolean;
  buildId: string;
  projectId: string;
  firestoreDatabaseId: string;
  credentials: "service-account" | "missing";
  generatorEnabled?: boolean;
}

export interface PublicConfigResponse {
  firebase: PublicFirebaseConfig;
  ownerEmails: string[];
  credentials: "service-account" | "missing";
  settings: PublicSettings;
  siteUrl: string;
  generatorEnabled?: boolean;
}

export async function fetchWithTimeout(
  url: string,
  options: RequestInit = {},
  timeoutMs = 25_000
): Promise<Response> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    window.clearTimeout(timer);
  }
}

export async function pingHealth(timeoutMs = 25_000): Promise<HealthResponse> {
  const res = await fetchWithTimeout("/api/health", {}, timeoutMs);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as HealthResponse;
}

export async function fetchPublicConfig(timeoutMs = 25_000): Promise<PublicConfigResponse> {
  const res = await fetchWithTimeout("/api/config/public", {}, timeoutMs);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as PublicConfigResponse;
}

export async function fetchPublicEditions(timeoutMs = 25_000): Promise<{
  editions: Edition[];
  credentials: "service-account" | "missing";
}> {
  const res = await fetchWithTimeout("/api/editions", {}, timeoutMs);
  if (!res.ok) {
    const err = new Error(`HTTP ${res.status}`) as Error & { status: number };
    err.status = res.status;
    throw err;
  }
  return (await res.json()) as {
    editions: Edition[];
    credentials: "service-account" | "missing";
  };
}

async function authHeaders(token: string | null): Promise<Record<string, string>> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

export async function apiGetStudioSummary(token: string) {
  const res = await fetchWithTimeout("/api/studio/summary", {
    headers: await authHeaders(token),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data as {
    counts: {
      productsTotal: number;
      drafts: number;
      ready: number;
      published: number;
      waitingOrders: number;
    };
    dailyDecision: string;
    dailyActionHref: string;
    recentProducts: Product[];
  };
}

export async function apiListProducts(token: string): Promise<Product[]> {
  const res = await fetchWithTimeout("/api/studio/products", {
    headers: await authHeaders(token),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data.products as Product[];
}

export async function apiGetProduct(token: string, id: string): Promise<Product> {
  const res = await fetchWithTimeout(`/api/studio/products/${encodeURIComponent(id)}`, {
    headers: await authHeaders(token),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data.product as Product;
}

export async function apiPatchProduct(
  token: string,
  id: string,
  payload: Record<string, unknown>
): Promise<Product> {
  const res = await fetchWithTimeout(`/api/studio/products/${encodeURIComponent(id)}`, {
    method: "PATCH",
    headers: await authHeaders(token),
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data.product as Product;
}

export async function apiCreateProduct(
  token: string,
  payload: Record<string, unknown>
): Promise<Product> {
  const res = await fetchWithTimeout("/api/studio/products", {
    method: "POST",
    headers: await authHeaders(token),
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data.product as Product;
}

export async function apiGenerateProduct(
  token: string,
  payload: Record<string, unknown>
) {
  const res = await fetchWithTimeout(
    "/api/studio/generate",
    {
      method: "POST",
      headers: await authHeaders(token),
      body: JSON.stringify(payload),
    },
    90_000
  );
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data as {
    ok: true;
    product?: Product;
    progress?: string;
    generated: {
      title: string;
      titleEn: string;
      subtitle: string;
      description: string;
      features: string[];
      items: Product["items"];
    };
  };
}

export async function apiBulkUpdateProductStatus(
  token: string,
  ids: string[],
  status: ProductStatus
): Promise<{ ok: boolean; updated: number; skipped: Array<{ id: string; reason: string }> }> {
  const res = await fetchWithTimeout("/api/studio/products/bulk-status", {
    method: "POST",
    headers: await authHeaders(token),
    body: JSON.stringify({ ids, status }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

export async function apiPublishProduct(
  token: string,
  id: string,
  payload: {
    confirmed: boolean;
    priceEGPString: string;
    priceUSDString?: string;
    coverImageUrl: string;
    previewImages: string[];
  }
) {
  const res = await fetchWithTimeout(
    `/api/studio/products/${encodeURIComponent(id)}/publish`,
    {
      method: "POST",
      headers: await authHeaders(token),
      body: JSON.stringify(payload),
    },
    90_000
  );
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data as { ok: true; edition: Edition; artifact: Record<string, unknown> };
}

// ==================================================
// Discounts, Orders, Tracking, Assistant & Copilot
// ==================================================

export async function apiCreateOrder(input: {
  code: string;
  editionSlug: string;
  customerName: string;
  customerContact: string;
  customerEmail?: string;
  customerPhone?: string;
  governorate: string;
  size?: string;
  paymentMethod: string;
  receiptUrl?: string | null;
  discountCode?: string;
}): Promise<{ ok: boolean; code?: string; totalEGPMinor?: number; shippingEGPMinor?: number; reason?: string }> {
  const res = await fetchWithTimeout("/api/orders", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    return { ok: false, reason: String(data.reason || data.error || `تعذر إنشاء الطلب (${res.status}).`) };
  }
  return {
    ok: true,
    code: typeof data.code === "string" ? data.code : input.code,
    totalEGPMinor: typeof data.totalEGPMinor === "number" ? data.totalEGPMinor : undefined,
    shippingEGPMinor: typeof data.shippingEGPMinor === "number" ? data.shippingEGPMinor : undefined,
  };
}

export async function apiCheckDiscount(code: string, editionSlug: string) {
  const res = await fetchWithTimeout("/api/discount/check", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code, editionSlug }),
  });
  return (await res.json()) as {
    ok: boolean;
    code?: string;
    kind?: "fixed" | "percent";
    valueMinor?: number;
    discountAmountEGPMinor?: number;
    totalEGPMinor?: number;
    reason?: string;
  };
}

export async function apiGetPublicEdition(slug: string): Promise<Edition | null> {
  const res = await fetchWithTimeout(`/api/editions/${encodeURIComponent(slug)}`);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = (await res.json()) as { edition: Edition };
  return data.edition;
}

export interface EditionGalleryResponse {
  images: string[];
  sizeChart: SizeChartRow[];
  sizeNote: string;
}

/** Every real supplier photo for one product, plus the supplier's own sizing data. */
export async function apiGetEditionGallery(slug: string): Promise<EditionGalleryResponse> {
  const res = await fetchWithTimeout(`/api/editions/${encodeURIComponent(slug)}/gallery`, {}, 20_000);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = (await res.json()) as Partial<EditionGalleryResponse>;
  return {
    images: Array.isArray(data.images) ? data.images.filter((url) => typeof url === "string") : [],
    sizeChart: Array.isArray(data.sizeChart) ? data.sizeChart : [],
    sizeNote: typeof data.sizeNote === "string" ? data.sizeNote : "",
  };
}

export interface OrderStatusResponse {
  code: string;
  editionSlug: string;
  status: OrderStatus;
  statusLabelAr: string;
  editionTitle: string;
  totalEGPMinor?: number;
  shippingEGPMinor?: number;
  governorate?: string;
  size?: string;
  paymentMethod?: string;
  isPhysical?: boolean;
  downloadUrl: string | null;
  editCode: string | null;
  editProduct: string | null;
  createdAt?: string;
  timeline?: OrderTimelineEntry[];
}

export async function apiGetOrderStatus(code: string, phone?: string): Promise<OrderStatusResponse> {
  const qs = phone ? `?phone=${encodeURIComponent(phone.trim())}` : "";
  const res = await fetchWithTimeout(`/api/order-status/${encodeURIComponent(code.trim().toUpperCase())}${qs}`, {}, 25_000);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `HTTP ${res.status}`) as Error & { retry?: boolean };
    if (data.retry) err.retry = true;
    throw err;
  }
  return data as OrderStatusResponse;
}

export async function apiResendOrderDownloadLink(
  code: string,
  phone: string
): Promise<{ ok: boolean; downloadUrl?: string; message?: string }> {
  const res = await fetchWithTimeout(
    `/api/order-status/${encodeURIComponent(code.trim().toUpperCase())}/resend-link`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ phone: phone.trim() }),
    },
    25_000
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

export interface OrderDoneSummary {
  code: string;
  editionSlug: string;
  editionTitle: string;
  status: OrderStatus;
  statusLabelAr: string;
  subtotalEGPMinor: number;
  shippingEGPMinor: number;
  governorate?: string;
  size?: string;
  isPhysical?: boolean;
  discountCode?: string;
  discountAmountEGPMinor: number;
  totalEGPMinor: number;
  currency: "EGP" | "USD";
  paymentMethod?: string;
  downloadUrl?: string | null;
  editCode?: string | null;
  editProduct?: string | null;
  createdAt: string;
  timeline?: OrderTimelineEntry[];
}

export async function apiGetOrderDone(code: string): Promise<OrderDoneSummary | null> {
  const res = await fetchWithTimeout(`/api/order-done/${encodeURIComponent(code.trim().toUpperCase())}`, {}, 25_000);
  if (res.status === 404) return null;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data as OrderDoneSummary;
}

export interface AssistantReplyPayload {
  reply: string;
  recommended: Array<{
    slug: string;
    title: string;
    subtitle: string;
    priceEGPMinor: number;
    priceUSDMinor: number;
    coverImageUrl: string;
    type: Edition["type"];
  }>;
  fallback: boolean;
  whatsappNumber: string;
}

export async function apiSendAssistantMessage(
  messages: Array<{ role: "user" | "assistant"; text: string }>,
  page: string
): Promise<AssistantReplyPayload> {
  const res = await fetchWithTimeout(
    "/api/assistant",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages, page }),
    },
    25_000
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data as AssistantReplyPayload;
}

export async function apiListOrders(token: string, status = "all", cursor = "") {
  const qs = new URLSearchParams();
  if (status && status !== "all") qs.set("status", status);
  if (cursor) qs.set("cursor", cursor);
  const res = await fetchWithTimeout(`/api/orders?${qs.toString()}`, {
    headers: await authHeaders(token),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data as {
    orders: Order[];
    counts: Record<string, number>;
    nextCursor: string | null;
  };
}

export async function apiDeleteOrder(token: string, code: string): Promise<{ ok: true }> {
  const res = await fetchWithTimeout(`/api/orders/${encodeURIComponent(code)}`, {
    method: "DELETE",
    headers: await authHeaders(token),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data as { ok: true };
}

export async function apiOrderAction(
  token: string,
  code: string,
  action: "approve" | "request-proof" | "reject" | "deliver" | "refund" | "reissue-link",
  body: Record<string, unknown> = {}
) {
  const res = await fetchWithTimeout(
    `/api/orders/${encodeURIComponent(code)}/${action}`,
    {
      method: "POST",
      headers: await authHeaders(token),
      body: JSON.stringify(body),
    }
  );
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data as {
    ok: true;
    order?: Order;
    downloadUrl?: string;
    whatsappText?: string;
  };
}

export async function apiGetCopilotThreads(token: string) {
  const res = await fetchWithTimeout("/api/copilot/threads", {
    headers: await authHeaders(token),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data as {
    threads: import("../shared/types").ReplyThread[];
    usedToday: number;
    dailyLimit: number;
  };
}

export async function apiGenerateCopilotReplies(
  token: string,
  customerMessage: string,
  orderCode?: string
) {
  const res = await fetchWithTimeout(
    "/api/copilot",
    {
      method: "POST",
      headers: await authHeaders(token),
      body: JSON.stringify({ customerMessage, orderCode }),
    },
    35_000
  );
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data as {
    ok: true;
    short: string;
    warm: string;
    firm: string;
    factsUsed: string[];
    orderMatched: boolean;
    fallback: boolean;
    thread: import("../shared/types").ReplyThread;
  };
}

/**
 * One retry, on purpose: a free instance waking from sleep can drop the first request while it
 * boots. A shopper on 4G should not have to tap "retry" for that.
 */
export async function withRetry<T>(fn: () => Promise<T>, attempts = 2, delayMs = 1200): Promise<T> {
  let last: unknown;
  for (let i = 0; i < attempts; i += 1) {
    try {
      return await fn();
    } catch (err) {
      last = err;
      if (i < attempts - 1) await new Promise((r) => window.setTimeout(r, delayMs));
    }
  }
  throw last;
}
