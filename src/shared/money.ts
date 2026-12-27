export type CurrencyCode = "EGP" | "USD";

/**
 * Throws unless v is a safe non-negative integer representing minor currency units
 * (piastres for EGP, cents for USD). No floats are ever accepted.
 */
export function assertMoney(v: unknown, label = "amount"): asserts v is number {
  if (typeof v !== "number" || !Number.isSafeInteger(v) || v < 0) {
    throw new Error(
      `Invalid money value for ${label}: expected non-negative safe integer, got ${String(v)}`
    );
  }
}

function normalizeDigits(raw: string): string {
  // Convert Arabic-Indic digits (٠-٩) and Persian digits (۰-۹) to ASCII 0-9
  return raw
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/\u066B/g, ".") // Arabic decimal separator
    .replace(/[\u066C,_\s]/g, ""); // thousands separators & whitespace
}

/**
 * Strictly parses a decimal price string into integer minor units using string splitting.
 * Never uses parseFloat, Number rounding, or Math.round.
 * Example: parsePriceToMinor("959.50") === 95950
 */
export function parsePriceToMinor(input: string): number {
  if (typeof input !== "string") {
    throw new Error("Price must be a decimal string");
  }
  const cleaned = normalizeDigits(input.trim());
  if (!cleaned) {
    throw new Error("Price string is empty");
  }
  if (cleaned.startsWith("-")) {
    throw new Error("Price cannot be negative");
  }
  if (!/^\d+(\.\d+)?$/.test(cleaned)) {
    throw new Error(`Invalid price format: "${input}"`);
  }

  const parts = cleaned.split(".");
  if (parts.length > 2) {
    throw new Error(`Invalid decimal price format: "${input}"`);
  }

  const wholePart = parts[0];
  const fracRaw = parts[1] ?? "";
  if (fracRaw.length > 2) {
    throw new Error(
      `Price "${input}" has more than 2 decimal places; minor units allow at most 2`
    );
  }

  const fracPadded = fracRaw.padEnd(2, "0");
  const combined = wholePart + fracPadded;
  // Parse pure integer digits directly using BigInt to avoid any float precision drift
  const big = BigInt(combined);
  const maxSafe = BigInt(Number.MAX_SAFE_INTEGER);
  if (big < 0n || big > maxSafe) {
    throw new Error(`Price out of safe integer range: "${input}"`);
  }

  const minor = Number(big);
  assertMoney(minor, "parsePriceToMinor");
  return minor;
}

/**
 * Formats integer minor units as a plain decimal string without using toFixed.
 * Example: formatMinor(95950, "EGP") === "959.50"
 */
export function formatMinor(minor: number, _currency: CurrencyCode = "EGP"): string {
  assertMoney(minor, "formatMinor");
  const whole = Math.floor(minor / 100);
  const frac = minor % 100;
  return `${whole}.${String(frac).padStart(2, "0")}`;
}

export function formatDisplayPrice(
  minor: number,
  currency: CurrencyCode = "EGP",
  lang: "ar" | "en" = "ar"
): string {
  const num = formatMinor(minor, currency);
  if (currency === "USD") {
    return lang === "ar" ? `$${num}` : `$${num} USD`;
  }
  return lang === "ar" ? `${num} ج.م` : `${num} EGP`;
}

// A product subtitle sometimes carries the price as a tail ("… · 850.00 EGP"). The page already
// prints the price once, in its own line, so the tail is removed instead of shown twice.
export function stripPriceTail(text: string): string {
  if (!text) return "";
  const cleaned = text
    .replace(/\s*[·•]\s*[\d٠-٩][\d٠-٩.,]*\s*(?:EGP|ج\.م|جنيه)\s*$/i, "")
    .replace(/\s*[-–—]\s*[\d٠-٩][\d٠-٩.,]*\s*(?:EGP|ج\.م|جنيه)\s*$/i, "")
    .replace(/\s*[·•]\s*[\d٠-٩][\d٠-٩.,]*\s*$/i, "")
    .trim();
  return cleaned || text.trim();
}
