# Remaining Pre-Staging Production Readiness Audit

**Audit date:** 2026-11-11  
**Scope:** Repository source and the requested production, storage/email, CORS/proxy, email-client, staging-checklist, and README documentation. No `.env` file was read. No database or external provider was contacted. No API, Worker, or frontend server was started. No payment or email was sent. A later offline-only batch added one test to `server/payment-outbox.test.js`; no production code, schema, migration, or deployment setting was changed.

This report identifies remaining work; it does not certify staging or production readiness. “Can finish without staging” means the work can be implemented or decided using repository code/tests only. It does not authorize implementation or any external operation.

## Operator-reported status update — 2026-11-25

The project operator reports that Staging migrations 1–40 have been completed and verified, and that `PaymentDataEnvironment` row `primary` is verified as `test`. This was not independently verified during this update; no database connection, migration-ledger query, or marker query was performed. The November 11 F6 status below is retained as a historical evidence snapshot and is superseded only by this operator report. The historical StoreConfig checksum discrepancy remains unverified here.

## Reverified controls — not remaining code defects

- Production server entry points require an explicit valid `NODE_ENV`; production requires explicit API/Worker roles and database configuration. The Worker runtime rejects a non-worker role. See [`server/config.js`](../server/config.js), [`server/index.js`](../server/index.js), and [`server/worker-runtime.js`](../server/worker-runtime.js).
- Production frontend origins must be explicitly configured as HTTPS origins. The API CORS middleware uses exact matches, rejects disallowed origins with 403, and does not enable credentials. See [`server/config.js`](../server/config.js), [`server/http-security.js`](../server/http-security.js), and [`server/http-security.test.js`](../server/http-security.test.js).
- API CSP image sources are limited to the configured media origin; proxy forwarding is not trusted by Express by default. This does not configure the separately hosted frontend policy or establish the actual trusted hosting topology.
- Admin media status distinguishes Supabase from local storage, and unknown email-provider outcomes are not automatically retried. These controls do not address the remaining fallback and operator-workflow items below.

## Remaining findings

### F1 — Historical production local-fallback risk; fixed in current code

- **Evidence:** Previously, incomplete Supabase settings selected local storage. This is now changed in [`server/config.js`](../server/config.js#L307) and [`server/media-storage.js`](../server/media-storage.js): production reports unavailable and uses a no-write adapter; both upload routes also require explicit availability.
- **Severity:** High for production uploads on ephemeral or multi-instance hosts.
- **Status:** Implemented after explicit approval. Production config reports durable storage unavailable without failing API startup; production adaptive storage selects Supabase only when configured and otherwise returns a no-write unavailable adapter. Both binary upload routes require explicit availability; inline image-data writes are also rejected while unavailable. Supabase transport and unsuccessful HTTP responses return a generic 502 without exposing provider errors or falling back to local disk. Development/test local fallback remains available. Admin status/UI distinguish unavailable storage and disable file uploads. Existing image reads and stored URLs are unchanged. Final focused validation: **45 passed, 0 failed** across config, storage adapter, admin media, and UI status tests; isolated Admin Media UI test **1 passed, 0 failed** using installed Edge; Oxlint passed on all changed JavaScript files.
- **Can finish without staging:** Code-level policy and offline regression coverage are complete. Tests confirm missing/invalid production settings disable uploads, configured production settings select Supabase, runtime transport/HTTP failures return safe errors without local fallback, development/test retain local writes, unavailable admin upload endpoints fail safely, status reports persistence, and UI status disables uploads. Supabase behavior was tested only with a stubbed fetch; remote connectivity and bucket permissions are not verified.
- **Safe next action:** During approved isolated staging, verify the intended storage status, confirm a successful upload/read with valid staging Supabase configuration, and verify existing image URLs still load through the storefront.
- **Separate approval:** Already approved for implementation; staging/provider access remains separately approval-gated.

### F2 — Role-aware API/Worker secret validation implemented

- **Evidence:** [`server/config.js`](../server/config.js) applies Razorpay credential checks to API/combined roles only and requires the Shiprocket webhook token only outside Worker; shared payment-mode and conditional email/shipment checks remain. [`server/payment-outbox.js`](../server/payment-outbox.js) dispatches email notifications and `payment_success_shipment` jobs; [`server/order-notifications.js`](../server/order-notifications.js) dispatches email, mock WhatsApp, and browser notification channels. The Worker has no Razorpay request call path. The API calls Razorpay in [`server/payment.js`](../server/payment.js), sends password-reset and order emails, and creates shipments directly in [`server/routes.js`](../server/routes.js) and [`server/admin-routes.js`](../server/admin-routes.js).
- **Severity:** Medium (least-privilege and deployment-friction risk).
- **Status:** Implemented with explicit approval. `loadConfig` continues to require a valid shared `PAYMENT_MODE` for both roles; Worker no longer validates or retains Razorpay credentials/environment/capture settings. Shiprocket shipment credentials and pickup settings remain required in both roles when enabled, while `SHIPROCKET_WEBHOOK_TOKEN` is required and retained only outside Worker. Resend key/sender validation remains active for both roles when `EMAIL_MODE=resend`. API auth, frontend-origin, and media behavior are unchanged. Focused validation: `node --test server/config.test.js` passed **22/22**; Oxlint passed on both changed JavaScript files.
- **Can finish without staging:** Role-aware startup validation is implemented and covered by focused config regressions.
- **Safe next action:** During staging setup, scope secrets to the API/Worker roles as documented in [`api-worker-secret-policy-decision.md`](./api-worker-secret-policy-decision.md), and verify that both process environments use the same `PAYMENT_MODE`. This remains a deployment coordination requirement; the application does not compare separate process environments.
- **Separate approval:** No further implementation approval is needed for this change. Production secret distribution and database identity remain deployment decisions.

**Role-based minimum inventory (recommended deployment policy):**

| Process | Always required in production | Conditional provider configuration |
|---|---|---|
| API | `NODE_ENV`, `UVS_PROCESS_ROLE`, `DATABASE_URL`, `PAYMENT_MODE`, `AUTH_JWT_SECRET`, `FRONTEND_URL` | Razorpay selected credentials when `PAYMENT_MODE=razorpay`; Shiprocket credentials/settings and webhook token when `SHIPPING_MODE=shiprocket`; Resend key/sender when real production email delivery is enabled; Supabase media service-role key/configuration only for durable media uploads. |
| Worker | `NODE_ENV`, `UVS_PROCESS_ROLE`, `DATABASE_URL`, `PAYMENT_MODE` (same deployment value as API; non-secret mode consistency only) | Resend key/sender when Worker email jobs must deliver real mail; Shiprocket credentials and pickup settings when shipment outbox jobs must create shipments. No Razorpay credentials, `AUTH_JWT_SECRET`, Supabase media key, frontend origin, or Shiprocket webhook token. |

Worker email and shipment jobs can be configured independently. With email in mock mode, the delivery function produces a preview and the payment outbox parks that email outcome rather than delivering it. With shipping in mock mode, no real Shiprocket shipment is created. This inventory is a code-path recommendation, not evidence that any production deployment has the listed configuration.

### F3 — Unknown email outbox outcomes have a read-only operator review surface

- **Evidence:** [`server/email.js`](../server/email.js) treats provider HTTP 4xx rejection as confirmed unsuccessful, HTTP 5xx and network/timeout exceptions as unknown, and a successful HTTP response as confirmed success. [`server/payment-outbox.js`](../server/payment-outbox.js) persists unknown email delivery as `status=unknown`, `lastErrorCode=EMAIL_OUTCOME_UNKNOWN`, clears the lease, and does not select it for automatic retry. Confirmed unsuccessful outcomes return to `pending` with exponential backoff. The read-only queue in [`server/admin-routes.js`](../server/admin-routes.js) selects only unknown notification events from the previous 90 days and maps data to an explicit safe-field allowlist; [`src/AdminPayments.jsx`](../src/AdminPayments.jsx) displays that queue only to admins with the existing reconciliation permission.
- **Severity:** Medium; potentially High if transactional email is a required fulfillment/support control.
- **Status:** Read-only review queue implemented with the approved `paymentReconciliationEnabled` permission. Results include only event reference, order number, notification event type, unknown status, attempts, timestamps, and a fixed sanitized outcome code; arbitrary error strings and provider/customer/message data are not returned. Preview and shipment events are excluded. There are no state-changing controls, and outbox retry/quarantine code was not changed. Focused API tests: **2 passed, 0 failed**; outbox retry/quarantine regression tests: **13 passed, 0 failed**; isolated Admin UI test: **1 passed, 0 failed** using installed Edge because the configured Playwright Chromium binary was unavailable. Oxlint passed for changed JavaScript/JSX files.
- **Can finish without staging:** Read-only inspection is implemented. No provider or staging behavior was exercised.
- **Safe next action:** During staging, verify access using an authorized test administrator and review only synthetic or approved test events. Treat `unknown` as “delivery may have occurred”; require independently verified provider evidence and leave it parked when evidence is inconclusive. Do not add a retry/resend action without separate design and approval.
- **Separate approval:** No additional approval is needed for the delivered read-only queue. Any resolution, replay, resend, delete, or status-changing behavior still requires separate explicit approval.
- **Decision details:** See [`email-uncertain-outcome-operations-decision.md`](./email-uncertain-outcome-operations-decision.md).

### F4 — Staging email test sender implemented; real delivery remains unverified

- **Evidence:** [`server/email.js`](../server/email.js#L23) enables provider delivery only when `NODE_ENV === 'production'`, Resend mode is selected, and credentials are available; password-reset readiness uses the same gate at [`server/email.js`](../server/email.js#L261). The storage/email readiness document records that ordinary staging remains mock-only.
- **Severity:** Medium; blocks actual staged inbox/client verification of all six templates.
- **Status:** The separate one-shot sender is implemented in [`scripts/send-staging-email-test.js`](../scripts/send-staging-email-test.js), with mocked-fetch regression cases in [`scripts/send-staging-email-test.test.js`](../scripts/send-staging-email-test.test.js). Normal staging customer mail remains mock-only and the production Resend gate is unchanged. Actual staged delivery, remote asset loading, and client rendering remain unverified.
- **Can finish without staging:** The guarded mechanism and synthetic fixtures are present; provider delivery and client compatibility cannot be verified locally.
- **Safe next action:** With owner approval, use dedicated allowlisted test inboxes and staging-only credentials through the one-shot command, then verify Gmail/Outlook rendering. Never enable the command in production or use customer recipients.
- **Separate approval:** Required before any provider-connected test delivery.

### F5 — Razorpay capture behavior and manual reconciliation are not launch-verified

- **Original evidence (read-only audit, 2026-11-11):** `RAZORPAY_CAPTURE_MODE` is validated and persisted on [`PaymentAttempt`](../prisma/schema.prisma#L486), then compared against runtime configuration on the payment callback path; it does not initiate a capture. [`server/payment.js`](../server/payment.js#L142) issues `POST /orders` to create the provider order, while [`verifyRazorpayPayment`](../server/payment.js#L165) performs a `GET /payments/:id` and distinguishes captured, failed, and authorized results. No Razorpay capture request is added by this implementation.
- **Implemented behavior:** The verify route persists exact, verified authorization as `authorized`, retains order `paymentStatus: processing` and order status `pending`, and returns without success/fulfillment effects. `payment.authorized`, captured, and failed webhooks now use exact environment/order/payment/amount/currency checks and monotonic state handling; stale authorization/failure cannot downgrade a matching capture. A later matching capture uses the existing notification and shipment outbox. Authorized attempts block payment retry and expiry cleanup. Unpaid online orders no longer receive “order confirmed” email, WhatsApp, or browser notifications at checkout; COD confirmation behavior is unchanged. Admin [`GET /payment-reconciliation`](../server/admin-routes.js#L1683) now lists active and authorized attempts with safe selected fields under the existing permission gate; the UI labels authorization as “Authorized — awaiting capture.” No capture, capture retry, force-paid control, schema, or migration was added.
- **Offline verification (current status):** Focused offline tests and Oxlint were recorded as passing below. The updated database-backed `server/phase5.test.js` assertions were not run because the file imports `dotenv/config` and requires database integration; no `.env` or database was accessed.
- **Existing safeguards:** Webhook ingestion deduplicates provider event IDs per environment and quarantines payload-digest conflicts. Captured-payment recovery checks provider, environment, order ID, payment ID, exact amount and INR currency; it records unsafe-to-fulfil captures for manual review and avoids shipment creation. These are not a capture mechanism or an operator capture workflow. Existing focused tests include the authorized-state no-capture assertion in [`server/payment.test.js`](../server/payment.test.js#L140), operation-intent/unknown retry checks in [`server/payment-operations.test.js`](../server/payment-operations.test.js), duplicate/conflict tests in [`server/razorpay-webhook.test.js`](../server/razorpay-webhook.test.js) and [`server/payment-capture-recovery.test.js`](../server/payment-capture-recovery.test.js).
- **Severity:** High if online checkout is enabled.
- **Status:** Code portion implemented and focused offline tests/lint passed; staging remains unresolved. Razorpay Test configuration and account settings were not checked or used.
- **Remaining staging decision/check:** An authorized owner must confirm Test Mode account-side automatic capture for the exercised methods and perform controlled isolated Test transactions/webhooks. Keep online checkout disabled in staging until account-side automatic capture and webhook delivery are demonstrated; do not substitute application capture or retry.
- **Implementation scope:** See [`razorpay-automatic-capture-implementation-plan.md`](./razorpay-automatic-capture-implementation-plan.md). The implementation preserves order creation without capture parameters and adds no capture API. The Prisma string status and current evidence fields were sufficient; no migration is needed. Provider acceptance followed by a lost response remains inherently ambiguous and requires reconciliation.
- **Focused offline tests:** An earlier aggregate was **76 passed, 0 failed**; the later final focused run recorded **77 passed, 0 failed** across the payment, attempt-state, webhook, capture-recovery, admin reconciliation, maintenance, order-email, notification, and WhatsApp suites. The 77-test result supersedes the earlier 76-test result. Oxlint passed with no diagnostics on all changed JavaScript/JSX files. DB-backed route integration assertions in [`server/phase5.test.js`](../server/phase5.test.js) are updated and syntax-checked but intentionally not executed because they load dotenv and require a database.
- **Staging-only verification:** After the isolated staging database identity, payment marker, and required migrations are independently verified, use the already-configured Razorpay Test environment to create synthetic attempts. Verify account-side automatic capture, exact captured/authorized/failed states, signed webhook delivery and duplicate delivery, timeout/status-read recovery, admin visibility/permissions, and that authorized/unknown states do not confirm, notify success, reserve/fulfil incorrectly, or ship. Do not repeat credential setup or use Live credentials. No provider request or staging test was made in this implementation.
- **Separate approval required:** The Option A policy choice is approved. Staging database/provider access, Test Mode account-side capture verification, Admin reconciliation permission grants, and any Live-mode enablement remain separately approval-gated.

### F6 — Migration state, payment marker, and historical checksum require target verification

- **Evidence:** The current Prisma schema contains `PaymentDataEnvironment` and `PaymentOutboxEvent.lockToken` ([`prisma/schema.prisma`](../prisma/schema.prisma#L512), [`prisma/schema.prisma`](../prisma/schema.prisma#L682)); `lockToken` is introduced by [`20261110170200_payment_outbox_worker_leases/migration.sql`](../prisma/migrations/20261110170200_payment_outbox_worker_leases/migration.sql). The backup/restore plan records a historical `20261010150000_store_config` checksum discrepancy and says it was not revalidated.
- **Severity:** High.
- **Status:** Externally dependent; current database migration ledger, checksum, schema, and payment marker state are unknown.
- **Can finish without staging:** No, not the database-state verification or migration/recovery work. The SQL review and release plan can be prepared from the repository.
- **Safe next action:** Obtain owner-approved, read-only staging-target identity/schema/migration evidence; review the exact migration chain and rehearse it against a verified disposable restore. Keep the historical checksum discrepancy unchanged until original SQL/history is recovered.
- **Separate approval:** Yes, for any database access beyond an approved read-only review, backup/restore, marker provisioning, migration, or cutover.

### F7 — Durable side-effect marker and manual-review policy implemented

- **Evidence:** [`server/payment-outbox.js`](../server/payment-outbox.js) now conditionally persists `side_effect_started` under the current lock token before invoking notification or shipment work. The claim query never reclaims that status. Heartbeat exceptions latch local uncertainty; only a same-token successful renewal clears it. Confirmed retryable failures transition to `retry_pending`, while unknown outcomes are parked as `unknown`.
- **Status:** Code and offline regression coverage implemented without schema or migration changes. Notification fan-out and each Shiprocket request check the lease guard before starting, including shipment-triggered notifications. Existing owner-token completion/retry checks remain. The added read-only `/admin/outbox-manual-review` endpoint and Admin Payments section expose safe notification and stale shipment review items; existing email-review API remains available with its prior contract.
- **Verification:** Focused Node suites passed **51/51 tests** across outbox, order email, notification fan-out, WhatsApp, shipping, and admin review. Admin Payments Playwright test passed **1/1 using installed Edge**; the first attempt could not launch because Playwright Chromium was absent. Oxlint passed on all changed JavaScript/JSX files. No focused test timed out or hung.
- **Remaining risk:** A marker written immediately before a crash can park work that never reached the provider. A provider may accept a request while its response is lost; neither a database lock token nor this marker can determine that outcome or cancel an in-flight call. Do not replay a parked event without independently verified provider evidence. Delivery remains at-least-once for confirmed retryable failures, not exactly-once.
- **Safe next action:** In authorized isolated staging, verify lease/marker behavior and operator visibility with safe test mechanisms. Do not create real shipments or send customer notifications. See [`worker-lease-uncertainty-decision.md`](./worker-lease-uncertainty-decision.md).
- **Separate approval:** No additional implementation approval is needed for this F7 policy. Staging access and fault-injection still require separate authorization.

### F8 — Readiness and Worker monitoring depend on deployment controls

- **Evidence:** API [`/api/health`](../server/index.js#L51) performs `SELECT 1`; it does not verify migration compatibility, payment marker, storage connectivity, or Worker liveness. The Worker connects before scheduling in [`server/worker-runtime.js`](../server/worker-runtime.js#L16) and has no HTTP health endpoint.
- **Severity:** High for safe release gating; a live API process is not proof that the Worker or required schemas are ready.
- **Status:** Externally dependent. No monitoring, restart policy, probe configuration, alert delivery, or shutdown grace period was verified.
- **Can finish without staging:** Monitoring requirements and a runbook can be defined now; actual probes and signals need a deployment environment.
- **Safe next action:** Configure API readiness against its health response and independent Worker process/job monitoring; alert on repeated job failures, exits, stale work, and database health. Confirm the host’s signal delivery and grace period drain the Worker’s active cycle.
- **Separate approval:** Yes, for hosting/monitoring configuration. Any new application readiness contract should be separately reviewed.

### F9 — API rate limits are process-local; proxy IP behavior is topology-dependent

- **Evidence:** [`server/index.js`](../server/index.js#L36) creates rate limiters without a shared store. [`server/http-security.js`](../server/http-security.js#L38) explicitly disables Express proxy trust. The prior [rate-limit audit](./rate-limit-security-audit.md) confirms the default in-memory counters are per process.
- **Severity:** Medium, conditional on multiple API instances or limits intended to be deployment-wide.
- **Status:** Unresolved/externally dependent. Current default is safer against spoofed forwarded headers, but behind a proxy the limiter may see a shared proxy address; shared quotas are not implemented.
- **Can finish without staging:** The requirement and architecture choice can be decided now; actual proxy behavior and store availability cannot.
- **Exact owner decision:** State (1) the expected API replica count, (2) whether the existing limits are best-effort per process/IP or must enforce a deployment-wide quota, and (3) whether clients must be distinguished behind the hosting proxy. If multiple replicas need shared quotas, choose either a trusted gateway/WAF or an approved shared rate-limit store. If application IP limits must use end-client IPs, identify the exact trusted proxy hops/ranges and require the edge to overwrite untrusted forwarding headers. Keep Express proxy trust disabled until this topology is approved; never trust arbitrary `X-Forwarded-For`/`X-Forwarded-Proto`.
- **Safe next action:** Record those choices, plus fail-open/fail-closed behavior for any shared-store outage, then verify only the approved topology in isolated staging. Do not weaken limits or enable blanket proxy trust.
- **Separate approval:** Yes. This requires an infrastructure/provider choice and failure-policy decision.

### F10 — Raw exception objects were logged on several paths

- **Evidence:** The identified paths in [`server/index.js`](../server/index.js), [`server/shipping.js`](../server/shipping.js), [`server/maintenance.js`](../server/maintenance.js), [`server/routes.js`](../server/routes.js), and [`server/store-brand.js`](../server/store-brand.js) now pass errors through [`server/safe-log-metadata.js`](../server/safe-log-metadata.js). Only a bounded error code and valid HTTP status are allowlisted; exception messages, stacks, causes, and arbitrary fields are omitted.
- **Severity:** Medium. This confirms unbounded exception logging paths, not an observed credential leak.
- **Status:** Code-level sanitization implemented and covered by focused offline tests. Production log-sink redaction, access, and retention remain unverified.
- **Can finish without staging:** The identified code paths were addressed without changing control flow or API responses; sink verification still requires staging/operator access.
- **Safe next action:** Verify log-sink access and retention in staging; continue using allowlisted metadata for new exception logs.
- **Separate approval:** No separate approval for a surgical redaction change; staging log-sink policy still needs the operator’s approval.

### F11 — Frontend API URL build validation implemented; host-level HTTPS/CSP remain unverified

- **Evidence:** [`src/api/client.js`](../src/api/client.js#L1) still uses build-time `VITE_API_URL` as supplied and defaults to same-origin `/api`. [`vite.config.js`](../vite.config.js) now validates the URL only for the explicit `production-target` mode; [`package.json`](../package.json) exposes that mode as `npm run build:production-target`.
- **Severity:** Medium.
- **Status:** Build-time URL validation is implemented and verified offline. Production-target builds accept an unset URL (runtime same-origin `/api` fallback), `/api`, and absolute HTTPS URLs; they reject HTTP, malformed URLs, credential-bearing URLs, and unsupported/other relative forms with a generic error. Ordinary development, default production, and preview modes are not subject to this guard. `src/api/client.js` runtime behavior is unchanged and no API host is hardcoded.
- **Verification:** `node --test vite.config.test.js` passed **3/3 tests**; Oxlint passed on `vite.config.js` and `vite.config.test.js`.
- **Remaining staging work:** Ensure the hosting build uses `npm run build:production-target`; verify actual API/media origins, TLS termination, redirects, and deployed frontend CSP in staging. No hosting or deployment configuration was changed or tested.
- **Separate approval:** No further approval is needed for the implemented build guard. Hosting-owner approval is still needed for hosting changes and staging verification.
- **Decision details:** See [`frontend-api-url-https-policy-decision.md`](./frontend-api-url-https-policy-decision.md).

### F12 — Search indexing and canonical URL assets are incomplete or unverified

- **Evidence:** No `public/robots.txt` or `public/sitemap.xml` was found. [`index.html`](../index.html#L8) has generic site-wide description/social metadata but no canonical link; no dynamic canonical/meta management was found in the inspected frontend.
- **Severity:** Low to Medium (SEO/discovery, not an application security blocker).
- **Status:** Decision-dependent; no public domain, canonical host, or indexable-route policy is recorded. Existing generic description, Open Graph, and Twitter metadata are domain-independent. No canonical URL, sitemap, or `robots.txt` currently publishes indexing guidance.
- **Can finish without staging:** The route classes and metadata publication policy can be decided offline. Generating canonical URLs or sitemap entries requires the final public origin; actual crawl behavior must be verified on the deployed host.
- **Safe next action:** Until approved, do not add a canonical host, sitemap host entries, or permissive indexing directives. Confirm the final public domain and exact indexable storefront routes. Keep admin, authentication, account, reset, checkout, and other private/transactional routes out of the sitemap and mark them `noindex` where appropriate. Treat robots directives as crawler guidance, not access control.
- **Separate approval:** Yes, confirm the canonical public domain and indexability policy before publishing crawl assets or route metadata.
- **Decision details:** See [`seo-indexing-domain-policy-decision.md`](./seo-indexing-domain-policy-decision.md).

### F13 — Backup, restore, and provider verification remain external

- **Evidence:** [`production-database-backup-restore-plan.md`](./production-database-backup-restore-plan.md#L1) remains planning-only and identifies no demonstrated backup, checksum, archive validation, or restore rehearsal. The repository-only final review ([`database-backup-recovery-final-review.md`](./database-backup-recovery-final-review.md)) confirms the repo contains policy recommendations, not evidence of configured Supabase PITR, a current backup artifact, or successful recovery.
- **Severity:** High before any migration or production data change.
- **Status:** Remains externally dependent and unverified. No backup, PITR setting, or successful restore is claimed.
- **Can finish without staging:** Owners can decide backup ownership, retention, RPO/RTO, and recovery responsibilities. A rehearsal can avoid Production access if an authorized recoverable backup is already available, but the repository does not prove that prerequisite.
- **Safe next action:** Follow the finite prioritized tasks in [`database-backup-recovery-final-review.md`](./database-backup-recovery-final-review.md): approve ownership/policy, verify provider and hosting responsibilities through authorized operators, obtain a protected recoverable backup, and rehearse only in a verified disposable target. Reconcile migration/checksum state separately before any deployment or data change.
- **Separate approval:** Required for provider/hosting access, backup creation/export, database connections, customer-data copies, restore/migration operations, retention changes, or any production recovery/cutover.

## Phase A code-fix update (historical)

Only F10 was implemented as a production-code fix in that phase. The change replaces raw exception/provider error logging on the identified API, shipping, maintenance, route, and store-brand paths with allowlisted metadata. It does not change application responses, delivery behavior, or business logic. The sanitizer and focused tests use synthetic error data only. The later Batch 1 change added only an F7 regression test; it did not alter runtime code.

**Files changed:**

- `server/safe-log-metadata.js` — shared allowlist sanitizer.
- `server/safe-log-metadata.test.js` — sanitizer coverage for accepted and omitted metadata.
- `server/index.js`, `server/shipping.js`, `server/maintenance.js`, `server/routes.js`, `server/store-brand.js` — sanitized logging at the identified paths.
- `server/maintenance.test.js`, `server/shipping.test.js`, `server/store-brand.test.js` — focused assertions that failure handling remains intact and sensitive exception text is not logged. The shipping test supplies and restores the required synthetic pickup PIN to exercise the provider-request failure path without network access.

**Focused tests:** `node --test server\safe-log-metadata.test.js server\maintenance.test.js server\shipping.test.js server\store-brand.test.js` — **18 passed, 0 failed** on the final run. An initial run exposed a stale maintenance log assertion and missing synthetic shipping pickup configuration; both were corrected, and the same focused command then passed.

**Oxlint:** All changed JavaScript files — **passed, no diagnostics**.

**Intentionally not implemented in the original Phase A logging batch (historical snapshot only; later implementation status is recorded below):**

- F1 — at that time, awaiting the explicit approval later granted for the implementation recorded below.
- F2 — role-specific secret validation was unchanged in that batch; it was implemented later, as recorded in F2 above.
- F3 — that batch added no resend/reconciliation endpoint; the read-only review queue was implemented later, as recorded in F3 above.
- F7 — runtime lease/retry semantics were unchanged in that batch; durable side-effect and lease safeguards were implemented later, as recorded in F7 above.
- F11 — no build-time policy was implemented in that batch; the production-target URL guard was implemented later, as recorded in F11 above.
- F12 — no canonical URL, sitemap, or crawl directive was published without a confirmed public domain/indexability policy.

No Section B staging/provider-dependent work or Section C approval-dependent work was attempted. At that time, `http-security.test.js` printed four passing assertions but did not exit within 120 seconds; that historical result was not counted as passed. A later focused rerun on 2026-11-11 using `node --test --test-timeout=10000 server\http-security.test.js` exited successfully with **4 passed, 0 failed** in 337ms. The hang is not reproduced in the current Node runtime; no test-harness change was justified. No API, Worker, frontend server, database, or external provider was used.

## Accelerated pre-staging batch update

### Approved F1 implementation

- Production API config remains valid when Supabase media settings are missing or invalid, but reports storage unavailable and does not select local fallback.
- The production adaptive adapter is no-write when durable storage is unavailable; the local adapter itself refuses writes in production. Both media and store-logo upload routes require `uploadAvailable: true`.
- Admin JSON writes containing inline image data are also rejected while storage is unavailable, preventing image fields from bypassing the binary upload endpoints. Existing product image reads, stored URLs, and URL-based edits remain unchanged. Admin media, product, thumbnail, and branding file-upload controls are disabled when status is unavailable; Admin status does not return credentials.
- Offline coverage: production config, missing/invalid settings, development local fallback write, unavailable adapter, both admin upload routes, status safety, and existing image retrieval.
- Files changed for F1: `server/config.js`, `server/config.test.js`, `server/media-storage.js`, `server/media-storage.test.js`, `server/admin-routes.js`, `server/admin-media.test.js`, `src/media-storage-status.js`, `src/media-storage-status.test.js`, `src/useMediaStorageStatus.js`, `src/AdminMedia.jsx`, `src/AdminMediaUploader.jsx`, `src/AdminThumbnailUpload.jsx`, `src/AdminProducts.jsx`, `src/AdminSettings.jsx`, and `src/AdminProductFormQAPreview.jsx` (kept the preview fixture aligned with the status contract).
- Staging limitation: config readiness does not verify remote bucket existence/credentials/connectivity; actual upload/read and existing-asset routing still need isolated staging verification. No existing images were migrated or deleted.

### Implemented

- Added one offline regression test in [`server/payment-outbox.test.js`](../server/payment-outbox.test.js) for the existing transient lease-heartbeat failure behavior. A fake database client fails one heartbeat request; the test verifies the failure is logged and that current processing/lease behavior remains unchanged. No production code, retry delay, lease duration, owner-token logic, or side-effect behavior changed.
- F1 was not implemented in Batch 1 because approval was still outstanding at that time. The user subsequently approved and implemented it; see the current F1 finding and [storage-fallback-policy-decision.md](./storage-fallback-policy-decision.md).
- No changes were made to provider credentials, email delivery, payment logic, frontend build configuration, SEO behavior, schema, migrations, or hosting.

### Offline coverage review

| Area | Existing offline coverage found | Batch result / gap |
|---|---|---|
| Environment validation | [`server/config.test.js`](../server/config.test.js) covers production roles, required settings, conditional provider credentials, HTTPS origins, and secret-safe validation errors. | Current focused config suite passed; production storage-unavailable behavior is also covered. |
| Storage fallback | [`server/config.test.js`](../server/config.test.js), [`server/media-storage.test.js`](../server/media-storage.test.js), and [`server/admin-media.test.js`](../server/admin-media.test.js) cover local fallback, adapter status, and admin status. | Current focused suite covers production no-fallback, local development writes, route rejection, and existing image reads. Staging persistence/connectivity remains unverified. |
| Email outcomes | [`server/payment-outbox.test.js`](../server/payment-outbox.test.js) covers confirmed failure/retry, per-channel outcomes, unknown quarantine/no automatic retry, and preview parking; provider outcomes are normalized in [`server/provider-outcomes.test.js`](../server/provider-outcomes.test.js). | Current outbox test file: **13 passed, 0 failed**. |
| Worker shutdown and leases | [`server/worker-scheduler.test.js`](../server/worker-scheduler.test.js) covers drain/disconnect; outbox tests cover database-time leases, stale owners, reclaim after restart, and now one transient heartbeat error. | Scheduler was included in the earlier **43 passed** run. Current outbox run: **13 passed, 0 failed**. Prolonged heartbeat outage semantics remain unresolved. |
| Payment webhook signature/deduplication | [`server/payment.test.js`](../server/payment.test.js) statically covers Razorpay HMAC verification; [`server/razorpay-webhook.test.js`](../server/razorpay-webhook.test.js) covers duplicate event suppression and conflicting-body quarantine. | Coverage exists; neither file was rerun in this batch. Webhook event dedup tests do not replace provider-connected verification. |
| Security headers and CORS | [`server/http-security.test.js`](../server/http-security.test.js) contains exact-origin CORS, preflight, CSP, and proxy-trust tests. | Historical run hung after printing four assertions. The later focused rerun with a 10-second test timeout exited **4/4**, so the teardown issue is not currently reproduced; hosting behavior remains unverified. |
| Error log sanitization | [`server/safe-log-metadata.test.js`](../server/safe-log-metadata.test.js) tests allowlisted error metadata; focused shipping, maintenance, and store-brand tests cover log omission. | Previously **18 passed, 0 failed**; not changed or rerun in this batch. |

### Unresolved decisions and recommendations

- **F1 — Storage:** Implemented after explicit approval: production API stays available, but media uploads are disabled when durable Supabase storage is unavailable. Development local fallback and existing image URL reads remain unchanged. Staging verification remains.
- **F2 — API/Worker secrets:** Role-aware validation is implemented and covered by the focused config suite. The remaining task is deployment-time secret scoping and matching the non-secret `PAYMENT_MODE` value between roles; see [api-worker-secret-policy-decision.md](./api-worker-secret-policy-decision.md).
- **F3 — Email reconciliation:** The permission-gated, read-only review queue is implemented and covered by focused tests. Keep unknown outcomes parked; no resend/manual-resolution behavior is implemented or approved.
- **F7 — Lease uncertainty:** Durable side-effect markers, owner-token fencing, uncertainty parking, and manual-review visibility are implemented and covered by focused tests. The migration adds only nullable `lockToken TEXT`; this matches Prisma's optional `String?` field and the SQL field references in claim/heartbeat/completion/retry code and tests. At-least-once behavior and indeterminate provider outcomes remain inherent operational limits; database application and staging verification are pending.
- **F11 — API URL:** The `production-target` build-time HTTPS guard is implemented and covered by focused tests. Hosting must use that build mode and verify actual origins/TLS in staging.
- **F12 — SEO:** Existing generic metadata is domain-independent. The owner must approve the canonical HTTPS origin including www/non-www policy, public indexable routes and private/transactional exclusions, query/pagination canonicalization, and staging access-control/noindex policy before canonical URLs, sitemap entries, or robots directives are added.

### Exact validation for this batch

- `node --test server\config.test.js server\media-storage.test.js server\admin-media.test.js src\media-storage-status.test.js` — **40 passed, 0 failed** in the earlier batch; superseded by the later final F1 focused result of **45 passed, 0 failed** recorded above.
- Oxlint on all changed JavaScript/JSX files — **passed, no diagnostics**.
- `npm run build` — **passed**. Vite emitted a chunk-size advisory for a minified chunk over 500 kB; no build error occurred.
- `node --test server\payment-outbox.test.js` — **13 passed, 0 failed**.
- `npm exec -- oxlint -- server\payment-outbox.test.js` — **passed, no diagnostics**.
- No payment, provider, database, API, Worker, or browser-server tests were run. The earlier broader offline result of **43 passed, 0 failed** predates this batch and is not represented as a new run.

## Offline validation performed

Ran:

```text
node --test server\config.test.js server\media-storage.test.js server\payment-outbox.test.js server\worker-scheduler.test.js server\provider-outcomes.test.js
```

Result: **43 passed, 0 failed**. These tests use configuration fixtures, fake storage responses/clients, and worker scheduling fixtures; no database connection or external provider call was made. This run predates the Phase A logging changes; the changed paths were validated by the focused 18-test run above.

An initial combined run also included `server/http-security.test.js`; its four assertions printed as passing, but the Node test process did not exit within 120 seconds. That file is excluded from the 43-test result; investigate/retest its process teardown before relying on it in CI. No production service was started.

## Final consolidated status — authoritative

This section supersedes the earlier dated final lists and work-in-progress summaries in this audit. Findings above remain historical evidence; use [`final-pre-staging-consolidated-status.md`](./final-pre-staging-consolidated-status.md) for the current classification and ordered next actions.

**Verdict:** Not ready for staging database writes or deployment. The finite pre-staging gates are an owner-approved recovery policy, a verified recoverable backup and successful disposable restore, approved staging-target identity/migration evidence, and a provisioned isolated API/Worker environment. Do not infer completion from repository plans or local migration files.

**Code and offline tests supported as complete:** F1 production storage fallback protection; F2 role-aware API/Worker secret validation; F3 read-only unknown-email review queue; F7 outbox side-effect/lease safeguards and manual review; F10 safe exception logging; and F11 production-target frontend URL guard. F4's one-shot staging email sender exists and is mock-tested. F5 captured-only fulfillment and authorized-state handling are implemented with focused offline coverage. Local responsive email previews pass. These statements do not establish deployment, provider, database, or real-client behavior.

**Still required before staging writes or release:**

1. Approve recovery ownership, retention, RPO/RTO, and data-copy controls; establish a protected recoverable backup and complete a disposable restore rehearsal.
2. Obtain approved staging database identity/schema/migration-ledger evidence. The `20261010150000_store_config` checksum drift remains unresolved, and deployment state for `20261110170200_payment_outbox_worker_leases` remains unknown. Do not rewrite historical migrations or ledger records.
3. Provision and verify isolated API/Worker hosting, monitoring, secrets, HTTPS/origins, proxy/rate-limit topology, and payment environment marker.
4. During isolated staging, verify Supabase upload/read and existing image compatibility; Razorpay Test account-side automatic capture and webhook behavior; and approved synthetic email delivery plus Gmail/Outlook rendering.
5. Before production launch, independently verify production backup/PITR and recovery, migration compatibility, production secrets/monitoring/provider settings, and owner-approved rate-limit and canonical-domain decisions.

**Owner decisions:** staging ownership and permitted provider tests; database recovery operator/policy and disposable restore authorization; API/Worker hosting and secret distribution; F9 gateway versus shared-store behavior; Admin review permissions; dedicated staging mail recipients; and final canonical domain/indexable routes. SEO remains deferred until the domain and indexable routes are approved.

**Evidence boundaries:** No production Supabase backup/PITR setting or backup availability is verified; no disposable restore rehearsal is established; Razorpay Test success does not prove account-side auto-capture or staging webhooks; Gmail/Outlook are not directly verified; staging HTTPS, real origins, storage persistence, and API/Worker hosting remain unverified. The existing WordPress site and production database must remain protected. The previous `http-security.test.js` run printed assertions but did not exit; it is not counted as passed. Git status was unavailable because Git was not recognized.

Do not repeat completed code audits or test runs listed in the consolidated report absent a specific new failure or code change. No further general audit is recommended.
