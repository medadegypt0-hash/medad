# MIDAD Progress Log (`feat/midad-merged`)

Last updated: 2026-12-25
Branch: local AI Studio workspace (no `.git` directory present in container)
`src/components/AuthGate.tsx`: untouched.
No push, publish, deploy, or Firestore deletion was performed from this environment.

## DONE (Phases 1 → 7 + Final Build Pass Complete)
- **Build & Lint Verification**: `npm run build` (`vite build && esbuild server.ts ... && node scripts/verify-build.mjs`) and `npm run lint` (`tsc --noEmit`) both pass with **zero errors**.
- **Phase 1 — Safe Sales**: S3 SigV4 persistence + Firestore `edition_files` / Cloudinary delivery (removed broken `resolveSafeDeliveryFile` fallback), server-only order creation & totals, `/api/order-done/:code`, locked `firestore.rules`, production guards for `FIRESTORE_DATABASE_ID` and `DOWNLOAD_SIGNING_SECRET`.
- **Dead Duplicates & Build Blockers Removed**: Deleted duplicate `apiCreateOrder`, `company-ai8/9/10.ts`, `server/ownerStudio (2).ts`, `src/components/studio/OwnerStudioView (2).tsx`, and moved `server/engine.ts/index.ts` → `server/engine/index.ts`.
- **Physical Clothing vs Digital Editions**: Added `physical` product type (`"ملابس"`), `shipping` delivery kind, `CLOTHING_SIZES` (`S`–`3XL`), required size selection on product & checkout pages, and owner-only migration endpoint `POST /api/studio/migrate-physical`.
- **Draft Hygiene & Flagship Digital Edition**: Added Arabic dedupe + zero-price draft rejection in `engine-core.ts`, `POST /api/studio/cleanup-zero-drafts`, and `POST /api/studio/seed-flagship` for «دفتر ميزانية البيت ٢٠٢٧» (`home-budget-planner-2027`, 199 EGP, real generated Arabic PDF stored in `edition_files`).
- **Storefront, Catalog, Tracking & Policies**:
  - Removed decorative cart; kept direct «اشترِ الآن».
  - Persisted wishlist in `localStorage` (`medad_wishlist_v1`) with cross-tab `storage` sync.
  - Added `/products` catalog page (Arabic normalized search, category/type/size/price filters, sort, pagination, empty-state category buttons).
  - Added `/track` order tracking page (status timeline, size/governorate, digital download + phone-verified link regeneration).
  - Replaced `msweq.com` hotlinks and garbled preview images with clean local assets in `/public/images/`.
  - Expanded `/returns`, `/shipping`, `/terms`, `/privacy`, and `/support` with legal identity fields from `settings`.
  - Added `/robots.txt`, `/sitemap.xml`, server-side meta/JSON-LD injection, and client `applyDocumentSeo`.
  - Added 20s AI assistant timeout with clean fallback, retry button, and WhatsApp CTA.
  - Added 2s loader delay, 5-minute keep-warm health ping, `/public/offline.html`, SW v3 caching, and non-blocking `InstallAppBanner` hidden on checkout/done/studio routes.
- **Studio Management**:
  - Added `/api/manager/actions|mode|kill|spend-limit` backend + inline spend limit editor and error feedback in `TodayView`.
  - Added Arabic search, sort, bulk status bar, zero-price publish block, Amun Studio handoff link, and maintenance buttons in `ProductsListView`.
  - Added test-order badge/delete/hide toggle, date range filter, size/governorate, and UTF-8 BOM courier CSV export in `OrdersQueueView`.
  - Added Egyptian legal identity fields in `SettingsView` and draft listing in `EditionFilesView`.
- **Phases 2 → 7** (previously completed): AMUN intake, Paymob adapter (`cardEnabled=false`), Channels matrix, AI Sales Manager, TOOT outbound client, and generator flag.

## IN PROGRESS
- None locally.

## REMAINING (Live Cloud / Owner Actions)
This container has no `.git` remote, no Render API credentials, and no live Firestore service account, so the following steps could not be executed here:
1. Push changes to `medadegypt0-hash/medad` (`main`) and verify Render deploy `srv-dck523c0916s73cmnr90` (`https://medad-5xq1.onrender.com`).
2. After the new server is live, sign in to `/app/products` and run:
   - `POST /api/studio/migrate-physical` (migrates supplier items to `"ملابس"`).
   - `POST /api/studio/cleanup-zero-drafts` (deletes empty 0.00 EGP drafts).
   - `POST /api/studio/seed-flagship` (publishes «دفتر ميزانية البيت ٢٠٢٧» with its real PDF).
3. Fill contact & legal identity fields in `/app/settings` (WhatsApp, support email, legal name, commercial register, tax ID, return address).
4. Publish `firestore.rules` only after the new server is live.
5. Keep `settings.cardEnabled = false` until a live Paymob charge + refund test passes.
6. Verify the live buyer flow on `https://medad-5xq1.onrender.com`.

