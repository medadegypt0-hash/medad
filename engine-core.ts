/**
 * MIDAD engine — the one unattended loop that runs the three tools on one database.
 *
 * Ownership (see ENGINE-OWNERSHIP.md):
 * AMUN makes the product (studio generation, covers, PDF, buyer edit link)
 * MIDAD owns the shared Firestore database, the store, orders, money, delivery
 * TUT RADAR finds demand
 * الناشر publishes to social, from the queue this engine writes
 *
 * This module owns exactly one thing: the loop. It reads a demand signal, asks AMUN for a
 * product (machine endpoint when a key exists), writes a DRAFT product here, queues one
 * social post awaiting the owner's approval, and logs one decision document. It never
 * publishes a product live and never posts to an account by itself.
 */
import crypto from "node:crypto";
import type { Express, NextFunction, Request, Response } from "express";
import { requireOwner } from "./server/auth.ts";
import {
 getCredentialsStatus,
 getDoc,
 listCollection,
 patchDoc,
 setDoc,
} from "./server/firestore.ts";
import { PRODUCT_TYPE_META, type Product, type ProductType } from "./src/shared/types.ts";

const DECISIONS = "engine_decisions";
const SIGNALS = "engine_signals";
const QUEUE = "social_queue";
const STATE = "engine_state";
const STATE_ID = "current";

export type DemandSource = "toot-radar" | "midad-orders" | "seed";

export interface DemandSignal {
 id: string;
 at: string;
 source: DemandSource;
 sourceUrl: string;
 topic: string;
 productType: ProductType;
 market: "EG" | "GULF" | "WORLD";
 score: number;
 evidence: string;
 usedByDecisionId?: string;
}

export interface EngineStep {
 step: string;
 status: "ok" | "skipped" | "failed";
 detail: string;
}

export interface EngineDecision {
 id: string;
 at: string;
 trigger: "auto" | "manual" | "tick";
 status: "drafted" | "queued" | "idle" | "blocked";
 signalId: string;
 signalTopic: string;
 why: string;
 steps: EngineStep[];
 productId?: string;
 queueId?: string;
 blockers: string[];
}

export interface SocialQueueItem {
 id: string;
 at: string;
 productId: string;
 productTitle: string;
 platform: "facebook" | "instagram";
 mediaUrl?: string;
 text: string;
 hashtags: string[];
 status: "awaiting_owner_approval" | "approved" | "rejected" | "published";
 decisionId: string;
 approvedAt?: string;
 approvedBy?: string;
 rejectedAt?: string;
 publishedAt?: string;
 note?: string;
}

export interface EngineState {
 enabled: boolean;
 intervalMinutes: number;
 lastRunAt: string;
 lastDecisionId: string;
 lastStatus: string;
 runs: number;
 draftsCreated: number;
 queueItems: number;
}

const SEED_SIGNALS: Array<Omit<DemandSignal, "id" | "at" | "usedByDecisionId">> = [
 {
 source: "seed",
 sourceUrl: "internal://seed-catalogue",
 topic: "دليل العناية بالبشرة للبشرة الدهنية في الصيف المصري",
 productType: "ebook",
 market: "EG",
 score: 62,
 evidence: "Seed list. Beauty is the largest repeat-purchase category in his women's stores; no digital product covers oily-skin care yet.",
 },
 {
 source: "seed",
 sourceUrl: "internal://seed-catalogue",
 topic: "باكدج قوالب إنستجرام لمتاجر العبايات المصرية",
 productType: "social_pack",
 market: "EG",
 score: 58,
 evidence: "Seed list. Abaya sellers need post templates; Durar and Ward both sell abayas and neither ships a template pack.",
 },
 {
 source: "seed",
 sourceUrl: "internal://seed-catalogue",
 topic: "قالب خطة تسعير للمنتجات الرقمية بالسوق الخليجي",
 productType: "template",
 market: "GULF",
 score: 54,
 evidence: "Seed list. Gulf buyers pay in USD; a pricing template is the cheapest product to ship and needs no local licence.",
 },
 {
 source: "seed",
 sourceUrl: "internal://seed-catalogue",
 topic: "دليل تجهيز طلبات رمضان للمتاجر الصغيرة",
 productType: "ebook",
 market: "EG",
 score: 51,
 evidence: "Seed list. Ramadan stock planning is his own live problem (pre-Ramadan sourcing), so the material already exists in his notes.",
 },
];

function nowIso(): string {
 return new Date().toISOString();
}

function cairoDay(iso: string): string {
 const ms = Date.parse(iso);
 if (!Number.isFinite(ms)) return "";
 return new Date(ms + 2 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function todayKey(): string {
 // Cairo day boundary: UTC+2, no DST in Egypt since 2023 for this window.
 return cairoDay(new Date().toISOString());
}

function intervalMinutes(): number {
 const raw = Number(process.env.ENGINE_INTERVAL_MINUTES ?? 60);
 if (!Number.isFinite(raw)) return 60;
 return Math.min(Math.max(Math.round(raw), 5), 1440);
}

function maxDraftsPerDay(): number {
 const raw = Number(process.env.ENGINE_MAX_DRAFTS_PER_DAY ?? 1);
 if (!Number.isFinite(raw)) return 1;
 return Math.min(Math.max(Math.round(raw), 0), 10);
}

function engineKeyOk(req: Request): boolean {
 const matches = (expected: string, provided: string): boolean => {
 const a = Buffer.from(provided);
 const b = Buffer.from(expected);
 return a.length > 0 && a.length === b.length && crypto.timingSafeEqual(a, b);
 };
 // Any shared secret already on this service can authenticate a machine caller, so AMUN's
 // publisher and the company layer work without a new variable on either side.
 const secrets = [
 process.env.ENGINE_KEY,
 process.env.AMUN_PUBLISH_KEY,
 process.env.AMUN_FACTORY_KEY,
 process.env.COMPANY_KEY,
 ]
 .map((value) => String(value ?? "").trim())
 .filter(Boolean);
 if (secrets.length === 0) return false;
 // Machine callers name the secret differently: accept every header shape they use.
 const provided = [
 req.header("x-engine-key"),
 req.header("x-amun-key"),
 req.header("x-amun-factory-key"),
 req.header("x-midad-key"),
 req.header("x-api-key"),
 String(req.header("authorization") ?? "").replace(/^Bearer\s+/i, ""),
 ]
 .map((value) => String(value ?? "").trim())
 .filter(Boolean);
 return provided.some((candidate) => secrets.some((secret) => matches(secret, candidate)));
}

function requireOwnerOrEngineKey(req: Request, res: Response, next: NextFunction): void {
 if (engineKeyOk(req)) {
 next();
 return;
 }
 void requireOwner(req, res, next);
}

function sendError(res: Response, err: unknown): void {
 const message = err instanceof Error ? err.message : "Unexpected engine error";
 console.error("[engine] error:", message);
 res.status(502).json({ error: message });
}

function asRecord(value: unknown): Record<string, unknown> {
 return value && typeof value === "object" ? (value as Record<string, unknown>) : {};
}

function coverOf(product: unknown): string {
 const dc = (product as { designConfig?: Record<string, unknown> } | null)?.designConfig;
 const value = dc?.coverImageUrl;
 return typeof value === "string" ? value : "";
}

function shorten(text: string, max: number): string {
 const clean = text.replace(/\s+/g, " ").trim();
 return clean.length <= max ? clean : `${clean.slice(0, max - 1)}…`;
}

// ---------------------------------------------------------------- demand

async function readOwnOrderSignals(): Promise<DemandSignal[]> {
 const orders = await listCollection<{ editionSlug?: string; status?: string }>("orders", 100);
 const counts = new Map<string, number>();
 for (const order of orders) {
 if (!order.editionSlug) continue;
 if (order.status === "rejected" || order.status === "refunded") continue;
 counts.set(order.editionSlug, (counts.get(order.editionSlug) ?? 0) + 1);
 }
 return [...counts.entries()]
 .sort((a, b) => b[1] - a[1])
 .slice(0, 5)
 .map(([slug, count], index) => ({
 id: `sig_orders_${slug}`,
 at: nowIso(),
 source: "midad-orders" as const,
 sourceUrl: "internal://midad-orders",
 topic: slug,
 productType: "ebook" as ProductType,
 market: "EG" as const,
 score: 70 - index,
 evidence: `${count} order(s) for edition ${slug}`,
 }));
}

async function readTootRadarSignals(): Promise<{ signals: DemandSignal[]; note: string }> {
 const base = String(process.env.TOOT_RADAR_URL ?? "https://app.tootegypt.com").replace(/\/+$/, "");
 const key = String(process.env.TOOT_RADAR_KEY ?? "").trim();
 if (!key) {
 return { signals: [], note: "No TOOT_RADAR_KEY on this server, so Tut Radar was not read." };
 }
 const controller = new AbortController();
 const timer = setTimeout(() => controller.abort(), 8000);
 try {
 const res = await fetch(`${base}/api/research/early-signals`, {
 method: "POST",
 headers: {
 "Content-Type": "application/json",
 Authorization: `Bearer ${key}`,
 "x-toot-key": key,
 },
 body: JSON.stringify({ limit: 5, market: "EG" }),
 signal: controller.signal,
 });
 if (!res.ok) {
 const failed = asRecord(await res.json().catch(() => ({})));
 const why = String(failed.code ?? failed.error ?? "").trim();
 return {
 signals: [],
 note: `Tut Radar refused the call (${res.status}${why ? ` ${why}` : ""}).`,
 };
 }
 const body = asRecord(await res.json());
 // Tut Radar answers with earlySignals[] (productName / strengthScore / signalSummary).
 // The older signals[] shape is still read, so neither side has to guess.
 const rows = Array.isArray(body.earlySignals)
 ? (body.earlySignals as Array<Record<string, unknown>>)
 : Array.isArray(body.signals)
 ? (body.signals as Array<Record<string, unknown>>)
 : [];
 return {
 signals: rows.slice(0, 5).map((row, index) => ({
 id: `sig_toot_${String(row.id ?? index)}`,
 at: nowIso(),
 source: "toot-radar" as const,
 sourceUrl: String(row.sourceUrl ?? row.url ?? `${base}/scanner`),
 topic: String(row.productName ?? row.topic ?? row.title ?? "").slice(0, 180),
 productType: "ebook" as ProductType,
 market: "EG" as const,
 score: Number(row.strengthScore ?? row.score ?? 60) || 60,
 evidence: String(row.signalSummary ?? row.evidence ?? row.reason ?? "Tut Radar early signal").slice(0, 400),
 })),
 note: "",
 };
 } catch (err) {
 return { signals: [], note: `Tut Radar unreachable: ${(err as Error).message}` };
 } finally {
 clearTimeout(timer);
 }
}

async function ensureSignals(): Promise<DemandSignal[]> {
 const existing = await listCollection<DemandSignal>(SIGNALS, 100);
 if (existing.length > 0) return existing;

 const written: DemandSignal[] = [];
 for (const [index, seed] of SEED_SIGNALS.entries()) {
 const signal: DemandSignal = {
 ...seed,
 id: `sig_seed_${index + 1}`,
 at: nowIso(),
 };
 await setDoc(SIGNALS, signal.id, signal as unknown as Record<string, unknown>);
 written.push(signal);
 }
 return written;
}

async function pickSignal(): Promise<{ signal: DemandSignal | null; steps: EngineStep[] }> {
 const steps: EngineStep[] = [];

 const radar = await readTootRadarSignals();
 if (radar.signals.length > 0) {
 steps.push({
 step: "demand",
 status: "ok",
 detail: `Tut Radar returned ${radar.signals.length} signal(s).`,
 });
 for (const signal of radar.signals) {
 await setDoc(SIGNALS, signal.id, signal as unknown as Record<string, unknown>);
 }
 } else {
 steps.push({
 step: "demand",
 status: "skipped",
 detail:
 radar.note || "Tut Radar returned no signals.",
 });
 }

 const own = await readOwnOrderSignals();
 if (own.length > 0) {
 steps.push({ step: "demand-orders", status: "ok", detail: `${own.length} edition(s) have real orders.` });
 } else {
 steps.push({ step: "demand-orders", status: "skipped", detail: "No paid orders in MIDAD yet." });
 }

 const stored = await ensureSignals();
 const pool = [...radar.signals, ...own, ...stored].filter((signal) => signal.topic);
 if (pool.length === 0) {
 steps.push({ step: "demand-pick", status: "failed", detail: "No usable demand signal." });
 return { signal: null, steps };
 }

 const decisions = await listCollection (DECISIONS, 100);
 const used = new Set(decisions.map((d) => d.signalId).filter(Boolean));
 const fresh = pool.filter((signal) => !used.has(signal.id));
 const chosen = (fresh.length > 0 ? fresh : pool).sort((a, b) => (b.score ?? 0) - (a.score ?? 0))[0];
 steps.push({
 step: "demand-pick",
 status: "ok",
 detail: `${chosen.source} · ${chosen.topic}`,
 });
 return { signal: chosen, steps };
}

// ---------------------------------------------------------------- generation

interface GeneratedProduct {
 title: string;
 titleEn: string;
 subtitle: string;
 description: string;
 items: Array<{ title: string; body: string; keyTakeaway: string }>;
 features: string[];
 priceEGPMinor: number;
 priceUSDMinor: number;
 productType: ProductType;
 coverImageUrl: string;
 previewImages: string[];
}

async function generateViaAmun(
 signal: DemandSignal
): Promise<{ ok: true; product: GeneratedProduct } | { ok: false; reason: string }> {
 // AMUN proves itself with the same shared secret it already uses to publish into MIDAD,
 // so the loop works without a new variable on either side.
 const base =
 String(process.env.AMUN_FACTORY_URL ?? "")
 .trim()
 .replace(/\/+$/, "") || "https://amun-1.onrender.com";
 const key = String(process.env.AMUN_FACTORY_KEY || process.env.AMUN_PUBLISH_KEY || "").trim();
 if (!base || !key) {
 return {
 ok: false,
 reason:
 "No AMUN factory key on this server (AMUN_PUBLISH_KEY / AMUN_FACTORY_KEY), so generation stays a click in AMUN.",
 };
 }
 const controller = new AbortController();
 const timer = setTimeout(() => controller.abort(), 900000);
 try {
 const res = await fetch(`${base}/api/factory/engine/generate`, {
 method: "POST",
 headers: { "Content-Type": "application/json", "x-amun-key": key },
 body: JSON.stringify({
 topic: signal.topic,
 productType: signal.productType,
 market: signal.market,
 language: signal.market === "EG" ? "ar" : "en",
 sections: 6,
 evidence: [
 {
 source: signal.source,
 url: signal.sourceUrl,
 value: signal.evidence,
 date: signal.at.slice(0, 10),
 },
 ],
 keywords: signal.topic.split(/\s+/).filter((word) => word.length > 3).slice(0, 6),
 }),
 signal: controller.signal,
 });
 if (!res.ok) {
 const failed = asRecord(await res.json().catch(() => ({})));
 const why = String(failed.blockedReason ?? failed.error ?? "").trim();
 return {
 ok: false,
 reason: `AMUN factory refused the run (${res.status})${why ? `: ${why}` : "."}`,
 };
 }
 const body = asRecord(await res.json());
 if (body.ok === false) {
 return {
 ok: false,
 reason: `AMUN factory did not run: ${String(body.blockedReason ?? body.message ?? body.code ?? "unknown")}`,
 };
 }
 const product = asRecord(body.product);
 const title = String(product.title ?? "").trim();
 const items = Array.isArray(product.items) ? (product.items as Array<Record<string, unknown>>) : [];
 if (!title || items.length === 0) {
 return { ok: false, reason: "AMUN factory answered without a usable product." };
 }
 return {
 ok: true,
 product: {
 title: title.slice(0, 180),
 titleEn: String(product.titleEn ?? "").slice(0, 180),
 subtitle: String(product.subtitle ?? "").slice(0, 240),
 description: String(product.description ?? "").slice(0, 2000),
 items: items.slice(0, 30).map((item) => ({
 title: String(item.title ?? "").slice(0, 200),
 body: String(item.body ?? "").slice(0, 12000),
 keyTakeaway: String(item.keyTakeaway ?? "").slice(0, 220),
 })),
 features: Array.isArray(product.features) ? product.features.map(String).slice(0, 8) : [],
 priceEGPMinor: Math.max(0, Math.round(Number(product.priceEGPMinor ?? 0))),
 priceUSDMinor: Math.max(0, Math.round(Number(product.priceUSDMinor ?? 0))),
 productType: signal.productType,
 coverImageUrl: String(product.coverImageUrl ?? "").slice(0, 2000),
 previewImages: Array.isArray(product.previewImages)
 ? (product.previewImages as unknown[]).map(String).filter(Boolean).slice(0, 3)
 : [],
 },
 };
 } catch (err) {
 return { ok: false, reason: `AMUN factory unreachable: ${(err as Error).message}` };
 } finally {
 clearTimeout(timer);
 }
}

async function newestAmunProduct(): Promise<Product | null> {
 const products = await listCollection<Product>("products", 100);
 const withContent = products.filter(
 (product) => Array.isArray(product.items) && product.items.length > 0
 );
 if (withContent.length === 0) return null;
 return withContent.sort((a, b) => (b.updatedAt || "").localeCompare(a.updatedAt || ""))[0];
}

function buildBriefDraft(signal: DemandSignal, decisionId: string): Product {
 const now = nowIso();
 return {
 id: `prd_${crypto.randomBytes(6).toString("hex")}`,
 type: signal.productType,
 title: shorten(signal.topic, 180),
 titleEn: "",
 subtitle: "مسودة محرّك: بانتظار التوليد في آمون",
 description: `محرّك مداد اختار الموضوع ده من إشارة طلب (${signal.source}). المحتوى بيتولّد في آمون استوديو، والمسودة دي واقفة لحد ما يتولّد.`,
 descriptionEn: "",
 language: "ar",
 targetMarket: signal.market,
 items: [],
 features: [],
 assets: [],
 designConfig: { theme: "navy-gold" },
 status: "draft",
 priceEGPMinor: 0,
 priceUSDMinor: 0,
 deliveryKind: PRODUCT_TYPE_META[signal.productType].deliveryKind,
 createdAt: now,
 updatedAt: now,
 ...({
 engineSource: "engine",
 engineDecisionId: decisionId,
 engineGeneration: "pending_amun",
 engineSignalId: signal.id,
 engineSignalEvidence: signal.evidence,
 } as unknown as Record<string, unknown>),
 } as Product;
}

function composePost(product: {
 title: string;
 subtitle?: string;
 description?: string;
 priceEGPMinor: number;
 features?: string[];
}): { text: string; hashtags: string[] } {
 const lines: string[] = [];
 lines.push(product.title);
 const subtitle = (product.subtitle ?? "").trim();
 if (subtitle) lines.push(subtitle);
 const description = (product.description ?? "").trim();
 if (description) lines.push(shorten(description, 220));
 if (product.priceEGPMinor > 0) {
 lines.push(`السعر: ${Math.round(product.priceEGPMinor / 100)} جنيه — متاح الآن في مداد.`);
 } else {
 lines.push("قريبًا في مداد.");
 }
 const hashtags = (product.features ?? [])
 .map((tag) => tag.replace(/^#/, "").replace(/\s+/g, "_"))
 .filter(Boolean)
 .slice(0, 5)
 .map((tag) => `#${tag}`);
 return { text: lines.join("\n"), hashtags };
}

// ---------------------------------------------------------------- the loop

function hasFirestoreConfig(): boolean {
 return (
 Boolean((process.env.FIRESTORE_DATABASE_ID ?? "").trim()) &&
 getCredentialsStatus() !== "missing"
 );
}

export async function runCycle(trigger: "auto" | "manual" | "tick"): Promise<EngineDecision> {
 const at = nowIso();
 const decisionId = `dec_${crypto.randomBytes(5).toString("hex")}`;
 const steps: EngineStep[] = [];
 const blockers: string[] = [];

 if (!hasFirestoreConfig()) {
 const dbMissing = !(process.env.FIRESTORE_DATABASE_ID ?? "").trim();
 const credsMissing = getCredentialsStatus() === "missing";
 const missingReasons: string[] = [];
 if (dbMissing) missingReasons.push("FIRESTORE_DATABASE_ID missing");
 if (credsMissing) missingReasons.push("service account missing");
 const blocked: EngineDecision = {
 id: decisionId,
 at,
 trigger,
 status: "blocked",
 signalId: "",
 signalTopic: "",
 why: dbMissing
 ? "FIRESTORE_DATABASE_ID is not set on this server, so the engine cannot read or write the shared database."
 : "Firestore credentials are missing on this server, so the engine cannot read or write the shared database.",
 steps: [{ step: "credentials", status: "failed", detail: missingReasons.join(", ") }],
 blockers: dbMissing ? ["FIRESTORE_DATABASE_ID missing"] : ["server credentials missing"],
 };
 return blocked;
 }

 const decisions = await listCollection<EngineDecision>(DECISIONS, 100);
 // Count only the drafts AMUN actually generated today. A run that failed at generate used
 // to spend the whole day's quota, so the loop locked itself out until midnight. A restart
 // still cannot buy another draft: only a finished generation counts.
 const draftsToday = decisions.filter(
 (d) =>
 d.at &&
 cairoDay(d.at) === todayKey() &&
 d.productId &&
 Array.isArray(d.steps) &&
 d.steps.some((step) => step.step === "generate" && step.status === "ok")
 ).length;
 if (draftsToday >= maxDraftsPerDay()) {
 const idle: EngineDecision = {
 id: decisionId,
 at,
 trigger,
 status: "idle",
 signalId: "",
 signalTopic: "",
 why: `Daily cap reached: ${draftsToday}/${maxDraftsPerDay()} drafts today.`,
 steps: [{ step: "cap", status: "skipped", detail: "ENGINE_MAX_DRAFTS_PER_DAY reached" }],
 blockers: [],
 };
 await writeDecision(idle);
 return idle;
 }

 const picked = await pickSignal();
 steps.push(...picked.steps);
 const signal = picked.signal;
 if (!signal) {
 const blocked: EngineDecision = {
 id: decisionId,
 at,
 trigger,
 status: "blocked",
 signalId: "",
 signalTopic: "",
 why: "No demand signal was available.",
 steps,
 blockers: ["no demand signal"],
 };
 await writeDecision(blocked);
 return blocked;
 }

  const normalizeTopic = (s: string) =>
    String(s || "")
      .toLowerCase()
      .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
      .replace(/[أإآٱ]/g, "ا")
      .replace(/ة/g, "ه")
      .replace(/ى/g, "ي")
      .replace(/\s+/g, " ")
      .trim();

  const usedTopics = new Set(
    decisions
      .filter((d) => d.productId || d.status === "drafted")
      .map((d) => normalizeTopic(d.signalTopic))
      .filter(Boolean)
  );
  const existingProducts = await listCollection<Product>("products", 100).catch(() => []);
  for (const p of existingProducts) {
    if (p.title) usedTopics.add(normalizeTopic(p.title));
  }
  const normalizedSignalTopic = normalizeTopic(signal.topic);
  if (normalizedSignalTopic && usedTopics.has(normalizedSignalTopic)) {
    const skipped: EngineDecision = {
      id: decisionId,
      at,
      trigger,
      status: "idle",
      signalId: signal.id,
      signalTopic: signal.topic,
      why: `Topic "${signal.topic}" already has a draft or decision; refusing to duplicate.`,
      steps: [
        {
          step: "dedupe",
          status: "skipped",
          detail: "Duplicate topic skipped without creating a draft.",
        },
      ],
      blockers: [],
    };
    await writeDecision(skipped);
    await patchDoc(SIGNALS, signal.id, { usedByDecisionId: decisionId }).catch(() => undefined);
    return skipped;
  }

 let generated = await generateViaAmun(signal);
  if (!generated.ok && /abort|unreachable|fetch failed/i.test(generated.reason)) {
    generated = await generateViaAmun(signal);
  }
 let productId = "";
 let queueProduct: { title: string; subtitle?: string; description?: string; priceEGPMinor: number; features?: string[] } | null =
 null;
 let queueCover = "";
 let status: EngineDecision["status"] = "queued";

 if (generated.ok) {
  const validPrice = Number.isSafeInteger(generated.product.priceEGPMinor) && generated.product.priceEGPMinor > 0;
  const hasItems = Array.isArray(generated.product.items) && generated.product.items.length > 0;
  if (!validPrice || !hasItems) {
    status = "blocked";
    steps.push({
      step: "validate",
      status: "failed",
      detail: `Refused to save draft "${generated.product.title}" (priceEGPMinor=${generated.product.priceEGPMinor}, items=${generated.product.items.length}).`,
    });
    blockers.push("Draft rejected: price must be greater than 0 and content cannot be empty.");
  } else {
 const draft: Product = {
 ...buildBriefDraft(signal, decisionId),
 title: generated.product.title,
 titleEn: generated.product.titleEn,
 subtitle: generated.product.subtitle,
 description: generated.product.description,
 items: generated.product.items,
 features: generated.product.features,
 priceEGPMinor: generated.product.priceEGPMinor,
 priceUSDMinor: generated.product.priceUSDMinor,
 engineGeneration: "generated_amun",
 designConfig: {
 theme: "navy-gold",
 ...(generated.product.coverImageUrl ? { coverImageUrl: generated.product.coverImageUrl } : {}),
 ...(generated.product.previewImages.length === 3
 ? { previewImages: generated.product.previewImages }
 : {}),
 },
 } as unknown as Product;
 await setDoc("products", draft.id, draft as unknown as Record<string, unknown>);
 productId = draft.id;
 queueProduct = draft;
 queueCover = generated.product.coverImageUrl;
 status = "drafted";
 steps.push({
 step: "generate",
 status: "ok",
 detail: `AMUN factory produced "${draft.title}" (${draft.items.length} sections) → draft ${draft.id}`,
 });
 if (!generated.product.coverImageUrl || generated.product.previewImages.length !== 3) {
 blockers.push(
 "AMUN returned no cover or fewer than three preview images, so publishing this draft will be refused until the images are added."
 );
 }
  }
 } else {
 steps.push({ step: "generate", status: "failed", detail: generated.reason });
 blockers.push(generated.reason);
 steps.push({
  step: "draft",
  status: "skipped",
  detail: "Refused to save an empty 0.00 EGP brief draft without price and content.",
 });

 const existing = await newestAmunProduct();
 if (existing && existing.priceEGPMinor > 0) {
 queueProduct = existing;
 queueCover = coverOf(existing);
 steps.push({
 step: "reuse",
 status: "ok",
 detail: `Queued a post for the newest AMUN product already in MIDAD: ${existing.id} "${existing.title}".`,
 });
 } else {
 blockers.push("No priced AMUN-generated product exists in MIDAD to queue.");
 }
 }

 let queueId = "";
 if (queueProduct) {
 const post = composePost({
 title: queueProduct.title,
 subtitle: queueProduct.subtitle,
 description: queueProduct.description,
 priceEGPMinor: queueProduct.priceEGPMinor,
 features: queueProduct.features,
 });
 const item: SocialQueueItem = {
 id: `q_${crypto.randomBytes(5).toString("hex")}`,
 at: nowIso(),
 productId: productId,
 productTitle: queueProduct.title,
 platform: "facebook",
 mediaUrl: queueCover,
 text: post.text,
 hashtags: post.hashtags,
 status: "awaiting_owner_approval",
 decisionId,
 note: "Waiting for the owner's approval. The engine never posts by itself.",
 };
 await setDoc(QUEUE, item.id, item as unknown as Record<string, unknown>);
 queueId = item.id;
 steps.push({ step: "queue", status: "ok", detail: `Social queue item ${item.id} awaiting approval.` });
 } else {
 steps.push({ step: "queue", status: "skipped", detail: "Nothing to queue." });
 }

 const settings = await getDoc<Record<string, unknown>>("settings", "public").catch(() => null);
 const cardEnabled = Boolean(settings?.cardEnabled);
 if (!cardEnabled) {
 blockers.push(
 "Card checkout is off (adapter returns 501 until a Paymob/Stripe key exists). InstaPay and Vodafone Cash with a receipt upload work today."
 );
 }
 if (!String(settings?.whatsappNumber ?? "").trim()) {
 blockers.push("No support WhatsApp number in store settings, so the storefront has no live support line.");
 }

 const decision: EngineDecision = {
 id: decisionId,
 at,
 trigger,
 status,
 signalId: signal.id,
 signalTopic: signal.topic,
 why: `Chose "${signal.topic}" from ${signal.source} (score ${signal.score}). ${signal.evidence}`,
 steps,
 productId,
 queueId,
 blockers,
 };
 await writeDecision(decision);
 await patchDoc(SIGNALS, signal.id, { usedByDecisionId: decisionId }).catch(() => undefined);
 return decision;
}

async function writeDecision(decision: EngineDecision): Promise<void> {
 await setDoc(DECISIONS, decision.id, decision as unknown as Record<string, unknown>);
 const previous = await getDoc<EngineState>(STATE, STATE_ID).catch(() => null);
 const state: EngineState = {
 enabled: String(process.env.ENGINE_AUTO ?? "on").toLowerCase() !== "off",
 intervalMinutes: intervalMinutes(),
 lastRunAt: decision.at,
 lastDecisionId: decision.id,
 lastStatus: decision.status,
 runs: (previous?.runs ?? 0) + 1,
 draftsCreated:
 (previous?.draftsCreated ?? 0) +
 (decision.steps.some((step) => step.step === "draft" || step.step === "generate") ? 1 : 0),
 queueItems: (previous?.queueItems ?? 0) + (decision.queueId ? 1 : 0),
 };
 await setDoc(STATE, STATE_ID, state as unknown as Record<string, unknown>);
}

let running = false;
let schedulerStarted = false;

async function scheduledRun(trigger: "auto" | "tick"): Promise<void> {
 if (!hasFirestoreConfig()) return;
 if (running) return;
 running = true;
 try {
 const decision = await runCycle(trigger);
 console.log(`[engine] ${trigger} run → ${decision.status} (${decision.id})`);
 } catch (err) {
 console.error("[engine] run failed:", (err as Error).message);
 } finally {
 running = false;
 }
}

export async function isDue(): Promise<boolean> {
 if (!hasFirestoreConfig()) return false;
 const state = await getDoc<EngineState>(STATE, STATE_ID).catch(() => null);
 if (!state?.lastRunAt) return true;
 const last = Date.parse(state.lastRunAt);
 if (!Number.isFinite(last)) return true;
 return Date.now() - last >= intervalMinutes() * 60 * 1000;
}

function startScheduler(): void {
 if (schedulerStarted) return;
 schedulerStarted = true;
 if (String(process.env.ENGINE_AUTO ?? "on").toLowerCase() === "off") {
 console.log("[engine] auto run is off (ENGINE_AUTO=off)");
 return;
 }
 if (!hasFirestoreConfig()) {
 console.log(
 "[engine] scheduler paused: FIRESTORE_DATABASE_ID or Firestore credentials not configured"
 );
 return;
 }
 const every = intervalMinutes() * 60 * 1000;
 setTimeout(() => {
 void scheduledRun("auto");
 }, 120 * 1000).unref?.();
 setInterval(() => {
 void scheduledRun("auto");
 }, every).unref?.();
 console.log(`[engine] auto run every ${intervalMinutes()} minute(s)`);
}

// ---------------------------------------------------------------- routes

export function mountEngine(app: Express): void {
 app.get("/api/engine/health", async (_req: Request, res: Response) => {
 if (!hasFirestoreConfig()) {
 res.status(503).json({
 ok: false,
 autoRun: String(process.env.ENGINE_AUTO ?? "on").toLowerCase() !== "off",
 intervalMinutes: intervalMinutes(),
 maxDraftsPerDay: maxDraftsPerDay(),
 credentials: getCredentialsStatus(),
 databaseIdConfigured: Boolean((process.env.FIRESTORE_DATABASE_ID ?? "").trim()),
 error: "Firestore not configured (missing FIRESTORE_DATABASE_ID or credentials)",
 });
 return;
 }
 try {
 const state = await getDoc<EngineState>(STATE, STATE_ID).catch(() => null);
 const decisions = await listCollection<EngineDecision>(DECISIONS, 100).catch(() => []);
 const queue = await listCollection<Record<string, unknown>>(QUEUE, 100).catch(() => []);
 const products = await listCollection<Product>("products", 100).catch(() => []);
 res.json({
 ok: true,
 autoRun: String(process.env.ENGINE_AUTO ?? "on").toLowerCase() !== "off",
 intervalMinutes: intervalMinutes(),
 maxDraftsPerDay: maxDraftsPerDay(),
 amunFactoryConfigured: Boolean(
 String(process.env.AMUN_FACTORY_KEY || process.env.AMUN_PUBLISH_KEY || "").trim()
 ),
 tootRadarConfigured: Boolean(String(process.env.TOOT_RADAR_KEY ?? "").trim()),
 credentials: getCredentialsStatus(),
 state: state ?? null,
 counts: {
 decisions: decisions.length,
 draftsPendingAmun: products.filter(
 (p) => (p as unknown as Record<string, unknown>).engineGeneration === "pending_amun"
 ).length,
 draftsFromEngine: products.filter(
 (p) => (p as unknown as Record<string, unknown>).engineSource === "engine"
 ).length,
 queueAwaitingApproval: queue.filter((q) => q.status === "awaiting_owner_approval").length,
 },
 lastDecision: decisions.sort((a, b) => (b.at || "").localeCompare(a.at || ""))[0] ?? null,
 });

 // Render's free instance sleeps when nobody visits. Any traffic that reaches this
 // endpoint is also the wake-up signal: if a run is due, start one now, without
 // blocking the response. The daily cap and AMUN's own spend guards still apply.
 const autoRun = String(process.env.ENGINE_AUTO ?? "on").toLowerCase() !== "off";
 if (hasFirestoreConfig() && autoRun && (await isDue())) {
 void scheduledRun("auto");
 }
 } catch (err) {
 sendError(res, err);
 }
 });

 app.post("/api/engine/tick", async (req: Request, res: Response) => {
 if (!engineKeyOk(req)) {
 res.status(401).json({ error: "invalid engine key" });
 return;
 }
 try {
 const force = String((req.query.force as string) ?? "") === "1";
 if (!force && !(await isDue())) {
 res.json({ ok: true, ran: false, reason: "not due yet" });
 return;
 }
 const decision = await runCycle("tick");
 res.json({ ok: true, ran: true, decision });
 } catch (err) {
 sendError(res, err);
 }
 });

 app.post("/api/engine/run", requireOwnerOrEngineKey, async (req: Request, res: Response) => {
 try {
 const decision = await runCycle("manual");
 res.json({ ok: true, decision });
 } catch (err) {
 sendError(res, err);
 }
 });

 app.get("/api/engine/decisions", requireOwnerOrEngineKey, async (_req: Request, res: Response) => {
 try {
 const decisions = await listCollection<EngineDecision>(DECISIONS, 100);
 decisions.sort((a, b) => (b.at || "").localeCompare(a.at || ""));
 res.json({ decisions: decisions.slice(0, 30) });
 } catch (err) {
 sendError(res, err);
 }
 });

 app.get("/api/engine/queue", requireOwnerOrEngineKey, async (_req: Request, res: Response) => {
 try {
 const queue = await listCollection<{ at?: string } & Record<string, unknown>>(QUEUE, 100);
 queue.sort((a, b) => String(b.at || "").localeCompare(String(a.at || "")));
 res.json({ queue });
 } catch (err) {
 sendError(res, err);
 }
 });

 app.post("/api/engine/queue/:id/approve", requireOwner, async (req: Request, res: Response) => {
 try {
 const id = String(req.params.id ?? "");
 const item = await getDoc (QUEUE, id);
 if (!item) {
 res.status(404).json({ error: "Queue item not found" });
 return;
 }
 const owner = (req as Request & { owner?: { email: string } }).owner;
 await patchDoc(QUEUE, id, {
 status: "approved",
 approvedAt: nowIso(),
 approvedBy: owner?.email ?? "owner",
 });
 res.json({ ok: true, id, status: "approved" });
 } catch (err) {
 sendError(res, err);
 }
 });

 app.post("/api/engine/queue/:id/reject", requireOwner, async (req: Request, res: Response) => {
 try {
 const id = String(req.params.id ?? "");
 const item = await getDoc (QUEUE, id);
 if (!item) {
 res.status(404).json({ error: "Queue item not found" });
 return;
 }
 await patchDoc(QUEUE, id, { status: "rejected", rejectedAt: nowIso() });
 res.json({ ok: true, id, status: "rejected" });
 } catch (err) {
 sendError(res, err);
 }
 });

 startScheduler();
}
