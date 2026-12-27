# UVS Prime launch checklist

Local review. No public deployment or live transaction was performed. Keep test and live accounts, keys and data separate. Items marked “verify” need evidence before sign-off. They are not all confirmed defects.

## First action before any code upload

- [ ] Create a private repository for just the store. This folder is untracked inside a larger workspace. The local development directory includes PostgreSQL files and is ignored by Vercel but still visible to Git. Check Git exclusions before staging any files. Use an explicit source allowlist, review staged filenames and run a private secret scan. Never upload the parent workspace or the current directory as a raw archive.
- [ ] Verify a clean build after excluding local data and test artifacts. A clean lockfile install and hosting build succeeded locally using a separate source copy with synthetic database settings. Repeat on the hosting runtime.

## 1. Fix locally before sharing the project

- [ ] Rotate the exposed Razorpay Test pair privately. Update the backend, restart it and verify a new Test order. Keep the webhook signing secret separate.
- [ ] Patch Vite, then resolve the ExcelJS dependency chain through a compatible update or replacement. Verify GST export totals, dates, formulas and workbook opening. Run npm audit again. Avoid a forced downgrade.
- [ ] Fix the staging checklist and checker. The production runtime disables mock delivery even in Preview. Require manual courier in Admin or a configured carrier and test serviceability on the actual checkout page. The synthetic build currently checks configuration and HTML only.
- [ ] Confirm who may reconcile payments. Local database has one admin and zero with reconciliation access. Provision one trusted operator with a recorded change. Test access denied for other roles.
- [ ] Keep the three uncertain Test follow-ups on hold until checked. One existing mock shipment and three email reservations do not prove delivery. Do not replay these jobs as a group.
- [ ] Confirm server checkout totals with expired coupons, concurrent last-unit purchases, failed payment, customer retry, duplicate webhooks and delivery fees. Keep the real COD cap at ₹3,000 including delivery. Use a dedicated low-value staging fixture for testing.
- [ ] Set up repeatable checks on a clean install for pull requests. Include schema validation, disposable database migrations, service tests, browser tests, dependency checks and the hosting build. Exclude local databases, credentials, logs, customer files and test traces from deployment.

## 2. Prepare an isolated staging site

- [ ] Check existing Supabase project ownership and reference against the pinned staging target. Verify backup and restore, historical store configuration migration checksum, 42 migration records, worker lease fields and primary Test payment marker. Investigate mismatches before writes.
- [ ] Use a separate staging media bucket. Test authorized image upload, replacement, deletion and loading after redeployment. Keep service credentials server-side.
- [ ] Configure Vercel Preview, stable HTTPS origin, API role, same-origin /api, allowed frontend origins, independent authentication secret, public site URL and password reset URL. Protect the preview from public browsing and search indexing. Keep production variables separate.
- [ ] Verify API health and an actual catalog query, hard refresh on deep links, unknown-route behavior, API error responses, image caching, admin file limits and database connection pooling on the host.
- [ ] Allow Razorpay to reach /api/webhooks/razorpay and confirm invalid signatures are rejected. Select payment.authorized, payment.captured, payment.failed and order.paid. Verify automatic capture, browser-close recovery, duplicates, failure, retry, amount mismatch, inventory and payment reconciliation. Check provider logs and the corresponding stored event.
- [ ] Configure one scheduler. Default daily cron is too slow for timely abandoned checkout cleanup. Choose a supported minute schedule or persistent worker. Use a separate cron secret, review eligible jobs first, then verify two cycles, recovery after failure and stock released only once.
- [ ] Test a real SMTP test inbox with synthetic orders. Verify receipt, cancellation, shipment, password reset, one-use links, expiry and sender authentication. Keep test email restricted to intended recipients.

## 3. Verify customer and operations flows on staging

- [ ] Customer registration, duplicate registration, sign-in, sign-out, blocked users, account edits, saved addresses, password recovery, session expiry, cart merge and wishlist persistence.
- [ ] Home, categories, search, filters, product variants, images, stock, discounts, coupon limits, PIN code checks, shipping fees, taxes, payment cancellation and order history across reloads. Test phone and desktop including slow connections.
- [ ] Admin login and access limits, products, stock, media, homepage edits, categories, coupons, reviews, reports, invoice details, checkout status, dispatch, tracking, cancellation, returns and refund review.
- [ ] Refund approval records a decision. Document who issues the actual refund and checks the provider reference and settlement. Exercise duplicate and partial cases in Test mode where supported.
- [ ] Verify catalogs and policies with the store owner. The local catalog uses eight external Unsplash images and sample-style listings. Confirm actual product photos, prices, GST fields, stock, variants, weights, packed dimensions, service areas, support contacts, delivery estimates and return terms.
- [ ] If offering marketplace sales, test vendor onboarding, approval, blocked vendors, cross-vendor isolation, mixed carts, independent dispatch, commissions, returns and payout records. Local active catalog has zero vendor items. Transfers require external action and reconciliation. Confirm operator responsibilities before accepting vendor orders.
- [ ] Check real devices and browsers, keyboard access, contrast, tap targets, error messages and loading performance on a restricted connection. Measure cold first load and checkout with real images. Browser fixtures substitute some assets and APIs.

## 4. Production gates

- [ ] Use a separate production database, live payment marker, dedicated production storage, host-specific secrets, real domain and TLS. Verify backup restoration and a rollback procedure. Disable bootstrap credentials and restrict admin access.
- [ ] Complete merchant activation and settlement setup, configure Live keys only on production and validate the signed live webhook and settlement process with owner approval.
- [ ] Configure Shiprocket account, pickup, rates, PIN coverage, webhook token, tracking, cancellation and returns. Verify a courier booking and cancellation with approval. Current production checker requires Shiprocket. Manual prepaid launch requires an explicit change to that check and a tested manual dispatch workflow.
- [ ] Configure SMTP, sender domain, support mailbox and reset URLs. Review privacy, tax invoices, return terms, cancellation process and delivery promises against actual business practice.
- [ ] Review host proxy settings and shared rate limits, session token handling, static HTML security headers, logging redaction, database access controls, secret rotation and restore permissions. Verify alerts for failed webhooks, stuck payments, low stock, delayed jobs and provider errors.
- [ ] Run npm run check:launch -- --cron against the intended production settings privately if using cron. Confirm controlled end-to-end acceptance and order recovery before opening the site.

## 5. Optional or conditional work

- [ ] The backend Google client ID is absent locally. Enable Google login with matching frontend and backend client IDs and registered origins or hide the unconfigured control.
- [ ] The shopping assistant currently lacks an API key locally. Configure it only if desired. Confirm customer messaging about external processing or hide the widget while unavailable.
- [ ] WhatsApp delivery and browser push currently use simulations. Keep in-app messages available and avoid promising external alerts unless a provider is integrated.
- [ ] Confirm public domain, product sharing previews, canonical links, sitemap and crawler policy. Confirm which pages should be searchable.
- [ ] Decide whether automated refunds, courier cancellation, vendor bank transfers and additional notification channels are needed. Manual operation is possible with a documented owner and reconciliation.

## Browser test failures to resolve first

- [ ] Check the missing default payment email review response in the shared QA API fixtures for Admin Payments. At widths 390 and 430 the network guard blocked the request. Keep that guard active. Recheck the real admin page under a permitted account before deciding if CSS needs a change.
- [ ] Make the dashboard loading-state test deterministic. It schedules a 250 ms response before waiting for a loading indicator. Control the response until the loading assertion completes, then check the error and retry states again.
- [ ] Run the complete suite after corrections. Most browser scenarios rely on test data and mocked requests. Independently test real authentication, checkout, stock and provider responses on staging.

## Local verification evidence

| Check | Result and limits |
|---|---|
| Isolated clean dependency install | npm ci with install scripts disabled succeeded. Seven deprecation warnings. |
| Hosting build | npm run build:vercel passed in the isolated copy. Zero build warnings. 62 JS chunks, about 1.11 MB combined before compression. The largest was the React vendor chunk at roughly 214 KiB. Customers load chunks according to the route. |
| Staging fixture, lint, schema | npm run check:staging, npm run lint and Prisma validation passed. The fixture used synthetic values. |
| Tests | 741 service, script, shared and component cases passed plus six opt-in PostgreSQL integration tests. Both groups had zero failures and zero skipped. Temporary databases were migrated and removed. |
| Browser suite | 595 passed and 3 failed in the full two-worker run. All three passed on a focused single-worker rerun without source changes. Still intermittent. |
| Separate local smoke check | Built storefront in Chrome at 390 and 1366 pixels. Home, product, cart, sign-in, checkout, admin, wishlist and registration entry URLs showed content with zero uncaught page errors and zero measured document overflow. External requests and non-GET requests were blocked. Protected pages were checked as a guest. |
| API | Health, products and checkout options returned 200 through the local proxy. Orders, cart, wishlist and admin orders returned 401 without a session. |
| Production preflight | Local check with the cron option failed on 23 settings or groups. This reflects development settings. Remote deployment configuration was unavailable. |
| Dependency audit | Four entries across the lockfile. Vite critical (development tooling), ExcelJS high via unzipper high and uuid moderate. The application uses ExcelJS in GST reporting. No finding proves an actual incident. |
| Local store | 42 completed migration entries, 8 active items, lowest ₹4,499, 0 active vendor items, 0 Razorpay webhook records, 3 uncertain jobs. No explicit courier settings row. No admin with reconciliation access. Verify each remote environment separately. |

## Evidence links

- [Vite advisory](https://github.com/advisories/GHSA-p4f5-76q4-ffq7)
- [Unzipper advisory](https://github.com/advisories/GHSA-2756-j7rr-9464)
- [UUID advisory](https://github.com/advisories/GHSA-w5hq-g745-h8pq)
- [Razorpay webhook setup](https://razorpay.com/docs/payments/dashboard/account-settings/webhooks/)
- [Vercel environments](https://vercel.com/docs/deployments/environments)

