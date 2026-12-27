# Phase 9 — Production Infrastructure Configuration Checklist

> **Never commit real credentials.** Populate secrets only inside the hosting provider's encrypted environment settings. Keep Preview/Staging and Production completely isolated.

## 1. Vercel Preview (Staging)

- [ ] `NODE_ENV=production` (set automatically by Vercel builds)
- [ ] `VERCEL_ENV=preview` (set automatically by Vercel)
- [ ] `UVS_PROCESS_ROLE=api`
- [ ] `VITE_API_URL=/api` (client-visible; do not put secrets in `VITE_*`)
- [ ] `FRONTEND_URL=https://<stable-preview-origin>`
- [ ] `PUBLIC_SITE_URL=https://<stable-preview-origin>`
- [ ] `PASSWORD_RESET_URL=https://<stable-preview-origin>/reset-password`
- [ ] `AUTH_JWT_SECRET=<independent 32+ byte random secret>`
- [ ] `ADMIN_INITIAL_SETUP_KEY=` (leave blank after initial admin provisioning)
- [ ] `ALLOW_PREVIEW_MOCK_SHIPPING=true` (**Preview only** if using simulated prepaid shipping; never set in Production)
- [ ] Confirm `UVS_PRODUCTION_SUPABASE_PROJECT_REF` is **unset** in Preview
- [ ] Confirm Vercel Deployment Protection (SSO) remains enabled for the main storefront
- [ ] Verify `Content-Security-Policy-Report-Only` in browser DevTools for zero violations (including Google Sign-In `gsi/style` if enabled, Razorpay checkout, and Supabase media) before promoting to enforced CSP

## 2. Vercel Production

- [ ] `NODE_ENV=production` (set automatically by Vercel)
- [ ] `VERCEL_ENV=production` (set automatically by Vercel)
- [ ] `UVS_PROCESS_ROLE=api`
- [ ] `VITE_API_URL=/api` (if using a separate HTTPS API origin, add that exact origin to `connect-src` in `vercel.json`)
- [ ] `FRONTEND_URL=https://<production-domain>` (comma-separated origin-only HTTPS URLs if multiple)
- [ ] `PUBLIC_SITE_URL=https://<production-domain>`
- [ ] `PASSWORD_RESET_URL=https://<production-domain>/reset-password`
- [ ] `AUTH_JWT_SECRET=<unique production 32+ byte random secret>`
- [ ] `ADMIN_INITIAL_SETUP_KEY=` (leave blank after admin setup)
- [ ] `UVS_PRODUCTION_SUPABASE_PROJECT_REF=<20-char lowercase prod Supabase ref — must differ from staging>`
- [ ] `COD_ENABLED=true` or `false` (explicit business decision; `MOCK_COD_ENABLED=false`)
- [ ] `ALLOW_PREVIEW_MOCK_SHIPPING` **unset or `false`** (rejected if `true` in Production)
- [ ] Confirm HSTS is emitted on Production HTTPS responses only (never Preview) and enable edge HSTS only after confirming all covered subdomains support HTTPS
- [ ] Audit/revoke/rotate the existing Vercel automation-bypass token after checking external dependencies

## 3. Supabase Staging

- [ ] Confirm exact project ownership & project ref (see [database-identity-checklist.md](./database-identity-checklist.md))
- [ ] `DATABASE_URL=<staging transaction pooler URL (port 6543)>`
- [ ] `DIRECT_URL=<staging direct connection URL (port 5432, migrations only)>`
- [ ] `MEDIA_STORAGE_PROVIDER=supabase`
- [ ] `SUPABASE_URL=https://<staging-ref>.supabase.co`
- [ ] `SUPABASE_MEDIA_BUCKET=<staging-bucket>`
- [ ] `SUPABASE_SERVICE_ROLE_KEY=<staging service role key — server-only>`
- [ ] Verify backup & restore procedure, all 42 Prisma migrations applied cleanly, and `PaymentDataEnvironment` primary row = `test`

## 4. Supabase Production

- [ ] Confirm separate production project ref (must NOT match staging)
- [ ] `DATABASE_URL=<production transaction pooler URL (port 6543)>`
- [ ] `DIRECT_URL=<production direct connection URL (port 5432, migrations only)>`
- [ ] `MEDIA_STORAGE_PROVIDER=supabase`
- [ ] `SUPABASE_URL=https://<production-ref>.supabase.co`
- [ ] `SUPABASE_MEDIA_BUCKET=<production-bucket>`
- [ ] `SUPABASE_SERVICE_ROLE_KEY=<production service role key — server-only>`
- [ ] Verify automated backups, tested restore, 42 migrations, and `PaymentDataEnvironment` primary row = `live`
- [ ] Tighten static `img-src` CSP from `https://*.supabase.co` to `https://<production-ref>.supabase.co` after staging sign-off

## 5. Razorpay Test (Preview / Staging Only)

- [ ] Rotate previously exposed Test Mode keys before sharing/deploying
- [ ] `PAYMENT_MODE=razorpay`
- [ ] `RAZORPAY_ENV=test`
- [ ] `RAZORPAY_CAPTURE_MODE=automatic`
- [ ] `RAZORPAY_ORDER_EXPIRY_SECONDS=1800`
- [ ] `RAZORPAY_TEST_KEY_ID=rzp_test_<rotated>`
- [ ] `RAZORPAY_TEST_KEY_SECRET=<rotated>`
- [ ] `RAZORPAY_TEST_WEBHOOK_SECRET=<independent secret matching relay>`
- [ ] Ensure `RAZORPAY_LIVE_*` and legacy `RAZORPAY_*` variables are **unset**
- [ ] Configure dedicated relay project (`uvs-razorpay-webhook-relay`) Preview env with only `VERCEL_ENV=preview`, `RAZORPAY_ENV=test`, `RAZORPAY_TEST_WEBHOOK_SECRET`
- [ ] Resolve Vercel-supported Preview-only public ingress for the relay, then subscribe Test Mode webhook to `payment.authorized`, `payment.captured`, `payment.failed`, `order.paid`
- [ ] Confirm Automatic Capture is enabled in Razorpay Test Dashboard for Orders API

## 6. Razorpay Live (Production Only)

- [ ] Complete merchant KYC, settlement account verification, and Live activation
- [ ] `PAYMENT_MODE=razorpay`
- [ ] `RAZORPAY_ENV=live`
- [ ] `RAZORPAY_CAPTURE_MODE=automatic`
- [ ] `RAZORPAY_LIVE_KEY_ID=rzp_live_<live-id>`
- [ ] `RAZORPAY_LIVE_KEY_SECRET=<live-secret>`
- [ ] `RAZORPAY_LIVE_WEBHOOK_SECRET=<independent live signing secret>`
- [ ] Ensure `RAZORPAY_TEST_*` and legacy `RAZORPAY_*` variables are **unset**
- [ ] Subscribe Live webhook to `https://<production-domain>/api/webhooks/razorpay` for `payment.authorized`, `payment.captured`, `payment.failed`, `order.paid`
- [ ] Verify invalid signatures return `401`, duplicates return `200 { duplicate: true }`, and altered payloads are quarantined

## 7. Distributed Rate Limiting (Redis / Upstash)

- [ ] Provision isolated Staging and Production Redis instances (Upstash HTTPS REST recommended for Vercel serverless)
- [ ] `RATE_LIMIT_STORE=redis` (API process only — **not** required on worker)
- [ ] `RATE_LIMIT_REDIS_URL=https://<upstash-endpoint>` (no embedded credentials in REST URL; `http://`/`redis://` rejected in production)
- [ ] `RATE_LIMIT_REDIS_TOKEN=<upstash-rest-token>`
- [ ] If using a TCP `rediss://` managed Redis instead of Upstash REST, wire a compatible TCP `createStore` adapter before enabling
- [ ] Verify two requests across separate serverless instances share counters under distinct prefixes (`uvs:<env>:rl:<policy>:`)
- [ ] Verify simulated Redis outage returns fail-closed `503` (never `429` or silent fallback to `MemoryStore`)
- [ ] Note: `/api/webhooks/razorpay`, `/api/webhooks/shiprocket`, `/api/health`, and `/api/cron/worker` are exempt from the global `/api` IP quota; webhook/cron authentication remains enforced

## 8. Email (SMTP)

- [ ] `EMAIL_MODE=smtp`
- [ ] `SMTP_PORT=465` or `587`
- [ ] `SMTP_USER=<smtp-user>`
- [ ] `SMTP_PASS=<smtp-app-password-or-api-key>`
- [ ] `EMAIL_FROM=<verified-sender-address>`
- [ ] `EMAIL_SUPPORT_EMAIL=<support-mailbox>`
- [ ] Optional: `EMAIL_LOGO_URL=https://<public-https-logo-url>`
- [ ] Verify SPF/DKIM/DMARC records and send a synthetic order/password-reset email test to an approved inbox

## 9. Shiprocket (Production Shipping)

- [ ] `SHIPPING_MODE=shiprocket`
- [ ] `SHIPROCKET_TOKEN=<api-token>` **OR** both `SHIPROCKET_EMAIL` and `SHIPROCKET_PASSWORD`
- [ ] `SHIPROCKET_PICKUP_LOCATION=<exact-pickup-location-name>`
- [ ] `SHIPROCKET_PICKUP_PINCODE=<6-digit-warehouse-pincode>`
- [ ] `SHIPROCKET_WEBHOOK_TOKEN=<random-webhook-token>`
- [ ] `SHIPROCKET_COD_SHIPMENT_ENABLED=true` (required if `COD_ENABLED=true`)
- [ ] Configure webhook URL `https://<production-domain>/api/webhooks/shiprocket` sending `x-api-key` or `x-shiprocket-token`
- [ ] Confirm real pickup location, package weights/dimensions, serviceability, booking, tracking, and cancellation flow

## 10. Cron Worker

- [ ] Choose **one** scheduling strategy (avoid duplicate schedulers):
  - **Option A (Vercel Pro):** Deploy with `vercel.minute.json` (`* * * * *`) hitting `/api/cron/worker`
  - **Option B (Vercel Hobby / External Host):** Leave `vercel.json` at daily `0 0 * * *` and run `npm run worker` (`UVS_PROCESS_ROLE=worker`) as a persistent worker process (no Redis or Razorpay keys required on the worker)
- [ ] `CRON_SECRET=<independent 32+ byte random secret>` (required when using `/api/cron/worker`)
- [ ] Verify unauthorized calls return `401`, missing/short secret returns `503`, and two consecutive cycles complete cleanly without duplicate stock releases or notifications
- [ ] Review any previously queued/uncertain Test jobs before enabling the worker

## Optional Features (Enable Only When Configured)

- [ ] Google Sign-In: set matching `GOOGLE_CLIENT_ID` and `VITE_GOOGLE_CLIENT_ID` (otherwise hide the button)
- [ ] AI Shopping Assistant: set `OPENAI_API_KEY` (and optional `OPENAI_MODEL`), otherwise `/api/chat` returns `503`
- [ ] WhatsApp / Browser Push: currently mock-only (`WHATSAPP_MODE=mock`, `BROWSER_NOTIFICATION_MODE=mock`)
- [ ] Final check: run `npm run check:launch -- --cron` privately against the target production env settings and confirm zero blockers before launch
