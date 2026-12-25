import crypto from "node:crypto";

export const STORAGE_NOT_CONFIGURED_MESSAGE = "object storage not configured";

export class StorageNotConfiguredError extends Error {
  readonly status = 503;
  constructor() {
    super(STORAGE_NOT_CONFIGURED_MESSAGE);
    this.name = "StorageNotConfiguredError";
  }
}

export interface S3StorageConfig {
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  forcePathStyle: boolean;
}

export function getStorageConfig(): S3StorageConfig | null {
  const endpoint = (process.env.S3_ENDPOINT ?? "").trim().replace(/\/+$/, "");
  const bucket = (process.env.S3_BUCKET ?? "").trim();
  const accessKeyId = (process.env.S3_ACCESS_KEY_ID ?? "").trim();
  const secretAccessKey = (process.env.S3_SECRET_ACCESS_KEY ?? "").trim();
  const region = (process.env.S3_REGION ?? "auto").trim() || "auto";
  const forcePathStyle = (process.env.S3_FORCE_PATH_STYLE ?? "true").trim().toLowerCase() !== "false";

  if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) {
    return null;
  }
  return { endpoint, region, bucket, accessKeyId, secretAccessKey, forcePathStyle };
}

export function isStorageConfigured(): boolean {
  return getStorageConfig() !== null;
}

export function assertSafeObjectKey(key: string): string {
  const cleaned = String(key || "").trim();
  if (!cleaned || cleaned.startsWith("/") || cleaned.includes("\\") || cleaned.includes("..")) {
    throw new Error(`Invalid object storage key: ${cleaned}`);
  }
  if (!/^artifacts\/[a-z0-9][a-z0-9._/-]{1,180}$/i.test(cleaned)) {
    throw new Error(`Object key must stay under artifacts/: ${cleaned}`);
  }
  return cleaned;
}

function sha256Hex(data: Buffer | string): string {
  return crypto.createHash("sha256").update(data).digest("hex");
}

function hmac(key: Buffer | string, data: string): Buffer {
  return crypto.createHmac("sha256", key).update(data, "utf8").digest();
}

function encodeS3Path(p: string): string {
  return p
    .split("/")
    .map((seg) =>
      encodeURIComponent(seg).replace(/[!'()*]/g, (c) =>
        `%${c.charCodeAt(0).toString(16).toUpperCase()}`
      )
    )
    .join("/");
}

function formatAmzDate(date: Date): { amzDate: string; dateStamp: string } {
  const iso = date.toISOString().replace(/[:-]|\.\d{3}/g, "");
  return {
    amzDate: iso,
    dateStamp: iso.slice(0, 8),
  };
}

function buildObjectUrlAndPath(cfg: S3StorageConfig, key: string): {
  url: URL;
  canonicalUri: string;
} {
  const base = new URL(cfg.endpoint);
  if (base.protocol !== "https:" && base.protocol !== "http:") {
    throw new Error("S3_ENDPOINT must use http or https");
  }
  const encodedKey = encodeS3Path(key);
  const basePath = base.pathname.replace(/\/+$/, "");

  if (cfg.forcePathStyle) {
    const canonicalUri = `${basePath}/${encodeS3Path(cfg.bucket)}/${encodedKey}`;
    const url = new URL(`${base.origin}${canonicalUri}`);
    return { url, canonicalUri };
  }

  const host = `${cfg.bucket}.${base.host}`;
  const canonicalUri = `${basePath}/${encodedKey}`;
  const url = new URL(`${base.protocol}//${host}${canonicalUri}`);
  return { url, canonicalUri };
}

function signS3Request(opts: {
  cfg: S3StorageConfig;
  method: "PUT" | "GET" | "HEAD";
  key: string;
  body?: Buffer;
  contentType?: string;
  now?: Date;
}): { url: string; headers: Record<string, string> } {
  const { url, canonicalUri } = buildObjectUrlAndPath(opts.cfg, opts.key);
  const { amzDate, dateStamp } = formatAmzDate(opts.now ?? new Date());
  const payloadHash = sha256Hex(opts.body ?? Buffer.alloc(0));

  const headerMap: Record<string, string> = {
    host: url.host,
    "x-amz-content-sha256": payloadHash,
    "x-amz-date": amzDate,
  };
  if (opts.contentType) {
    headerMap["content-type"] = opts.contentType;
  }

  const sortedKeys = Object.keys(headerMap).sort();
  const canonicalHeaders = sortedKeys.map((k) => `${k}:${headerMap[k].trim()}\n`).join("");
  const signedHeaders = sortedKeys.join(";");

  const canonicalRequest = [
    opts.method,
    canonicalUri,
    "",
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join("\n");

  const credentialScope = `${dateStamp}/${opts.cfg.region}/s3/aws4_request`;
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join("\n");

  const kDate = hmac(`AWS4${opts.cfg.secretAccessKey}`, dateStamp);
  const kRegion = hmac(kDate, opts.cfg.region);
  const kService = hmac(kRegion, "s3");
  const kSigning = hmac(kService, "aws4_request");
  const signature = crypto
    .createHmac("sha256", kSigning)
    .update(stringToSign, "utf8")
    .digest("hex");

  const authorization =
    `AWS4-HMAC-SHA256 Credential=${opts.cfg.accessKeyId}/${credentialScope}, ` +
    `SignedHeaders=${signedHeaders}, Signature=${signature}`;

  const outHeaders: Record<string, string> = {
    "x-amz-content-sha256": payloadHash,
    "x-amz-date": amzDate,
    Authorization: authorization,
  };
  if (opts.contentType) {
    outHeaders["Content-Type"] = opts.contentType;
  }

  return { url: url.toString(), headers: outHeaders };
}

export async function putArtifactObject(
  key: string,
  body: Uint8Array | Buffer,
  contentType: string
): Promise<{ key: string; bytes: number; sha256: string }> {
  const cfg = getStorageConfig();
  if (!cfg) throw new StorageNotConfiguredError();

  const safeKey = assertSafeObjectKey(key);
  const buf = Buffer.isBuffer(body) ? body : Buffer.from(body);
  const sha256 = sha256Hex(buf);
  const signed = signS3Request({
    cfg,
    method: "PUT",
    key: safeKey,
    body: buf,
    contentType,
  });

  const res = await fetch(signed.url, {
    method: "PUT",
    headers: {
      ...signed.headers,
      "Content-Length": String(buf.byteLength),
    },
    body: new Uint8Array(buf),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    console.error(
      `[storage] PUT failed status=${res.status} key=${safeKey} detail=${errText.slice(0, 160)}`
    );
    throw new Error(`Object storage PUT failed (${res.status})`);
  }

  return { key: safeKey, bytes: buf.byteLength, sha256 };
}

export async function getArtifactObject(
  key: string
): Promise<{ body: Buffer; contentType: string } | null> {
  const cfg = getStorageConfig();
  if (!cfg) throw new StorageNotConfiguredError();

  const safeKey = assertSafeObjectKey(key);
  const signed = signS3Request({
    cfg,
    method: "GET",
    key: safeKey,
  });

  const res = await fetch(signed.url, {
    method: "GET",
    headers: signed.headers,
  });

  if (res.status === 404) return null;
  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    console.error(
      `[storage] GET failed status=${res.status} key=${safeKey} detail=${errText.slice(0, 160)}`
    );
    throw new Error(`Object storage GET failed (${res.status})`);
  }

  const arr = await res.arrayBuffer();
  return {
    body: Buffer.from(arr),
    contentType: res.headers.get("content-type") || "application/octet-stream",
  };
}

export async function headArtifactObject(
  key: string
): Promise<{ exists: boolean; bytes: number; contentType: string }> {
  const cfg = getStorageConfig();
  if (!cfg) throw new StorageNotConfiguredError();

  const safeKey = assertSafeObjectKey(key);
  const signed = signS3Request({
    cfg,
    method: "HEAD",
    key: safeKey,
  });

  const res = await fetch(signed.url, {
    method: "HEAD",
    headers: signed.headers,
  });

  if (res.status === 404) {
    return { exists: false, bytes: 0, contentType: "" };
  }
  if (!res.ok) {
    throw new Error(`Object storage HEAD failed (${res.status})`);
  }
  return {
    exists: true,
    bytes: Number(res.headers.get("content-length") || 0),
    contentType: res.headers.get("content-type") || "application/octet-stream",
  };
}
