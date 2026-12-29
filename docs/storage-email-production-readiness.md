# UVS Prime Storage and Email Production Readiness

Status: read-only code and test audit. No `.env` files or credential values were read. No Supabase or email provider was contacted; no object was uploaded, changed, or deleted; no email was sent; and no API or Worker was started.

This audit covers media storage, product image upload/retrieval, email delivery, related tests, admin storage readiness reporting, and the existing [production configuration checklist](./production-configuration-checklist.md). It does not repeat the Razorpay or UI audits.

Implementation follow-up: the admin status now reports the active adapter and persistence flag, and email/outbox handling now distinguishes confirmed success, confirmed rejection, preview, and unknown outcomes. These code changes were validated with focused mock/fake-provider tests only; this document does not establish live provider or production readiness.

## Supabase Storage

### Configuration

| Variable | Required use | Classification |
|---|---|---|
| `MEDIA_STORAGE_PROVIDER` | Set explicitly to `supabase` for durable production uploads. | Non-secret |
| `SUPABASE_URL` | HTTPS Supabase project URL, without credentials, query, or fragment. | Public project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-side Storage upload authorization. Keep out of frontend/build variables, logs, and the Worker unless its role changes. | Highly privileged secret |
| `SUPABASE_MEDIA_BUCKET` | Name of the existing media bucket. | Non-secret |
| `MEDIA_MAX_IMAGE_BYTES` | Optional positive byte limit; defaults to 10 MiB and is capped at 20 MiB. | Non-secret |
| `MEDIA_MAX_VIDEO_BYTES` | Optional positive byte limit; defaults to 100 MiB and is capped at 100 MiB. | Non-secret |

These are enforced by the storage adapter in [server/media-storage.js](../server/media-storage.js) and reflected in [server/config.js](../server/config.js). Missing or invalid Supabase settings do not currently fail closed: the adaptive storage factory selects local storage instead.

### Bucket access and upload behavior

- The adapter writes to a bucket object path using server-side credentials, a unique generated filename, and no overwrite (`x-upsert: false`). It returns a URL under Supabase's `/storage/v1/object/public/` route.
- Therefore the configured bucket must exist and allow **public reads** for this URL scheme to work. Anyone with an object's URL can retrieve it; this implementation is not suitable for private media and does not issue signed URLs.
- Keep writes restricted to the server's service-role credential. Do not put that credential in the browser or grant it to the Worker just for its current jobs. Treat every uploaded object as public content.
- Configure the bucket and project upload limits to accommodate the application's limits: images through 20 MiB and videos through 100 MiB. The accepted formats are JPEG, PNG, WebP, and AVIF images, and MP4 and WebM videos. Do not allow SVG uploads through this adapter.
- The server checks file signatures rather than trusting the supplied MIME type, rejects empty/unsupported content, enforces the configured limits, and returns client-safe errors for invalid input, oversized files, missing configuration, and provider failures. The admin upload route accepts up to 100 MiB of raw request data; the storage adapter applies the stricter per-kind limit. The store-logo route has a separate 10 MiB request-body cap.
- Storage readiness currently means configuration is present; it does not prove that the bucket exists, credentials work, or an upload can succeed. A failed Supabase upload is surfaced as a generic provider error.

### Persistence, URLs, and compatibility

- Supabase is the intended durable production store. The fallback writes under `public/uploads` and the API serves that directory at `/uploads`. This may work on a single persistent local host, but ephemeral filesystems lose uploads on replacement/redeployment and local disks are not shared across instances. Do not treat fallback uploads as production-persistent.
- The admin product-media, product form, and thumbnail uploaders use the admin upload endpoint and attach its returned URL to the relevant record. Product APIs serialize stored image values for the storefront; they do not proxy or migrate the image object.
- Existing site-relative paths such as `/images/...`, existing `/uploads/...` paths, and HTTPS image URLs remain stored as strings and continue to be returned. Newly uploaded Supabase public URLs use the same field. Changing the storage provider does not migrate existing objects or rewrite existing product URLs.
- Upload and record update are separate actions: an upload can remain unattached if the admin does not save the returned URL. Replacing a record's URL does not delete the previous object; there is no storage delete/cleanup operation in this adapter. Establish an authorized orphan/retention cleanup process rather than assuming old objects are removed.
- Historical order-item image snapshots are not changed when the current product image is replaced; the admin media test verifies that behavior.

### Admin storage readiness

`GET /api/admin/media/storage` reports the active adapter (`supabase` or `local`), whether it is configured, and whether that adapter is persistent. The admin media and product forms warn when local filesystem fallback is active while preserving uploads. The status is based on adapter configuration, not a bucket/credential connectivity probe; staging must still verify a real upload.

The adaptive factory still falls back to local storage when Supabase configuration is incomplete. Local storage is explicitly reported as non-persistent; do not treat it as production-ready on ephemeral or multi-instance hosts.

### Safe staging verification

Only after a distinct staging project, bucket, and host environment are approved:

1. Provision a staging-only public-read bucket, with server-only writes and size/type limits compatible with the application. Do not use the production bucket or objects.
2. Set the listed server variables through the staging secret/configuration manager. Confirm names and classifications without printing or sharing secret values; ensure no service-role key reaches the frontend bundle or Worker.
3. Confirm the API reports the actual provider, persistence flag, and intended limits. A configuration-only “ready” result is not proof of a successful storage operation.
4. With an approved staging admin account, upload a disposable, non-sensitive supported image; verify the returned public URL loads without authentication and that a staging product using that URL is returned correctly by the public product API.
5. Verify an existing `/images/...` URL still renders. Exercise unsupported, spoofed, empty, and oversized inputs and confirm they fail without creating an object.
6. Clean up the disposable staging asset only through an explicitly authorized staging cleanup process. Do not use production content or test against production storage.

## Email

### Mock and provider behavior

`EMAIL_MODE` defaults to `mock`. Real delivery occurs only when `NODE_ENV=production`, `EMAIL_MODE=smtp`, and the SMTP settings and `EMAIL_FROM` are present. Thus even a configured SMTP mode in a `staging` environment produces previews rather than provider sends. The shared validator requires the SMTP port, username, password, and sender when SMTP is selected in production.

| Variable | Required use | Classification |
|---|---|---|
| `EMAIL_MODE` | `mock` for previews; `smtp` to enable the production-gated provider path. | Non-secret |
| `SMTP_PORT` | Hostinger SMTP port; use `465` with implicit TLS. | Non-secret |
| `SMTP_USER` | Hostinger mailbox username. | Secret |
| `SMTP_PASS` | Hostinger mailbox password. | Secret |
| `EMAIL_FROM` | Approved sender identity, optionally with a display name; must contain no line breaks. Verify it is authorized for the Hostinger mailbox. | Public sender identity |
| `PASSWORD_RESET_URL` | HTTPS frontend reset-page URL required for reset delivery. | Public URL |
| `PUBLIC_SITE_URL` | Optional HTTPS base URL for order/account links. | Public URL |
| `EMAIL_LOGO_URL` | Optional HTTPS logo image URL. | Public URL |
| `EMAIL_SUPPORT_EMAIL` | Optional support address shown in message content. | Public email address |

The API handles immediate order-related notification paths and the Worker processes payment outbox events, so each process that may send email needs the appropriate SMTP configuration. Do not expose SMTP credentials to frontend build variables. Keep staging email mocked under the current `NODE_ENV` gate.

### Password reset

- Customer and administrator reset requests check email availability before looking up an account. When available, the flow stores a hash of a random one-time code, expires it after one hour, and sends the code in the message; the code is not put in the URL. The reset page URL must match the deployed frontend route, and the page must submit the code to the reset API.
- The administrator email links to the admin reset page; customer reset uses the configured reset URL. A successful reset consumes the token and revokes existing sessions.
- If email is not configured, the reset request is unavailable. If delivery fails after token creation, the route deletes that token, logs a generic failure, and still returns the generic accepted response. The user must request a new email; there is no provider retry for reset mail.

### Order and payment notification flows

The branded HTML and text templates include order confirmation, Cash on Delivery confirmation, payment success/failure, shipment, delivery, cancellation, and refund status. Order/COD confirmation attempts to attach an invoice; invoice-generation failure is logged and the email may continue without the attachment. Events are gated against applicable persisted order/payment states. Optional links use `PUBLIC_SITE_URL`; shipment tracking links are accepted only when safe.

Order creation and payment/shipping lifecycle code dispatches notifications; payment notification events also use the database-backed outbox/Worker path. The message includes order details and may include customer/address information, so preview output and test fixtures should remain synthetic and private.

### Delivery failures and retries: known risk

- The Nodemailer SMTP adapter uses a 10-second connection, greeting, and socket timeout, masks provider/network failures as service-unavailable errors, and logs limited metadata rather than message content or recipients. An accepted recipient is classified as confirmed success; explicit SMTP rejections below 500 are confirmed unsuccessful; SMTP 5xx responses and network exceptions are unknown. It does not retry within `sendEmail` or persist a provider message/delivery identifier.
- The order email dispatcher returns explicit outcomes. Confirmed failures release the email claim for retry; thrown/uncertain outcomes retain the claim to prevent automatic resend. The payment outbox schedules its existing retry for confirmed email failure, parks unknown email outcomes as `unknown` without automatic retry, and records mock previews as `preview` rather than delivered. Outbox retries remain at-least-once; channel-specific claims limit duplicate effects, but exactly-once delivery is not guaranteed. Direct API dispatches likewise do not provide a durable email retry queue.
- Password reset has no automatic retry, as described above. Delivery, bounce, suppression, and mailbox placement monitoring must be configured operationally with the provider; the application does not currently record those outcomes.

**Before staging sign-off**, decide whether payment/order email delivery is best-effort or must be durable. The current outbox uses a shared event and has no separate operator reconciliation workflow for `unknown` or `preview` email outcomes. Do not assume the current queue provides bounded retries, provider idempotency, or exactly-once delivery.

### Safe preview and test procedure

- Use `previewOrderEmail` and the existing email tests with synthetic addresses, order details, and reset codes. The test suite stubs Nodemailer transports; it does not require contacting an SMTP server.
- For generic email, non-production or mock mode returns a preview and does not call the provider. The dedicated order preview also never calls a provider, even if production delivery variables are present.
- `sendPasswordResetEmail` is delivery-gated and has no dedicated preview function. Use the existing isolated tests with a stubbed `fetch` for template/flow coverage; do not invoke a reset flow with real provider credentials or real customer data.
- Do not use production `NODE_ENV` plus live credentials for previewing. Do not send test messages to real recipients as part of staging verification. Normal `NODE_ENV=staging` remains mock-only; any separately approved provider-delivery smoke test must use an isolated, reviewed setup and a controlled recipient.

## Audit evidence and test coverage

The audit inspected [server/media-storage.test.js](../server/media-storage.test.js), [server/admin-media.test.js](../server/admin-media.test.js), [server/config.test.js](../server/config.test.js), [server/email.test.js](../server/email.test.js), [server/order-emails.test.js](../server/order-emails.test.js), and [server/payment-outbox.test.js](../server/payment-outbox.test.js), along with the relevant server routes, frontend uploaders, and [docs/production-configuration-checklist.md](./production-configuration-checklist.md).

The tests cover fake-fetch storage uploads, MIME/signature and size rejection, adapter status and admin reporting, admin access and image URL updates, mock email previews, reset email formatting, provider failure classification, event applicability/idempotency, confirmed email retry, unknown-outcome quarantine, and outbox lease behavior. Focused test files passed (62 tests); Oxlint passed on changed JavaScript files. These checks do not prove a real bucket, sender/domain, delivery, production disk persistence, or provider connectivity. No API or Worker was started.

## Final checklist

### Completed functionality evidenced in code/tests

- [x] Server-side Supabase Storage adapter with unique paths and server-only upload credentials.
- [x] Signature-based media type validation, bounded image/video sizes, and generic provider error handling.
- [x] Admin media upload and product image update/retrieval paths; existing URL/path values remain compatible.
- [x] Branded text/HTML email templates, SMTP production gate, reset-code lifecycle, and order/payment event templates.
- [x] Mock previews and test doubles that can exercise email/storage logic without provider calls.

### Configuration still required

- [ ] Provision the correct isolated staging Supabase project and public-read media bucket.
- [ ] Configure the API's `MEDIA_STORAGE_PROVIDER`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, and `SUPABASE_MEDIA_BUCKET`; set and align upload limits with bucket/project limits.
- [ ] Keep `EMAIL_MODE=mock` in ordinary staging. Before production delivery, configure `EMAIL_MODE=smtp`, Hostinger SMTP credentials, and an authorized `EMAIL_FROM` on every process that sends mail.
- [ ] Configure and verify `PASSWORD_RESET_URL`; set optional public email URLs/support identity as intended.
- [ ] Confirm frontend Content Security Policy permits intended Supabase image URLs; retain HTTPS and do not expose secrets in the frontend.

### Known defects and risks

- [x] Admin storage status reports actual adapter and persistence; it does not probe bucket connectivity.
- [x] Unknown email outcomes are not resent automatically; the outbox retains its lease and retries quarantine persistence if the status write fails.
- [ ] **Risk:** incomplete storage configuration silently falls back to local disk, which is not durable on ephemeral/multi-instance hosts.
- [ ] **Risk:** the outbox still has no separate operator reconciliation workflow for unknown outcomes or general email delivery tracking.
- [ ] **Risk:** replacing media URLs does not delete old objects; unattached uploads and replacements can accumulate.
- [ ] **Risk:** public bucket URLs make all uploaded objects public; do not store private media.
- [ ] **Risk:** this audit did not exercise a real staging bucket, Hostinger SMTP account, sender verification, or deployment filesystem.

### Exact tasks before staging deployment

1. Obtain approval for isolated staging resources, provision the staging bucket and limits, and configure server-side secrets/settings without printing values.
2. Keep email mocked in staging; run the synthetic/fake-provider tests and stage-only media cases.
3. In an approved staging admin session, verify an upload's public URL, product read-back, existing image URL compatibility, invalid-input rejection, and authorized test-object cleanup.
4. Record provider/domain delivery checks and any live email smoke-test authorization separately; do not treat mock previews as proof of email delivery.
5. Decide how operators will reconcile parked unknown email outcomes before enabling production email.
