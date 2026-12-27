# UVS Prime Production Configuration & Security Readiness

**Status:** Read-only repository audit, 2026-11-11. Production and staging configuration, infrastructure, provider accounts, database state, and runtime behavior were not inspected or verified. No `.env` file or credential value was read. No external service was contacted, and no API or Worker was started.

## Executive assessment

**Production launch is not established by this audit.** The repository contains sound controls in several areas, including role selection when `NODE_ENV=production`, environment-specific Razorpay configuration checks, database-backed sessions, admin authorization, request validation, and server-side provider credentials. However, the application does not consistently fail closed for production mode, database availability, or persistent media readiness. Readiness endpoints do not cover the separate Worker or important provider/database prerequisites; the in-process rate limiter is not shared across API instances; and some API paths log raw exception objects.

The findings below distinguish confirmed code behavior from deployment facts that cannot be verified without an approved staging review. They do not assert that any live environment is configured insecurely.

## Confirmed blockers and code-level launch risks

### 1. Production mode and startup are not uniformly fail-closed

- [`server/config.js`](../server/config.js) defaults an unset `NODE_ENV` to `development`. The requirement for an explicit `UVS_PROCESS_ROLE` is conditional on the parsed environment being exactly `production`; therefore an unset or misspelled deployment environment can avoid production-only role validation.
- [`server/index.js`](../server/index.js) starts listening without `DATABASE_URL`; it logs a warning, while `/api/health` and database-backed routes return unavailable. [`server/db.js`](../server/db.js) creates no Prisma client in that case. The API can therefore be process-live without being service-ready. The Worker does fail startup without a database client.
- `AUTH_JWT_SECRET` is required by config only when `NODE_ENV=production` **and** `DATABASE_URL` is set. Its configured value is checked for length (at least 32 bytes), not entropy. No secret value was inspected.
- `PAYMENT_MODE` is required, but production config accepts `mock`; mock payments are disabled in production, so the API may start with online checkout unavailable.
- Configuration validation is shared. The Worker parses API-oriented values and validates selected provider configurations too, including Razorpay credentials when Razorpay mode is selected. This can require unrelated settings/secrets on the Worker and weakens process-role least privilege.

**Before launch:** explicitly set and verify `NODE_ENV=production`, distinct `UVS_PROCESS_ROLE=api` and `worker`, a verified database target, and a randomly generated shared JWT signing secret for API instances. Make deployment health gates reject an API that is listening but not ready. Review which provider credentials the Worker truly needs and do not provide admin-setup or Storage credentials to it absent a role requirement.

### 2. HTTPS is not enforced for every production origin

- `FRONTEND_URL` is validated as an origin but accepts both `http:` and `https:` regardless of `NODE_ENV`.
- `PASSWORD_RESET_URL` allows local HTTP URLs in configuration parsing and is not required for application startup. Reset delivery is unavailable unless its URL and mail delivery are configured.
- The API appends localhost origins whenever `NODE_ENV` is not `production`; the development default above therefore also enables these origins when the environment is omitted.
- API Helmet headers are configured in [`server/index.js`](../server/index.js). The API CSP allows broad HTTPS image sources and does not provide the complete policy for a separately hosted static frontend. The repository's frontend rewrite configuration does not establish that the hosting layer supplies CSP or other security headers.

**Before launch:** use exact HTTPS frontend/API origins and HTTPS reset/public links; verify the deployed frontend's `connect-src`, image sources, and security headers at its actual host. Confirm TLS termination, forwarded scheme/host handling, webhook HTTPS endpoints, and browser preflight behavior in staging.

### 3. Multi-instance rate limiting is not shared

[`server/index.js`](../server/index.js) applies Express rate limits with the default in-memory store: a general API limit and stricter auth/admin limits. Counters are local to each API process and reset on restart. With multiple API instances, a client can receive a separate quota at each instance; this does not provide a deployment-wide authentication or abuse limit. No `trust proxy` setting is present in the API entry point, so the effective client IP behavior behind a reverse proxy/load balancer must also be verified. No account-level login lockout is evident in the reviewed authentication routes.

**Before launch:** configure a shared rate-limit store or enforce coordinated limits at a trusted gateway/WAF, establish correct proxy/IP handling, and verify limits across all API instances. Decide and document the production admin-login protections, including whether MFA or a compensating identity/gateway control is required; the inspected application admin login is password-based and contains no MFA challenge.

### 4. API error logging does not consistently redact exceptions

- The API error handler logs the complete Prisma initialization error and logs complete uncaught error objects for status 500 responses. Provider/database exception details can contain internal connection, query, or request metadata; centralized logging redaction and access/retention controls are not demonstrated in this repository.
- A shipment retry path logs a raw error object alongside the order number. Other provider adapters generally log reduced metadata, and the Worker startup path logs only an error name/code; logging behavior is not consistently bounded across processes.

This confirms unredacted exception-object logging paths, **not** that a particular secret has leaked. No logs or environment values were accessed.

**Before launch:** review every production log sink's access/retention, apply structured allowlisted fields and redaction for credentials, connection strings, authorization headers, personal/order data, and provider payloads, and verify with synthetic errors in staging. Avoid logging raw exception objects unless they are sanitized before serialization.

### 5. Health/readiness does not cover the separate Worker or release prerequisites

- API `/api/health` performs only `SELECT 1`; it does not verify migration compatibility, payment environment marker, storage readiness/connectivity, email/provider setup, or Worker liveness.
- The Worker has no HTTP health/readiness endpoint. Its startup connects to the database before scheduling jobs; ongoing job failures are logged, but a healthy API response does not establish that the Worker is running or processing work.
- The storage status reports adapter configuration, not bucket reachability. Incomplete/invalid Supabase Storage configuration can silently select local filesystem storage, and malformed Supabase URL validation is not surfaced as a configuration error. Local disk is not durable on ephemeral or multi-instance hosting.
- Email defaults to mock. Production Resend mode validates key and sender presence, but does not establish sender/domain approval or deliverability. Password-reset URL availability is checked when reset mail is requested, rather than required for startup. Unknown queued email outcomes have no separate operator reconciliation workflow; password-reset delivery has no automatic retry.

**Before launch:** define API readiness and independent Worker liveness/job monitoring; require the correct migration/payment marker state; verify a real staging bucket upload and persistence; configure and verify the intended production email sender and reset route; define operational handling for parked unknown email outcomes. Do not equate configuration-only status or mock previews with provider readiness.

### 6. Razorpay Live prerequisites remain conditional and unverified

- Config requires the selected Razorpay environment, capture mode, and matching credentials when `PAYMENT_MODE=razorpay`; production must use `RAZORPAY_ENV=live`, and inactive/test or legacy credential sets are rejected. Webhook verification uses the selected environment secret. Payment operations also check the database payment-environment marker.
- `PAYMENT_MODE=mock` is accepted in production, but does not enable mock checkout there. If live online payment is a launch requirement, selecting any other mode is a blocker.
- The current payment path only accepts captured payment evidence as success. An authorized-but-not-captured payment remains unresolved; the repository checklist/README records that the automatic capture call is disabled. Capture mode configuration alone does not demonstrate a working capture and reconciliation procedure.
- The API health check does not verify the payment marker. No Live credentials, merchant account, webhook, capture behavior, reconciliation procedure, or payment flow was checked in this audit.

**Before Live checkout:** approve the capture/manual-operations design and reconciliation path, verify the production database marker and required migrations, and complete authorized Razorpay Test/staging verification before any separately approved Live readiness check. This audit made no provider request.

## Items not verifiable without staging or owner evidence

The following are outstanding verification requirements, not claims about the deployed environment:

1. **Environment and process separation:** actual production/staging `NODE_ENV`, API/Worker roles, replica counts, single active Worker/scheduler, secret-store policies, assigned API port, signal delivery, shutdown grace period, and restart/alert policies.
2. **Database and recovery:** identity of production and staging databases; schema and migration ledger/checksums; payment environment marker; whether the previously documented pending `20261110170200_payment_outbox_worker_leases` migration has since been applied; historical `20261010150000_store_config` checksum discrepancy; current backups/PITR; successful isolated restore rehearsal; approved RPO/RTO and recovery owners. The backup/restore plan explicitly records these as unverified.
3. **Transport and browser policy:** deployed TLS certificates/redirects, exact frontend/API origins, frontend CSP/security headers, API `connect-src` and media source allowances, proxy behavior, callback registration, and browser CORS/payment/Google/storage behavior.
4. **Authentication and administration:** actual secret strength and distribution across API replicas; initial-admin setup completion/key removal; actual admin accounts and role assignment; production MFA or risk acceptance; account recovery and operator access controls.
5. **Traffic protections and logs:** gateway/WAF controls, shared rate-limit configuration, trusted proxy/IP behavior, log redaction and retention in the hosting platform, alert delivery, and access restrictions.
6. **Storage and email:** Supabase bucket existence/policies/limits and persistence across deployment; Resend sender/domain status, credentials, bounce/complaint monitoring, reset link behavior, and owner-approved response to uncertain delivery outcomes.
7. **Razorpay Live:** account/KYC readiness, Live key/webhook configuration, webhook delivery/retries, capture mode behavior, production marker, and reconciliation/operator approvals.
8. **Other external providers:** Shiprocket account/pickup/callback and COD policy if live shipping is enabled. `SHIPPING_MODE=shiprocket` can make real provider requests; staging must be isolated and explicitly authorized.

## Readiness checklist for separate API + Worker deployment

- [ ] Explicitly configure production environment and distinct API/Worker roles; confirm only one Worker scheduler is active.
- [ ] Configure the intended isolated database and required authentication settings on both processes; make API readiness fail deployment when the database is unavailable.
- [ ] Review role-specific configuration and minimize secrets supplied to the Worker.
- [ ] Restrict production browser origins to exact HTTPS origins; configure HTTPS reset/public URLs and frontend security headers at the actual static host.
- [ ] Use a shared gateway/store for abuse limits across API instances and validate client IP derivation behind the proxy.
- [ ] Establish redacted, access-controlled logging and alerting; exercise the rules using synthetic errors.
- [ ] Monitor API readiness and Worker process/job health independently.
- [ ] Reconcile the deployed schema/migration state and restore evidence before release; obtain separate authorization for any migration or recovery action.
- [ ] Verify persistent Supabase Storage in an isolated staging environment and avoid production local-disk fallback.
- [ ] Keep ordinary staging email mocked; separately verify sender/reset configuration and establish unknown-outcome operations before production email.
- [ ] Confirm payment mode, Live capture/reconciliation operations, environment marker, and webhook requirements before enabling Live checkout.
- [ ] Complete end-to-end staging verification for the intended separate-process topology. Do not claim production readiness from repository inspection or mock tests alone.

## Evidence and exclusions

This review inspected the three requested readiness documents and relevant code including [`server/config.js`](../server/config.js), [`server/index.js`](../server/index.js), [`server/worker.js`](../server/worker.js), [`server/worker-runtime.js`](../server/worker-runtime.js), [`server/worker-scheduler.js`](../server/worker-scheduler.js), [`server/db.js`](../server/db.js), [`server/auth.js`](../server/auth.js), [`server/auth-routes.js`](../server/auth-routes.js), [`server/admin-provisioning.js`](../server/admin-provisioning.js), [`server/payment.js`](../server/payment.js), [`server/payment-provider.js`](../server/payment-provider.js), [`server/razorpay-webhook.js`](../server/razorpay-webhook.js), [`server/email.js`](../server/email.js), [`server/order-emails.js`](../server/order-emails.js), and [`server/shipping.js`](../server/shipping.js).

No application code, tests, schema, migrations, deployment settings, or other documentation were changed. No `.env` file was read. No database, Supabase, Razorpay, email, shipping, or other external service was contacted. No API or Worker was started. No staging verification or production readiness is claimed.
