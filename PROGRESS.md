# MIDAD (مداد) — PROGRESS

Updated: 2026-12-20 (Prompt 2 of 2 wired, built, and verified against available runtime)

## DONE
- **Prompt 1 (engine, design shell, studio, artifact pipeline):**
  - R1 (`FIRESTORE_DATABASE_ID` explicit everywhere; exits with exact message when missing/empty).
  - R2 (Single `/documents:commit` URL builder with `databases/{databaseId}/` segment).
  - R3 (Integer minor-unit money end to end via `parsePriceToMinor`, `formatMinor`, `assertMoney`).
  - R4 (Degraded mode: `/api/health` reports `credentials: "missing"`, writes return `503`).
  - Google Sign-In owner gate, navy `#070A12` & gold `#D4AF37` RTL-first storefront, Studio (`/app/today`, `/app/products`, `/app/make/:id`, `/app/prepare/:id`), live Gemini `gemini-helium` generation for all 6 types, shaped Arabic PDF & ZIP generation, `ColdStartLoader` (8s wake-up / 75s timeout).
- **Prompt 2 (selling, orders, payments, delivery, customer assistant, reply copilot):**
  - Part 1 — Edition Page `/p/:slug` (`src/components/EditionPage.tsx`): cover, 3 preview pages, keyboard/swipe Lightbox (scroll lock, tabular counter, `"معاينة"` badge), inside list, delivery block, trust bar, 3 FAQ rows from settings, 2 related editions, mobile 64px sticky buy bar, real 404 (`"هذا المنتج غير متاح"`).
  - Part 2 — Checkout `/p/:slug/buy` (`src/components/CheckoutPage.tsx`) & Done `/p/:slug/done/:code` (`src/components/OrderDonePage.tsx`): 3 panels (`بياناتك`, `الدفع` InstaPay/Vodafone Cash + JPEG/PNG <=350KB compression rejecting SVG with `"صيغة غير مدعومة"`, Card absent unless `settings.cardEnabled === true`, `الملخص` with `POST /api/discount/check` integer math), anon order create (`MDD-` + 12 alphanumerics, `pending_review`).
  - Part 3 — Owner Orders Queue `/app/orders` (`src/components/studio/OrdersQueueView.tsx`) & routes (`GET /api/orders`, `POST /api/orders/:code/{approve,request-proof,reject,deliver,refund,reissue-link}`), 7-day HMAC `GET /api/download/:token` confirming live order status `paid`/`delivered` (else `403 "الرابط غير صالح بعد."`).
  - Part 4 — Card payment adapter (`server/payments.ts`: `DisabledCardAdapter`, `PaymobCardAdapter`, `StripeCardAdapter` returning `501` until configured and live-tested). Home storefront cards now link to `/p/:slug` and honor `settings.currencyMode` (`"EGP" | "USD" | "both"`).
  - Part 5 — Live Customer Assistant (`src/components/AssistantSheet.tsx`, floating gold button on public pages, `POST /api/assistant`) with 3-edition keyword + WhatsApp fallback when `GEMINI_API_KEY` is missing or errors twice.
  - Part 6 — Owner Reply Copilot `/app/copilot` (`src/components/studio/CopilotView.tsx`, `GET /api/copilot/threads`, `POST /api/copilot`) generating 3 registers (`short`, `warm`, `firm`), 100/day cap (`"وصلت لحد اليوم، حاول غدًا."`).
  - Part 7 — Verbatim 10-rule `MIDAD_AI_RULES_BLOCK` (`src/shared/aiRules.ts`) embedded in both `buildAssistantSystemPrompt` and `buildCopilotSystemPrompt`.
  - Part 8 — Per-IP sliding-window rate limiter (`server/rateLimit.ts`, 60 req / 10 min) on public routes, single-line failure logs without secrets, `StudioShell` tabs (`اليوم`, `الطلبات`, `المنتجات`, `مصنع منتج جديد`, `مساعد الردود`), `App.tsx` wired for all routes.
- **Verified checks in this session:**
  - `tsc --noEmit` exit 0, `vite build && esbuild server.ts ... && node scripts/verify-build.mjs` exit 0.
  - `GET /api/health` (degraded): `200 {"ok":true,"buildId":"midad-p1-dev","projectId":"","firestoreDatabaseId":"midad-check-db","credentials":"missing"}`.
  - `GET /api/editions/does-not-exist-999` (degraded): `503 {"error":"server credentials missing"}`.
  - `GET /api/order-status/MDD-INVALID`: `400 {"error":"صيغة كود الطلب غير صحيحة."}`.
  - `POST /api/discount/check` (degraded): `503 {"ok":false,"reason":"server credentials missing"}`.
  - `GET /api/download/not-a-valid-token`: `403 {"error":"الرابط غير صالح بعد."}`.
  - `POST /api/payments/checkout`: `501 {"error":"الدفع بالبطاقة غير مفعّل بعد على هذا المتجر.","provider":"none"}`.
  - `POST /api/assistant` (no `GEMINI_API_KEY`): `200` with `fallback: true`, Arabic fallback message, and SPA HTML `/p/some-slug` returns `200 hasRoot=true`.
  - Check 10 verbatim rules: `CHECK10_ASSISTANT_VERBATIM: true`, `CHECK10_COPILOT_VERBATIM: true`.
  - Check 5 discount integer math: fixed `10000` on `95950`, pct 15% `14392` on `95950`, inactive `0`, below min `0`, order code matches `^MDD-[A-Z0-9]{12}$`.
  - Signed download token unit check: `TOK_VALID: true`, `TOK_TTL_DAYS: 7.00`, `TOK_TAMPERED_NULL: true`, `TOK_EXPIRED_NULL: true`.
  - Check 8 live assistant (`gemini-helium`): 3 grounded questions passed (Arabic recommendation `/p/arabic-copy-guide`, refused to invent minute-level delivery time & pointed to WhatsApp, English comparison without inventing bundle contents) + fallback passed with 3 keyword-matched editions and WhatsApp.
  - Check 9 live copilot (`gemini-helium`): matched order `MDD-AB12CD34EF56` returned 3 distinct registers with real status `pending_review` & `959.50 EGP`; missing order `MDD-ZZZZZZZZZZZZ` refused to invent status.

## IN PROGRESS
- None.

## REMAINING
- **Single manual step (owner — required once for live Firestore reads/writes):**
  1. In Google Cloud Console for the Firebase project, create a service-account key for a service account with `roles/datastore.user`, paste the JSON into Render env var `FIREBASE_SERVICE_ACCOUNT_JSON` (or upload secret file at `SERVICE_ACCOUNT_FILE=/etc/secrets/firebase-service-account.json`).
  2. In Firebase Console → Firestore → Rules, replace `OWNER_EMAIL_HERE` in `firestore.rules` with the verified owner Google email (lowercase), paste `firestore.rules`, and click **Publish**.
- **NOT TESTED in this container (requires live Firestore credentials + `playwright`):**
  - Live Firestore edition 404 check (Check 2 live path).
  - Live anon order creation, price-tampering rule rejection, and order status read rules (Checks 3, 4, live rule side of 5).
  - Live order lifecycle approve / request-proof / reject / deliver / refund / reissue-link + live download increment (Checks 6, 7).
  - Headless browser layout/overflow/lightbox checks at 360px, 390px, and 1280px (`playwright` is not installed here; Checks 1, 12).
  - Card payment live charge + refund (keep `settings.cardEnabled = false` until Paymob/Stripe live test passes).

## REQUIRED / OPTIONAL ENV VARS (Render)
- Required: `FIRESTORE_DATABASE_ID`, `FIREBASE_PROJECT_ID`, `FIREBASE_API_KEY`, `FIREBASE_AUTH_DOMAIN`, `FIREBASE_APP_ID`, `OWNER_EMAILS`, `FIREBASE_SERVICE_ACCOUNT_JSON` (or `SERVICE_ACCOUNT_FILE`), `GEMINI_API_KEY`, `DOWNLOAD_SIGNING_SECRET`, `APP_URL` / `SITE_URL`.
- Optional: `BUILD_ID`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIRESTORE_DATABASE_ID`, `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_APP_ID`, `VITE_OWNER_EMAILS`.
- Optional Card Adapter (only when enabling live card checkout): `PAYMOB_API_KEY`, `PAYMOB_INTEGRATION_ID`, `PAYMOB_IFRAME_ID`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`.

## EXACT NEXT COMMAND
```bash
FIRESTORE_DATABASE_ID=<your-named-db-id> FIREBASE_PROJECT_ID=<your-project-id> OWNER_EMAILS=<your-owner-email> DOWNLOAD_SIGNING_SECRET=<random-secret> npm run build && npm start
```
