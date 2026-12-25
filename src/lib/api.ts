import type { Edition, Product, PublicSettings } from "../shared/types";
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
  timeoutMs = 75_000
): Promise<Response> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    window.clearTimeout(timer);
  }
}

export async function pingHealth(timeoutMs = 75_000): Promise<HealthResponse> {
  const res = await fetchWithTimeout("/api/health", {}, timeoutMs);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as HealthResponse;
}

export async function fetchPublicConfig(): Promise<PublicConfigResponse> {
  const res = await fetchWithTimeout("/api/config/public", {}, 75_000);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as PublicConfigResponse;
}

export async function fetchPublicEditions(): Promise<{
  editions: Edition[];
  credentials: "service-account" | "missing";
}> {
  const res = await fetchWithTimeout("/api/editions", {}, 75_000);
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

export async function apiGenerateProduct(
  token: string,
  payload: {
    productId?: string;
    type: Product["type"];
    title: string;
    description: string;
    language: "ar" | "en";
    targetMarket: "EG" | "GULF" | "WORLD";
    itemCount: number;
  }
) {
  const res = await fetchWithTimeout(
    "/api/generate/product",
    {
      method: "POST",
      headers: await authHeaders(token),
      body: JSON.stringify(payload),
    },
    90_000
  );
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
// Prompt 2: Discounts, Orders, Assistant & Copilot
// ==================================================

export async function apiCreateOrder(input: {
  code: string;
  editionSlug: string;
  customerName: string;
  customerContact: string;
  customerEmail?: string;
  customerPhone?: string;
  governorate: string;
  paymentMethod: string;
  receiptUrl?: string | null;
  discountCode?: string;
}): Promise<{ ok: boolean; totalEGPMinor?: number; shippingEGPMinor?: number; reason?: string }> {
  const res = await fetchWithTimeout("/api/orders", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    return { ok: false, reason: String(data.reason || `تعذر إنشاء الطلب (${res.status}).`) };
  }
  return {
    ok: true,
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

export async function apiGetOrderStatus(code: string) {
  const res = await fetchWithTimeout(`/api/order-status/${encodeURIComponent(code)}`);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data as { code: string; status: string; statusLabelAr: string; editionTitle: string };
}

export interface CreateOrderResponse {
  ok: true;
  code: string;
  editionSlug: string;
  status: string;
  subtotalEGPMinor: number;
  discountCode?: string;
  discountAmountEGPMinor: number;
  totalEGPMinor: number;
  currency: "EGP";
  createdAt: string;
}

export async function apiCreateOrder(payload: {
  editionSlug: string;
  customerName: string;
  customerContact: string;
  customerEmail?: string;
  customerPhone?: string;
  paymentMethod: "instapay" | "wallet" | "card" | "bank";
  discountCode?: string;
  receiptUrl?: string | null;
}): Promise<CreateOrderResponse> {
  const res = await fetchWithTimeout("/api/orders", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(
      data.error || "لم نتمكن من إتمام الطلب: بيانات الطلب غير متطابقة. أعد المحاولة أو راسلنا."
    );
  }
  return data as CreateOrderResponse;
}

export interface OrderDoneSummary {
  code: string;
  editionSlug: string;
  editionTitle: string;
  status: import("../shared/types").OrderStatus;
  statusLabelAr: string;
  subtotalEGPMinor: number;
  discountCode?: string;
  discountAmountEGPMinor: number;
  totalEGPMinor: number;
  currency: "EGP" | "USD";
  paymentMethod?: string;
  createdAt: string;
}

export async function apiGetOrderDone(code: string): Promise<OrderDoneSummary | null> {
  const res = await fetchWithTimeout(`/api/order-done/${encodeURIComponent(code)}`);
  if (res.status === 404) return null;
  const data = await res.json();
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
    75_000
  );
  const data = await res.json();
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
    orders: import("../shared/types").Order[];
    counts: Record<string, number>;
    nextCursor: string | null;
  };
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
    order?: import("../shared/types").Order;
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
    75_000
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
