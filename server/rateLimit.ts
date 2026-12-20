import type { NextFunction, Request, Response } from "express";

interface Bucket {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, Bucket>();

// Periodic cleanup so memory never grows unbounded
setInterval(() => {
  const now = Date.now();
  for (const [key, b] of buckets.entries()) {
    if (b.resetAt <= now) buckets.delete(key);
  }
}, 60_000).unref();

/**
 * Per-IP sliding window rate limiter (default: 60 requests per 10 minutes).
 */
export function createRateLimiter(maxRequests = 60, windowMs = 10 * 60 * 1000) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const ip =
      (req.headers["x-forwarded-for"] as string)?.split(",")[0]?.trim() ||
      req.ip ||
      req.socket.remoteAddress ||
      "unknown";
    const key = `${req.path}:${ip}`;
    const now = Date.now();
    const existing = buckets.get(key);

    if (!existing || existing.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + windowMs });
      next();
      return;
    }

    if (existing.count >= maxRequests) {
      const retryAfter = Math.ceil((existing.resetAt - now) / 1000);
      res.setHeader("Retry-After", String(Math.max(retryAfter, 1)));
      res.status(429).json({
        error: "تم تجاوز الحد المسموح من الطلبات مؤقتاً. حاول بعد قليل.",
      });
      return;
    }

    existing.count += 1;
    next();
  };
}

export const publicRateLimiter = createRateLimiter(60, 10 * 60 * 1000);
