# UVS Prime Technical Architecture & Production Readiness Audit

**Audit date:** 2026-11-15  
**Scope:** Repository source, configuration, Prisma schema and migrations, existing operational documentation, and isolated local checks. This report does not certify any live environment.

## 1. Executive summary

UVS Prime is a single-repository React/Vite storefront and Express/Prisma API, with PostgreSQL as its application database. The source includes customer and admin workflows, inventory and order lifecycle controls, Razorpay and Shiprocket adapters, Hostinger SMTP email, Supabase-backed media storage, and a separate background worker.

The codebase has meaningful safeguards: server-side order and payment validation, database-backed sessions and role checks, signed/idempotent webhook processing, an outbox for durable follow-up work, strict production CORS origins, and a production media fail-closed policy. Local build, schema, lint, dependency, and database-independent backend tests largely pass.

**Production release is not established.** The Vercel configuration deploys the HTTP API as a serverless function, but does not deploy or schedule the persistent worker. The payment flow does not call Razorpay’s capture endpoint, large media request compatibility with Vercel is unverified, and production database/migration/recovery/provider state was intentionally not accessed. Phase 1 corrected the 10 failures from the previous isolated browser run; the full rerun passed, but this does not close the separate release gates.

## 2. Scope, evidence, and status key

This is a repository-level review. No `.env` values were read; no production or staging database was connected; no migrations or database writes were run; no email, payment, shipping, storage, or other provider was contacted; and nothing was deployed or pushed. Browser tests used synthetic fixtures and blocked external requests.

The status table uses only the requested status values:

| Area | Status | Summary |
|---|---|---|
| Architecture and project organization | PASS | Frontend, API, database, worker, QA, and operational documentation are identifiable. |
| Frontend stack and storefront | PASS WITH WARNINGS | React/Vite and custom CSS; no Tailwind dependency. Main bundle is large. |
| API and backend | PASS WITH WARNINGS | Express API exports a Vercel function handler; health is database-only. |
| Database schema | PASS WITH WARNINGS | PostgreSQL/Prisma schema validates locally; remote schema state is unknown. |
| Migration and recovery readiness | NOT VERIFIED | Historical checksum and pending-migration notes require target-specific verification; backup/restore evidence is absent. |
| Authentication and authorization | PASS WITH WARNINGS | Hashed passwords, DB-backed sessions, and admin roles; bearer token is stored in browser localStorage. |
| Commerce and order lifecycle | PASS WITH WARNINGS | Business flows are implemented and covered by tests, but real provider/database behavior was not exercised. |
| Razorpay payments | FAIL | No application capture request; capture/reconciliation behavior is not verified for the selected account. |
| Shiprocket shipping | NOT VERIFIED | Adapter and protected callbacks exist; account, pickup, callback, and COD behavior were not tested. |
| WhatsApp/browser-push provider delivery | NOT IMPLEMENTED | SMTP/email and in-app notices exist; WhatsApp and browser-push delivery remain mock-only. |
| Media storage and upload | NOT VERIFIED | Production no-local-fallback policy exists; remote bucket and serverless payload compatibility are unverified. |
| Security controls | PASS WITH WARNINGS | Exact CORS, API Helmet, input validation, and server-side credentials; frontend headers and distributed limits need review. |
| Background processing | FAIL | Worker is a separate persistent process; no Vercel worker or cron configuration is present. |
| Operations and observability | NOT VERIFIED | API health checks PostgreSQL only; worker/job liveness and alerting were not demonstrated. |
| Vercel deployment | FAIL | API/static routing exists, but scheduled worker execution and large uploads are unresolved. |
| Responsive and browser QA | PASS | After Phase 1 test/mock corrections, all 571 isolated browser tests passed. This is not a full accessibility or production certification. |
| SEO | PASS WITH WARNINGS | Base metadata, manifest, and favicon exist; canonical URLs, sitemap, and robots policy are absent. |
| Performance | PASS WITH WARNINGS | Production-target build succeeds; main minified chunk is 524.76 kB (154.05 kB gzip). |
| Dependency verification | PASS WITH WARNINGS | Offline production audit found no cached advisories; this is not a live registry scan. |
| Local verification | PASS WITH WARNINGS | Database-independent backend tests, production-target build, and the complete isolated browser suite pass; database/provider checks were excluded. |
| Overall production readiness | FAIL | Operational and code-level release gates remain open. |

## 3. System architecture

- **Frontend:** React single-page application built with Vite. The frontend defaults to the same-origin `/api` path, with `VITE_API_URL` available as a public build-time override.
- **API:** Express 5 application in `server/`. `server/index.js` exports the Express app for Vercel and starts a listener only for direct Node execution.
- **Database:** PostgreSQL accessed through Prisma Client. Schema and migration files are under `prisma/`.
- **Background worker:** Separate `server/worker.js` process runs scheduled expired-order cleanup and payment-outbox work.
- **Deployment:** `vercel.json` builds a Node function from `server/index.js`, builds static Vite assets, routes `/api` to the function, serves filesystem assets, then falls back to `index.html`.
- **External systems:** Supabase PostgreSQL/Storage, Razorpay, Shiprocket, Hostinger SMTP, and Google sign-in are represented in code/configuration. Live account behavior is outside this audit.

## 4. Frontend stack

The frontend uses React 19 and Vite 8, with component-level and global CSS. Tailwind CSS is **not** present in the inspected dependency manifest. The source includes storefront pages, product/catalog views, customer account/cart/checkout workflows, admin pages, API clients, reusable brand components, and synthetic QA fixtures.

The official logo fallback uses `/Brand/uvs-prime-logo-trimmed.png`. Its CSS preserves aspect ratio with `object-fit: contain`, and applies desktop/mobile maximum dimensions. The favicon is configured as `/favicon.png`; `index.html` also includes a web manifest and Apple touch icon.

The API client stores a bearer token in `localStorage`. This is compatible with the current bearer-token API but means an exploitable frontend script could access the token; frontend CSP/security headers should be configured at the static hosting layer.

## 5. Backend and API

The backend is a Node.js ES-module application using Express 5. Its code is organized around route modules, controllers, provider adapters, validation/configuration helpers, and focused Node tests. Request payloads use JSON body limits and Zod validation in sensitive business flows.

`/api/health` performs `SELECT 1` and reports database availability. It does not establish that the worker is running, migrations match the deployed code, media storage is reachable, or provider transactions are operational. The API can be live while required background work is stopped.

Production CORS is built from configured `FRONTEND_URL` origins, rejects an unlisted browser origin, and does not use a wildcard. Production origin validation requires HTTPS. API Helmet headers are applied to API responses; they do not automatically configure headers for the static frontend document.

## 6. Folder structure and key dependencies

| Path | Purpose |
|---|---|
| `src/` | React application, pages, admin modules, CSS, API clients, and frontend data/state helpers. |
| `server/` | Express API, controllers/routes, auth, payment/shipping/email/media integrations, worker, and Node tests. |
| `prisma/` | PostgreSQL schema, ordered migrations, seed/setup scripts. |
| `public/` | Static images, brand assets, favicon, manifest, and icons. |
| `qa/` | Isolated Vite configuration, synthetic fixtures, Playwright support and browser suites. |
| `scripts/` | Admin setup/recovery and bounded operational scripts. |
| `docs/` | Deployment, security, payment, migration, backup, email, and operational decisions/checklists. |

Key direct dependencies and declared versions include React/React DOM 19.2.8, Vite 8.3.5, Express 5.1.0, Prisma Client/CLI 6.12.0, Nodemailer 10.5.0, Zod 4.6.7, bcryptjs 3.0.2, express-rate-limit 8.1.0, Helmet 8.1.0, CORS 2.8.5, Multer 2.5.0, and Google auth library 11.3.0. Playwright 1.64.1 and Oxlint 1.81.0 are development tools. There is no separate backend package manifest; both frontend and server dependencies are declared in the root `package.json`. The manifest does not pin a Node.js `engines` range, so the deployment runtime should be explicitly selected and validated.

## 7. Database and Prisma schema

The Prisma datasource is PostgreSQL. The schema covers users, roles and permissions, authentication sessions/reset tokens, catalog products and variants, carts, orders and item snapshots, payment attempts, stock movements, webhook records, payment outbox events, returns/cancellations/refund reviews, shipment tracking, and in-app notifications.

`npx prisma validate` passed using a dummy local URL; no database was contacted. The schema provides durable structures for payment environment separation, webhook deduplication, stock/order lifecycle, and worker leases. Schema validity does not prove that a deployed database has those migrations applied.

## 8. Migration, backup, and recovery

Existing repository documents record historical uncertainty around the `20261010150000_store_config` migration checksum and deployment state of the payment outbox worker-lease migration. These are historical notes, not current database evidence. The deployed Prisma migration ledger, schema, payment-environment marker, backups/PITR, retention, RPO/RTO, and restore procedure were not inspected.

**Release gate:** obtain owner-approved, read-only target identity/schema/migration evidence; resolve historical checksum questions from the originally applied SQL; establish the lease migration state; and demonstrate a restore into a separate disposable target before any database-changing operation.

## 9. Authentication and authorization

The API uses bcrypt password hashing, signed bearer sessions backed by database records, token hashing for stored session identifiers, and role/permission checks for admin routes. Validation and rate limits exist for authentication and selected account operations. Admin setup/recovery paths are guarded and should only be used as controlled setup operations.

The frontend persists the bearer token in `localStorage`; a 7-day token lifetime is reported by the inspected client/auth flow. No browser cookie/HttpOnly session transport or admin MFA challenge was verified. Review token exposure, session lifetime/revocation expectations, password-reset delivery, and admin MFA or compensating controls before launch.

## 10. Commerce and order lifecycle

Storefront and admin flows cover catalog browsing, cart/checkout, order creation, inventory reservation/stock ledger updates, order status, customer order history, invoices, and administrative order operations. The backend recalculates order values and uses transactional/serializable operations in critical lifecycle paths; frontend totals are not the authority for order/payment decisions.

Tests use fake Prisma clients or mock APIs for much of this behavior. Database-backed integration tests were intentionally not run. Real inventory contention, transaction isolation, email/shipping side effects, and recovery from provider timeouts therefore remain unverified.

## 11. Payments, refunds, and reconciliation

The Razorpay integration separates test/live credentials, validates webhook signatures, scopes events to a payment environment, checks order/payment/amount/currency evidence, and uses idempotent persistence/outbox processing. Captured-payment evidence is required before marking an online payment successful. Authorized or ambiguous outcomes remain pending/processing and are surfaced for review.

No Razorpay capture API request was found in the application flow. `RAZORPAY_CAPTURE_MODE=automatic` is a validated configuration value, not evidence that the account is configured for automatic capture or that a capture occurred. Refund handling is a manual review workflow; provider refunds are not automatically issued. Confirm the capture policy and reconciliation process through an authorized isolated Test-mode verification before enabling live checkout.

## 12. Shipping and fulfillment

The Shiprocket adapter handles provider authentication, shipment creation/status processing, protected callback verification, duplicate handling, and shipment state transitions. COD and pickup settings are configurable. Provider calls and callbacks were not made, and account readiness, pickup location, COD settlement/fulfillment, webhook delivery, and retry behavior remain unverified.

The worker also processes queued shipment-related follow-up. A functioning API alone does not ensure these jobs are executed.

## 13. Email and other notifications

Hostinger SMTP is implemented with Nodemailer and uses SMTP configuration kept server-side. Email templates and exports are retained. The outbox records delivery outcomes and leaves ambiguous outcomes for manual review rather than blindly replaying them. No live SMTP connection or inbox delivery/client-rendering test was made.

In-app notifications are implemented. WhatsApp and browser-push provider modes are mock-only in the current configuration; reserved environment variable names do not enable live delivery. Treat these channels as unavailable until a provider implementation, security review, and isolated delivery verification exist.

## 14. Media and file handling

Media upload logic checks file signatures and uses Supabase Storage for durable production storage. Production behavior is designed to disable writes rather than fall back to local disk when durable storage is unavailable. Actual bucket existence, permissions, object persistence, and existing URL behavior were not tested.

The admin media API accepts raw bodies up to **100 MiB**, and video upload configuration also permits up to 100 MiB. Whether those request sizes work through the deployed Vercel function/platform path is **not verified**. Validate the applicable function/request limits before accepting uploads; direct-to-storage uploads or a smaller serverless-compatible flow may be required.

## 15. Security controls and gaps

**Present in source:** exact-origin CORS configuration, API Helmet headers, server-only integration credentials, password hashing, role checks, request/input validation, webhook authentication/signature verification, idempotency controls, and safe production storage fallback behavior.

**Needs production hardening or verification:**

- `express-rate-limit` uses an in-memory per-process store. No shared quota store is configured; `trust proxy` is explicitly disabled. Confirm how Vercel’s request path maps client IPs and whether limits are shared across function instances.
- The static frontend has no Vercel security-header/CSP rules in `vercel.json`. API Helmet does not set the static page’s CSP. Define and test frontend CSP, HSTS, and other static security headers at the hosting edge.
- Bearer auth tokens are stored in `localStorage`, increasing impact if an XSS issue is introduced. Review the tradeoff and harden frontend script policy.
- No production credentials, real provider responses, deployed headers, proxy behavior, or live attack surface were assessed.

## 16. Worker, scheduled work, and operational reliability

`server/worker.js` runs a persistent scheduler for expired-order cleanup and outbox work, with orderly signal handling and sequential job execution. This is required for reliable retries and follow-up work.

`vercel.json` defines no Vercel cron job or worker deployment. The API’s serverless function does not keep the worker scheduler alive. Deploy a separate persistent worker or an explicitly designed, reliable scheduled execution mechanism and independently monitor worker/job health. Do not assume Vercel’s API route provides this behavior.

## 17. Deployment and environment configuration

The root `package.json` has `start: node server/index.js`, `server`, and `worker` scripts. The API binds to the configured dynamic `PORT` when run directly. `.env.example` lists production placeholders for database/auth, Vercel/API origins, SMTP, Razorpay, Shiprocket, Supabase Storage, Google OAuth, and application settings; it does not contain production secrets. `PORT` is not used to bind a Vercel function.

The Vercel routing/build configuration covers static assets and API requests, but is incomplete for the application’s persistent worker requirement and potentially large uploads. Verify runtime compatibility, environment variables, build-time public `VITE_` values, server-only secret placement, function timeouts, database connection pooling, and worker separation in the actual deployment plan.

Some older readiness documents do not match current source behavior. For example, `docs/cors-csp-https-security-audit.md` and `docs/production-security-readiness.md` describe production-origin or implicit-environment behavior that differs from the current `server/config.js` and entry-point validation. Use the current code and most recent decision records as evidence, and reconcile stale guidance before using it as an operational runbook.

## 18. Responsive behavior and accessibility

Playwright responsive coverage uses 320, 390, 430, 768, 1024, and 1440 pixel viewports and synthetic fixtures. Document-level horizontal overflow checks cover customer and admin routes. After Phase 1 corrected the previous run’s QA mock and assertions, the isolated suite passed 571/571. The earlier mobile-navigation failures were selector mismatches against the accessible `Categories` trigger; they are now covered using the current drawer controls. This suite is not a full accessibility audit.

This suite is not a full accessibility audit. Keyboard-only operation, screen-reader behavior, contrast, reduced-motion behavior across all pages, and real-device rendering were not independently certified.

## 19. SEO and performance

`index.html` contains a title, description, Open Graph/Twitter metadata, favicon, Apple touch icon, and web manifest. No `robots.txt`, sitemap, or canonical URL was found. The SPA serves generic root metadata; dynamic route-level indexing/metadata behavior and canonical host policy are not verified.

The production-target Vite build succeeded. It reports a **524.76 kB minified main chunk (154.05 kB gzip)**, above the configured warning threshold. Consider route-level code splitting and defer non-critical admin/document tooling after confirming that business-critical flows remain unchanged. No real-world Core Web Vitals or search indexing check was performed.

## 20. Verification results and limitations

| Check | Result | Notes |
|---|---|---|
| Production-target frontend build | PASS WITH WARNINGS | Build succeeded; main bundle warning above. |
| Oxlint | PASS WITH WARNINGS | Exit code 0; two `react(set-state-in-effect)` warnings in `src/App.jsx`. |
| Prisma schema validation | PASS | Used a dummy local URL; no DB connection. |
| Offline production dependency audit | PASS WITH WARNINGS | Zero cached advisories reported; not a current registry audit. `npm ls --depth=0` succeeded. |
| Database-independent backend tests | PASS | 59 files; 354 passed, 0 failed. Eight DB-gated/integration files were excluded. |
| Responsive/browser suite | PASS | `npm run qa:e2e`: 571 total, 571 passed, 0 failed, using synthetic data and a network-blocking fixture. All 10 original failures also passed individually after correction. |
| Production database/migrations/backups | NOT VERIFIED | No database connection, migration, backup, or restore. |
| SMTP, Razorpay, Shiprocket, Supabase Storage | NOT VERIFIED | No provider calls or real credentials used. |

**Phase 1 follow-up (2026-11-16):** The 10 original browser-suite failures and their classifications/fixes are:

| Original failing test | Observed failure and root cause | Classification and Phase 1 resolution |
|---|---|---|
| `A05 Admin route /admin/payments loads with mock data` | The fail-closed fixture blocked `GET /api/admin/outbox-manual-review`; the generic admin route mock did not implement it. | Missing test mock. Added a synthetic empty collection response; the dedicated manual-review test retains its explicit non-empty override. |
| `P3H01 homepage hero carousel controls and CTA use mocked content` | CTA navigation worked. The test searched for a `QA Apparel` button, but product category filters are radios and require submitting with `Apply filters`. | Outdated/incomplete test interaction. Targeted the accessible radio and applied the filter, preserving the URL assertion. |
| `OR05 order status pending renders status and supported progress state` | Test expected progress name `pending`; UI milestone is `Ordered`. The inherited tracking fixture also represented an in-transit shipment. | Fixture/assertion mismatch. Cleared tracking for this order-status case and mapped `pending` to the displayed `Ordered` milestone. |
| `OR05 order status confirmed renders status and supported progress state` | Test expected progress name `confirmed`; UI milestone is `Ordered`. The inherited tracking fixture also represented an in-transit shipment. | Fixture/assertion mismatch. Cleared tracking and asserted the `Ordered` milestone. |
| `OR05 order status processing renders status and supported progress state` | Test expected `processing`; the inherited in-transit tracking fixture advanced the displayed milestone to `Shipped`. | Conflicting test fixture. Cleared tracking so the case isolates order status; assertion now checks the displayed `Processing` milestone. |
| `OR05 order status failed renders status and supported progress state` | `failed` is not a valid Prisma `OrderStatus`; the UI displays the supplied status label but does not emit the asserted `role=status` announcement. | Invalid fixture and outdated assertion. Kept coverage of the unsupported value by asserting the displayed label, without inventing an announcement or changing order logic. |
| `TR02 missing tracking details are reported without inventing shipment updates` | Expected explanatory sentence is absent; the UI instead announces `Tracking not available yet.` and shows the current order-next-steps copy. | Outdated assertion. Updated it to verify the existing copy and the absence of a tracking timeline. |
| `R-320 Customer mobile navigation opens, closes, and keeps search available` | `Open menu`/`Close menu` selectors did not match the `Categories` trigger and `Close categories` drawer; drawer navigation is named `Browse product categories`. | Outdated selectors. Updated checks to use the current accessible trigger, drawer navigation, Escape close/focus return, and visible search. |
| `R-390 Customer mobile navigation opens, closes, and keeps search available` | Same accessible-name mismatch as the 320px case. | Outdated selectors; corrected as above. |
| `R-430 Customer mobile navigation opens, closes, and keeps search available` | Same accessible-name mismatch as the 320px case. | Outdated selectors; corrected as above. |

**Files changed for Phase 1:**

- `qa/support/mock-api.js` — added the missing synthetic manual-review response for the general admin route smoke test.
- `qa/tests/homepage-admin-phase3.spec.js` — aligned the category-filter interaction with the radio control and required Apply action.
- `qa/tests/orders-reviews.spec.js` — isolated order-status checks from tracking fixtures; aligned milestone labels and tracking fallback text; corrected the unsupported `failed` status expectation; narrowed the cancellation locator.
- `qa/tests/responsive.spec.js` — aligned mobile navigation assertions with the accessible Categories drawer.
- `docs/UVS-PRIME-PRODUCTION-READINESS-AUDIT.md` — recorded Phase 1 findings, classifications, fixes, and verification.

No evidence identified an application defect, live backend/API integration failure, or browser/environment issue in the 10 original failures. The admin failure was isolated to a missing QA mock; the remaining failures were stale/incomplete assertions or fixture conflicts. All 10 corrected cases passed individually, including a current 10-test focused run (10 passed, 0 failed). The first full rerun exposed a strict-locator ambiguity in the cancellation assertion after tracking was isolated; narrowing it to the cancellation state fixed that assertion. The final `npm run qa:e2e` run passed 571/571. Database-independent backend tests passed 354/354 across 59 files, with 8 database-gated/integration files excluded. `npm run build:production-target` succeeded with the existing main-chunk size warning. Targeted Oxlint passed for the four modified QA JavaScript files. `npx prisma validate` reported the schema valid; no database was contacted. No application source, authentication, payment, database, schema, or migration files were changed.

One test-only fix was made during this audit: `server/gst-reports.test.js` now freezes the clock for its “last month” assertion, removing a current-date-dependent failure. The resulting isolated backend run passed 354/354 tests.

## 21. Prioritized actions and readiness decision

### P1 — Close before production

1. **Worker execution:** deploy/operate exactly one persistent worker or implement and verify an equivalent reliable scheduler; monitor job completion independently of API health.
2. **Payment capture/reconciliation:** verify the selected Razorpay account’s capture behavior and complete a controlled isolated Test-mode transaction/webhook. Keep online checkout disabled until authorized/captured and unknown-outcome handling is proven.
3. **Production state and recovery:** verify database target identity, migration ledger/schema, payment-environment marker, backup/PITR, and a separate disposable restore rehearsal. Confirm the historical checksum and worker-lease migration status.
4. **Media on Vercel:** verify actual serverless upload limits against the 100 MiB endpoint; redesign as needed before production media uploads.
5. **Provider readiness:** verify isolated SMTP delivery, Shiprocket callbacks/fulfillment, and Supabase Storage persistence before enabling the related production features.

### P2 — Resolve or explicitly accept before launch

6. **Security edge:** define static frontend CSP/security headers, evaluate `localStorage` bearer-token risk, and confirm HTTPS origins and browser policy at the deployed host.
7. **Rate-limit topology:** decide whether quotas must be deployment-wide; configure a trusted shared limiter or gateway as needed and verify client-IP handling behind Vercel.
8. **Browser suite:** Phase 1 corrected the missing mock and stale/incomplete assertions; the complete isolated suite passes. Production readiness remains separately blocked by the open P1 gates.
9. **Feature scope:** disclose that WhatsApp and browser push are mock-only; do not promise these channels as live capabilities.
10. **SEO policy:** approve a canonical domain and indexable-route policy; add appropriate canonical, sitemap, and robots behavior if required.

### P3 — Improve

11. Split the main frontend chunk and review the two lint warnings without changing critical workflow behavior.
12. Reconcile stale security/readiness documentation with current configuration code and pin/verify the production Node runtime.

**Issue count:** 0 P0 findings identified; 5 P1 release gates; 5 P2 findings; 2 P3 improvement items. Counts include both implementation gaps and operational evidence that was not available during this safe audit.

**Final readiness decision**

NOT READY FOR PRODUCTION
