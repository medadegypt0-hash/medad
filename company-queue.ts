/**
 * Machine-readable queue for AMUN's publisher and any other machine caller.
 * Same shared secret as the rest of the stack; accepted in any header shape.
 */
import crypto from "node:crypto";
import type { Express, NextFunction, Request, Response } from "express";
import { requireOwner } from "./server/auth.ts";
import { listCollection } from "./server/firestore.ts";

function keyOk(req: Request): boolean {
  const matches = (expected: string, provided: string): boolean => {
    const a = Buffer.from(provided);
    const b = Buffer.from(expected);
    return a.length > 0 && a.length === b.length && crypto.timingSafeEqual(a, b);
  };
  const secrets = [
    process.env.AMUN_PUBLISH_KEY,
    process.env.AMUN_FACTORY_KEY,
    process.env.ENGINE_KEY,
    process.env.COMPANY_KEY,
  ]
    .map((value) => String(value ?? "").trim())
    .filter(Boolean);
  if (secrets.length === 0) return false;
  const provided = [
    req.header("x-amun-key"),
    req.header("x-engine-key"),
    req.header("x-amun-factory-key"),
    req.header("x-api-key"),
    String(req.header("authorization") ?? "").replace(/^Bearer\s+/i, ""),
  ]
    .map((value) => String(value ?? "").trim())
    .filter(Boolean);
  return provided.some((candidate) => secrets.some((secret) => matches(secret, candidate)));
}

function machineOrOwner(req: Request, res: Response, next: NextFunction): void {
  if (keyOk(req)) {
    next();
    return;
  }
  void requireOwner(req, res, next);
}

export function mountCompanyQueue(app: Express): void {
  app.get("/api/company/queue", machineOrOwner, async (_req: Request, res: Response) => {
    try {
      const [queue, products] = await Promise.all([
        listCollection<Record<string, unknown>>("social_queue", 100).catch(() => []),
        listCollection<Record<string, unknown>>("company_products", 100).catch(() => []),
      ]);
      const sorted = queue.sort((a, b) => String(b.at ?? "").localeCompare(String(a.at ?? "")));
      res.json({
        ok: true,
        queue: sorted,
        awaitingOwner: sorted.filter((item) => item.status === "awaiting_owner_approval").length,
        companyProducts: products
          .filter((product) => Boolean(product.listing))
          .map((product) => ({
            id: product.id,
            name: product.name,
            priceEGPMinor: product.sellPriceEGPMinor,
            marginBp: product.marginBp,
            images: Array.isArray((product.listing as { images?: unknown[] })?.images)
              ? ((product.listing as { images: unknown[] }).images.length)
              : 0,
            slug: `cp_${String(product.id ?? "")}`.slice(0, 60),
          })),
        auth: "x-amun-key, x-engine-key, x-api-key or Authorization: Bearer with the shared secret",
      });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : "queue read failed" });
    }
  });
}
