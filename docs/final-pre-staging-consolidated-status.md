# UVS Prime — Final Pre-Staging Consolidated Status

**Review date:** 2026-11-11  
**Scope:** Updated from static repository inspection, read-only Supabase MCP project/migration metadata, 139 focused offline tests across 14 test files, and Oxlint. No `.env` file was read. No SQL, application table data, database connection, API, Worker, backup, restore, or payment/email provider operation was performed. The only remote access was read-only Supabase control-plane metadata.

## Operator-reported status update — 2026-11-25

The project operator reports that Staging migrations 1–40 have been completed and verified, and that `PaymentDataEnvironment` row `primary` is verified as `test`. This status was not independently verified during this update; no database connection, migration-ledger query, or marker query was performed. The November 11 findings below are retained as a historical evidence snapshot; their migration/marker “unknown” statements are superseded only by this operator report. This update does not establish resolution of the historical StoreConfig checksum discrepancy.

## Overall readiness verdict

**NOT READY for staging deployment or staging database writes.** Focused local tests and current source support the reviewed application safeguards, but isolated staging infrastructure, verified database recovery, target Prisma migration state, deployment configuration, and provider behavior remain unverified. No code change was indicated by this pass. This is a finite set of operational gates, not a recommendation for another general audit.

The strongest concrete blockers are:

1. No verified recoverable database backup or successful disposable restore rehearsal is established. Do not migrate or write to a staging target until the owner-approved recovery gate is satisfied.
2. The historical `20261010150000_store_config` checksum drift remains unresolved, and the deployed status of `20261110170200_payment_outbox_worker_leases` is unknown. Obtain approved target-specific evidence; do not edit historical migrations or infer deployed state from repository files.
3. There is no verified isolated staging deployment, database identity, API/Worker monitoring, HTTPS/origin configuration, or media-storage connectivity.
4. Razorpay Test Mode account-side automatic capture and webhook delivery have not been demonstrated in staging. Gmail and Outlook rendering have not been directly verified.

## Consolidated status

Each row has exactly one status. “Code/tests” describes repository evidence; it does not imply operational deployment or external-provider verification.

| Item | Status | Evidence and existing test record | What remains and impact |
|---|---|---|---|
| API/Worker process separation | STAGING REQUIRED | [`server/config.js`](../server/config.js), [`server/worker-runtime.js`](../server/worker-runtime.js), [`server/worker-scheduler.test.js`](../server/worker-scheduler.test.js), and [`production-configuration-checklist.md`](./production-configuration-checklist.md) document and test role separation, worker-only startup, sequential scheduling, and shutdown. Scheduler coverage was included in a documented 43-test run; the current exact standalone total is not established here. | Deploy exactly one API and one Worker in the isolated staging environment; verify process health, restart, signal delivery, shutdown grace period, and job execution. **Blocks staging verification.** |
| Worker lease, retry, and side-effect uncertainty safety | STAGING REQUIRED | F7 records 51/51 focused tests across outbox, notification, shipping, and admin review, plus 1/1 Admin Payments Playwright test. Static review found `20261110170200_payment_outbox_worker_leases/migration.sql` adds nullable `lockToken TEXT`, matching `PaymentOutboxEvent.lockToken String?` in [`schema.prisma`](../prisma/schema.prisma); [`payment-outbox.js`](../server/payment-outbox.js) uses that field for owner-token claim, heartbeat, completion, and retry fencing, and tests assert those predicates. | Static schema/code consistency is verified; database migration application is not. Verify target migration state before running the worker. At-least-once delivery remains; uncertain provider outcomes require manual evidence and must not be replayed automatically. **Blocks safe staging worker sign-off.** |
| Production storage fallback protection | COMPLETE | [`storage-fallback-policy-decision.md`](./storage-fallback-policy-decision.md) and F1 record production no-write behavior when durable storage is unavailable, no automatic local fallback, safe upload failures, and status/UI behavior. The final focused F1 record is 45/45 with 1/1 isolated Admin UI test; the earlier 40-test run predates final coverage and is superseded. | Implementation is complete. Remote bucket existence, permissions, upload/read persistence, and compatibility of existing image URLs still require staging verification. |
| API/Worker secret validation policy | COMPLETE | [`api-worker-secret-policy-decision.md`](./api-worker-secret-policy-decision.md), current role-aware checks in [`server/config.js`](../server/config.js), and F2 record 22/22 config tests plus Oxlint passing. Worker does not retain or validate Razorpay credentials; API safeguards remain. | Implementation and policy are complete. Configure and verify per-role secret distribution and matching non-secret `PAYMENT_MODE` in staging. |
| Unknown email-outcome review queue | COMPLETE | F3 in the readiness audit records 2/2 focused API tests, 13/13 outbox tests, 1/1 Admin UI test, and Oxlint passing. [`server/payment-outbox.js`](../server/payment-outbox.js) parks unknown delivery outcomes without automatic retry; Admin surfaces a safe read-only queue. | Verify permission and visibility with synthetic events in staging. No resend or status-changing control is approved or implemented. |
| Isolated staging email test sender | COMPLETE | [`scripts/send-staging-email-test.js`](../scripts/send-staging-email-test.js), [`scripts/send-staging-email-test.test.js`](../scripts/send-staging-email-test.test.js), and [`email-staging-verification-checklist.md`](./email-staging-verification-checklist.md) provide a disabled-by-default, allowlisted one-shot sender, six synthetic templates, dummy reset code, approved HTTPS assets, and mocked-fetch coverage. No execution count for this test file is recorded in the reviewed reports. | Code preserves normal staging mock mode and the production Resend flow. A staging owner must approve the test window and dedicated inbox/credential before any test delivery. **Actual email verification is staging-only.** |
| Razorpay automatic-capture handling and authorization state | STAGING REQUIRED | F5 records captured-only fulfillment, authorized/unresolved Admin visibility, monotonic webhook handling, exact evidence matching, and no application capture call/retry. The later final focused run is recorded as 77 passed, 0 failed; the earlier 76-test aggregate is superseded. | Owner must verify Test Mode account-side auto-capture for intended methods and signed webhook delivery in isolated staging. Authorized/unknown attempts must remain unpaid and unfulfilled. No Live activation. **Blocks online-payment staging sign-off.** |
| Safe exception logging | COMPLETE | Phase A in the readiness audit records 18/18 focused tests and Oxlint passing for the sanitizer and affected routes. | No further repository work identified. Do not expose raw exception/provider details in operational logs. |
| CORS, CSP, HTTPS, and proxy security | STAGING REQUIRED | Current code uses exact CORS origins, configured media CSP origin, and disabled proxy trust. `node --test --test-timeout=10000 server\http-security.test.js` exited successfully on 2026-11-11: **4 passed, 0 failed** (337ms). Earlier non-exiting output is historical and was not reproduced; no harness defect was established. | Verify actual frontend/API TLS, redirects, frontend CSP, media/API origins, CORS/preflight, and sanitized proxy headers in staging. **Blocks deployed security sign-off, not local test completion.** |
| Responsive email templates and local previews | COMPLETE | [`email-client-compatibility-audit.md`](./email-client-compatibility-audit.md) records 48/48 local Chromium width checks, 29/29 focused email tests, and Oxlint passing. | Local preview is not inbox rendering. Gmail/Outlook, image proxy/blocking, dark mode, delivered HTTPS assets, and client link behavior are unverified and must be checked in staging. |
| Database backup and recovery | BLOCKED | [`production-database-backup-restore-plan.md`](./production-database-backup-restore-plan.md) and [`database-backup-recovery-final-review.md`](./database-backup-recovery-final-review.md) are planning/review documents only. The read-only Dashboard attempt documented in [`supabase-production-backup-verification.md`](./supabase-production-backup-verification.md) could not inspect backup settings. This pass did not check backups or PITR through MCP. No current backup, verified archive, or successful restore is established. | An authorized owner must inspect backup/PITR settings and report sanitized values. Separately decide any required plan/configuration changes. Complete an approved disposable restore rehearsal before staging database writes/migrations. |
| Migration checksum and application state | BLOCKED | [`database-backup-recovery-final-review.md`](./database-backup-recovery-final-review.md), [`prisma/schema.prisma`](../prisma/schema.prisma), and local migration files establish repository contents only. Historical checksum drift for `20261010150000_store_config` remains unresolved; deployment state for `20261110170200_payment_outbox_worker_leases` is unverified. Supabase MCP identified project `UVSPRIME` (`awsmydslvxuujzetlptc`, `ap-southeast-1`, Postgres 17, `ACTIVE_HEALTHY`); its `list_migrations` result was empty. That result does not inspect Prisma's `_prisma_migrations` ledger or establish whether any repository Prisma migration was applied. | Confirm target identity and obtain approved read-only Prisma schema/ledger evidence. Recover the originally applied SQL before resolving checksum drift; determine lease migration state. Rehearse approved migration steps only on a disposable target. **Blocks staging release using the current schema and any migration.** |
| Production configuration checklist | DOCUMENTED | [`production-configuration-checklist.md`](./production-configuration-checklist.md) inventories roles, settings, and staged verification steps; this pass corrected statements contradicted by role-aware source about worker JWT/Razorpay requirements, production storage fallback, and lease-migration deployment status. | Configuration, secrets, process topology, monitoring, and provider settings must still be verified by authorized owners. **Operational setup blocks staging; checklist alone does not.** |
| Deployment monitoring/readiness (F8) | STAGING REQUIRED | F8 in the readiness audit notes API health only performs a database `SELECT 1`; Worker has no HTTP health endpoint. `worker-runtime.js` and scheduler tests verify startup/shutdown behavior, not deployed probes or alert delivery. | Configure API health checks and separate Worker/job monitoring, restart policy, alerts, and shutdown grace; verify them on the staging host. **Blocks operational staging sign-off.** |
| Rate-limit and client-IP topology (F9) | OWNER DECISION REQUIRED | F9 records per-process in-memory counters, default request-IP keying, and disabled Express proxy trust; current [`server/index.js`](../server/index.js) configures no shared store. | Owner must state API replica count and intended quota scope (per process/IP vs deployment-wide). For shared quotas choose trusted gateway/WAF or a supported shared store; decide store-outage behavior. If end-client IP is required behind a proxy, identify exact trusted hops/ranges and require the edge to overwrite untrusted forwarding headers. Keep proxy trust disabled until decided. **Required before multi-instance production; staging should verify the chosen topology.** |
| SEO/canonical domain (F12) | OWNER DECISION REQUIRED | F12 and [`seo-indexing-domain-policy-decision.md`](./seo-indexing-domain-policy-decision.md) show no canonical link, robots file, sitemap, or approved domain/route policy; [`index.html`](../index.html) contains only generic metadata. | Owner must approve one canonical HTTPS origin including www/non-www policy, public indexable routes, exclusions for private/transactional routes, query/pagination canonicalization, and staging access-control/noindex policy. Keep SEO deferred until then. **Does not block staging; required before publishing production crawl assets.** |
| Real staging email delivery/client rendering | STAGING REQUIRED | [`email-staging-verification-checklist.md`](./email-staging-verification-checklist.md) marks external client checks Not tested and limits the one-shot sender to exact allowlisted recipients. | With explicit approval, use the separate staging-only sender and synthetic fixtures, then verify Gmail and Outlook (including images and reset-link handling). **Blocks transactional-email staging sign-off; actual client coverage is a production-launch quality requirement.** |
| Staging storage, API/Worker hosting, and real origins | STAGING REQUIRED | [`storage-fallback-policy-decision.md`](./storage-fallback-policy-decision.md), [`cors-csp-https-security-audit.md`](./cors-csp-https-security-audit.md), and the configuration checklist explicitly separate offline evidence from remote connectivity and hosting. | Verify isolated Supabase storage upload/read and existing image URL routing; real HTTPS frontend/API/media origins; and API/Worker monitoring and process behavior. **Blocks staging sign-off for the corresponding features.** |

## Verification completed in this pass

- **Supabase MCP (read-only metadata):** project `UVSPRIME`, ref `awsmydslvxuujzetlptc`, region `ap-southeast-1`, status `ACTIVE_HEALTHY`, Postgres engine 17 (`17.11.0.003`). `list_migrations` returned an empty list. This only reports the MCP migration-history result; it is not evidence about Prisma's `_prisma_migrations` table, target-specific Prisma migration application, or backup/PITR state.
- **Focused tests:** `node --test --test-timeout=15000` with `server\config.test.js`, `server\http-security.test.js`, `server\media-storage.test.js`, `server\admin-media.test.js`, `server\payment.test.js`, `server\payment-attempt-state.test.js`, `server\razorpay-webhook.test.js`, `server\payment-outbox.test.js`, `server\provider-outcomes.test.js`, `server\email.test.js`, `server\order-emails.test.js`, `server\admin-email-outcomes.test.js`, `server\worker-scheduler.test.js`, and `server\safe-log-metadata.test.js`: **139 passed, 0 failed, 0 skipped**. These are local tests; they do not prove external provider or deployed behavior.
- **Lint:** `npm run lint` (Oxlint) exited 0 with **0 errors and 2 warnings**, both `react(set-state-in-effect)` in unchanged `src/App.jsx` at lines 875 and 890.
- **Production build:** not run. The repository Vite configuration calls `loadEnv(mode, process.cwd(), ...)`, which would read repository environment files; no isolated build invocation was established that honors the prohibition on reading `.env`.
- **Static migration check:** the lease migration adds nullable `lockToken TEXT`, consistent with `PaymentOutboxEvent.lockToken String?` and the worker's token-fenced SQL/tests. This is repository consistency only, not application evidence.
- **Changed files in this pass:** this consolidated report, [`production-configuration-checklist.md`](./production-configuration-checklist.md), and [`supabase-cli-backup-readiness.md`](./supabase-cli-backup-readiness.md). No application code, schema, migration, or tests were changed.

### Evidence conflicts and precedence

- Historical “Final lists” in [`remaining-pre-staging-readiness-audit.md`](./remaining-pre-staging-readiness-audit.md) still say F2, F3, F11 and other implemented items await decisions or implementation. They are superseded by the later finding-specific implementation and test records; the updated final summary below is authoritative.
- Older versions of the production configuration checklist incorrectly generalized API JWT/Razorpay validation to the Worker, described production local-storage fallback, and called the lease migration unapplied. Those claims are corrected in the current checklist; target Prisma migration application remains unverified.
- The prior CLI readiness recommendation implied that running Supabase CLI through `npx` was a Docker-free backup workflow. It is corrected to distinguish the official CLI workflow's local dependencies from the direct `pg_dump` alternative; neither CLI nor PostgreSQL tools are installed here.
- Earlier F1 and F5 aggregate counts (40 and 76 respectively) were superseded by later focused records of 45 and 77 passing tests. No broad suite was rerun for this reconciliation.
- An earlier `http-security.test.js` process printed four assertions and did not exit. The focused run with `--test-timeout=10000` subsequently exited 4/4; no harness defect is established.
- Git status was unavailable because the `git` executable was not recognized. Repository cleanliness is unknown; no changes were reset or discarded.

## Remaining work in execution order

### A. Must complete before staging database writes or release

1. Obtain owner approval for the isolated staging environment, named database/recovery operators, allowed provider tests, and protection boundary: the existing WordPress site and production database remain untouched.
2. Agree backup ownership, retention, RPO/RTO, access controls, and recovery authority. Through authorized operators, establish that a protected recoverable backup exists and complete a successful restore into a separate disposable target before staging database writes or migrations.
3. Obtain approved, read-only staging database identity/schema/migration-ledger evidence. Reconcile the StoreConfig checksum only after the original applied SQL is recovered; establish the actual deployment status of the worker lease migration. Do not edit historical migration files or migration records.
4. Select the staging hosting topology and provision distinct API/Worker roles, isolated staging database identity, required staging secrets, matching `PAYMENT_MODE`, and monitoring/restart/shutdown controls. Keep normal staging email in mock mode.
5. Confirm hosting uses the production-target frontend build. Owner decides F9 replica count, desired quota scope, gateway/WAF versus shared store, proxy trust boundary, and outage behavior. Owner also decides F12 canonical HTTPS origin, indexable/excluded routes, query/pagination rules, and staging noindex/access control; keep crawl publication deferred until approved.

### B. Must verify during isolated staging

1. Confirm API/Worker startup, probes, logs, restart behavior, graceful shutdown, job health, and the applicable rate-limit/proxy topology.
2. Verify HTTPS certificates, HTTP redirect/rejection behavior, frontend/API/media origins, frontend CSP, API CORS/preflight, and proxy-header sanitization. The earlier security-test hang was not reproduced by the later timeout-bounded 4/4 run; investigate again only if it recurs.
3. Verify Supabase Storage status, upload/read persistence, and existing product-image URL compatibility. Do not migrate or delete existing files as part of this verification.
4. Exercise Razorpay Test Mode only after isolated database identity, migration state, and payment marker have been established. Verify account-side auto-capture, matching captured-only fulfillment, signed/duplicate webhooks, and non-fulfillment for authorized/unknown states.
5. With owner approval, send only synthetic messages through the staging-only one-shot email command to dedicated allowlisted test inboxes. Verify the six templates and remote approved assets in Gmail and Outlook; retain redacted evidence only.
6. Exercise Admin permission/status surfaces and worker/outbox review using synthetic events. Do not replay uncertain work without independently verified provider evidence.

### C. Must complete before production launch

1. Close staging findings and obtain owner sign-off for deployment topology, secrets, monitoring, TLS/origins, storage durability, and all enabled provider paths.
2. Establish production backup/PITR availability and retention from the provider, maintain an independent protected backup policy, and demonstrate a restore/recovery procedure with measured RPO/RTO. Keep production database restore/cutover separately approval-gated.
3. Verify production target migration history and schema compatibility. Resolve historical checksum drift from the actual original applied SQL; approve the worker lease migration state and deployment sequence. Never rewrite historical SQL or ledger entries to force a match.
4. Verify production API/Worker configuration and least-privilege secrets without sharing database or provider credentials unnecessarily. Set provider modes and webhook settings deliberately.
5. Decide the production rate-limit/client-IP topology for the selected replica count. Confirm health/readiness, Worker alerts, recovery ownership, and operator procedures.
6. Only after separate approval, configure and verify Live provider accounts, webhook endpoints, production email delivery/sender, and production media storage. Razorpay Live activation and production account changes are not part of this review.
7. Decide public canonical domain and indexable routes before publishing SEO canonical/sitemap/indexing assets.

### D. Optional post-launch improvements

- Improve shared rate-limit observability or introduce a shared store if the approved gateway/topology makes it useful.
- Expand automated client-rendering coverage after initial Gmail/Outlook verification.
- Revisit non-critical SEO enhancements after domain and route approval.

## Decisions requiring owner approval

- Staging ownership, environment isolation, database identity access, provider test window, and whether staging shipment creation is permitted. Shiprocket mode can make real provider requests; leave it mock unless explicitly authorized.
- Backup/recovery operator, source and destination of backups, retention, privacy controls for restored customer data, RPO/RTO, and restore/cutover authority.
- Hosting topology, number of API instances, API/Worker secret distribution and monitoring, and F9 gateway/shared-store/outage behavior.
- Permission grants for Admin reconciliation/manual-review surfaces.
- Dedicated staging email inboxes, test credential/sender, approved asset URLs, and client/device coverage.
- Canonical public domain and indexable routes. SEO remains deferred.
- Any production provider activation, production database operation, migration, or cutover requires separate approval.

## Explicitly do not repeat

- Do not repeat completed code reviews or focused test runs for F1, F2, F3, F7, F10, or F11 without a specific new failure or code change.
- Do not repeat Razorpay Test credential setup or the prior Razorpay implementation audit. Only the separate isolated staging verification remains; no Live activity.
- Do not reopen responsive email local-preview work as a substitute for Gmail/Outlook verification.
- Do not repeat completed storage-fallback policy, secret-policy, email-outcome queue, or SEO-defer decisions.
- Do not claim backup/PITR, migration deployment, provider behavior, staging HTTPS/origins, or real client rendering as complete without new operational evidence.
- Do not access or modify `.env`, production services/databases, the WordPress site, external providers, migration history, hosting, or DNS as part of this report.

## Final checklist

- [ ] Owner-approved isolated staging environment and protection boundary.
- [ ] Verified recoverable backup and disposable restore rehearsal before staging database writes/migrations.
- [ ] Approved staging DB identity, migration ledger, StoreConfig original SQL/checksum resolution plan, lease migration status, and payment marker.
- [ ] Separate API/Worker hosting, monitoring, secrets, health, restart, and shutdown verified.
- [ ] HTTPS/origins/CSP/CORS/proxy and rate-limit topology verified.
- [ ] Supabase storage upload/read and existing-image behavior verified.
- [ ] Razorpay Test account-side auto-capture and webhook behavior verified; captured-only fulfillment confirmed.
- [ ] Approved test-only email delivery and Gmail/Outlook rendering verified.
- [ ] Production backup, migration, provider, rate-limit, and canonical-domain decisions closed before launch.

**Conclusion:** Close the finite database/recovery and migration gates before staging writes; then verify the isolated hosting and provider paths in staging. Production launch requires a separate set of operational approvals and evidence. No general follow-up audit is recommended.
