# UVS Prime — Phase 10 Release Candidate Checklist

**Release Candidate Status: NO-GO** (pending external infrastructure provisioning, dashboard authorization, and `autoFilter` parity for the `write-excel-file` prototype).

Target stack: **Vercel + Supabase + Upstash Redis + Razorpay** (plus Shiprocket & SMTP for Production).

---

## 1. Automated Local Checks (Completed & Verified)

- [x] `npm run lint` (`oxlint`): **0 errors, 0 warnings**
- [x] `npm run db:validate`: **Prisma schema valid** (42 migrations)
- [x] `npm run test:services`: **629 passed, 0 failures** (8 opt-in PostgreSQL integration tests skipped)
- [x] Frontend / config / script / relay tests: **143 passed, 0 failed**
- [x] `npm --prefix razorpay-webhook-relay test`: **16 passed, 0 failed**
- [x] `npm run qa:e2e` (isolated mock QA server + local Chrome): **598 passed, 0 failed** (preceding audit)
- [x] `npm run check:staging`: **PASS** (synthetic Preview config + Vite `8.4.6` production-target build)
- [x] `vercel.json` non-API security-header route regex verified (`/api`, `/api/`, `/api/health`, `/api/orders` excluded; `/`, `/index.html`, `/products/123` matched)
- [x] Upstash REST adapter verified for atomic `EVAL` increments, shared counters across independent instances, TTL expiration resets, policy-prefix isolation (with `prefix` preserved to avoid `ERR_ERL_DOUBLE_COUNT`), HTTP/Redis error fail-closed `503`, malformed-response rejection, and timeouts
- [x] Isolated `write-excel-file@4.1.23` GST prototype verified (**0 vulnerabilities**, 33.5% smaller XLSX, **100% parity** on sheet names, row counts, data values, totals, currency/date/rate formats, frozen panes, and `autoFilter`; `exceljs@4.4.0` retained in production pending visual Excel/LibreOffice review and explicit approval)

---

## 2. External Dependencies & Manual Dashboard Checks (Required Before GO)

### Upstash Redis (Rate Limiting)
- [ ] Create **two separate** Upstash Redis databases: `uvs-staging-rl` (Preview) and `uvs-prod-rl` (Production)
- [ ] Copy HTTPS REST URL → `RATE_LIMIT_REDIS_URL` and REST token → `RATE_LIMIT_REDIS_TOKEN` (API env only; **never** on worker or `VITE_*`)
- [ ] Set `RATE_LIMIT_STORE=redis` in Preview and Production
- [ ] Run a live smoke test across two cold-started requests confirming shared counters and `429` enforcement

### Supabase (Database & Media Storage)
- [ ] Owner confirms exact organization, ref, and role for `oyxcobiuevowdxjlqjsn` vs `ywjoqvafaexaxyxuerxy` ([database-identity-checklist.md](./database-identity-checklist.md))
- [ ] Set `UVS_PRODUCTION_SUPABASE_PROJECT_REF` in Vercel Production (must differ from `STAGING_PROJECT_REFERENCE`)
- [ ] Verify Preview `DATABASE_URL` and `DIRECT_URL` match the approved Staging ref (and `PaymentDataEnvironment` primary row = `test`)
- [ ] Verify Production `DATABASE_URL` and `DIRECT_URL` match the approved Production ref (and `PaymentDataEnvironment` primary row = `live`)
- [ ] Verify all 42 Prisma migrations and checksums read-only; verify automated backups and restore drill
- [ ] Provision isolated Staging and Production Supabase Storage buckets (`SUPABASE_URL`, `SUPABASE_MEDIA_BUCKET`, `SUPABASE_SERVICE_ROLE_KEY`)

### Razorpay & Webhook Relay
- [ ] Rotate previously exposed Razorpay Test Mode keys
- [ ] Resolve Vercel-supported Preview-only public ingress for `uvs-razorpay-webhook-relay` (without disabling UVS Preview SSO)
- [ ] Configure relay Preview env: only `VERCEL_ENV=preview`, `RAZORPAY_ENV=test`, `RAZORPAY_TEST_WEBHOOK_SECRET`
- [ ] Configure Test webhook URL + events (`payment.authorized`, `payment.captured`, `payment.failed`, `order.paid`) and confirm Automatic Capture in Test Dashboard
- [ ] Run full end-to-end Test Mode payment acceptance (browser-close recovery, failed payment, duplicate delivery, changed-payload quarantine)
- [ ] For Production launch: complete merchant KYC/activation, configure `RAZORPAY_LIVE_*` only in Production, and verify Live webhook

### Vercel & Infrastructure
- [ ] Audit/revoke/rotate existing Vercel automation-bypass token
- [ ] Choose **one** cron strategy: Vercel Pro (`vercel.minute.json`, `* * * * *`) **or** persistent external worker (`npm run worker`); set 32+ byte `CRON_SECRET`
- [ ] Set `PUBLIC_SITE_URL`, `PASSWORD_RESET_URL`, `FRONTEND_URL`, `AUTH_JWT_SECRET`, `ALLOW_PREVIEW_MOCK_SHIPPING` (Preview only if mock shipping desired; **never** Production)
- [ ] Review `Content-Security-Policy-Report-Only` violations in Staging (verify Google Sign-In `gsi/style`, Razorpay checkout, Supabase media, and any cross-origin `VITE_API_URL`) before promoting to enforced CSP
- [ ] Verify HSTS appears on Production HTTPS responses only (never Preview) and enable edge HSTS only after subdomain TLS verification

### Email, Shipping & Optional Features
- [ ] Configure SMTP (`EMAIL_MODE=smtp`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM`, `EMAIL_SUPPORT_EMAIL`) and verify SPF/DKIM/DMARC + test email
- [ ] Configure Shiprocket (`SHIPPING_MODE=shiprocket`, credentials, pickup location/PIN, `SHIPROCKET_WEBHOOK_TOKEN`, `SHIPROCKET_COD_SHIPMENT_ENABLED`) and verify serviceability + booking/cancel
- [ ] Decide on optional features: Google OAuth (`GOOGLE_CLIENT_ID` = `VITE_GOOGLE_CLIENT_ID`), AI assistant (`OPENAI_API_KEY`); confirm mock-only WhatsApp/browser push messaging is clearly communicated
- [ ] Run `npm run check:launch -- --cron` privately against the target Production env and verify exit code `0`

---

## 3. Unresolved Risks

| Risk | Severity | Current Mitigation / Next Action |
|---|---|---|
| No live Upstash Redis database provisioned yet | **High** | Adapter implemented & tested locally; provision Staging/Prod Upstash DBs and smoke-test |
| Supabase project ref discrepancy unconfirmed | **High** | Safety guards block mismatched/unverified targets; owner must confirm refs read-only |
| Relay Preview public ingress blocked by Vercel Hobby SSO | **High** | UVS Preview SSO preserved; owner must approve supported ingress option |
| `exceljs@4.4.0` (`unzipper` high, `uuid` moderate) | **Medium** | Write-only in `server/gst-report.js`; `write-excel-file@4.1.23` prototype has 0 CVEs and full automated parity including `autoFilter` — ready for visual Excel/LibreOffice check before swapping |
| Static HTML CSP is still `Report-Only` | **Medium** | Collect real Staging reports first, then enforce |
| JWT stored in `localStorage` | **Low–Medium** | Bearer flow preserved safely; plan future CSRF-protected `HttpOnly` cookie migration |
| `StoreConfig.supportPhone` DB schema `@default` placeholder | **Low** | App code defaults to `null`; drop DB default in a future planned migration |
| WhatsApp & browser push are mock-only | **Low** | Guarded to throw if switched away from `mock`; keep expectations explicit |

---

## 4. Go / No-Go Recommendation

**Recommendation: NO-GO for Production deployment today.**

Application code and automated verification are in strong shape (`1,365+` passing automated tests, `0` critical npm audit issues, `0` lint warnings), and `uvs-prime` is **ready for Staging infrastructure provisioning** once the owner authorizes the exact Supabase project refs and rotates exposed Test keys. Production launch becomes **GO** only after every item in Section 2 is verified with evidence and `npm run check:launch -- --cron` exits `0` against the real Production environment.
