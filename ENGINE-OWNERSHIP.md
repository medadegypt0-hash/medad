# Ownership map — one capability, one owner

Four tools, one database, no capability written twice. This is the map the code now follows.

| Capability | Owner | Where it lives | The other tools must stop |
|---|---|---|---|
| Product generation (content, cover, PDF, buyer edit link, KDP/Etsy factories) | **AMUN** | `amun-1.onrender.com/app/studio-v2` | MIDAD's own factory `/api/generate/product` now answers `410 FACTORY_MOVED_TO_AMUN` unless `MIDAD_FACTORY=on`; its "مصنع منتج جديد" tab is gone. TUT Radar's in-browser product studio stays only as a campaign brief generator, not as a product factory. |
| Listing and storefront | **MIDAD** | `products` → `editions` → `/p/:slug` | AMUN's store routes were removed tonight (`/editions`, `/library` redirect to the studio). AMUN's only write into the store is `POST /api/ingest/product` with `x-amun-key`. |
| Pricing | **MIDAD** | `products.priceEGPMinor / priceUSDMinor`, `settings.currencyMode`, `settings.rateUSDToEGP` | AMUN may *suggest* a price when it publishes; the store's stored price is the record. TUT Radar's landed-cost maths is advisory research, never a store price. |
| Demand research | **TUT RADAR** | `app.tootegypt.com` (`/api/research/early-signals`, `/scanner`, `/demand`) | MIDAD keeps no research surface; it only reads signals. AMUN keeps no market research. |
| Social publishing | **الناشر** (AMUN module) | `/app/publisher` | The **queue** now lives in MIDAD's `social_queue`; the engine only writes an item there. الناشر publishes after the owner approves; nothing else posts. |
| Payments | **MIDAD** | `server/payments.ts`, InstaPay / Vodafone Cash + receipt upload + owner approval; card adapter returns `501` until a Paymob/Stripe key exists | AMUN has no checkout. TUT Radar's Paymob/Stripe code is for its own plans and is not the store's money path. |
| Orders, delivery, refunds | **MIDAD** | `orders`, `POST /api/orders/:code/*`, signed download tokens | Nobody else writes order state. |
| Analytics | **split by fact** | MIDAD: what sold, what was returned. TUT Radar: what the market wants, prices. AMUN: what was made and which lessons were learned | No tool recomputes another's numbers. The engine records one `engine_decisions` document per run with the reason it acted. |
| The database | **MIDAD** | Firestore `gen-lang-client-0198442736` | AMUN keeps its own `confident-reach-5t8c4` for studio documents only; it is not the store of record and every other tool reaches the shared data through MIDAD's HTTP API, never a second copy. |

## Why MIDAD owns the database

Picked from what is actually reachable with the credentials that exist, not from preference:

- MIDAD runs with a **service account** and writes Firestore from the server: `/api/health` reports `credentials: "service-account"` and its product, order and settings reads are live.
- AMUN is on the **AI Studio Starter tier**: its server initialises Firebase by project id only (`Privileged Admin SDK APIs … intentionally omitted`), its writes happen from the browser under the owner's own rules, and the `publisher_posts` rules block was never published. It cannot be the shared store.
- MIDAD already holds the things the loop needs to change: products, editions, orders, settings.

## The loop

`server/engine.ts` in MIDAD, once per interval (default 60 minutes, max 1 draft per day):

1. **Read demand** — TUT Radar when a service key exists; otherwise MIDAD's own real orders; otherwise its seed catalogue (every signal records `source` and `evidence`).
2. **Pick one topic** — highest score not already used by a previous decision.
3. **Generate** — `POST {AMUN_FACTORY_URL}/api/factory/generate` with `x-factory-key`. If that is not configured, it saves the draft with the engine's brief marked `engineGeneration: "pending_amun"` and says so in the decision.
4. **Draft** — writes a `products` document with `status: "draft"`. Never `ready`, never `published`.
5. **Queue** — writes one `social_queue` item with `status: "awaiting_owner_approval"`.
6. **Log** — writes one `engine_decisions` document: the signal, the reason, every step's outcome, and the current blockers.

It never publishes a product, never posts to an account, and never spends.

## What still duplicates (not fixed tonight)

- TUT Radar still generates campaign copy in its own studio; الناشر also generates post copy. One of them should go.
- الناشر still keeps its own queue in AMUN's Firestore. The queue of record is MIDAD's `social_queue`; الناشر needs one change to read it there.
- MIDAD's `MakeProductView` still exists as a route; the tab is gone and the API refuses it.
