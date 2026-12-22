/**
 * The AI company layer: org, queue, landed cost, catalogue, gates.
 * Implementation in ./company-ai3.ts; the machine queue lives in ./company-queue.ts.
 */
import type { Express } from "express";
import { mountCompany as mountCompanyBase } from "./company-ai3.ts";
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
} from "./company-ai3.ts";

export function mountCompany(app: Express): void {
  mountCompanyBase(app);
  mountCompanyQueue(app);
}
