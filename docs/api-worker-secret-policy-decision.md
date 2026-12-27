# UVS Prime API/Worker Secret Policy Decision

**Status:** Role-aware startup validation implemented with approval; deployment configuration and secret distribution remain unverified.  
**Finding:** F2 in [remaining-pre-staging-readiness-audit.md](./remaining-pre-staging-readiness-audit.md).  
**Safety:** No `.env` file was read. No provider, database, or running service was contacted.

## Recommendation

Use separate production environments for `UVS_PROCESS_ROLE=api` and `UVS_PROCESS_ROLE=worker`, with credentials scoped to actual call paths. Keep `PAYMENT_MODE` as a required, non-secret setting in both processes and define that it must match across the same release. The Worker does not need Razorpay credentials or Razorpay API configuration: it only processes database outbox events, sends configured notifications, and may create shipments.

Retain the API's safeguards: `PAYMENT_MODE` must be valid; when it is `razorpay`, the API must have the complete selected-environment credentials, `RAZORPAY_ENV` must match `NODE_ENV`, and inactive/legacy Razorpay credentials remain rejected. Do not weaken API validation to reduce Worker requirements.

`loadConfig` is shared and does not compare the API's `PAYMENT_MODE` to a separate Worker process. Role-aware validation now skips Razorpay credentials, environment, and capture-mode checks for Worker, while retaining shared `PAYMENT_MODE` validation and all API Razorpay safeguards. The API still requires the Shiprocket webhook token when Shiprocket is enabled; Worker does not. The equality rule remains a deployment/release invariant, not a cross-process runtime check.

## Provider call-path findings

- **Razorpay:** API payment routes call provider operations and verify Razorpay evidence/webhooks through `server/payment.js` and related route modules. `server/payment-outbox.js`, `server/worker.js`, and `server/worker-runtime.js` contain no Razorpay API call. Worker payment outbox records describe follow-up work resulting from payment events; they do not require the Worker to create, capture, or verify payments.
- **Hostinger SMTP:** Both API and Worker can send emails. API sends password-reset and order/payment/shipping notifications directly. Worker drains payment outbox notifications and can dispatch shipment notifications. `server/email.js` sends through Nodemailer only when `NODE_ENV=production`, `EMAIL_MODE=smtp`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, and `EMAIL_FROM` are configured. In mock/non-production mode, email is a preview; outbox email outcomes are parked as preview rather than delivered.
- **Shiprocket:** Both API and Worker can reach shipment creation. API also performs direct shipment operations and owns inbound shipping webhooks; Worker processes the `payment_success_shipment` outbox event. `SHIPPING_MODE=shiprocket` activates real shipping. API needs the webhook token for its inbound endpoint; the Worker does not. The Worker shipment event currently concerns successful online payments, not COD creation.
- **Other notifications:** WhatsApp mode is currently mock-only; browser notification/outbox work uses application/database paths. No WhatsApp provider secret is used by these paths.

## Production environment matrix

Environment variable names below are classification only; this document contains no values.

| Purpose | API | Worker |
|---|---|---|
| Process identity | Required: `NODE_ENV=production`, `UVS_PROCESS_ROLE=api`. `PORT` is optional (runtime default applies). | Required: `NODE_ENV=production`, `UVS_PROCESS_ROLE=worker`. |
| Database | Required: `DATABASE_URL`. | Required: `DATABASE_URL`. |
| Payment mode | Required: `PAYMENT_MODE` (`mock` or `razorpay`). If using real payments, API must use `razorpay`. | Current shared config also requires `PAYMENT_MODE`. Recommended to set it identically to the API for the same release; it is not a secret and no Razorpay credentials are needed by Worker jobs. |
| API auth and CORS | Required: `AUTH_JWT_SECRET`, `FRONTEND_URL`. | Not used; do not distribute `AUTH_JWT_SECRET` or `FRONTEND_URL`. |
| Razorpay, only if `PAYMENT_MODE=razorpay` | Required: `RAZORPAY_ENV`, `RAZORPAY_CAPTURE_MODE`, and the selected environment's `RAZORPAY_LIVE_KEY_ID`, `RAZORPAY_LIVE_KEY_SECRET`, `RAZORPAY_LIVE_WEBHOOK_SECRET` in production. `RAZORPAY_ORDER_EXPIRY_SECONDS` is optional. Do not set test or legacy `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, or `RAZORPAY_WEBHOOK_SECRET` in the live API environment. | No Razorpay variables are required or retained in Worker config. Shared `PAYMENT_MODE` validation remains. |
| Email, only for real production delivery | If API email must be delivered, set `EMAIL_MODE=smtp`, `SMTP_PORT=465`, `SMTP_USER`, `SMTP_PASS`, and `EMAIL_FROM`. API handles password reset and direct order notifications. `PASSWORD_RESET_URL` is needed for password-reset delivery to be considered configured. | If Worker email jobs must be delivered, set `EMAIL_MODE=smtp`, `SMTP_PORT=465`, `SMTP_USER`, `SMTP_PASS`, and `EMAIL_FROM`. Without these, Worker notifications do not reach customers; mock previews are parked by the outbox. |
| Shiprocket, only if `SHIPPING_MODE=shiprocket` | Set `SHIPPING_MODE`, then `SHIPROCKET_TOKEN` **or** both `SHIPROCKET_EMAIL` and `SHIPROCKET_PASSWORD`; also `SHIPROCKET_PICKUP_LOCATION`, `SHIPROCKET_PICKUP_PINCODE`, and `SHIPROCKET_WEBHOOK_TOKEN`. `SHIPROCKET_API_URL`, `SHIPROCKET_CHANNEL_ID`, package dimensions/weight, and `SHIPROCKET_COD_SHIPMENT_ENABLED` are optional/configurable. | Set `SHIPPING_MODE` and the same provider authentication alternative plus `SHIPROCKET_PICKUP_LOCATION` and `SHIPROCKET_PICKUP_PINCODE` when Worker shipment jobs must create real shipments. `SHIPROCKET_WEBHOOK_TOKEN` is neither required nor retained in Worker config. Worker currently handles paid online shipment outbox events, not COD shipment creation. `SHIPROCKET_API_URL`, channel, and package dimensions/weight are optional/configurable. |
| Media storage | Optional for API startup. For durable uploads configure `MEDIA_STORAGE_PROVIDER=supabase`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, and `SUPABASE_MEDIA_BUCKET`. Without valid durable configuration, uploads remain unavailable and API startup remains available. | Not used; do not distribute Supabase media credentials. |
| Optional API capabilities | `ADMIN_INITIAL_SETUP_KEY` is a sensitive, optional first-admin setup key. `DIRECT_URL` may be needed for the narrowly scoped initial-admin database-target check. `ADMIN_SETUP_SUPABASE_PROJECT_REF` is deprecated and does not enable remote Development targets. `GOOGLE_CLIENT_ID` is only needed if backend Google sign-in is enabled. | Not used. |
| Email presentation | `PUBLIC_SITE_URL`, `EMAIL_LOGO_URL`, and `EMAIL_SUPPORT_EMAIL` are optional template settings as applicable. `PASSWORD_RESET_URL` is API-specific. | `PUBLIC_SITE_URL`, `EMAIL_LOGO_URL`, and `EMAIL_SUPPORT_EMAIL` are optional template settings as applicable. |

`EMAIL_MODE` defaults to mock and `SHIPPING_MODE` defaults to mock in current config. If either role is expected to perform real delivery/shipments, set the corresponding mode explicitly and scope the associated credentials only to that role. The API also needs credentials for the providers it calls directly; do not assume that assigning provider credentials to Worker alone is sufficient.

`VITE_GOOGLE_CLIENT_ID` is a frontend build variable, not an API or Worker secret. `DIRECT_URL` is not a normal Worker runtime requirement. Database URLs are sensitive credentials and should be independently scoped to the same intended database with only the access each process requires; the application currently uses the same `DATABASE_URL` variable name for both roles.

## Least-privilege recommendation

1. Give API and Worker distinct secret sets and deployment identities, even where each needs database connectivity.
2. Keep Razorpay credentials exclusively in API. Keep selected live key ID, key secret, and webhook secret together only where API provider calls/webhook verification need them.
3. Give Hostinger SMTP credentials to API and/or Worker only for the roles that actually send real mail. Current source paths use both roles, so a deployment delivering all current email flows needs them in both.
4. Give Shiprocket credentials to API and Worker only if those roles execute real shipment paths. Do not place `SHIPROCKET_WEBHOOK_TOKEN` on Worker.
5. Keep `AUTH_JWT_SECRET`, admin setup secret, and Supabase service-role key out of Worker. Do not put secret values in frontend `VITE_*` settings.
6. Preserve valid `PAYMENT_MODE` parsing in both roles and require the release configuration to use the same value for API and Worker. Document that this is a non-secret coordination rule; no code currently compares separate process environments.

## Remaining deployment decisions

- Confirm which production roles will receive SMTP and Shiprocket credentials based on the jobs enabled for each role. Both roles retain these capabilities and validate credentials when their provider modes are enabled.
- Decide whether API and Worker should use distinct database roles/URLs. The code expects `DATABASE_URL` in both but this source audit did not assess target database grants or production topology.
- Ensure deployment sets the same `PAYMENT_MODE` for API and Worker; separate process environments are not compared at runtime.

## Implementation and regression evidence

Implemented in `server/config.js` and covered by `server/config.test.js`:

1. Both roles continue to require valid shared `PAYMENT_MODE`.
2. Worker skips Razorpay credential/environment/capture validation and does not retain those values in its config. API Razorpay checks remain unchanged.
3. Shiprocket credentials and pickup settings remain conditional on `SHIPPING_MODE=shiprocket`; webhook token validation/configuration is API/combined-only.
4. SMTP credentials, port, and sender requirements remain active for both roles when production `EMAIL_MODE=smtp`.
5. API auth and frontend-origin requirements and development defaults are unchanged.

Focused test and lint results are recorded in F2 of [remaining-pre-staging-readiness-audit.md](./remaining-pre-staging-readiness-audit.md). No providers, databases, or running services were accessed for implementation or validation.
