# UVS Prime Production Configuration Checklist

Status: preparation only. No live configuration, provider, database, hosting, DNS, or WordPress changes have been made.

This checklist is based on the current `server/config.js`, API and worker entry points, provider adapters, Prisma datasource declaration, and README. It is not evidence that any production credential, provider account, database, migration, or host has been configured or verified.

## 1. Process deployment model

Deploy two persistent Node.js processes for the split architecture:

| Process | `UVS_PROCESS_ROLE` | Entry point | Responsibilities |
|---|---|---|---|
| API | `api` | `npm run server` | Express routes, Razorpay and Shiprocket webhooks, API health check, and existing request-triggered cleanup/outbox calls. No periodic scheduler. |
| Worker | `worker` | `npm run worker` | Database-backed expired-order cleanup and payment-outbox processing. No HTTP listener; sequential schedule begins 60 seconds after startup and then waits 60 seconds after each cycle. |

Set `NODE_ENV=production` for both production processes. Production configuration requires an explicit `UVS_PROCESS_ROLE`; valid values are `api`, `worker`, and `combined`. `combined` starts API and scheduled jobs together and is reserved for a controlled rollback. Only one scheduler deployment may be active: stop the dedicated worker before switching to `combined`.

Both processes use `loadConfig()`, but several checks are role-specific. In particular, production JWT and Razorpay credential checks apply to the API (or combined role), not the worker. The worker still requires valid shared settings and the provider configuration needed for its jobs; for example, Shiprocket credentials may be needed when shipment creation is enabled. The worker does not need an HTTP `PORT`, frontend CORS allowlist, Google sign-in, or media upload access. Verify any reduced environment set against startup validation before staging.

## 2. Environment variable inventory

“Required” below means required for the described production capability, not necessarily enforced by `loadConfig()` in every case. The API can start without `DATABASE_URL` but database-backed routes and health return unavailable; the worker refuses to start without a database client.

### Shared runtime and database

| Variable | Required/use | Classification | API / Worker |
|---|---|---|---|
| `NODE_ENV` | Set explicitly to `production` in production; use `staging` for staging. Razorpay environment selection depends on it. | Non-secret | Same environment value within each deployment environment. |
| `DATABASE_URL` | PostgreSQL runtime connection. Must target the intended isolated environment. Required operationally for both API and worker. | Secret | Same intended database target for API and worker. |
| `AUTH_JWT_SECRET` | At least 32 bytes. Required by configuration for the production API (and `combined` role); signs/verifies sessions. Rotating it invalidates existing JWT sessions. | Secret | Keep identical across all API instances. The dedicated worker role does not require this value in `loadConfig()`. |
| `PAYMENT_MODE` | Required by configuration: `razorpay` or `mock`. Production mock does not enable online payments; live checkout requires `razorpay`. | Non-secret | Same value in API and worker. |
| `SHIPPING_MODE` | `shiprocket` is required for real production shipping; mock shipping is unavailable in production. Defaults to `mock`, so explicitly select production behavior. | Non-secret | Same value in API and worker. |
| `EMAIL_MODE` | Defaults to `mock`; choose `smtp` to enable production email. | Non-secret | Same value in API and worker because both may process email-related paths. |
| `EMAIL_TEST_MODE` | Staging one-shot test sender only; must be exactly `true` to enable, otherwise disabled. Requires `NODE_ENV=staging` and `EMAIL_MODE=mock`; never enable in production. | Non-secret safety flag | Staging one-shot command only; do not set for normal API/Worker operation. |
| `EMAIL_TEST_RESEND_API_KEY` | Separate staging Resend credential used only by the one-shot test command. Do not reuse the production API key. | Secret | Staging test command only; not required by normal API/Worker email flows. |
| `EMAIL_TEST_FROM` | Verified staging-only sender identity. | Non-secret sender address | Staging test command only. |
| `EMAIL_TEST_ALLOWED_RECIPIENTS` | Comma-separated exact test inbox addresses; wildcard/domain matching is not supported. | Restricted configuration | Staging test command only; include only owner-approved test inboxes. |
| `EMAIL_TEST_ASSET_URLS` | Exactly three comma-separated HTTPS URLs, in order: original `/Brand/uvs-prime-logo.png`, then two approved synthetic product image URLs. URLs cannot contain credentials, query, or fragment. | Public URLs | Staging test command only. |
| `BACKGROUND_JOBS_ENABLED` | Deprecated compatibility setting. Omit for new deployments. If retained, it must agree with the role (`false` for `api`; `true` for `worker` or `combined`). | Non-secret | Prefer omitted in both. |

`DIRECT_URL` is accepted and validated by server configuration but is not declared as a Prisma datasource URL in the current schema; the runtime Prisma client uses `DATABASE_URL`. It is not a required API/worker runtime variable. Do not treat it as a migration authorization or substitute runtime connection without a separate reviewed change.

### API process settings

| Variable | Required/use | Classification | API / Worker |
|---|---|---|---|
| `UVS_PROCESS_ROLE` | Must be `api` for the API process. | Non-secret | **Must differ** from worker role. |
| `PORT` | Optional; defaults to `4001`. API binds to this port. Confirm the hosting platform’s assigned port is honored. | Non-secret | API only operationally; worker does not listen on a port. |
| `FRONTEND_URL` | Comma-separated, origin-only allowlist for CORS. Set to the exact HTTPS frontend origin(s); default is localhost and is unsuitable for production. | Public URL | API only operationally; shared config still parses it in worker. |
| `GOOGLE_CLIENT_ID` | Optional backend OAuth audience for Google sign-in. | Public identifier | API only operationally. |
| `ADMIN_INITIAL_SETUP_KEY` | Temporary initial-admin setup credential, only for an owner-approved one-time setup; at least 32 bytes. Remove immediately after setup. | Secret | API only and temporary; never inject it into frontend bundles, log it, or provide it to the worker. The operator enters it manually in the setup page; use HTTPS for Preview. `/auth/admin-setup` is Preview-only (`VERCEL_ENV=preview`, `NODE_ENV=production`, approved Staging project); `/auth/admin-setup-development` is Development-only and retains the Development database target guard. |
| `ADMIN_SETUP_SUPABASE_PROJECT_REF` | Deprecated and ignored for Development Admin setup; no verified remote Development Supabase project is approved. | Non-secret identifier | Do not use to enable remote Development provisioning. |

The static frontend is built separately. `VITE_API_URL` is a **public build-time value**, not an API/worker server secret. When API and frontend have different origins, set it to the API base URL (ending in `/api`) at frontend build time. The frontend client otherwise defaults to same-origin `/api`.

### Worker process settings

| Variable | Required/use | Classification | API / Worker |
|---|---|---|---|
| `UVS_PROCESS_ROLE` | Must be `worker` for the dedicated worker process. | Non-secret | **Must differ** from API role. |
| `DATABASE_URL` | Required to connect before scheduler startup. | Secret | Same intended database target as API. |

The worker must run continuously or on an execution platform that reliably supports persistent Node.js processes, signals, and graceful shutdown. Do not configure an HTTP health probe against the worker; it has no HTTP listener.

### Selected payment provider: Razorpay

Set these only when `PAYMENT_MODE=razorpay`. In production, `RAZORPAY_ENV` must be `live`; staging/development use `test`. Select only one credential set:

| Variable | Classification | Notes |
|---|---|---|
| `RAZORPAY_ENV` | Non-secret | `live` for production; `test` outside production. |
| `RAZORPAY_CAPTURE_MODE` | Non-secret | Required; `automatic` or `manual`. Under Option A, `automatic` records the intended account policy but does not configure Razorpay. Confirm account-side automatic capture and operational reconciliation in isolated Test Mode before enabling staging checkout. |
| `RAZORPAY_LIVE_KEY_ID` / `RAZORPAY_TEST_KEY_ID` | Public identifier | Provide only the set matching `RAZORPAY_ENV`. |
| `RAZORPAY_LIVE_KEY_SECRET` / `RAZORPAY_TEST_KEY_SECRET` | Secret | Provide only the matching set. |
| `RAZORPAY_LIVE_WEBHOOK_SECRET` / `RAZORPAY_TEST_WEBHOOK_SECRET` | Secret | Must match the webhook secret configured for that environment’s endpoint. |
| `RAZORPAY_ORDER_EXPIRY_SECONDS` | Non-secret | Optional; effective value is clamped to 900–3600 seconds, default 1800. |

Do not use legacy generic `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, or `RAZORPAY_WEBHOOK_SECRET`. Test and live credential sets must not be mixed. Configure the Razorpay webhook to the API endpoint `/api/webhooks/razorpay` for the matching environment. Keep provider credentials server-side, never in `VITE_` variables. The API uses the selected Razorpay environment and matching credentials. The worker processes outbox follow-up work but does not validate or use Razorpay credentials; do not provide them to the worker solely for that work.

### Selected shipping provider: Shiprocket

Set these when `SHIPPING_MODE=shiprocket`:

| Variable | Classification | Notes |
|---|---|---|
| `SHIPROCKET_TOKEN` | Secret | Preferred token option; alternatively provide both email and password. |
| `SHIPROCKET_EMAIL` / `SHIPROCKET_PASSWORD` | Secret | Alternative credential pair; both are required if no token is used. |
| `SHIPROCKET_PICKUP_LOCATION` | Non-secret operational setting | Required for live shipping. |
| `SHIPROCKET_PICKUP_PINCODE` | Non-secret operational setting | Required, exactly six digits. |
| `SHIPROCKET_WEBHOOK_TOKEN` | Secret | Required to authenticate Shiprocket callbacks. |
| `SHIPROCKET_API_URL` | Public URL | Optional; defaults to the Shiprocket HTTPS API. |
| `SHIPROCKET_DEFAULT_WEIGHT_KG`, `SHIPROCKET_PACKAGE_LENGTH_CM`, `SHIPROCKET_PACKAGE_BREADTH_CM`, `SHIPROCKET_PACKAGE_HEIGHT_CM` | Non-secret | Optional package defaults; confirm they match fulfillment operations. |
| `SHIPROCKET_CHANNEL_ID` | Non-secret identifier | Optional provider channel. |
| `SHIPROCKET_COD_SHIPMENT_ENABLED` | Non-secret flag | Defaults enabled unless set to `false`; explicitly confirm COD fulfillment policy. |
| `COD_ENABLED` | Non-secret flag | Defaults enabled unless set to `false`; confirm intended payment policy. |

Configure Shiprocket callbacks to `/api/webhooks/shiprocket` and ensure the callback’s token matches `SHIPROCKET_WEBHOOK_TOKEN`. These values must be consistent across API and worker where the worker creates/updates shipments.

Before enabling customer timelines, verify that the `20261114110000_order_tracking_timeline` migration has been applied through a separately reviewed and approved Production migration process. The generic `npm run db:migrate` command is local-only and must not be used for Production. The API stores provider scan timestamps and serves them only through the authenticated customer order-tracking endpoint; the My Orders details page renders the Ordered, Processing, Shipped, Out for delivery, and Delivered milestones.

### Selected email provider: Hostinger SMTP

Set `EMAIL_MODE=smtp` to enable production email. Production configuration then requires:

| Variable | Classification | Notes |
|---|---|---|
| `SMTP_PORT` | Non-secret | Use `465` with implicit TLS. |
| `SMTP_USER` | Secret | Hostinger mailbox username. |
| `SMTP_PASS` | Secret | Hostinger mailbox password. |
| `EMAIL_FROM` | Public sender identity | Must be an approved sender for the configured Hostinger mailbox; no CR/LF characters. |
| `PASSWORD_RESET_URL` | Public HTTPS URL | Required for password-reset delivery; verify the exact frontend reset route. |
| `PUBLIC_SITE_URL` | Public HTTPS URL | Optional base URL for customer account/order links. |
| `EMAIL_LOGO_URL` | Public HTTPS URL | Optional. |
| `EMAIL_SUPPORT_EMAIL` | Public email address | Optional; must be a valid email address. |

The SMTP credentials and email mode must be available to the worker for queued order notifications as well as to the API for direct email paths. Never put provider credentials in `VITE_` variables.

### Supabase Storage

| Variable | Classification | Notes |
|---|---|---|
| `MEDIA_STORAGE_PROVIDER` | Non-secret | Set explicitly to `supabase` for production media persistence. |
| `SUPABASE_URL` | Public project URL | Must be HTTPS, without embedded credentials, query, or fragment. |
| `SUPABASE_SERVICE_ROLE_KEY` | **Highly privileged secret** | Server-side only. Never expose in frontend, logs, build variables, or worker if not needed. |
| `SUPABASE_MEDIA_BUCKET` | Non-secret bucket name | Configure an existing intended bucket; README requires public read and server-only writes/deletes. |
| `MEDIA_MAX_IMAGE_BYTES`, `MEDIA_MAX_VIDEO_BYTES` | Non-secret numeric limits | Optional; defaults are 10 MiB and 100 MiB, with limits capped at 20 MiB and 100 MiB. |

If Supabase Storage is incomplete or invalid, production storage is unavailable and uploads are disabled; the application does not fall back to local storage in production. In non-production environments, incomplete Supabase configuration may select local filesystem storage. Local uploads under `public/uploads` are not durable on ephemeral hosting. Verify the API’s media-readiness status and remote bucket behavior in staging before accepting uploads. The worker does not upload media and should not receive the service-role key solely for its job role.

### Optional behavior and frontend-auth settings

| Variable | Classification | Notes |
|---|---|---|
| `VITE_GOOGLE_CLIENT_ID` | Public build-time OAuth client ID | Set on the frontend build if Google sign-in is enabled; must match `GOOGLE_CLIENT_ID`. It is not a server secret. |
| `FREE_SHIPPING_THRESHOLD`, `STANDARD_SHIPPING_FEE`, `EXPRESS_SHIPPING_FEE` | Non-secret numeric settings | Optional defaults: 1499, 99, and 199. Database shipping settings may take precedence. |
| `STOCK_WRITES_PAUSED` | Non-secret feature/safety flag | Writes are paused only when exactly `true`; decide deliberately. |
| `HERO_VIDEO_ENABLED` | Non-secret feature flag | Enabled only when exactly `true`; requires the relevant database migration and Prisma client state. |
| `WHATSAPP_MODE`, `BROWSER_NOTIFICATION_MODE` | Non-secret | Currently only `mock` is accepted; no live WhatsApp provider is implemented. |
| `MOCK_SHIPPING_UNSERVICEABLE_PINCODES` | Non-secret test setting | Mock-only; do not rely on it for production shipping. |

The README also lists `WHATSAPP_PROVIDER`, `WHATSAPP_BUSINESS_NUMBER`, `WHATSAPP_ACCESS_TOKEN`, and `WHATSAPP_VERIFY_TOKEN` as future/reserved settings. They are not active provider configuration in this release; do not treat them as enabling WhatsApp delivery.

## 3. Values shared between processes

Within one environment, the API and worker must agree on:

- The intended `NODE_ENV`, database target (`DATABASE_URL`), and payment/shipping/email provider modes.
- The API's selected Razorpay environment and its matching credential/webhook-secret set. The dedicated worker does not validate or use Razorpay credentials.
- Shiprocket account, pickup, and webhook settings if shipment jobs are enabled.
- SMTP delivery settings if email notifications are enabled.
- Any shared business policy flags whose differing values could produce inconsistent customer-facing behavior.

The API and worker **must differ** in `UVS_PROCESS_ROLE`: `api` versus `worker`. The API’s `PORT`, CORS `FRONTEND_URL`, and frontend-only values are API/build concerns, not worker capabilities. Do not run `combined` while a separate worker is active. The worker should not receive the Supabase Storage service-role key or temporary admin setup key unless a separately reviewed worker task requires them.

## 4. CORS and Content Security Policy

- Set API `FRONTEND_URL` to the exact HTTPS frontend origin(s), comma-separated and without paths. Do not leave the localhost default in production. Current API CORS allows the listed origins and standard methods/headers; unlisted browser origins are rejected.
- Set frontend build-time `VITE_API_URL` to the deployed API base when the frontend and API are on different origins. Otherwise the frontend defaults to `/api`.
- The API’s Helmet CSP currently allows Razorpay and Google scripts/frames/connections; it does not define the full security policy for the separately hosted static frontend.
- The current `public/.htaccess` supplies SPA routing only; it does not configure CSP. Confirm where the frontend’s CSP/security headers will be set. If the frontend uses a separate API origin, its `connect-src` must allow that origin. Ensure image/media directives permit intended Supabase public URLs.
- Preserve HTTPS for frontend, API, callback endpoints, and public reset/email links. Verify browser preflight, payment checkout, Google sign-in, storage images, and webhook callbacks in staging; no such live validation was performed for this report.

## 5. Startup, health, logging, and shutdown

- Start API and worker using their distinct scripts and explicit roles: `UVS_PROCESS_ROLE=api npm run server` and `UVS_PROCESS_ROLE=worker npm run worker`.
- API `/api/health` performs `SELECT 1` and returns `503` if the Prisma client is missing or the database query fails. It does not verify migrations, payment marker state, provider credentials, storage readiness, or worker liveness.
- The API can start with no database configured and then serve database-backed routes as unavailable; staging readiness must reject that state.
- Worker connects to Prisma before scheduling. It logs startup only after connection and has no HTTP health endpoint. Use process-level monitoring/restart policy and logs; do not mistake a running API health endpoint for worker health.
- Worker cycles are sequential; cleanup failure is logged and does not suppress outbox processing. Worker shutdown drains the active cycle before disconnecting Prisma. API shutdown closes its HTTP listener and any combined scheduler before disconnecting Prisma.
- Hosting must deliver `SIGTERM`/`SIGINT` and allow enough shutdown grace period for in-flight HTTP requests or worker work to drain. Alert on process exits, database health failures, repeated cleanup/outbox errors, provider failures, and unavailable worker.
- Rate limiting currently uses Express’s in-memory store. If deploying multiple API instances, use a shared rate-limit store or enforce shared limits at the gateway.
- Keep secrets out of logs, error responses, frontend bundles, build artifacts, and support tickets. Use a managed secret store where available and restrict access by process role.

## 6. Provider and release prerequisites

- **Supabase/PostgreSQL:** Independently confirm the correct production and staging projects/credentials. The README documents payment-data environment markers and migrations that must be provisioned/reviewed before payment operations; this checklist does not verify their database state.
- **Worker lease migration state:** `prisma/migrations/20261110170200_payment_outbox_worker_leases` adds nullable `lockToken`; repository presence and static schema/code consistency do not establish whether it has been applied to any target. Verify target-specific Prisma migration state before deployment or any migration operation. Quiesce old outbox processors before a compatible rollout; old processors do not honor owner tokens.
- **Other migrations:** Reconcile the current Prisma schema, migration history, and target database in a separately authorized, read-only readiness review before staging. Do not assume a migration is applied from repository files.
- **Razorpay:** Confirm account-side capture settings, webhook registration/secret, selected capture mode, and a documented reconciliation path. The application does not call capture; captured evidence is required before paid/confirmed state and fulfillment. Verify provider-side automatic capture in isolated Test Mode before staging checkout; Live account activation remains a separate release decision.
- **Shiprocket:** Confirm account access, pickup location/pincode, supported service, COD policy, and callback setup. Do not use mock mode as evidence of live fulfillment readiness.
- **Hostinger SMTP:** Verify mailbox credentials, sender identity, delivery monitoring, password-reset URL, and support contact. Delivery is not enabled unless `EMAIL_MODE=smtp` and required production values are configured.
- **Supabase Storage:** Confirm bucket exists, correct read/write policy, storage limits, and deployment persistence. Ensure incomplete configuration cannot silently be treated as production-ready local storage.
- **WhatsApp:** Live WhatsApp delivery is not implemented; mode is currently mock-only. Do not represent WhatsApp as production-configured.
- **Staging separation:** Use a distinct non-production PostgreSQL database, Razorpay Test credentials and endpoint, and provider/test settings appropriate to staging. Never share production payment tables or credentials with staging.

## 7. Exact configuration tasks before staging

- [ ] Approve staging environment ownership and identify the isolated staging database/provider project without exposing connection strings.
- [ ] Resolve and separately approve all migrations required by the deployed Prisma schema. Repository presence does not establish whether the outbox lease migration is applied; verify the target's Prisma migration state before deciding whether it is pending.
- [ ] Configure process-level secrets and non-secret settings from the inventory. Set `NODE_ENV=staging`; deploy exactly one API role and one worker role; omit deprecated `BACKGROUND_JOBS_ENABLED`.
- [ ] Set `DATABASE_URL` to the verified staging database on both processes. Configure a staging `AUTH_JWT_SECRET` of at least 32 bytes for the API, consistent across API instances; the dedicated worker does not require it under current role-aware validation.
- [ ] Set API `FRONTEND_URL` and frontend build `VITE_API_URL` to the intended HTTPS staging origins; decide and configure frontend CSP/security headers for API and storage origins.
- [ ] Select staging provider modes deliberately: Razorpay Test if exercising online payments; do not enable Shiprocket unless staging shipment creation is explicitly authorized, since the current adapter can make real Shiprocket requests; keep `EMAIL_MODE=mock` for all normal staging customer emails. Real email checks may use only the explicit one-shot `email:staging-test` command with `NODE_ENV=staging`, `EMAIL_TEST_MODE=true`, a separate staging credential, exact test-recipient allowlist, and exact approved asset URL list. The command must never be enabled in production.
- [ ] Provision and verify Supabase Storage for staging if media uploads are in scope. Confirm the API reports Supabase readiness; do not treat local fallback as persistent.
- [ ] Confirm payment-data environment marker is correctly provisioned for the isolated staging database before testing payment flows.
- [ ] Configure health/readiness monitoring for API database health and separate process-level monitoring for the worker. Confirm signal handling, restarts, logs, and shutdown grace periods.
- [ ] Run only approved staging smoke/regression tests after environment review; verify webhooks, email, shipping, Google sign-in, and media using the intended non-production credentials.

## 8. Production remains blocked

Production configuration is not prepared merely by writing this checklist. Remaining blockers include target-specific secret provisioning and independent environment identity checks, migration/database-state review and approval, live Razorpay capture/reconciliation readiness, provider account/webhook setup, durable Storage verification, hosting/process monitoring and shared rate-limit decisions, and end-to-end staging validation.

No `.env` file, secret value, live provider, database, API process, or worker process was accessed for this audit.
