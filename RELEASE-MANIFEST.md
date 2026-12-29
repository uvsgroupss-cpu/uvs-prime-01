# UVS Prime Razorpay Preview release manifest

Status: isolated candidate prepared, including a Preview-only Admin Test-order diagnostic; relay project root points at its dedicated source directory and the previously verified Preview-only Trusted Source remains in place; **not deployed**.

- Base: `f1d53f88e310f02482f7ba705764a2eecfb5abf4`
- Branch: `razorpay-preview-release-20261221`
- Worktree: `C:\Users\Welcome\uvs-frontend-razorpay-release`
- UVS Preview target metadata: project `uvs-frontend-preview`, ID `prj_Mtq4qtjF1GqFtSlLT5Jlh7y6GXwn`; target host `uvs-frontend-preview.vercel.app`
- Dedicated relay project: `uvs-razorpay-webhook-relay`, ID `prj_KiocSeshqEJvR2EZTyRS6eJWW6BH`, in the existing `uvs3` Vercel scope. Its root directory is now `razorpay-webhook-relay`; it still has no deployment, Preview environment variables, or Git repository link.

## Included application paths and selected hunks

Only the listed Razorpay/Checkout hunks are included from shared files.

| Path | Included change |
|---|---|
| `.env.example` | `RAZORPAY_ENV` example changes from Live to Test (`@@ -74 +74 @@`). |
| `docs/razorpay-automatic-capture-implementation-plan.md` | Corrects the Create Order fields and documents local expiry (`@@ -17 +17 @@`). |
| `server/config.js` | In `validateRazorpay`, reject a Test/Live Key ID whose prefix does not match the selected environment. The adjacent Shiprocket config removals are excluded. |
| `server/config.test.js` | Test/Live fixture Key ID prefixes and a cross-mode Key ID rejection assertion in the Preview config test. Shiprocket config assertions are excluded. |
| `server/payment.js` | Mode-specific Key ID guard; omit unsupported `expire_by`; require returned receipt to match; add a read-only Test order/payment snapshot that validates provider evidence and returns sanitized fields. |
| `server/payment-provider.js` | Align provider order creation arguments with removal of provider-side `expire_by`. |
| `server/payment.test.js` | Assert supported Create Order body, reject mismatched receipt responses, and test the Test-only read-only order/payment snapshot and Live-mode rejection. |
| `server/payment-provider.test.js` | Valid Test/Live Key ID fixtures, receipt-shaped provider response, and environment-mismatch cases. |
| `server/payment-operations.test.js` | Test-only synthetic Key ID fixture updates required by prefix validation. |
| `server/payment-capture-recovery.test.js` | Test-only synthetic Key ID fixture update required by prefix validation. |
| `server/razorpay-webhook.test.js` | Test-only synthetic Key ID fixture update required by prefix validation. |
| `server/checkout-payment-guards.test.js` | Test-only Key ID fixture and a regression proving a missing Test database marker blocks provider access. Other COD/shipping test changes are excluded. |
| `server/controllers/admin-remaining.controller.js` | Add a Vercel Preview-only, Razorpay Test-only, Admin reconciliation-permission read-only diagnostic. It calls the existing runtime database-target validator before its Admin lookup, marker/order reads, or provider request; Preview `DATABASE_URL` and any configured `DIRECT_URL` must identify the approved Staging project. It then checks the Test marker, inspects only the latest linked attempt created within seven days, and reports whether an unused INR 1 order is eligible. No provider or database write is possible. |
| `server/routes/admin-payment-operations.routes.js` | Register the Preview-only Test order diagnostic beneath the existing authenticated Admin payment routes. |
| `server/admin-payment-reconciliation.test.js` | Test-only synthetic Key ID fixture update plus coverage for diagnostic authorization, Preview/Test/marker/database-identity guards, stale-attempt rejection, sanitized provider evidence, and one-rupee eligibility. A mismatched `DATABASE_URL` or configured `DIRECT_URL` is rejected before mocked database or provider access. |
| `src/Pages.jsx` | Only `loadRazorpayCheckout`: discard a previously loaded script without a constructor and reject a load that fails to define `window.Razorpay`. All other UI hunks are excluded. |
| `qa/tests/cart-checkout.spec.js` | Only the Checkout loader retry regression hunk: network failure, missing global, then successful retry. Other checkout/shipping tests are excluded. |

## Separate relay project paths

These are included as source only; they do not create or configure a Vercel project.

- `razorpay-webhook-relay/README.md`
- `razorpay-webhook-relay/api/razorpay-webhook.js`
- `razorpay-webhook-relay/package-lock.json`
- `razorpay-webhook-relay/package.json`
- `razorpay-webhook-relay/relay.js`
- `razorpay-webhook-relay/relay.test.js`
- `razorpay-webhook-relay/vercel.json`

## Explicitly excluded current-worktree paths

The following changed or newly created paths are otherwise not copied into the candidate; only selected hunks listed above are included:

`docs/production-configuration-checklist.md`, `package.json`, `prisma/schema.prisma`, `qa/support/mock-api.js`, `qa/tests/admin.spec.js`, `qa/tests/customer.spec.js`, `qa/tests/responsive.spec.js`, `qa/tests/vendor-marketplace-admin.spec.js`, `scripts/initialize-staging-payment-environment.js`, `scripts/staging-migrate.js`, `scripts/staging-migration-workflow.js`, `scripts/staging-migration-workflow.test.js`, `server/admin-coupons.test.js`, `server/admin-delivery-timestamp.test.js`, `server/admin-navigation.test.js`, `server/admin-orders.integration.test.js`, `server/admin-orders.test.js`, `server/admin-products.test.js`, `server/admin-settings.test.js`, `server/admin-routes.js`, `server/auth-routes.js`, `server/cod-eligibility.js`, `server/cod-eligibility.test.js`, `server/commerce.test.js`, `server/controllers/admin-remaining.controller.js`, `server/controllers/admin-store.controller.js`, `server/controllers/checkout.controller.js`, `server/controllers/order-operations.controller.js`, `server/controllers/order.controller.js`, `server/controllers/vendor-shipping.controller.js`, `server/controllers/vendor.controller.js`, `server/index.js`, `server/invoice.js`, `server/invoice.test.js`, `server/order-emails.js`, `server/order-emails.test.js`, `server/order-free-delivery.test.js`, `server/orders.test.js`, `server/payment-capture-recovery.js`, `server/phase5.test.js`, `server/product-validation.js`, `server/products-search.integration.test.js`, `server/razorpay-webhook.js`, `server/reviews.integration.test.js`, `server/routes/admin-store.routes.js`, `server/routes/vendor.routes.js`, `server/shipping-policy.js`, `server/shipping.js`, `server/shipping.test.js`, `server/storefront-hero.integration.test.js`, `server/vendor-checkout-integration.test.js`, `server/vendor-shipping.test.js`, `server/vendor.controller.test.js`, `server/worker-scheduler.test.js`, `shared/site-content.js`, `src/AdminDesignTokens.css`, `src/AdminPanel.jsx`, `src/AdminProducts.css`, `src/AdminProducts.jsx`, `src/AdminSettings.jsx`, `src/AdminShipping.jsx`, `src/AdminShippingPolicies.jsx`, `src/PremiumStorefront.css`, `src/adminNavigation.js`, `src/api/admin.api.js`, `src/api/checkout.api.js`, `src/api/vendor-applications.api.js`, `src/components/vendor/VendorApplicationForm.jsx`, `src/components/vendor/VendorShipping.jsx`, `docs/master-preview-readiness-checklist.md`, `docs/uvs-prime-package-measurement-sheet.md`, `prisma/migrations/20261210120000_four_zone_shipping_rates/migration.sql`, `prisma/migrations/20261210143000_shipping_mode_isolation/migration.sql`, `prisma/migrations/20261210150000_vendor_registration_toggle/migration.sql`, `scripts/inspect-preview-migration-history.js`, `scripts/inspect-preview-shipping-readiness.js`, `server/admin-migration-status.test.js`, `server/admin-own-courier-policy.test.js`, `server/admin-promotion.js`, `server/admin-promotion.test.js`, `server/cod-readiness.js`, `server/cod-readiness.test.js`, `server/order-cart.js`, `server/order-cart.test.js`, `server/routes/admin-migration-status.routes.js`, `server/shipping-policy.test.js`, `server/shipping-settings.js`, `server/shipping-weight.js`, `server/shipping-weight.test.js`, `server/vendor-registration.js`, `shared/shipping-zones.js`, and `src/AdminMigrationStatus.jsx`.

Additional hunks explicitly excluded from included shared files:

- `server/controllers/admin-remaining.controller.js`: only the selected Razorpay diagnostic hunk in the include table is included; the global shipping-policy selection and invoice issuance guard remain excluded.
- `server/config.test.js`: Shiprocket defaults assertions.
- `src/Pages.jsx`: cart, shipping quote, coupon, and checkout UI changes outside the loader.
- `qa/tests/cart-checkout.spec.js`: shipping, address, coupon, and other checkout tests outside the loader test.
- `server/checkout-payment-guards.test.js`: COD and shipping changes outside the Test-marker guard.

The cart-consumption additions in `server/razorpay-webhook.js`, `server/payment-capture-recovery.js`, and `server/controllers/order-operations.controller.js` depend on the shared `server/order-cart.js` behavior and affect broader customer/payment-method flows. They are intentionally held for separate review rather than silently mixed into this Razorpay-only candidate. The invoice-issuance changes are likewise excluded because they change COD/mock customer flows.

## Verification in the isolated worktree

- Focused Razorpay, Admin payment, Checkout guard, capture recovery, webhook, and environment/security tests: **122 passed, 0 failed, 0 skipped**. Synthetic provider responses and in-memory database fixtures only; no Razorpay API call or database connection occurred.
- Relay tests: **16 passed, 0 failed, 0 skipped**, with mocked network calls.
- Checkout Playwright spec: **32 passed**, including the Razorpay Checkout loader retry regression.
- Production build: **PASS**.
- Lint: **exit 0 with 4 warnings** in unrelated existing staging-script, vendor-report, and App effect code.
- `git diff --check`: **PASS**; new manifest and relay files also have no trailing whitespace.
- Built frontend bundle scan: no server-only Razorpay Key Secret variable names found in `dist/`.
- Full backend service suite: **597 passed, 3 failed, 8 skipped (608 total)**. The failures are delivery timestamp, Admin navigation, and shipping settings expectations; none are Razorpay tests. They were not changed because shipping and general Admin behavior are excluded from this release.
- No payment or Checkout was initiated.

## Metadata-only Preview configuration and relay plan

- Authenticated Vercel CLI inspection confirms UVS Preview project `uvs-frontend-preview` (`prj_Mtq4qtjF1GqFtSlLT5Jlh7y6GXwn`) and relay project `uvs-razorpay-webhook-relay` (`prj_KiocSeshqEJvR2EZTyRS6eJWW6BH`) under `uvs3`. Relay root directory is `razorpay-webhook-relay`; it has no Git link, Preview deployment, or Preview variables. No Production environment variables or Production database were queried.
- The Preview Razorpay variable-name listing for `uvs-frontend-preview` contains `PAYMENT_MODE`, `RAZORPAY_ENV`, `RAZORPAY_CAPTURE_MODE`, `RAZORPAY_TEST_KEY_ID`, `RAZORPAY_TEST_KEY_SECRET`, and `RAZORPAY_TEST_WEBHOOK_SECRET`. Values were not printed.
- A sanitized Preview environment pull confirms `RAZORPAY_ENV=test`, `PAYMENT_MODE=razorpay`, `RAZORPAY_CAPTURE_MODE=automatic`, and `NODE_ENV=production`. The non-secret `SUPABASE_URL` identifies the approved Staging project, but this does not prove the separate secret `DATABASE_URL`: Vercel refused to pull its value and wrote a sensitive placeholder, making the database URL unidentifiable. `DIRECT_URL` is absent from the Preview variable list. No database connection was attempted, so `PaymentDataEnvironment` remains unverified. The diagnostic fails closed on a missing, malformed, or non-Staging Preview database target before its own Admin lookup, marker/order reads, or Razorpay request; a synthetic regression test verifies mismatched URLs are blocked.
- The existing `payments:verify-test-db` script is not read-only: it upserts the Test marker when missing. It was not run. Do not use it for this read-only audit.
- Relay Preview currently has no environment variables. Its only required variables are `RAZORPAY_ENV=test` and `RAZORPAY_TEST_WEBHOOK_SECRET`; the latter must be securely copied from UVS Preview's existing Test secret without displaying it. No API credentials or additional variable names are needed on the relay.
- Trusted Source: last verified in UVS Preview for only `uvs-razorpay-webhook-relay`, with the sole relay rule **Preview → UVS Preview**. The pre-existing UVS Preview self-source rule remains unchanged. Vercel Authentication remains enabled on UVS Preview. Current CLI project inspection does not expose Trusted Sources; the browser dashboard did not load, and no protection settings were changed.
- Razorpay Test webhook URL template: `https://<dedicated-relay-preview-host>.vercel.app/api/razorpay-webhook`. The actual host is not known until the dedicated project exists. Subscribe to `payment.authorized`, `payment.captured`, `payment.failed`, and `order.paid` in Test Mode only. Do not put credentials in the URL.
- Vercel documents Deployment Protection as project-scoped. No path-only exception for the UVS Preview app was verified. Razorpay cannot authenticate through Vercel SSO, so the dedicated relay's sole Preview endpoint must have a separately approved public-ingress boundary protected by its raw-body HMAC; keep the UVS Preview app's SSO unchanged. The owner must confirm the relay project's exact Preview protection scope before deployment. If that would expose any UVS app URL or a relay Production deployment, stop.

## Additional security audit

- The official Cloudflare dashboard remains at its SSO login screen. No Worker, route, domain, plan, or deployment was inspected or changed; no DNS was changed. The Razorpay dashboard also redirects to its official login screen, so no Test webhook or capture setting was inspected or changed.
- The Vercel automation-bypass entry previously identified remains active. Repository/local automation searches found no dependency, but external automation dependencies are unknown, so it was not revoked or rotated. The owner must audit external use before changing it; its value is not included here.
- No Production environment variables, Production database, Live Razorpay API, Live webhook, payment, or database write was accessed.

## Deployment holds

1. **Cloudflare owner authentication:** sign in to the official Cloudflare Dashboard with the account's SSO. Until authenticated, no suitable Worker/domain/plan can be established. Do not paste credentials into chat.
2. **Public ingress:** Vercel Hobby does not expose only the relay Preview endpoint publicly while preserving its Production protection; the relay `.vercel.app` URL is protected. Do not disable SSO, use a bypass token/exception, or expose UVS Preview. The account owner must provide a Vercel-supported Preview-only ingress or another authenticated path compatible with UVS Trusted Sources.
3. **Preview database identity:** Vercel marks `DATABASE_URL` as a secret that cannot be pulled; the Preview `SUPABASE_URL` match is not evidence for the database connection. The owner must use an approved secure method to establish the actual `DATABASE_URL` project reference and add/confirm `DIRECT_URL` if required. Only then may a genuinely read-only marker query be run. Do not run `payments:verify-test-db` because it can write the marker.
4. **Razorpay Dashboard (Test Mode only):** after an actual public Test ingress exists, configure its exact deployed HTTPS URL and exactly `payment.authorized`, `payment.captured`, `payment.failed`, and `order.paid`, using the existing Test webhook secret. Separately verify **Account & Settings → Payments Capture → Automatic Capture** applies to Orders API, with the intended automatic timeout/refund policy. No Dashboard setting was changed.
5. **Preview deployment and provider check:** deploy only the isolated Preview candidate after DB target/marker verification. The new Admin-only route `/api/admin/payment-reconciliation/attempts/:id/test-order` performs fresh GET-only reads for a recent linked attempt, sanitizes provider details, and reports one-rupee eligibility. It has only mocked tests so far. Use it only after the Preview deployment and DB identity are verified.
6. **Acceptance evidence:** still required are real Test API authentication and fresh eligible order evidence, actual Razorpay webhook delivery and ledger correlation, a manually initiated Test payment, captured status, and exactly-once Staging persistence/recovery evidence. No payment, provider request, webhook delivery, or database write has occurred.
7. **Automation-bypass rotation:** the owner must identify external dependencies of the existing Vercel automation-bypass entry, then safely revoke/rotate and update only dependent secure configuration. Do not use or disclose the existing value.
