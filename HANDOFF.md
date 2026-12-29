# UVS Prime — Friend Handoff & Deployment Guide

- **Source commit:** `f578c89` (`f578c890a292e8d952a6de5baa546b5bcd0bfd3a`)
- **Commit date:** `2026-12-27 11:04:39 +0530`
- **Package contents:** Source code, static assets (`public/`, `email-previews/`), Prisma schema + all **45** migrations + `prisma/seed.js`, `scripts/`, `docs/`, `qa/`, `docker/`, `supabase/`, and `razorpay-webhook-relay/`.
- **Excluded on purpose:** `.env*` (replaced with placeholder-only `.env.example`), `node_modules`, `.git`, `dist`, `test-results`, `playwright-report`.
- **Secrets included:** **Zero** real credentials or tokens. Generate fresh secrets for every environment.

---

## Important Code References to Update for Your Own Accounts

Before deploying to your **own** Supabase and Vercel accounts, update these hardcoded project identifiers in your fork/copy:

1. **Staging Supabase project ref** in `server/database-target.js` (line 8):
   - Replace `export const STAGING_PROJECT_REFERENCE = '...'` with your own **20-character lowercase** Supabase **Staging** project reference.
   - Vercel **Preview** validates `DATABASE_URL` and `DIRECT_URL` against this constant.
2. **Webhook relay target URL** in `razorpay-webhook-relay/relay.js` (line 3):
   - Replace `export const PREVIEW_WEBHOOK_TARGET = '...'` with your own deployed Preview webhook endpoint:
     `https://<your-preview-deployment-url>/api/webhooks/razorpay`
   - The relay intentionally refuses environment-variable URL overrides (`RAZORPAY_PREVIEW_WEBHOOK_URL` is forbidden).
3. **Migration list note** in `scripts/staging-migration-workflow.js`:
   - `prisma/migrations/` contains **45** migrations, including the latest `20261227110500_enforce_marketplace_grant_sod`.
   - `CURRENT_MIGRATION_NAMES` in `scripts/staging-migration-workflow.js` currently lists **44** (predating `20261227110500_enforce_marketplace_grant_sod`). Update/review that list if you use `npm run db:migrate:staging:*`, or apply all 45 migrations in order via a fresh Prisma deploy (Step 3).
4. **SMTP host** in `server/email.js` (line 4):
   - `SMTP_HOST` defaults to `'smtp.hostinger.com'`. If you use another SMTP provider (Resend SMTP, Brevo, SES, etc.), update that line.

---

## Prerequisites

- **Node.js** `22+` (main app rehearsed on Node `24.2+` / `26`; relay requires `>=22`) and `npm`
- **Supabase** account (two separate projects: **Staging/Preview** and **Production**)
- **Razorpay** account (Test Mode for Preview; Live Mode + KYC for Production)
- **Vercel** account (deploy in region **`dub1`** / Dublin, matching `vercel.json`)
- *(Optional for Production)* **Upstash Redis** (for shared rate limiting), **Shiprocket** account, **SMTP** mailbox, **Google OAuth** Web Client ID, **OpenAI** API key

Install dependencies locally:

```bash
npm install
cd razorpay-webhook-relay && npm install && cd ..
```

Run offline sanity checks (no DB, no provider calls):

```bash
npm run db:validate
npm run test:services
cd razorpay-webhook-relay && npm test && cd ..
```

---

## Step 1 — Create Supabase Project & Storage Bucket

Create **two isolated Supabase projects** (never share Staging and Production databases):

1. In the Supabase Dashboard, create:
   - **Staging project** (for Vercel Preview + Razorpay Test Mode)
   - **Production project** (for Vercel Production + Razorpay Live Mode)
2. Note each project's **20-character lowercase Project Reference** (from **Project Settings → General** or the project URL `https://<project-ref>.supabase.co`).
3. Update `STAGING_PROJECT_REFERENCE` in `server/database-target.js` to your **Staging** project ref (leave your Production ref for `UVS_PRODUCTION_SUPABASE_PROJECT_REF` in Vercel Production only).
4. **Create the media Storage bucket** in each Supabase project (**Storage → New bucket**):
   - Recommended name: `uvs-media` (or `staging-media` for Staging)
   - **Public bucket:** **ON** (public read for storefront images/videos; writes/deletes happen **only** through the server using `SUPABASE_SERVICE_ROLE_KEY`).
   - Do **not** add anonymous insert/update/delete policies on the bucket.
   - Supported formats validated by the server: JPEG, PNG, WebP, AVIF (default max `10 MiB`, capped at `20 MiB`), MP4, WebM (default max `100 MiB`).

---

## Step 2 — Copy `DATABASE_URL`, `DIRECT_URL`, and `SUPABASE_*` Variables

In each Supabase project dashboard, gather these values privately (never paste into git or chat):

1. **Project Settings → Database → Connection string**:
   - **`DATABASE_URL`** (runtime serverless connection):
     Use the **Supabase Pooler** connection string (Transaction pooler port `6543` or Session pooler port `5432`):
     ```
     postgresql://postgres.<PROJECT_REF>:<URL_ENCODED_PASSWORD>@aws-0-<REGION>.pooler.supabase.com:6543/postgres?pgbouncer=true
     ```
     *(If the password contains special characters like `@`, `#`, `/`, `%`, URL-encode them first.)*
   - **`DIRECT_URL`** (migrations only — direct PostgreSQL connection, port `5432`):
     ```
     postgresql://postgres:<URL_ENCODED_PASSWORD>@db.<PROJECT_REF>.supabase.co:5432/postgres
     ```
2. **Project Settings → API**:
   - **`SUPABASE_URL`**: `https://<PROJECT_REF>.supabase.co`
   - **`SUPABASE_SERVICE_ROLE_KEY`**: the `service_role` secret key (**server-side only — never prefix with `VITE_`**)
   - **`SUPABASE_MEDIA_BUCKET`**: the exact bucket name created in Step 1 (e.g. `staging-media` or `uvs-media`)

> Local development guardrail: `server/database-target.js` rejects remote Supabase URLs when `NODE_ENV=development` (local dev requires a loopback PostgreSQL database at `127.0.0.1` or `[::1]`).

---

## Step 3 — Run Migrations, Seed Data, Payment Environment Marker & First Admin

### 3A. Apply All 45 Prisma Migrations

There are **45** migrations in `prisma/migrations/` from `20261006200000_init` through `20261227110500_enforce_marketplace_grant_sod` (including the security migrations `20261226161500_enable_public_tables_rls` and `20261226162000_revoke_public_table_privileges`, plus `20261227110500_enforce_marketplace_grant_sod`).

> **Important guardrail:** `prisma.config.ts` calls `preparePrismaCliDatabaseUrl()`, which blocks generic `npx prisma migrate deploy` against remote hosts by default. Take a database backup before migrating any existing database, and confirm the target project ref first.

For a **brand-new empty Supabase Staging database**:
- Option 1 (recommended): Update `STAGING_PROJECT_REFERENCE` in `server/database-target.js` and add `'20261227110500_enforce_marketplace_grant_sod'` to `scripts/staging-migration-workflow.js`, or temporarily run Prisma against your fresh DB using `DIRECT_URL` with an explicit one-off operator config (`prisma migrate deploy` using your fresh project's `DIRECT_URL`).
- Option 2: Verify `prisma/migrations/*/migration.sql` files and apply them strictly in chronological folder-name order via `psql "$DIRECT_URL"` (recording them in `_prisma_migrations` if using Prisma history tracking).

Verify all 45 migrations are applied and RLS is enabled on public tables (last 3 migrations: `20261226161500`, `20261226162000`, `20261227110500`).

Generate Prisma Client (also runs automatically on `npm install` and `npm run build:vercel`):

```bash
npm run db:generate
```

### 3B. Seed Catalog Data (Non-Production / Staging Only)

- **Local loopback DB:**
  ```bash
  npm run db:seed
  ```
  (`prisma/seed.js` refuses `NODE_ENV=production`. Seeds 3 categories, 8 products with initial stock 25, default `ShippingConfig`, and coupon `WELCOME10`.)
- **Staging Supabase DB** (after updating `STAGING_PROJECT_REFERENCE`):
  Set `DATABASE_URL` and `DIRECT_URL` in your shell with `NODE_ENV` NOT set to `production` and `VERCEL_ENV` unset, then run:
  ```bash
  node scripts/seed-staging-catalog.js
  ```
  (Upserts 3 categories and 8 products without overwriting existing records.)

### 3C. Set the `PaymentDataEnvironment` Marker

Payment creation, callback verification, and webhook processing **fail closed** until the `PaymentDataEnvironment` table has row `id = 'primary'` matching the active Razorpay environment:
- **Staging / Preview DB:** `environment = 'test'`
  - After updating `STAGING_PROJECT_REFERENCE`, you can run the guarded script:
    ```bash
    node scripts/initialize-staging-payment-environment.js
    ```
    (or `npm run payments:verify-test-db` with `NODE_ENV=development`, `PAYMENT_MODE=razorpay`, `RAZORPAY_ENV=test`, and matching Test credentials).
- **Production DB:** `environment = 'live'`
  - Insert `('primary', 'live')` into `PaymentDataEnvironment` **only** after independently verifying you are connected to the isolated Production database with zero test payment records.

### 3D. Create the Initial Admin Account

1. Set a strong random `ADMIN_INITIAL_SETUP_KEY` (minimum 32 characters) in the server env:
   ```bash
   node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
   ```
2. Open `https://<your-deployment-url>/admin/setup` (or `/admin/setup-development` locally).
3. Enter the setup key, admin email, and password.
4. **Immediately remove `ADMIN_INITIAL_SETUP_KEY`** from Vercel environment variables and redeploy.
5. Sign in at `/admin` and verify `GET /api/admin/me` succeeds.

---

## Step 4 — Create Razorpay Test & Live Keys + Webhooks

> Never mix Test and Live keys in the same environment, and never use legacy generic names (`RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`) — the server rejects them.

### Test Mode (for Vercel Preview)
1. Switch Razorpay Dashboard to **Test Mode**.
2. Go to **Settings → API Keys → Generate Test Key**:
   - Save `RAZORPAY_TEST_KEY_ID` (`rzp_test_...`)
   - Save `RAZORPAY_TEST_KEY_SECRET`
3. Verify **Payment Capture** is set to **Automatic capture** (`RAZORPAY_CAPTURE_MODE=automatic`).
4. Go to **Settings → Webhooks → Add New Webhook**:
   - **Webhook URL:** `https://<relay-preview-deployment>.vercel.app/api/razorpay-webhook` (once the relay is deployed with approved public ingress — see Step 6)
   - **Secret:** Generate an **independent** random secret (at least 32 chars) and save as `RAZORPAY_TEST_WEBHOOK_SECRET` (must match on **both** UVS Preview and the relay Preview env).
   - **Active events (exact 4 events):**
     - `payment.authorized`
     - `payment.captured`
     - `payment.failed`
     - `order.paid`

### Live Mode (for Vercel Production ONLY)
1. Switch Razorpay Dashboard to **Live Mode** (after KYC activation).
2. Generate Live API Keys → `RAZORPAY_LIVE_KEY_ID` (`rzp_live_...`), `RAZORPAY_LIVE_KEY_SECRET`.
3. Verify **Automatic capture** (`RAZORPAY_CAPTURE_MODE=automatic`).
4. Create a **separate** Live webhook pointing to `https://<your-production-domain>/api/webhooks/razorpay` with an **independent** secret → `RAZORPAY_LIVE_WEBHOOK_SECRET`.
5. Select the same 4 events: `payment.authorized`, `payment.captured`, `payment.failed`, `order.paid`.

*(Note: Production receives Razorpay Live webhooks directly at `/api/webhooks/razorpay`; the relay project is strictly for Preview Test Mode.)*

---

## Step 5 — Deploy Main App & Webhook Relay on Vercel (`dub1`)

Both `vercel.json` files are already pinned to region **`dub1`** (Dublin):
- Main app: `vercel.json` → `"regions": ["dub1"]`, builds `server/index.js` (`@vercel/node`) + `npm run build:vercel` (`@vercel/static-build` → `dist`), routes `/api` & `/api/(.*)` to Express, SPA fallback to `/index.html`, cron `/api/cron/worker` (`0 0 * * *` daily for Hobby plan).
- Relay app: `razorpay-webhook-relay/vercel.json` → `"regions": ["dub1"]`, `api/razorpay-webhook.js` (`maxDuration: 15`).

### 5A. Deploy Main App (Root Directory: `.`)
1. Import the repo into Vercel as project #1 (e.g. `uvs-prime`).
2. Leave **Root Directory** as `.` (repo root).
3. Framework preset / build uses `vercel.json` (`npm run build:vercel`, output `dist`, region `dub1`).
4. Configure **Preview** and **Production** environment variables (see matrix in Step 6 below) **before** deploying.
5. Note your stable **Preview** URL (e.g. `https://<project>-git-<branch>-<team>.vercel.app`).
6. *(Optional minute cron on Pro plan)*: run `npm run cron:minute-config` and deploy with `vercel deploy --prod --local-config vercel.minute.json` (requires `CRON_SECRET`). Do **not** run a separate always-on worker alongside Vercel Cron — choose **one** scheduler only.

### 5B. Deploy Razorpay Test Webhook Relay (Root Directory: `razorpay-webhook-relay`)
1. Update `PREVIEW_WEBHOOK_TARGET` in `razorpay-webhook-relay/relay.js` to:
   `https://<your-main-app-preview-url>/api/webhooks/razorpay`
2. Import the same repo as a **separate** Vercel project #2 (e.g. `uvs-razorpay-webhook-relay`).
3. Set **Root Directory** to `razorpay-webhook-relay`.
4. Confirm region **`dub1`** (from `razorpay-webhook-relay/vercel.json`).
5. Add **only** the Preview environment variables listed in Step 6B (no Live keys, no API keys, no Production env vars).

---

## Step 6 — Environment Variables (Preview vs Production) & Protection Setup

### 6A. Main App — Preview vs Production Matrix

Generate fresh random secrets (`AUTH_JWT_SECRET`, `CRON_SECRET`, `ADMIN_INITIAL_SETUP_KEY`):
```bash
node -e "console.log(require('node:crypto').randomBytes(64).toString('hex'))"
```

| Variable | Vercel **Preview** (Staging / Test) | Vercel **Production** (Live) | Notes |
| --- | --- | --- | --- |
| `NODE_ENV` | `production` | `production` | Required by runtime guard even on Preview |
| `VERCEL_ENV` | *(auto: `preview`)* | *(auto: `production`)* | Injected automatically by Vercel |
| `UVS_PROCESS_ROLE` | `api` | `api` | API-only on Vercel serverless |
| `VITE_API_URL` | `/api` | `/api` | Same-origin API path (only client URL) |
| `FRONTEND_URL` | `https://<preview-url>` | `https://<prod-domain>` | Origin-only HTTPS (comma-separate if needed) |
| `PUBLIC_SITE_URL` | `https://<preview-url>` | `https://<prod-domain>` | Required HTTPS URL |
| `PASSWORD_RESET_URL` | `https://<preview-url>/reset-password` | `https://<prod-domain>/reset-password` | Required in Production for reset emails |
| `DATABASE_URL` | Staging pooler URL | Production pooler URL | Must match project ref checks |
| `DIRECT_URL` | *(omit or Staging direct URL)* | *(omit at runtime; migrations only)* | Keep out of runtime if unused |
| `UVS_PRODUCTION_SUPABASE_PROJECT_REF` | **UNSET** *(fails if set!)* | `<20-char prod ref>` | Must differ from `STAGING_PROJECT_REFERENCE` |
| `AUTH_JWT_SECRET` | Fresh random ≥32 bytes | Separate fresh random ≥32 bytes | Do not reuse across envs |
| `ADMIN_INITIAL_SETUP_KEY` | One-time ≥32 chars *(remove after)* | One-time ≥32 chars *(remove after)* | Delete after creating first admin |
| `CRON_SECRET` | Optional ≥32 bytes | Required if using cron (≥32 bytes) | Protects `GET /api/cron/worker` |
| `RATE_LIMIT_STORE` | `memory` *(or `redis`)* | `redis` (recommended) | Use Upstash HTTPS REST for multi-instance |
| `RATE_LIMIT_REDIS_URL` | *(if redis)* Upstash HTTPS URL | Upstash HTTPS URL | API-only |
| `RATE_LIMIT_REDIS_TOKEN` | *(if redis)* Upstash token | Upstash token | API-only |
| `PAYMENT_MODE` | `razorpay` | `razorpay` | `mock` is blocked in Preview/Production |
| `RAZORPAY_ENV` | `test` | `live` | Fails closed on mismatch |
| `RAZORPAY_CAPTURE_MODE` | `automatic` | `automatic` | Verify Auto-Capture in Razorpay |
| `RAZORPAY_ORDER_EXPIRY_SECONDS` | `1800` | `1800` | Optional (default 1800s) |
| `RAZORPAY_TEST_KEY_ID` | `rzp_test_...` | **UNSET** | Must be absent in Production |
| `RAZORPAY_TEST_KEY_SECRET` | Test key secret | **UNSET** | Must be absent in Production |
| `RAZORPAY_TEST_WEBHOOK_SECRET` | Independent test webhook secret | **UNSET** | Must match relay project |
| `RAZORPAY_LIVE_KEY_ID` | **UNSET** | `rzp_live_...` | Must be absent in Preview |
| `RAZORPAY_LIVE_KEY_SECRET` | **UNSET** | Live key secret | Must be absent in Preview |
| `RAZORPAY_LIVE_WEBHOOK_SECRET` | **UNSET** | Independent live webhook secret | Must be absent in Preview |
| `SHIPPING_MODE` | `mock` *(or `shiprocket`)* | `shiprocket` | `mock` forbidden in Production |
| `ALLOW_PREVIEW_MOCK_SHIPPING` | `true` *(if mock shipping)* | **UNSET / `false`** | Required opt-in in Preview only |
| `COD_ENABLED` | `false` | `true` / `false` | Manual Courier does not support COD |
| `MOCK_COD_ENABLED` | `false` | `false` | Must NOT be `true` in Production |
| `STANDARD_SHIPPING_FEE` | `99` | `99` | Default fee (INR) |
| `EXPRESS_SHIPPING_FEE` | `199` | `199` | Default fee (INR) |
| `SHIPROCKET_*` | *(optional in Preview)* | Required (`TOKEN` or `EMAIL`+`PASSWORD`, `PICKUP_LOCATION`, `PICKUP_PINCODE`, `WEBHOOK_TOKEN`, `COD_SHIPMENT_ENABLED`) | See `.env.example` for full list |
| `MEDIA_STORAGE_PROVIDER` | `supabase` | `supabase` | Required for durable uploads |
| `SUPABASE_URL` | Staging Supabase URL | Production Supabase URL | `https://<ref>.supabase.co` |
| `SUPABASE_SERVICE_ROLE_KEY` | Staging service_role key | Production service_role key | Server-side only |
| `SUPABASE_MEDIA_BUCKET` | Staging bucket name | Production bucket name | Public-read bucket |
| `EMAIL_MODE` | `mock` *(or `smtp`)* | `smtp` | Required in Production |
| `SMTP_PORT` | *(if smtp)* `465` or `587` | `465` | Hostinger default: `smtp.hostinger.com` |
| `SMTP_USER` / `SMTP_PASS` / `EMAIL_FROM` | *(if smtp)* | Required | Sender mailbox credentials |
| `EMAIL_SUPPORT_EMAIL` | Support address | Support address | Optional footer address |
| `EMAIL_LOGO_URL` | Optional HTTPS URL | Optional HTTPS URL | Optional email header logo |
| `WHATSAPP_MODE` | `mock` | `mock` | Mock-only in this release |
| `BROWSER_NOTIFICATION_MODE` | `mock` | `mock` | Mock-only in this release |
| `GOOGLE_CLIENT_ID` / `VITE_GOOGLE_CLIENT_ID` | Optional matching pair | Optional matching pair | Leave both unset if disabled |
| `OPENAI_API_KEY` / `OPENAI_MODEL` | Optional (`gpt-4o-mini`) | Optional (`gpt-4o-mini`) | Server-side only (`POST /api/chat`) |
| `STOCK_WRITES_PAUSED` | `false` | `false` | Emergency flag |
| `HERO_VIDEO_ENABLED` | `false` / `true` | `false` / `true` | Set `true` after migration `20261010140000` |

> Run `npm run check:launch` (with your Production env loaded locally only in memory or CI) to print missing/incompatible **setting names only** before going live.

### 6B. Relay Project (`razorpay-webhook-relay`) — Preview Env ONLY

| Variable | Value |
| --- | --- |
| `VERCEL_ENV` | *(auto: `preview`)* |
| `RAZORPAY_ENV` | `test` |
| `RAZORPAY_TEST_WEBHOOK_SECRET` | Same independent secret as UVS Preview |

**Forbidden on the relay (fails closed if any are set):** `RAZORPAY_LIVE_KEY_ID`, `RAZORPAY_LIVE_KEY_SECRET`, `RAZORPAY_LIVE_WEBHOOK_SECRET`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `RAZORPAY_PREVIEW_WEBHOOK_URL`.

### 6C. Vercel Trusted Sources & Relay Protection Exception

Keep **UVS Prime Preview SSO / Vercel Authentication ENABLED** — never turn off Deployment Protection on the entire Preview storefront and never embed bypass tokens in webhook URLs!

1. **UVS Main App → Project Settings → Deployment Protection → Trusted Sources:**
   - Add a **Preview → Preview** rule trusting **only** your `uvs-razorpay-webhook-relay` project.
   - Do **not** add Production or Development trust rules.
   - The relay automatically fetches a short-lived Vercel OIDC token (`getVercelOidcToken()`) and forwards it in the `x-vercel-trusted-oidc-idp-token` header to `/api/webhooks/razorpay`.
2. **Relay Project public ingress for Razorpay:**
   - Razorpay's webhook servers **cannot** send Vercel OIDC tokens or pass Vercel SSO.
   - On the relay project's **Deployment Protection**, do **not** disable protection for the main UVS storefront and do **not** paste secrets or bypass tokens into the Razorpay URL.
   - Configure an approved **single-endpoint / Preview-only ingress option** on the relay project (e.g., a Vercel-supported protection exception / custom domain scoped only to the relay Preview endpoint `/api/razorpay-webhook`, while keeping **Production** protected and keeping **UVS Preview SSO enabled**).
   - Security note: The relay itself enforces strict HMAC-SHA256 verification (`timingSafeEqual`) on raw bytes, event-ID format check, `1 MB` body limit, `application/json` content-type, supported event allowlist, and the fixed `PREVIEW_WEBHOOK_TARGET`. The main UVS Preview app verifies the HMAC signature a **second time** and enforces event-ID/digest idempotency + changed-payload quarantine.
3. **Production webhooks:** Production runs on a public domain, so Razorpay Live posts directly to `https://<your-production-domain>/api/webhooks/razorpay`.

---

## Step 7 — Verify Health, Checkout & Test Payment

### 7A. Health & Config Checks
1. **Health endpoint:**
   ```bash
   curl -i https://<your-url>/api/health
   ```
   Expect HTTP `200` with:
   ```json
   { "data": { "status": "ok", "database": "connected" } }
   ```
   *(If Preview SSO is active, test via `vercel curl` or an authenticated browser session.)*
2. **Storefront & checkout options:** Open the storefront, verify seeded catalog loads, verify `GET /api/checkout/options` shows Razorpay enabled (confirms `PaymentDataEnvironment` matches `RAZORPAY_ENV`).
3. **Storage readiness:** Sign in to `/admin`, verify `GET /api/admin/media/storage` reports Supabase ready, and upload a test image (confirm public URL loads).
4. **Unsigned webhook rejection:**
   ```bash
   curl -i -X POST https://<relay-or-prod-url>/api/razorpay-webhook \
     -H "Content-Type: application/json" \
     -H "x-razorpay-event-id: evt_unsigned_check" \
     -d '{"event":"payment.captured"}'
   ```
   Expect HTTP `401` (`invalid_signature`), **not** a Vercel login redirect (`302`) or `404`. *(For Production direct endpoint, hit `/api/webhooks/razorpay`.)*

### 7B. End-to-End Razorpay Test Payment (Preview Only)
1. Enable **Manual Courier** in Admin (if using mock shipping in Preview) or configure Shiprocket.
2. Create a synthetic customer account and place a prepaid order using Razorpay **Test Mode** card/UPI details.
3. **Browser-close webhook test:** Place a second test order and close the checkout tab immediately after completing payment in the Razorpay popup (before the browser callback runs). Confirm the webhook updates order payment status to `paid` and the Razorpay Dashboard delivery log shows `200`.
4. **Failed payment test:** Complete a Razorpay Test Mode failed payment and confirm the order does not mark paid and stock is handled properly.
5. **Idempotency & Admin Payments:** Re-check **Admin → Payments** and **Razorpay Webhook delivery log** — confirm no duplicate stock deductions, no duplicate outbox entries, and no unexpected errors in Vercel function logs.
6. Confirm **no** Live credentials exist in Preview and **no** Test credentials exist in Production before opening live traffic.

---

## Useful Repo Scripts Reference

- `npm run dev:all` — local storefront + API (loopback DB + mock providers)
- `npm run build:vercel` — `prisma generate && vite build --mode production-target`
- `npm run check:staging` — offline staging rehearsal build (synthetic fixture only)
- `npm run check:launch` — checks Production env names for missing/incompatible values
- `npm run db:validate` / `npm run db:generate` / `npm run db:seed`
- `npm run test:services` — runs server unit tests (`node --test server/*.test.js`)
- `cd razorpay-webhook-relay && npm test` — runs relay unit tests
- `docs/STAGING-SETUP.md` & `razorpay-webhook-relay/README.md` — deeper architecture notes