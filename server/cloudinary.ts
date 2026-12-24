import crypto from "node:crypto";

// Cloudinary-hosted delivery for finished files (the designed PDFs), behind the order gate.
// Signing follows Cloudinary's documented token algorithm, verified against their own test
// vector: key 00112233ff99, exp=1717003600, acl=/my_cloud/image/authenticated/* ->
// hmac 85e38bc4db12cb83d6adf190d0c98dadc81ee36e5b47bf66d06e5463b47bd762

const ACL_ESCAPE = new Set('"#%&\'/:;<=>?@[\\]^`{|}~ '.split(""));

export function cloudinaryConfig(): { cloud: string; apiKey: string; secret: string } | null {
  const cloud = String(process.env.CLOUDINARY_CLOUD_NAME ?? "").trim();
  const apiKey = String(process.env.CLOUDINARY_API_KEY ?? "").trim();
  const secret = String(process.env.CLOUDINARY_API_SECRET ?? "").trim();
  if (!cloud || !apiKey || !secret) return null;
  return { cloud, apiKey, secret };
}

function escapeAcl(value: string): string {
  let out = "";
  for (const ch of value) {
    out += ACL_ESCAPE.has(ch) ? `%${ch.charCodeAt(0).toString(16).padStart(2, "0")}` : ch;
  }
  return out;
}

/** The `__cld_token__` value for one path, valid until expiresAtSec. */
export function cloudinaryAuthToken(acl: string, expiresAtSec: number, secret: string): string {
  const toSign = `exp=${expiresAtSec}~acl=${escapeAcl(acl)}`;
  const hmac = crypto
    .createHmac("sha256", Buffer.from(secret, "hex"))
    .update(toSign)
    .digest("hex");
  return `${toSign}~hmac=${hmac}`;
}

/**
 * A short-lived URL for one authenticated asset. Returns null when Cloudinary is not configured,
 * so callers can fall back to the on-disk artifact instead of failing.
 */
export function cloudinarySignedUrl(input: {
  publicId: string;
  resourceType?: "raw" | "image";
  ttlSeconds?: number;
}): string | null {
  const cfg = cloudinaryConfig();
  if (!cfg) return null;
  const resourceType = input.resourceType ?? "raw";
  const cleanId = input.publicId.replace(/^\/+/, "");
  const acl = `/${cfg.cloud}/${resourceType}/authenticated/${cleanId}`;
  const exp = Math.floor(Date.now() / 1000) + Math.max(60, input.ttlSeconds ?? 300);
  const token = cloudinaryAuthToken(acl, exp, cfg.secret);
  return `https://res.cloudinary.com/${cfg.cloud}/${resourceType}/authenticated/${cleanId}?__cld_token__=${token}`;
}
