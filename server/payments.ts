import crypto from "node:crypto";
import type { Edition, Order } from "../src/shared/types.ts";
import { createSignedDownloadToken } from "./artifacts.ts";

export interface CardCheckoutInput {
  orderCode: string;
  editionSlug: string;
  title: string;
  amountMinor: number;
  currency: "EGP" | "USD";
  customerName: string;
  customerEmail?: string;
  customerPhone?: string;
  returnUrl: string;
}

export interface CardCheckoutResult {
  provider: "paymob" | "stripe";
  redirectUrl: string;
  providerRef: string;
}

export interface CardWebhookVerification {
  ok: boolean;
  orderCode?: string;
  paid?: boolean;
  amountMinor?: number;
  currency?: string;
  providerRef?: string;
  reason?: string;
}

export interface CardPaymentAdapter {
  providerName: "none" | "paymob" | "stripe";
  isConfigured(): boolean;
  createCheckout(input: CardCheckoutInput): Promise<CardCheckoutResult>;
  verifyWebhook(
    rawBody: string,
    headers: Record<string, string | string[] | undefined>,
    query?: Record<string, unknown>
  ): Promise<CardWebhookVerification>;
}

/**
 * Unconfigured card adapter — returns 501-ready error and NEVER simulates payment.
 */
class DisabledCardAdapter implements CardPaymentAdapter {
  readonly providerName = "none" as const;
  isConfigured(): boolean {
    return false;
  }
  async createCheckout(): Promise<CardCheckoutResult> {
    const err = new Error("Card payment provider is not configured on this server");
    (err as Error & { status?: number }).status = 501;
    throw err;
  }
  async verifyWebhook(): Promise<CardWebhookVerification> {
    return { ok: false, reason: "Card payment provider is not configured" };
  }
}

/**
 * Paymob HMAC-SHA512 field concatenation order per official Paymob docs:
 * https://docs.paymob.com/docs/hmac-calculation
 */
const PAYMOB_HMAC_FIELDS = [
  "amount_cents",
  "created_at",
  "currency",
  "error_occured",
  "has_parent_transaction",
  "id",
  "integration_id",
  "is_3d_secure",
  "is_auth",
  "is_capture",
  "is_refunded",
  "is_standalone_payment",
  "is_voided",
  "order.id",
  "owner",
  "pending",
  "source_data.pan",
  "source_data.sub_type",
  "source_data.type",
  "success",
] as const;

function readNested(obj: Record<string, unknown>, pathStr: string): string {
  const parts = pathStr.split(".");
  let cur: unknown = obj;
  for (const part of parts) {
    if (!cur || typeof cur !== "object") return "";
    cur = (cur as Record<string, unknown>)[part];
  }
  if (cur === undefined || cur === null) return "";
  return String(cur);
}

export function computePaymobHmac(
  transactionObj: Record<string, unknown>,
  secret: string
): string {
  const concatenated = PAYMOB_HMAC_FIELDS.map((field) =>
    readNested(transactionObj, field)
  ).join("");
  return crypto
    .createHmac("sha512", secret)
    .update(concatenated, "utf8")
    .digest("hex")
    .toLowerCase();
}

export class PaymobCardAdapter implements CardPaymentAdapter {
  readonly providerName = "paymob" as const;
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;

  constructor(opts?: { baseUrl?: string; fetchImpl?: typeof fetch }) {
    this.baseUrl = (opts?.baseUrl || process.env.PAYMOB_BASE_URL || "https://accept.paymob.com").replace(/\/+$/, "");
    this.fetchImpl = opts?.fetchImpl ?? fetch;
  }

  isConfigured(): boolean {
    return Boolean(
      (process.env.PAYMOB_API_KEY || "").trim() &&
        (process.env.PAYMOB_INTEGRATION_ID || "").trim() &&
        (process.env.PAYMOB_IFRAME_ID || "").trim() &&
        (process.env.PAYMOB_HMAC_SECRET || "").trim()
    );
  }

  async createCheckout(input: CardCheckoutInput): Promise<CardCheckoutResult> {
    if (!this.isConfigured()) {
      const err = new Error("Paymob credentials missing (PAYMOB_API_KEY, PAYMOB_INTEGRATION_ID, PAYMOB_IFRAME_ID, PAYMOB_HMAC_SECRET)");
      (err as Error & { status?: number }).status = 501;
      throw err;
    }

    const apiKey = (process.env.PAYMOB_API_KEY || "").trim();
    const integrationId = Number((process.env.PAYMOB_INTEGRATION_ID || "").trim());
    const iframeId = (process.env.PAYMOB_IFRAME_ID || "").trim();

    if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor <= 0) {
      const err = new Error("Invalid payment amount");
      (err as Error & { status?: number }).status = 400;
      throw err;
    }

    // Step 1: Authenticate
    const authRes = await this.fetchImpl(`${this.baseUrl}/api/auth/tokens`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ api_key: apiKey }),
    });
    if (!authRes.ok) {
      const err = new Error(`Paymob auth failed (${authRes.status})`);
      (err as Error & { status?: number }).status = 502;
      throw err;
    }
    const authJson = (await authRes.json()) as { token?: string };
    if (!authJson.token) {
      throw new Error("Paymob auth returned empty token");
    }

    // Step 2: Register Order
    const orderRes = await this.fetchImpl(`${this.baseUrl}/api/ecommerce/orders`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        auth_token: authJson.token,
        delivery_needed: "false",
        amount_cents: String(input.amountMinor),
        currency: input.currency,
        merchant_order_id: input.orderCode,
        items: [
          {
            name: input.title.slice(0, 50),
            amount_cents: String(input.amountMinor),
            description: input.editionSlug,
            quantity: "1",
          },
        ],
      }),
    });
    if (!orderRes.ok) {
      const err = new Error(`Paymob order creation failed (${orderRes.status})`);
      (err as Error & { status?: number }).status = 502;
      throw err;
    }
    const orderJson = (await orderRes.json()) as { id?: number | string };
    if (!orderJson.id) {
      throw new Error("Paymob order creation returned empty id");
    }

    // Step 3: Payment Key
    const nameParts = (input.customerName || "MIDAD Buyer").trim().split(/\s+/);
    const firstName = nameParts[0] || "MIDAD";
    const lastName = nameParts.slice(1).join(" ") || "Buyer";
    const keyRes = await this.fetchImpl(`${this.baseUrl}/api/acceptance/payment_keys`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        auth_token: authJson.token,
        amount_cents: String(input.amountMinor),
        expiration: 3600,
        order_id: orderJson.id,
        currency: input.currency,
        integration_id: integrationId,
        lock_order_when_paid: true,
        billing_data: {
          first_name: firstName,
          last_name: lastName,
          email: input.customerEmail || "no-email@midad.invalid",
          phone_number: input.customerPhone || "+201000000000",
          apartment: "NA",
          floor: "NA",
          street: "NA",
          building: "NA",
          shipping_method: "PKG",
          postal_code: "NA",
          city: "Cairo",
          country: "EG",
          state: "Cairo",
        },
      }),
    });
    if (!keyRes.ok) {
      const err = new Error(`Paymob payment key request failed (${keyRes.status})`);
      (err as Error & { status?: number }).status = 502;
      throw err;
    }
    const keyJson = (await keyRes.json()) as { token?: string };
    if (!keyJson.token) {
      throw new Error("Paymob payment key returned empty token");
    }

    return {
      provider: "paymob",
      providerRef: String(orderJson.id),
      redirectUrl: `${this.baseUrl}/api/acceptance/iframes/${encodeURIComponent(iframeId)}?payment_token=${encodeURIComponent(keyJson.token)}`,
    };
  }

  async verifyWebhook(
    rawBody: string,
    headers: Record<string, string | string[] | undefined>,
    query?: Record<string, unknown>
  ): Promise<CardWebhookVerification> {
    const secret = (process.env.PAYMOB_HMAC_SECRET || "").trim();
    if (!secret) {
      return { ok: false, reason: "PAYMOB_HMAC_SECRET not configured" };
    }

    const headerHmacRaw = headers["x-paymob-hmac"] || headers["hmac"];
    const headerHmac = Array.isArray(headerHmacRaw) ? headerHmacRaw[0] : headerHmacRaw;
    const queryHmac = typeof query?.hmac === "string" ? query.hmac : "";
    const providedHmac = String(queryHmac || headerHmac || "").trim().toLowerCase();

    if (!providedHmac || !/^[a-f0-9]{128}$/.test(providedHmac)) {
      return { ok: false, reason: "Missing or malformed Paymob HMAC signature" };
    }

    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(rawBody) as Record<string, unknown>;
    } catch {
      return { ok: false, reason: "Invalid JSON payload" };
    }

    const obj = (parsed.obj && typeof parsed.obj === "object"
      ? parsed.obj
      : parsed) as Record<string, unknown>;

    const expectedHmac = computePaymobHmac(obj, secret);
    const a = Buffer.from(providedHmac, "hex");
    const b = Buffer.from(expectedHmac, "hex");
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return { ok: false, reason: "HMAC signature verification failed" };
    }

    const orderObj = (obj.order && typeof obj.order === "object"
      ? obj.order
      : {}) as Record<string, unknown>;
    const orderCode = String(orderObj.merchant_order_id || obj.merchant_order_id || "").trim().toUpperCase();
    const amountMinor = Number(obj.amount_cents);
    const currency = String(obj.currency || "").toUpperCase();
    const paid =
      obj.success === true &&
      obj.pending !== true &&
      obj.is_voided !== true &&
      obj.is_refunded !== true &&
      obj.error_occured !== true;
    const providerRef = String(obj.id || orderObj.id || "");

    if (!orderCode) {
      return { ok: false, reason: "Missing merchant_order_id in webhook payload" };
    }
    if (!Number.isSafeInteger(amountMinor) || amountMinor < 0) {
      return { ok: false, reason: "Invalid amount_cents in webhook payload" };
    }

    return {
      ok: true,
      orderCode,
      paid,
      amountMinor,
      currency,
      providerRef,
    };
  }
}

class StripeCardAdapter implements CardPaymentAdapter {
  readonly providerName = "stripe" as const;
  isConfigured(): boolean {
    return Boolean(process.env.STRIPE_SECRET_KEY && process.env.STRIPE_WEBHOOK_SECRET);
  }
  async createCheckout(): Promise<CardCheckoutResult> {
    if (!this.isConfigured()) {
      const err = new Error("Stripe credentials missing");
      (err as Error & { status?: number }).status = 501;
      throw err;
    }
    const err = new Error("Stripe live checkout test has not been verified yet");
    (err as Error & { status?: number }).status = 501;
    throw err;
  }
  async verifyWebhook(): Promise<CardWebhookVerification> {
    return { ok: false, reason: "Stripe live test pending" };
  }
}

export function getCardPaymentAdapter(): CardPaymentAdapter {
  if (process.env.PAYMOB_API_KEY || process.env.PAYMOB_HMAC_SECRET) {
    return new PaymobCardAdapter();
  }
  if (process.env.STRIPE_SECRET_KEY) {
    return new StripeCardAdapter();
  }
  return new DisabledCardAdapter();
}

export interface ProcessWebhookResult {
  ok: boolean;
  status: number;
  idempotent?: boolean;
  reason?: string;
  orderCode?: string;
  downloadUrl?: string;
  firstPaid?: boolean;
}

/**
 * Verifies webhook match against persisted order and marks paid EXACTLY ONCE.
 * Manual payment methods (instapay, wallet, bank) are NEVER auto-paid by webhook.
 */
export async function processVerifiedPaymentWebhook(
  verify: CardWebhookVerification,
  deps: {
    getOrder: (code: string) => Promise<Order | null>;
    getEdition: (slug: string) => Promise<Edition | null>;
    patchOrder: (code: string, patch: Record<string, unknown>) => Promise<void>;
    onFirstPaid?: (order: Order, providerRef: string) => Promise<void>;
    isKilled?: () => Promise<boolean>;
  }
): Promise<ProcessWebhookResult> {
  if (!verify.ok || !verify.orderCode) {
    return { ok: false, status: 400, reason: verify.reason || "Invalid webhook" };
  }
  if (deps.isKilled && (await deps.isKilled())) {
    return { ok: false, status: 503, reason: "Kill switch active — auto-delivery paused" };
  }

  const order = await deps.getOrder(verify.orderCode);
  if (!order) {
    return { ok: false, status: 404, reason: "Order not found" };
  }

  // Enforce strict rule: InstaPay, Vodafone Cash/wallet, and bank ALWAYS require owner manual confirmation.
  if (order.paymentMethod !== "card") {
    return {
      ok: false,
      status: 400,
      reason: "Manual payment orders require owner confirmation and cannot be marked paid by webhook",
    };
  }

  if (verify.amountMinor !== order.totalEGPMinor) {
    return {
      ok: false,
      status: 400,
      reason: `Amount mismatch: expected ${order.totalEGPMinor}, got ${verify.amountMinor}`,
    };
  }

  if (verify.currency && verify.currency !== (order.currency || "EGP")) {
    return {
      ok: false,
      status: 400,
      reason: `Currency mismatch: expected ${order.currency || "EGP"}, got ${verify.currency}`,
    };
  }

  if (!verify.paid) {
    return { ok: true, status: 200, orderCode: order.code, reason: "Transaction not paid" };
  }

  // Idempotent guard: already paid or delivered => DO NOT overwrite paidAt, DO NOT double-emit sale event
  if (order.status === "paid" || order.status === "delivered") {
    return {
      ok: true,
      status: 200,
      idempotent: true,
      firstPaid: false,
      orderCode: order.code,
      downloadUrl: order.downloadUrl,
    };
  }

  if (order.status === "refunded") {
    return { ok: false, status: 409, reason: "Refunded order cannot be marked paid again" };
  }

  const now = new Date().toISOString();
  const token = createSignedDownloadToken(order.editionSlug, order.code, 7 * 24 * 60 * 60);
  const downloadUrl = `/api/download/${token}`;
  const ed = await deps.getEdition(order.editionSlug);
  const timeline = [
    ...(order.timeline ?? []),
    {
      status: "paid" as const,
      at: now,
      by: "paymob-webhook",
      note: `تأكيد دفع تلقائي عبر Paymob (مرجع: ${verify.providerRef || "n/a"}) وإصدار رابط تحميل لمدة 7 أيام.`,
    },
  ];

  const patch: Record<string, unknown> = {
    status: "paid",
    paidAt: now,
    downloadUrl,
    timeline,
    updatedAt: now,
  };
  if (verify.providerRef) patch.paymentProviderRef = verify.providerRef;
  if (!order.artifactKey && ed?.downloadPath?.startsWith("artifacts/")) {
    patch.artifactKey = ed.downloadPath;
  }
  if (!order.artifactContentType && ed?.artifactContentType) {
    patch.artifactContentType = ed.artifactContentType;
  }
  if (!order.artifactFilename && ed?.artifactFilename) {
    patch.artifactFilename = ed.artifactFilename;
  }

  await deps.patchOrder(order.code, patch);
  const updatedOrder = { ...order, ...patch } as Order;
  if (deps.onFirstPaid) {
    await deps.onFirstPaid(updatedOrder, verify.providerRef || "");
  }

  return {
    ok: true,
    status: 200,
    idempotent: false,
    firstPaid: true,
    orderCode: order.code,
    downloadUrl,
  };
}
