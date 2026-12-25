import crypto from "node:crypto";

export interface TootEditionEvent {
  eventId?: string;
  event: "published" | "updated" | "unpublished";
  externalId: string;
  title: string;
  description: string;
  coverUrl: string;
  productUrl: string;
  priceEGPMinor: number;
  priceUSDMinor: number;
  keywords: string[];
}

export interface TootSaleEvent {
  eventId?: string;
  externalId: string;
  channel: string;
  qty: number;
  grossMinor: number;
  currency: "EGP" | "USD" | "SAR";
  at: string;
}

export interface TootEmitResult {
  ok: boolean;
  status: "sent" | "غير متصل" | "failed";
  eventId: string;
  attempts: number;
  error?: string;
}

export function getTootConfig(): { url: string; key: string } | null {
  const url = (process.env.TOOT_URL || "").trim().replace(/\/+$/, "");
  const key = (process.env.TOOT_INGEST_KEY || "").trim();
  if (!url || !key) return null;
  return { url, key };
}

export function isTootConfigured(): boolean {
  return getTootConfig() !== null;
}

export function buildDeterministicEventId(prefix: string, parts: Array<string | number>): string {
  const digest = crypto
    .createHash("sha256")
    .update(`${prefix}:${parts.join("|")}`)
    .digest("hex")
    .slice(0, 24);
  return `${prefix}_${digest}`;
}

async function postWithBackoff(
  endpoint: string,
  key: string,
  payload: Record<string, unknown>,
  opts?: { fetchImpl?: typeof fetch; maxAttempts?: number; baseDelayMs?: number }
): Promise<{ ok: boolean; attempts: number; error?: string }> {
  const fetchFn = opts?.fetchImpl ?? fetch;
  const maxAttempts = opts?.maxAttempts ?? 3;
  const baseDelayMs = opts?.baseDelayMs ?? 150;
  let lastError = "";

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const resp = await fetchFn(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-midad-key": key,
        },
        body: JSON.stringify(payload),
      });
      if (resp.ok) {
        return { ok: true, attempts: attempt };
      }
      lastError = `HTTP ${resp.status}`;
      if (resp.status >= 400 && resp.status < 500 && resp.status !== 429) {
        return { ok: false, attempts: attempt, error: lastError };
      }
    } catch (err) {
      lastError = err instanceof Error ? err.message : "network_error";
    }
    if (attempt < maxAttempts) {
      await new Promise((r) => setTimeout(r, baseDelayMs * Math.pow(2, attempt - 1)));
    }
  }
  return { ok: false, attempts: maxAttempts, error: lastError || "failed" };
}

/**
 * Sends a strictly allowlisted edition event to TOOT (zero customer data).
 */
export async function emitTootEdition(
  input: TootEditionEvent,
  opts?: { fetchImpl?: typeof fetch; maxAttempts?: number; baseDelayMs?: number; overrideConfig?: { url: string; key: string } | null }
): Promise<TootEmitResult> {
  const eventId =
    input.eventId ||
    buildDeterministicEventId("toot_ed", [input.event, input.externalId, input.priceEGPMinor, input.priceUSDMinor]);
  const cfg = opts?.overrideConfig !== undefined ? opts.overrideConfig : getTootConfig();
  if (!cfg) {
    return {
      ok: false,
      status: "غير متصل",
      eventId,
      attempts: 0,
      error: "TOOT_URL أو TOOT_INGEST_KEY غير مضاف.",
    };
  }

  // Strict allowlist — NO customer PII ever leaves MIDAD to TOOT.
  const body = {
    eventId,
    event: input.event,
    externalId: String(input.externalId),
    title: String(input.title || "").slice(0, 180),
    description: String(input.description || "").slice(0, 2000),
    coverUrl: String(input.coverUrl || ""),
    productUrl: String(input.productUrl || ""),
    priceEGPMinor: Math.floor(Number(input.priceEGPMinor) || 0),
    priceUSDMinor: Math.floor(Number(input.priceUSDMinor) || 0),
    keywords: Array.isArray(input.keywords) ? input.keywords.map(String).slice(0, 20) : [],
  };

  const res = await postWithBackoff(`${cfg.url}/api/ingest/edition`, cfg.key, body, opts);
  return {
    ok: res.ok,
    status: res.ok ? "sent" : "failed",
    eventId,
    attempts: res.attempts,
    error: res.error,
  };
}

/**
 * Sends a strictly allowlisted aggregate sale event to TOOT (ZERO customer PII).
 */
export async function emitTootSale(
  input: TootSaleEvent,
  opts?: { fetchImpl?: typeof fetch; maxAttempts?: number; baseDelayMs?: number; overrideConfig?: { url: string; key: string } | null }
): Promise<TootEmitResult> {
  const eventId =
    input.eventId ||
    buildDeterministicEventId("toot_sale", [input.externalId, input.channel, input.grossMinor, input.currency, input.at]);
  const cfg = opts?.overrideConfig !== undefined ? opts.overrideConfig : getTootConfig();
  if (!cfg) {
    return {
      ok: false,
      status: "غير متصل",
      eventId,
      attempts: 0,
      error: "TOOT_URL أو TOOT_INGEST_KEY غير مضاف.",
    };
  }

  // Strict allowlist — NO customerName, customerEmail, customerPhone, receiptUrl, etc.
  const body = {
    eventId,
    externalId: String(input.externalId),
    channel: String(input.channel),
    qty: Math.max(1, Math.floor(Number(input.qty) || 1)),
    grossMinor: Math.max(0, Math.floor(Number(input.grossMinor) || 0)),
    currency: input.currency,
    at: String(input.at),
  };

  const res = await postWithBackoff(`${cfg.url}/api/ingest/sales`, cfg.key, body, opts);
  return {
    ok: res.ok,
    status: res.ok ? "sent" : "failed",
    eventId,
    attempts: res.attempts,
    error: res.error,
  };
}
