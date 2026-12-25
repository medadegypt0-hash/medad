# MIDAD Progress Log (`feat/midad-merged`)

Last updated: 2026-12-21
Branch: `feat/midad-merged` (branched from GitHub `4d73521`, backup `feat/phase1-safe-sales` at `067d003` untouched)
`src/components/AuthGate.tsx`: untouched (`git diff 4d73521 -- src/components/AuthGate.tsx` is empty).
No push, publish, deploy, or Firestore deletion was performed.

## DONE (Phases 1 → 7 Complete)
- **Phase 1 — Safe Sales (`5ee15aa`)**:
  - Merged onto GitHub `4d73521` preserving `AuthGate.tsx`, PWA assets, `InstallAppBanner`, DB ID rule, and `/api/ingest/product` routes.
  - `DELETE /api/ingest/product/:id` soft-deletes product and unpublishes linked edition(s); existing buyers keep downloads.
  - S3 SigV4 persistence + pure in-memory rebuild fallback (`buildEditionArtifactBuffer`) when S3 env vars are unset (never returns 404).
  - Server-only order creation & totals, `/api/order-done/:code`, locked `firestore.rules` (do NOT publish until server is live), prod refusal without `FIRESTORE_DATABASE_ID` and `DOWNLOAD_SIGNING_SECRET`.
- **Phase 2 — AMUN Intake (`f758df7`)**:
  - Extended `POST`/`PATCH` `/api/ingest/product` with `externalId` idempotent upsert, all 6 product types, `files` fetched strictly from `AMUN_ORIGIN` (no redirects) with `sha256` & byte-size check, S3 storage, and `aiDisclosure`.
- **Phase 3 — Paymob Payments (`63f0b66`)**:
  - Complete 3-step Paymob checkout + HMAC-SHA512 webhook verification + exact amount/currency/order match + idempotent pay-once transition issuing 7-day signed link; manual methods always require owner approval; `settings.cardEnabled` stays `false`.
- **Phase 4 — Channels (`1b0acc7`)**:
  - Unified adapter interface for Etsy Open API v3, Salla Merchant API v2, Gumroad API v2 (official docs verified — `POST /v2/products` + manual export ZIP fallback), and Amazon KDP manual export ZIP with AI-disclosure checklist (no browser bots).
  - Added `/app/channels` product × channel matrix UI.
- **Phase 5 — AI Sales Manager (`3574931`)**:
  - 4 specialists (`channel_expert`, `pricing_advisor`, `receipt_checker`, `customer_agent`), Zod schemas, `OFF`/`ASSISTED` (default)/`AUTO` modes, global server-enforced kill switch («إيقاف الكل»), spend limit `0`, 3-failure circuit breaker, audit log (`ai_actions`), and updated `/app/today` UI.
- **Phase 6 — Send to TOOT (`3c87f82`)**:
  - `server/tootClient.ts` with `x-midad-key`, exponential backoff retries, deterministic `eventId`, and strict zero-PII allowlist. Wired to publish, unpublish, Paymob first-paid, and owner manual approve.
- **Phase 7 — Remove Duplicates**:
  - Product generator gated behind `MIDAD_GENERATOR` (default `true`, generator code preserved); `false` hides UI entry and returns `403` on `/api/generate/product`.
  - Updated `.env.example` with all required env var placeholders.

## IN PROGRESS
- None.

## REMAINING (Manual Owner Steps & Live Cloud Tests)
- Configure env vars (see final report) and run live smoke tests against real Firestore, S3, AMUN, Paymob, Etsy, Salla, Gumroad, and TOOT.
- Publish `firestore.rules` ONLY AFTER the new server is live in production.
- Keep `settings.cardEnabled = false` until a real Paymob charge + refund test passes.
- Keep `MIDAD_GENERATOR=true` until AMUN covers all product types.
