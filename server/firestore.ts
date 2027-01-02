import fs from "node:fs";
import path from "node:path";
import { JWT } from "google-auth-library";
import { assertMoney } from "../src/shared/money.ts";
import { DB_ID_REQUIRED_MESSAGE } from "../src/shared/types.ts";

export class CredentialsMissingError extends Error {
  readonly status = 503;
  constructor() {
    super("server credentials missing");
    this.name = "CredentialsMissingError";
  }
}

export class FirestoreRequestError extends Error {
  readonly status: number;
  readonly collection: string;
  readonly documentId: string;
  constructor(
    message: string,
    status: number,
    collection: string,
    documentId: string
  ) {
    super(message);
    this.name = "FirestoreRequestError";
    this.status = status;
    this.collection = collection;
    this.documentId = documentId;
  }
}

export interface ServiceAccountCreds {
  client_email: string;
  private_key: string;
  project_id?: string;
}

const MONEY_FIELD_KEYS = new Set([
  "priceEGPMinor",
  "priceUSDMinor",
  "totalEGPMinor",
  "discountAmountEGPMinor",
  "valueMinor",
  "minEGPMinor",
  "priceMinor",
]);

function assertMoneyFieldsDeep(obj: unknown, trail = "doc"): void {
  if (!obj || typeof obj !== "object") return;
  if (Array.isArray(obj)) {
    obj.forEach((item, idx) => assertMoneyFieldsDeep(item, `${trail}[${idx}]`));
    return;
  }
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    if (MONEY_FIELD_KEYS.has(k) && v !== undefined && v !== null) {
      assertMoney(v, `${trail}.${k}`);
    } else if (v && typeof v === "object") {
      assertMoneyFieldsDeep(v, `${trail}.${k}`);
    }
  }
}

/**
 * R1: FIRESTORE_DATABASE_ID must be explicitly set and must NEVER fall back to "(default)".
 */
export function assertDatabaseId(): string {
  const raw = (process.env.FIRESTORE_DATABASE_ID ?? "").trim();
  if (!raw) {
    console.error(DB_ID_REQUIRED_MESSAGE);
    throw new Error(DB_ID_REQUIRED_MESSAGE);
  }
  return raw;
}

export function enforceDatabaseIdOrExit(): string {
  try {
    return assertDatabaseId();
  } catch {
    process.exit(1);
  }
}

function loadServiceAccount(): ServiceAccountCreds | null {
  const inline = (process.env.FIREBASE_SERVICE_ACCOUNT_JSON ?? "").trim();
  if (inline) {
    try {
      const parsed = JSON.parse(inline) as ServiceAccountCreds;
      if (parsed.client_email && parsed.private_key) {
        return parsed;
      }
    } catch {
      console.error("[firestore] FIREBASE_SERVICE_ACCOUNT_JSON is not valid JSON");
      return null;
    }
  }

  const filePath = (
    process.env.SERVICE_ACCOUNT_FILE ?? "/etc/secrets/firebase-service-account.json"
  ).trim();
  if (filePath && fs.existsSync(filePath)) {
    try {
      const raw = fs.readFileSync(path.resolve(filePath), "utf8");
      const parsed = JSON.parse(raw) as ServiceAccountCreds;
      if (parsed.client_email && parsed.private_key) {
        return parsed;
      }
    } catch {
      console.error("[firestore] SERVICE_ACCOUNT_FILE could not be parsed");
      return null;
    }
  }

  return null;
}

let cachedJwt: JWT | null = null;
let cachedCredKey = "";

export function getCredentialsStatus(): "service-account" | "missing" {
  return loadServiceAccount() ? "service-account" : "missing";
}

export function assertCredentials(): ServiceAccountCreds {
  const creds = loadServiceAccount();
  if (!creds) {
    throw new CredentialsMissingError();
  }
  return creds;
}

export function getFirestoreConfig(): {
  projectId: string;
  firestoreDatabaseId: string;
  credentials: "service-account" | "missing";
} {
  const firestoreDatabaseId = assertDatabaseId();
  const sa = loadServiceAccount();
  const projectId = (
    process.env.FIREBASE_PROJECT_ID ||
    sa?.project_id ||
    ""
  ).trim();
  return {
    projectId,
    firestoreDatabaseId,
    credentials: sa ? "service-account" : "missing",
  };
}

/**
 * R2: Single commit URL builder for ALL Firestore REST writes.
 * Explicitly asserts the URL contains "/documents:commit".
 */
export function buildCommitUrl(projectId: string, databaseId: string): string {
  if (!projectId || !projectId.trim()) {
    throw new Error("FIREBASE_PROJECT_ID is required for Firestore commit URL");
  }
  if (!databaseId || !databaseId.trim()) {
    throw new Error(DB_ID_REQUIRED_MESSAGE);
  }
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    projectId.trim()
  )}/databases/${encodeURIComponent(databaseId.trim())}/documents:commit`;
  if (!url.includes("/documents:commit")) {
    throw new Error("Invariant violation: commit URL must contain /documents:commit");
  }
  return url;
}

function buildDocumentsBaseUrl(projectId: string, databaseId: string): string {
  if (!projectId || !projectId.trim()) {
    throw new Error("FIREBASE_PROJECT_ID is required for Firestore document URL");
  }
  if (!databaseId || !databaseId.trim()) {
    throw new Error(DB_ID_REQUIRED_MESSAGE);
  }
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    projectId.trim()
  )}/databases/${encodeURIComponent(databaseId.trim())}/documents`;
}

function buildDocumentName(
  projectId: string,
  databaseId: string,
  collection: string,
  docId: string
): string {
  return `projects/${projectId}/databases/${databaseId}/documents/${collection}/${docId}`;
}

async function getAccessToken(): Promise<string> {
  const creds = assertCredentials();
  const keyFingerprint = `${creds.client_email}:${creds.private_key.length}`;
  if (!cachedJwt || cachedCredKey !== keyFingerprint) {
    cachedJwt = new JWT({
      email: creds.client_email,
      key: creds.private_key.replace(/\\n/g, "\n"),
      scopes: ["https://www.googleapis.com/auth/datastore"],
    });
    cachedCredKey = keyFingerprint;
  }
  const token = await cachedJwt.getAccessToken();
  if (!token?.token) {
    throw new CredentialsMissingError();
  }
  return token.token;
}

// Firestore REST Value encoders/decoders
type FirestoreValue =
  | { nullValue: null }
  | { booleanValue: boolean }
  | { integerValue: string }
  | { doubleValue: number }
  | { stringValue: string }
  | { timestampValue: string }
  | { arrayValue: { values?: FirestoreValue[] } }
  | { mapValue: { fields?: Record<string, FirestoreValue> } };

export function encodeValue(val: unknown): FirestoreValue {
  if (val === null || val === undefined) {
    return { nullValue: null };
  }
  if (typeof val === "boolean") {
    return { booleanValue: val };
  }
  if (typeof val === "number") {
    if (Number.isSafeInteger(val)) {
      return { integerValue: String(val) };
    }
    return { doubleValue: val };
  }
  if (typeof val === "string") {
    return { stringValue: val };
  }
  if (val instanceof Date) {
    return { timestampValue: val.toISOString() };
  }
  if (Array.isArray(val)) {
    return { arrayValue: { values: val.map((v) => encodeValue(v)) } };
  }
  if (typeof val === "object") {
    const fields: Record<string, FirestoreValue> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v !== undefined) {
        fields[k] = encodeValue(v);
      }
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

export function decodeValue(fv: FirestoreValue | undefined): unknown {
  if (!fv) return undefined;
  if ("nullValue" in fv) return null;
  if ("booleanValue" in fv) return fv.booleanValue;
  if ("integerValue" in fv) return Number(fv.integerValue);
  if ("doubleValue" in fv) return fv.doubleValue;
  if ("stringValue" in fv) return fv.stringValue;
  if ("timestampValue" in fv) return fv.timestampValue;
  if ("arrayValue" in fv) {
    return (fv.arrayValue.values ?? []).map((v) => decodeValue(v));
  }
  if ("mapValue" in fv) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(fv.mapValue.fields ?? {})) {
      out[k] = decodeValue(v);
    }
    return out;
  }
  return undefined;
}

function encodeFields(data: Record<string, unknown>): Record<string, FirestoreValue> {
  const fields: Record<string, FirestoreValue> = {};
  for (const [k, v] of Object.entries(data)) {
    if (v !== undefined) {
      fields[k] = encodeValue(v);
    }
  }
  return fields;
}

function decodeDocument<T>(doc: {
  name?: string;
  fields?: Record<string, FirestoreValue>;
}): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(doc.fields ?? {})) {
    out[k] = decodeValue(v);
  }
  if (doc.name && !("id" in out)) {
    const parts = doc.name.split("/");
    const docId = parts[parts.length - 1];
    if (docId) out._id = docId;
  }
  return out as T;
}

function logFirestoreError(
  op: string,
  collection: string,
  documentId: string,
  status: number,
  body: string
): void {
  const safeSnippet = body.slice(0, 300).replace(/private_key/gi, "[redacted]");
  console.error(
    `[firestore] ${op} failed collection=${collection} doc=${documentId} status=${status} detail=${safeSnippet}`
  );
}

type DocCacheEntry = { at: number; data: unknown };
const docCache = new Map<string, DocCacheEntry>();

/**
 * Read-through cache for single documents that barely change, such as the public settings.
 * Same rules as listCollectionCached: short TTL, last good copy on failure, and never for
 * money or order state.
 */
export async function getDocCached<T = Record<string, unknown>>(
  collection: string,
  docId: string,
  ttlMs = 60_000
): Promise<T | null> {
  const key = `${collection}:${docId}`;
  const hit = docCache.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return hit.data as T | null;
  try {
    const data = await getDoc<T>(collection, docId);
    docCache.set(key, { at: Date.now(), data });
    return data;
  } catch (err) {
    if (hit) {
      console.error(
        `[firestore] get ${collection}/${docId} failed, serving cached copy from ${new Date(hit.at).toISOString()}`
      );
      return hit.data as T | null;
    }
    throw err;
  }
}

export async function getDoc<T = Record<string, unknown>>(
  collection: string,
  docId: string
): Promise<T | null> {
  const { projectId, firestoreDatabaseId } = getFirestoreConfig();
  const token = await getAccessToken();
  const url = `${buildDocumentsBaseUrl(
    projectId,
    firestoreDatabaseId
  )}/${encodeURIComponent(collection)}/${encodeURIComponent(docId)}`;

  const res = await fetch(url, {
    method: "GET",
    headers: { Authorization: `Bearer ${token}` },
  });
  if (res.status === 404) return null;
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    logFirestoreError("getDoc", collection, docId, res.status, text);
    throw new FirestoreRequestError(
      `Firestore GET failed (${res.status})`,
      res.status,
      collection,
      docId
    );
  }
  const json = (await res.json()) as {
    name?: string;
    fields?: Record<string, FirestoreValue>;
  };
  return decodeDocument<T>(json);
}

export async function setDoc<T extends Record<string, unknown>>(
  collection: string,
  docId: string,
  data: T,
  options: { merge?: boolean } = {}
): Promise<void> {
  assertMoneyFieldsDeep(data, `${collection}/${docId}`);
  const { projectId, firestoreDatabaseId } = getFirestoreConfig();
  const token = await getAccessToken();
  const commitUrl = buildCommitUrl(projectId, firestoreDatabaseId);
  const name = buildDocumentName(projectId, firestoreDatabaseId, collection, docId);
  const fields = encodeFields(data);

  const write: Record<string, unknown> = {
    update: { name, fields },
  };
  if (options.merge) {
    write.updateMask = { fieldPaths: Object.keys(fields) };
  }

  const res = await fetch(commitUrl, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ writes: [write] }),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    logFirestoreError("setDoc", collection, docId, res.status, text);
    throw new FirestoreRequestError(
      `Firestore COMMIT setDoc failed (${res.status})`,
      res.status,
      collection,
      docId
    );
  }
}

export async function patchDoc(
  collection: string,
  docId: string,
  partial: Record<string, unknown>
): Promise<void> {
  return setDoc(collection, docId, partial, { merge: true });
}

export async function deleteDoc(collection: string, docId: string): Promise<void> {
  const { projectId, firestoreDatabaseId } = getFirestoreConfig();
  const token = await getAccessToken();
  const commitUrl = buildCommitUrl(projectId, firestoreDatabaseId);
  const name = buildDocumentName(projectId, firestoreDatabaseId, collection, docId);

  const res = await fetch(commitUrl, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ writes: [{ delete: name }] }),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    logFirestoreError("deleteDoc", collection, docId, res.status, text);
    throw new FirestoreRequestError(
      `Firestore COMMIT deleteDoc failed (${res.status})`,
      res.status,
      collection,
      docId
    );
  }
}

// A 429 on LIST must not blank the storefront and must not turn into a retry storm:
// back off for a growing window and let callers serve the last good copy meanwhile.
let listThrottleUntil = 0;
let listThrottleStep = 0;

function noteListThrottle(): void {
  listThrottleStep = Math.min(listThrottleStep + 1, 5);
  const waitMs = Math.min(60_000 * Math.pow(2, listThrottleStep - 1), 15 * 60_000);
  listThrottleUntil = Date.now() + waitMs;
  console.error(`[firestore] LIST throttled, backing off ${Math.round(waitMs / 1000)}s`);
}

/**
 * Every page of a collection, not just the first.
 *
 * listCollection stops at one page, which silently hides anything past it: with more than
 * 100 products a newly created one never appeared in the studio's lists. Callers that must
 * see the whole collection use this instead.
 */
export async function listCollectionAll<T = Record<string, unknown>>(
  collection: string,
  pageSize = 100,
  maxPages = 20
): Promise<T[]> {
  const out: T[] = [];
  let pageToken = "";
  for (let page = 0; page < maxPages; page += 1) {
    if (Date.now() < listThrottleUntil) {
      throw new FirestoreRequestError("Firestore LIST failed (429)", 429, collection, "*");
    }
    const { projectId, firestoreDatabaseId } = getFirestoreConfig();
    const token = await getAccessToken();
    const size = Math.min(Math.max(pageSize, 1), 100);
    const url =
      `${buildDocumentsBaseUrl(projectId, firestoreDatabaseId)}/${encodeURIComponent(collection)}` +
      `?pageSize=${size}${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ""}`;
    const res = await fetch(url, { method: "GET", headers: { Authorization: `Bearer ${token}` } });
    if (res.status === 404) return out;
    if (res.status === 429) noteListThrottle();
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      logFirestoreError("listCollectionAll", collection, "*", res.status, text);
      throw new FirestoreRequestError(
        `Firestore LIST failed (${res.status})`,
        res.status,
        collection,
        "*"
      );
    }
    const json = (await res.json()) as {
      documents?: Array<{ name?: string; fields?: Record<string, FirestoreValue> }>;
      nextPageToken?: string;
    };
    out.push(...(json.documents ?? []).map((d) => decodeDocument<T>(d)));
    listThrottleStep = 0;
    listThrottleUntil = 0;
    pageToken = json.nextPageToken || "";
    if (!pageToken) break;
  }
  return out;
}


export async function listCollection<T = Record<string, unknown>>(
  collection: string,
  pageSize = 50
): Promise<T[]> {
  if (Date.now() < listThrottleUntil) {
    throw new FirestoreRequestError("Firestore LIST failed (429)", 429, collection, "*");
  }
  const { projectId, firestoreDatabaseId } = getFirestoreConfig();
  const token = await getAccessToken();
  const perPage = Math.min(Math.max(pageSize, 1), 100);
  const base = `${buildDocumentsBaseUrl(
    projectId,
    firestoreDatabaseId
  )}/${encodeURIComponent(collection)}`;

  // Firestore never returns more than 100 documents in one page and hands back a
  // nextPageToken for the rest. Reading only the first page is what hid every product
  // past the hundredth from the grid and the sitemap, so walk the pages here.
  const out: T[] = [];
  let pageToken: string | undefined;
  let pages = 0;
  while (pages < MAX_LIST_PAGES) {
    const url = `${base}?pageSize=${perPage}${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ""}`;
    const res = await fetch(url, {
      method: "GET",
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.status === 404) break;
    if (res.status === 429) noteListThrottle();
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      logFirestoreError("listCollection", collection, "*", res.status, text);
      throw new FirestoreRequestError(
        `Firestore LIST failed (${res.status})`,
        res.status,
        collection,
        "*"
      );
    }
    const json = (await res.json()) as {
      documents?: Array<{ name?: string; fields?: Record<string, FirestoreValue> }>;
      nextPageToken?: string;
    };
    for (const doc of json.documents ?? []) out.push(decodeDocument<T>(doc));
    pages += 1;
    pageToken = json.nextPageToken;
    if (!pageToken) break;
  }
  listThrottleStep = 0;
  listThrottleUntil = 0;
  return out;
}

type ListCacheEntry = { at: number; data: unknown[] };
const listCache = new Map<string, ListCacheEntry>();
const listInFlight = new Map<string, Promise<unknown[]>>();

// Five pages of a hundred: enough for every published product today, and a hard stop so a
// runaway collection can never turn one page view into thousands of reads.
const MAX_LIST_PAGES = 5;

/** Drop the cached copies of one collection so the next read is fresh (used after a publish). */
export function invalidateCollectionCache(collection: string): void {
  for (const key of [...listCache.keys()]) {
    if (key.startsWith(`${collection}:`)) listCache.delete(key);
  }
  for (const key of [...docCache.keys()]) {
    if (key.startsWith(`${collection}:`)) docCache.delete(key);
  }
}

/**
 * Read-through cache for collection listings.
 * Fresh within ttlMs, coalesces concurrent callers, and on any error serves the
 * last good copy instead of failing the request. Only use it where slightly old
 * data is acceptable (the public catalogue); never for money or order state.
 */
export async function listCollectionCached<T = Record<string, unknown>>(
  collection: string,
  pageSize = 50,
  ttlMs = 60_000
): Promise<T[]> {
  const key = `${collection}:${pageSize}`;
  const hit = listCache.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return hit.data as T[];
  const pending = listInFlight.get(key);
  if (pending) return (await pending) as T[];
  const task = (async () => {
    try {
      const data = await listCollection<T>(collection, pageSize);
      listCache.set(key, { at: Date.now(), data });
      listThrottleStep = 0;
      listThrottleUntil = 0;
      return data;
    } catch (err) {
      if (hit) {
        console.error(
          `[firestore] list ${collection} failed, serving cached copy from ${new Date(hit.at).toISOString()}`
        );
        return hit.data as T[];
      }
      throw err;
    } finally {
      listInFlight.delete(key);
    }
  })();
  listInFlight.set(key, task as Promise<unknown[]>);
  return await task;
}

export interface SimpleFilter {
  field: string;
  op: "EQUAL" | "NOT_EQUAL" | "GREATER_THAN" | "LESS_THAN";
  value: unknown;
}

export async function queryCollection<T = Record<string, unknown>>(
  collection: string,
  filters: SimpleFilter[],
  limit = 50
): Promise<T[]> {
  const { projectId, firestoreDatabaseId } = getFirestoreConfig();
  const token = await getAccessToken();
  const url = `${buildDocumentsBaseUrl(projectId, firestoreDatabaseId)}:runQuery`;

  const structuredQuery: Record<string, unknown> = {
    from: [{ collectionId: collection }],
    limit: Math.min(Math.max(limit, 1), 100),
  };

  if (filters.length === 1) {
    const f = filters[0];
    structuredQuery.where = {
      fieldFilter: {
        field: { fieldPath: f.field },
        op: f.op,
        value: encodeValue(f.value),
      },
    };
  } else if (filters.length > 1) {
    structuredQuery.where = {
      compositeFilter: {
        op: "AND",
        filters: filters.map((f) => ({
          fieldFilter: {
            field: { fieldPath: f.field },
            op: f.op,
            value: encodeValue(f.value),
          },
        })),
      },
    };
  }

  const res = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ structuredQuery }),
  });

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    logFirestoreError("queryCollection", collection, "*", res.status, text);
    throw new FirestoreRequestError(
      `Firestore QUERY failed (${res.status})`,
      res.status,
      collection,
      "*"
    );
  }

  const rows = (await res.json()) as Array<{
    document?: { name?: string; fields?: Record<string, FirestoreValue> };
  }>;
  return rows
    .filter((r) => r.document)
    .map((r) => decodeDocument<T>(r.document!));
}
