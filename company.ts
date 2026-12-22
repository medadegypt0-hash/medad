/**
 * The AI company layer: org, queue, landed cost, catalogue, gates.
 * Implementation in ./company-ai11.ts; the machine queue lives in ./company-queue.ts.
 */
import type { Express } from "express";
import { mountCompany as mountCompanyBase } from "./company-ai11.ts";
import { mountCompanyQueue } from "./company-queue.ts";

export {
  runCompanyPass,
  priceCandidate,
  formatEGP,
  isCompanyDue,
  runSelfTest,
  writeCatalogueEntry,
  bostaShipmentRequest,
  supplierOrderRequest,
  renderTrackingMessage,
} from "./company-ai11.ts";

/**
 * AMUN runs on a free instance that sleeps when idle, and a sleeping AMUN answers the
 * creative call with 502. A cheap health ping every five minutes keeps it awake so a
 * company pass never meets a cold start.
 */
function keepAmunAwake(): void {
  const base =
    String(process.env.AMUN_FACTORY_URL ?? "").trim().replace(/\/+$/, "") || "https://amun-1.onrender.com";
  const url = `${base}/api/factory/engine/health`;
  const ping = (): void => {
    void fetch(url).catch(() => undefined);
  };
  ping();
  setInterval(ping, 5 * 60 * 1000).unref?.();
}

export function mountCompany(app: Express): void {
  mountCompanyBase(app);
  mountCompanyQueue(app);
  keepAmunAwake();
}
