# UVS Prime — Complete Multi-Vendor System Audit and Test Report

**Audit date:** 2026-11-16  
**Project:** UVS Prime  
**Repository reviewed:** `C:\Users\Welcome\uvs-frontend`  
**Audit mode:** Read-only application/database audit; local isolated tests only  
**Final verdict:** **NOT READY**

## 1. Executive summary

The repository contains an additive multi-vendor implementation covering vendor applications, membership-based access, vendor products, vendor order groups, category commission calculations, and balance summaries. The earlier manual payout write path has been disabled pending independent approval controls. Several server-side ownership filters are present and targeted mocked/unit tests exercise those filters.

The initial audit identified the findings below. The source-only remediation and the latest independent verification are recorded in Sections 19 and 20; the remaining database and policy gates still prevent release.

| Test group | Result |
|---|---:|
| Database-independent backend tests (latest completed rerun) | 391 passed, 0 failed |
| Frontend and mocked-email tests (latest rerun) | 42 passed, 0 failed |
| Isolated Playwright browser tests (latest rerun) | 576 passed, 0 failed |
| **Total distinct test cases in latest completed reruns** | **1,009 passed, 0 failed** |

These results do **not** prove database-backed tenant isolation or complete multi-vendor behavior. Eight database-dependent test suites were not run because no isolated disposable database could be verified. No production or staging database was contacted. Runtime RLS, actual database-role behavior, external provider behavior, and real API persistence therefore remain unverified.

The initial audit identified important findings that prevent release; source-level changes and their remaining blockers are recorded in Sections 19 and 20:

1. Vendor product creation does not accept a category, while checkout falls back to a 10% commission when no category rate is present. Category-wise commission cannot be reliably applied to vendor-created products.
2. The vendor authorization middleware checks suspension, but catalog and checkout eligibility do not check the vendor's status. A suspended vendor's published products can remain available for sale.
3. There is no append-only marketplace ledger or checkout-time category-rate/commission-rule snapshot. Current payable totals are mutable vendor-order aggregates, not an auditable accounting ledger.
4. The payout UI requires marketplace-review permission to list balances, while its record action requires finance permission and explicitly denies users who also have review permission. Review-only users cannot record; finance-only users cannot load the list. There is no separate prepared-batch/approval workflow.

The existing customer and Admin interfaces passed isolated regression coverage, but the browser tests mock every API. That is evidence of frontend behavior with fixtures, not proof of backend/database compatibility. The overall verdict is **NOT READY**.

## 2. Scope and authorization boundaries

This audit followed the authorized scope `full_with_gates`, database boundary `isolated_only`, and testing boundary `all_safe_tests`.

The initial audit was read-only. The subsequent source-only remediation is documented in Section 19. During this verification, `server/controllers/vendor-order.controller.js` was changed only to omit a redundant customer contact phone when the fulfillment address already contains a phone; a route-level regression test was added. No Prisma schema, migration, business policy, authentication/payment architecture, or configuration was changed.

The following were not performed:

- No production or staging database connection, SQL query, migration, seed, reset, or data write.
- No reading or printing of `.env` values or other secrets.
- No real payment, refund, payout, bank transfer, email, WhatsApp, SMS, KYC, shipping, or storage-provider call.
- No deployment, DNS, hosting, or SSL operation.
- No Express API, worker, or existing application service was started or restarted.

The Playwright runner started its isolated Vite QA server at `127.0.0.1:4187`; the QA harness has no API proxy and blocks external requests. The server stopped when the suite completed; port 4187 had no listener afterward.

## 3. Existing implementation inventory

| Area | Repository evidence |
|---|---|
| Shared identity | Existing customer/admin authentication remains in `server/auth.js`; vendor access is based on `VendorMembership`, not a new account role. |
| Vendor application | `POST /api/vendor/applications`; `VendorApplication` stores status and JSON application data. |
| Marketplace review | `GET /api/marketplace/vendor-applications` and `POST /api/marketplace/vendor-applications/:applicationId/decision`, gated by `MARKETPLACE_ADMIN_REVIEW`. |
| Vendor authorization | `/api/vendor/products`, `/api/vendor/orders`, and vendor earnings require an active OWNER membership and active vendor. |
| Vendor products | `GET`/`POST /api/vendor/products`, `PUT /api/vendor/products/:productId`; create assigns server-derived `vendorId` and starts in draft/inactive state. |
| Vendor orders | `GET /api/vendor/orders`, `GET /api/vendor/orders/:id`, `PUT /api/vendor/orders/:id/status`. |
| Checkout grouping | Existing checkout creates one parent `Order`, groups vendor lines into `VendorOrder` records, and snapshots seller ownership on `OrderItem`. |
| Commission | Category has `commissionRate`; checkout computes per-vendor commission, GST on commission, and net payout totals. |
| Payouts | `VendorPayout`, vendor earnings, and marketplace balance listing exist. The record-as-paid endpoint is currently disabled and returns HTTP 503 without writing. No bank transfer is initiated. |
| Existing Admin | Existing `/api/admin/**` middleware and dashboard remain separate from marketplace review/finance grants. |
| Browser environment | `qa/vite.config.js` and `qa/support/isolated-test.js` use local fixtures, API interception, and fail-closed network behavior. |

## 4. Vendor functionality results

“PASS” below means the named code path or behavior passed the cited local unit/mock test. It does not imply database-backed or production verification.

| # | Feature | Status | Evidence and limitation |
|---:|---|---|---|
| 1 | Vendor application and onboarding | **NOT TESTED** | Route, form, validation, and transaction exist. No application-submit persistence test or onboarding Playwright case was run. |
| 2 | Vendor approval and rejection | **NOT TESTED** | Review code creates Vendor and OWNER membership atomically on approval, prevents self-review, and claims only pending applications. No application review test exercises a real or mocked transaction. |
| 3 | Vendor membership authorization | **PASS** | Middleware filters `role=OWNER`, `status=ACTIVE`, `revokedAt=null`, and `Vendor.status=ACTIVE`; focused unit test verifies the query and denial when no active membership exists. |
| 4 | Vendor login and access control | **PASS** | Vendor uses the shared authenticated user session; vendor APIs require active membership. This is not a separate vendor identity/login system. Browser vendor tests use mocked API responses and do not establish authorization. |
| 5 | Vendor dashboard | **NOT TESTED** | A basic dashboard loads a product count and links to products, orders, and earnings. No vendor dashboard browser test or live API test exists. |
| 6 | Product creation, editing, and deletion | **NOT IMPLEMENTED** | Create/edit are implemented and ownership-scoped; vendor DELETE is absent. Product creation supports simple products and URL images only. |
| 7 | Product approval and publication | **POLICY PENDING** | New products are created as draft/inactive; existing Admin product APIs can publish them. Editing an already-published product leaves it published and active. Whether those edits require review is not defined; see M-01. |
| 8 | Vendor inventory | **PASS** | Vendor product creation/update use stock-movement helpers and ownership guards; focused unit tests exercise initial stock, ownership, and update scoping. No database inventory transaction test was run. |
| 9 | Vendor-specific order visibility | **PASS** | List/detail queries scope by `request.vendorId`; tests verify the scope and that another vendor's order is not returned. |
| 10 | Vendor order processing | **PASS** | Tests verify the `PENDING → PROCESSING → SHIPPED` transition rules, online payment gate, and vendor-scoped status update. |
| 11 | Multi-vendor checkout | **NOT TESTED** | Routing-helper tests verify grouping and discount allocation; the complete checkout transaction, payment attempt, and rollback were not run against a verified disposable database. |
| 12 | Parent Order / VendorOrder integrity | **NOT TESTED** | Prisma schema validates composite relations and unique constraints; actual deployed constraints and records were not inspected. |
| 13 | OrderItem seller ownership snapshots | **PASS** | Routing unit tests verify vendor IDs, vendor-order IDs, seller-name/slug snapshots, and null snapshots for platform items. |
| 14 | Category commission calculation | **PASS** | Vendor product APIs/forms require an active category; checkout applies the configured category rate and rejects missing/inactive category data. Focused routing tests pass. Accounting basis/tax/refund policy and immutable rate snapshots remain POLICY PENDING/BLOCKED. See H-01 and Section 19. |
| 15 | Marketplace ledger and financial records | **NOT IMPLEMENTED** | `VendorOrder` stores aggregate commission/GST/net payout fields and `VendorPayout` stores a payout record. No append-only double-entry marketplace ledger or per-item commission-rule snapshot exists. See H-03. |
| 16 | Vendor finance summary | **POLICY PENDING** | The finance controller exposes pending/available/paid totals derived from mutable `VendorOrder` aggregates. A fixed seven-day eligibility delay and related filters are coded, but no approved payout policy or ledger backs those figures. They are not verified payable balances or accounting evidence. |
| 17 | Payout preparation and approval | **NOT IMPLEMENTED** | There is no prepared payout batch, allocation/reservation state, or independent approval step. The record-as-paid endpoint now fails closed with HTTP 503 and performs no writes. See H-04 and Section 19. |
| 18 | Maker-checker payout separation | **NOT IMPLEMENTED** | Payout reads require an explicit review or finance grant. The direct write is disabled and the UI is read-only, but no persistent prepare/check/execute/reconcile workflow exists. See H-04 and Section 19. |
| 19 | Vendor shipment and fulfillment | **POLICY PENDING** | Vendor orders support processing/shipped states, but shipment ID, AWB, courier, and tracking are parent-Order fields only. Split-parcel behavior and shipping responsibility require an explicit policy decision. |
| 20 | Vendor activity audit logs | **NOT IMPLEMENTED** | Application submission/decision paths write marketplace audit rows; the payout write is disabled. Vendor product edits and fulfillment status changes still lack equivalent marketplace audit events. |
| 21 | Vendor notifications | **NOT IMPLEMENTED** | Category commission updates trigger an email fan-out. Application decisions and vendor-order lifecycle notifications are not implemented as a durable vendor notification/outbox workflow. No live delivery was attempted. |
| 22 | Vendor suspension and revocation | **NOT IMPLEMENTED** | Marketplace controls to suspend/reactivate vendors or grant/revoke memberships were not found. Source queries now exclude suspended vendor products from catalog/search/cart/checkout, but no database-backed lifecycle or cross-vendor runtime test was possible; see H-02 and Section 19. |

### Additional product and marketplace gaps

- The public product serializer does not include seller name/slug, and no public vendor storefront/profile route or seller-host routing was found.
- No vendor-scoped upload, export, report, or download endpoints were found. Vendor product forms accept an image URL rather than uploading to a vendor-owned storage path.
- Vendor membership supports OWNER only; staff/team management and a vendor selector for multiple active memberships are absent.
- An application GSTIN is syntactically checked for 15 alphanumeric characters; no KYC/GST verification provider or verification workflow is present.

## 5. Tenant isolation and security results

| Security check | Status | Evidence / boundary |
|---|---|---|
| Vendor A cannot list Vendor B products | **PASS** | Product list filters by server-derived `request.vendorId`; fake-Prisma unit test asserts the filter. |
| Vendor A cannot read or modify Vendor B product by ID | **PASS** | Update lookup and write both include `vendorId`; a unit test verifies cross-vendor lookup returns 404 and no update is issued. |
| Vendor A cannot read Vendor B orders | **PASS** | List/count/detail/status queries include `vendorId`; tests verify list and IDOR behavior. |
| Vendor A cannot access another vendor's financial totals/history | **PASS** | Earnings aggregates and payout history use the middleware-assigned `request.vendorId`; finance controller tests verify scope. This is mocked, not a database test. |
| Caller-supplied `vendorId` manipulation | **PASS** | Product schemas are strict, creation uses `request.vendorId`, and a focused test rejects client-supplied ownership. |
| Vendor access to customer private data | **PASS (route-level projection only)** | Vendor order detail returns fulfillment name/address and a single phone value. The current route test verifies `contactPhone` is omitted when the shipping address already contains a phone, retained as a fallback only for legacy addresses without one, and that email is not selected. Exact field purpose, retention, and access logging remain POLICY PENDING; database/runtime behavior is BLOCKED. |
| Vendor files, exports, reports, and downloads | **NOT IMPLEMENTED** | No vendor-scoped file/report/export endpoints were found, so cross-vendor access through those features cannot be exercised. |
| Inactive or revoked memberships | **PASS** | Authorization query requires active status and `revokedAt=null`; state-change immediacy against a real database was not tested. |
| Customer account access to vendor APIs | **PASS** | Middleware requires an active OWNER membership; unit test rejects a user without one. Browser mocks do not enforce this boundary. |
| Normal Admin automatically receives marketplace permissions | **PASS** | Marketplace routes query explicit global permission grants; ordinary admin role alone does not satisfy those checks. Full role-combination HTTP testing remains absent. |
| Marketplace-owner role/independent owner powers | **NOT IMPLEMENTED** | No owner-specific identity, permission-grant administration route, or complete owner/operator permission matrix was found. |
| Background job tenant isolation | **NOT TESTED** | No vendor-specific worker job was found. Existing jobs operate on parent orders/outbox; no isolated database job/replay test was run. |
| Unauthorized requests fail closed | **PASS** | Vendor/finance authorization tests reject missing membership/grants; API routes install authentication and authorization middleware. |
| Runtime PostgreSQL RLS and database-role behavior | **BLOCKED** | No isolated disposable database was available or verified. No RLS claim is made. |

The controller/unit tests demonstrate intended row scoping, not effective isolation under the deployed database role, SQL constraints, RLS policy, or all untested endpoints. **Vendor tenant isolation is not proven.**

## 6. Database and RLS findings

- `npx prisma validate` passed. Prisma reported that environment loading was skipped; the command did not connect to a database.
- The repository contains migrations that enable RLS only on `AuthSession` and `PasswordResetToken`. Static search found no `CREATE POLICY` statements and no vendor/marketplace RLS policy in checked-in migrations.
- This is a static repository observation only. The deployed database's RLS flags, policies, grants, owner/bypass role, migration ledger, and schema state were not inspected.
- No isolated database identity/marker was supplied to the current process. The `.env` file was not read. Database integration suites were excluded rather than trusting an environment name or a configured URL.
- Eight database-dependent suites were blocked: six `*.integration.test.js` suites and `server/orders.test.js` plus `server/phase5.test.js`. The case counts inside those unexecuted suites are not included in the 1,009 latest completed distinct test cases.

## 7. Checkout and order results

Static inspection of checkout shows the server loads cart products and prices, checks published/active product and variant state plus active vendor/category visibility, calculates totals, creates one parent `Order`, creates seller-specific `VendorOrder` rows and item snapshots in the same Prisma transaction, reserves stock, and clears the cart. The parent order has a unique `checkoutRequestId`; the order path checks for a duplicate request before creating a new parent order.

`server/vendor-order-routing.test.js` passes fixture tests for two vendors plus a platform item, one child order per vendor, deterministic discount allocation, commission arithmetic for supplied category rates, seller snapshots, and a missing-vendor failure. These tests invoke the routing helper with fake transaction objects. They do not prove complete transaction rollback, payment/idempotency behavior, stock contention, or database FK enforcement.

Single-vendor and multi-vendor checkout, live server-side price recalculation, payment lifecycle, duplicate requests against a real database, shipping allocation, and transaction rollback are **NOT TESTED** in this audit because the isolated database prerequisite was not met.

The existing parent order remains the customer order and payment object. Vendor-specific fulfillment does not have a separate shipment entity; see Section 14.

## 8. Commission, ledger, and payout results

### Commission

The Category model carries a decimal `commissionRate`. The routing helper allocates order discount across cart items, calculates each category's commission, calculates 18% GST on commission, and derives `netPayoutAmount`. The unit test covers different category rates when category relations are passed into the helper.

The original audit found that vendor products could not be assigned a category and the routing helper fell back to 10%. The remediation now requires an active category during vendor product creation/update, uses each category's configured rate in routing, and rejects vendor products with no verified active category/rate. The final backend suite passes tests for category assignment, multiple category rates, commission arithmetic, and missing-category rejection.

Current arithmetic is: product/variant price times quantity, less the deterministic proportional order-discount allocation; category commission is calculated from that amount and GST on commission is 18%. The default category rate is 10%. Shipping, COD, payment fees and tax are not part of this commission base. These are observable code defaults, not approved commercial/tax policy. Decision #7–#13 and qualified accounting/tax review remain pending; do not treat this implementation as a policy sign-off.

Remaining limitations:

- No immutable per-item/category commission-rate, commission-basis, or calculation-version snapshot exists. Current totals remain aggregates on `VendorOrder`.
- Admin category rate permits values up to 100%. At rates above the point where commission plus GST exceeds merchandise basis, net payout can be negative. No approved negative-balance/offset policy was located.
- Shipping, COD fee, discount funding, tax inclusion/exclusion, partial returns, and post-settlement refund treatment are not completely specified by executable policy and remain pending owner/accounting approval.

### Ledger and payout

The payable balance is calculated from eligible `VendorOrder` totals. In the initial audit state, the record endpoint could create a PAID `VendorPayout` and link eligible orders transactionally. The remediation now disables that write with HTTP 503 before any database operation; a regression test verifies no transaction/write occurs. It does not call a bank, payout provider, or Razorpay Route. Unit tests cover mocked balance queries and the fail-closed endpoint, not real database reconciliation.

The `PENDING` payout enum value exists but no preparation workflow uses it. No ledger entries, payout allocation rows, immutable posting enforcement, reversal postings, or account-level reconciliation are present. A payout reference is stored, but independent approval of a prepared batch and reconciliation to external evidence are not implemented.

The current eligibility helper sets `payoutEligibleAt` seven days after delivery for `paid`/`remitted` orders and blocks non-rejected return, cancellation, or refund-review states. The finance API labels these mutable aggregate projections as pending/available balances. That timing and eligibility rule is POLICY PENDING and is not ledger-backed; the figures must not be interpreted as an approved payable or proof of settlement.

## 9. Customer website regression results

The isolated browser suite covers customer authentication, product discovery/search/categories/details, cart, checkout UI, order history/details, reviews, and responsive layouts using synthetic fixtures. All browser cases passed as part of the latest 576/576 run. The backend unit subset also passed customer/auth/order/payment-related mocked tests.

The QA harness intercepts all `/api` requests; no browser test in this run reached the Express API, database, Razorpay, Shiprocket, or SMTP. Database-backed order/payment regression suites were not run. Thus customer UI regression is **PASS** for the isolated mock environment, while full-stack regression remains unverified.

## 10. Existing Admin Dashboard regression results

Admin login/denial states and Admin dashboard routes were exercised with synthetic responses in Playwright. Existing backend Admin/customer tests in the safe 64-file backend run passed. The root route definitions retain the legacy `/admin` router and separate marketplace permission checks.

The payout review screen has a dedicated read-only Playwright test; marketplace permission enforcement and payout API authorization remain mock/unit-only. Admin browser tests use mocked APIs and therefore do not prove existing Admin authorization against a live database. The existing Admin Dashboard is **PASS** for isolated UI regression, not certified end-to-end.

## 11. Browser and responsive test results

- `npm run qa:e2e -- --reporter=line --output <temporary directory>`: **576 passed, 0 failed** in the isolated local browser suite.
- Browser/API guard blocks non-local requests and any unmocked API request.
- Three tests in `qa/tests/vendor-orders.spec.js` cover vendor order list/detail, one fulfillment action, and the unpaid-online gate. These use mocked API responses and seed a generic customer identity; they do not prove vendor membership authorization.
- Added browser cases cover vendor product category selection and read-only payout review. They use mocked APIs and do not test server authorization, finance/earnings, cross-vendor IDOR, or suspension.
- Existing responsive coverage focuses on customer and Admin screens. Vendor portal responsive behavior was not tested.

## 12. Test commands executed and counts

| Command | Result |
|---|---|
| `node --test server/vendor-order.controller.test.js` | **6 passed, 0 failed; exit 0**. This focused rerun is included in the complete backend count and is not added twice. |
| `node --test --test-concurrency=1 --test-reporter=tap <64 selected server test files excluding the 8 blocked suites>` | **391 passed, 0 failed, 0 skipped; exit 0** |
| `node --test --test-reporter=tap <9 frontend and mocked-email test files>` | **42 passed, 0 failed, 0 skipped; exit 0**; email sender test replaces provider `fetch` with a mock |
| `npm run qa:e2e -- --reporter=line --output <temporary directory>` | **576 passed, 0 failed; exit 0**; QA Vite server and all API responses were isolated/mocked |
| `npm run lint` | **Exit 0**; two warnings in untouched `src/App.jsx` at lines 951 and 972 (`react(set-state-in-effect`) |
| `npm run build -- --outDir <temporary directory>` | **Exit 0**; Vite reports a 533.05 kB minified main chunk above the 500 kB warning threshold; temporary build output was removed |
| `npm run db:validate` | **Exit 0**; static Prisma schema validation only, with no database connection |

**Completed distinct automated test cases in latest reruns:** 1,009  
**PASS:** 1,009  
**FAIL:** 0  
**SKIPPED:** 0 in executed suites  
The focused vendor-order and worker-scheduler reruns added 10 repeated passing case executions; **1,019 completed case executions** passed in total when those repeats are counted. The incomplete concurrent backend attempt has no available case count and is excluded.
**BLOCKED:** 8 database-dependent suites (case count not run/not included above)  
**NOT TESTED:** Feature areas listed in the functional matrix above; additional security, database-role, provider, and full-stack scenarios are enumerated in this report and have no executed test-case count.

An earlier concurrent backend invocation (`--test-concurrency=4`, run alongside Playwright) did not produce a summary and was stopped after remaining in `server/worker-scheduler.test.js` for over 11 minutes. Its exit code and number of completed cases are unavailable and it is not counted above. That file passed 4/4 when run alone; the full serial backend rerun then completed successfully.

The eight blocked suites were `admin-categories.integration.test.js`, `admin-orders.integration.test.js`, `admin-products.integration.test.js`, `products-search.integration.test.js`, `reviews.integration.test.js`, `storefront-hero.integration.test.js`, `orders.test.js`, and `phase5.test.js`.

## 13. Defects and findings

No confirmed **CRITICAL** tenant-data exposure or payment compromise was demonstrated by the safe evidence. This does not imply tenant isolation is proven.

### H-01 — Vendor product category commission cannot be selected (audit-baseline finding)

- **Severity:** HIGH
- **Original audit status:** FAIL
- **Current status:** BLOCKED — active category assignment, configured category-rate calculation, and fail-closed missing-category behavior are implemented and covered by the final backend suite. Immutable rate/basis snapshots and policy approval remain outstanding.
- **Files/routes:** `server/controllers/vendor-product.controller.js` (`POST`/`PUT /api/vendor/products`); `src/components/vendor/VendorProductForm.jsx`; `server/vendor-order-routing.js`.
- **Original reproduction:** Submit a vendor product with `categoryId`; the strict product schema did not accept that field. Create without it and route an order for the product.
- **Expected:** Product has a validated active category; checkout uses that category's approved commission rate and records an auditable snapshot.
- **Original actual:** Vendor APIs/forms did not assign a category. Checkout used the 10% fallback when `product.category` was absent.
- **Current evidence:** Vendor create/update validate active category IDs; checkout uses the category rate and rejects absent/inactive category/rate data. The final 391-test backend run passed, including category selection, multiple category rates, commission arithmetic, and missing-category rejection. The browser test covers category selection with mocked APIs only.
- **Remaining correction:** Persist the applied rule/rate basis at checkout after the isolated-database gate and finance-policy approvals. Do not change business rates without approval.

### H-02 — Suspension does not stop public listing or checkout (audit-baseline finding)

- **Severity:** HIGH
- **Original audit status:** FAIL
- **Current status:** BLOCKED — source-level filters and focused backend tests now enforce active-vendor and active-category visibility; database-backed suspension/reactivation and cross-vendor runtime behavior remain unverified.
- **Files/routes:** `server/middleware/vendor.js`; `server/controllers/product.controller.js` (`buildPublicProductWhere`); `server/controllers/order.controller.js` product/cart availability checks; `server/vendor-order-routing.js`.
- **Original reproduction:** With an isolated fixture only, mark a vendor `SUSPENDED` while leaving one of its products active and published, then request the public product and attempt checkout.
- **Expected:** Per the architecture decision, suspension blocks new listings/orders according to the approved suspension policy.
- **Original actual:** Vendor authorization denied the suspended vendor's own API access, but public product and checkout predicates did not check vendor status.
- **Current evidence:** Shared query predicates constrain public search/list/detail/category/related results; cart add/list/update and checkout revalidate active vendor/category state. The 391-test backend run passed the focused query/cart/checkout availability tests. Product search/list responses are not cached; the category tree cache contains no products. The isolated browser suite is mock-only and does not prove suspension behavior.
- **Remaining correction:** Add approved lifecycle controls and verify suspension/reactivation and tenant isolation against a verified isolated database.

### H-03 — No append-only marketplace ledger or commission-rule snapshot

- **Severity:** HIGH
- **Status:** NOT IMPLEMENTED
- **Files/models:** `prisma/schema.prisma` (`VendorOrder`, `VendorPayout`, `OrderItem`); `server/vendor-order-routing.js`; `server/controllers/finance.controller.js`.
- **Reproduction:** Change a category commission rate after an order. Inspect the stored order/financial records for the exact applied rate, basis, rule version, tax treatment, and reversal postings.
- **Expected:** Immutable checkout-time commission evidence and append-only, idempotent seller/platform ledger postings with reversals for later changes.
- **Actual:** `VendorOrder` stores aggregate commission/GST/net amounts only. No category rate snapshot, ledger posting/entry model, allocation rows, append-only database protection, or reversal posting exists. Payable balances are projections over vendor-order totals.
- **Evidence:** Schema inventory and controller query inspection; Prisma schema validation passed. No database-level evidence was queried.
- **Recommended correction:** Obtain finance/legal approval for accounting policies, then design immutable snapshots, idempotent postings, reversal/adjustment records, and reconciliation before treating balances as accounting-grade.

### H-04 — Payout screen is incompatible with the separated reviewer/finance roles

- **Severity:** HIGH
- **Original audit status:** FAIL
- **Current status:** NOT IMPLEMENTED — unsafe payout writes are disabled and the UI is read-only, but no persistent maker-checker preparation, approval, execution, or reconciliation workflow exists.
- **Files/routes:** `server/middleware/marketplace.js`; `server/routes/finance.routes.js`; `src/components/admin/VendorPayoutsReview.jsx`; `server/finance.controller.js`.
- **Reproduction:** A review-only user opens the payout screen and submits a completed-transfer reference; the POST requires `MARKETPLACE_FINANCE_ADMIN`. A finance-only user opens the same screen; its balance GET requires `MARKETPLACE_ADMIN_REVIEW`. A user with both grants is rejected by finance authorization.
- **Expected:** Separate reviewer and finance actors can complete a defined maker-checker process without granting one actor both roles.
- **Original actual:** Review-only users could not record; finance-only users could not load balances; the earlier UI combined listing and recording.
- **Current evidence:** Read access uses explicit review or finance grants. Finance authorization excludes reviewers from the finance actor role. The recording controller returns HTTP 503 without starting a transaction, and the UI has no record-as-paid control. The final backend and browser suites passed their mock/unit checks.
- **Remaining correction:** Implement a persistent two-actor prepare/check/execute/reconcile flow before enabling payout recording. Keep external transfer manual and outside this application until separately approved.

### M-01 — Published product edits remain live without a review state

- **Severity:** MEDIUM
- **Status:** POLICY PENDING
- **Files/routes:** `server/controllers/vendor-product.controller.js` (`PUT /api/vendor/products/:productId`); `server/vendor-product.test.js`.
- **Reproduction:** Update a published, active vendor product's name or price through the vendor API.
- **Expected:** Depends on the approved moderation policy for already-published listings.
- **Actual:** The update writes allowed fields and leaves `status='published'` and `isActive=true`; the unit test explicitly asserts both remain true after edit.
- **Evidence:** Focused unit test passed and confirms the current behavior.
- **Recommended correction:** Decide which changes require re-review, then preserve the live version or move the submitted revision to a pending state.

### M-02 — Vendor portal is not on the expected seller host

- **Severity:** MEDIUM
- **Status:** NOT IMPLEMENTED
- **Files/routes:** `src/App.jsx`; `vercel.json`; no seller-host routing/configuration was found.
- **Reproduction:** Open the deployed app on the customer host and navigate to `/vendor/dashboard`.
- **Expected:** Architecture context names `seller.uvsprime.in` as the vendor portal.
- **Actual:** Vendor pages are routes in the same SPA; no host-based route boundary or seller-domain configuration exists in the inspected repository.
- **Evidence:** Static route/config search; no domain deployment operation was performed.
- **Recommended correction:** Approve and implement separate host routing and hosting policy, while retaining server-side membership checks and avoiding shared wildcard auth cookies.

### M-03 — Vendor activity audit coverage is incomplete

- **Severity:** MEDIUM
- **Status:** NOT IMPLEMENTED
- **Files/models:** `prisma/schema.prisma` (`MarketplaceAuditLog`); `server/controllers/vendor.controller.js`; `server/controllers/vendor-product.controller.js`; `server/controllers/vendor-order.controller.js`.
- **Reproduction:** Create/update vendor product, change stock, or advance vendor-order status; inspect marketplace audit history.
- **Expected:** Actor, action, target, reason, and safe change evidence for material vendor governance/product/fulfillment changes.
- **Original actual:** Application submission/decision and payout recording created marketplace audit events; vendor product edits and vendor fulfillment transitions did not write corresponding marketplace events. Payout recording is now disabled; vendor product/fulfillment audit gaps remain.
- **Evidence:** Static search of marketplace audit writes; existing unit tests do not assert those missing events.
- **Recommended correction:** Define audit event coverage and retention, then add transactional audit records and focused tests.

### M-04 — Vendor notifications cover only commission changes

- **Severity:** MEDIUM
- **Status:** NOT IMPLEMENTED
- **Files:** `server/email.js` (`dispatchCommissionUpdateNotification`); `server/controllers/vendor.controller.js`; `server/controllers/vendor-order.controller.js`.
- **Reproduction:** Submit/review an application or change a vendor order status and check the vendor notification queue.
- **Expected:** If approved, durable and idempotent vendor lifecycle/order notifications with a worker and delivery outcomes.
- **Actual:** Commission-rate updates have direct email fan-out. No durable vendor event outbox or application/order notification flow was found.
- **Evidence:** Static source inspection; isolated email test uses mocked `fetch`. No live notification was sent.
- **Recommended correction:** Approve notification events/privacy policy and implement a durable, idempotent outbox before enabling delivery.

### M-05 — Product deletion and vendor-scoped media/reporting are absent

- **Severity:** MEDIUM
- **Status:** NOT IMPLEMENTED
- **Files/routes:** `server/routes/vendor-product.routes.js`; `src/components/vendor/VendorProductForm.jsx`; no vendor file/export routes found.
- **Reproduction:** Attempt to delete a vendor listing or upload/download a vendor-owned asset/report from the vendor portal.
- **Expected:** An explicitly authorized, tenant-scoped lifecycle and storage/export workflow if those features are required.
- **Actual:** Vendor route exposes GET/POST/PUT only; product UI accepts an image URL; no vendor-scoped upload/export/report route exists.
- **Evidence:** Route inventory and UI inspection.
- **Recommended correction:** Define soft-delete/history, media ownership, export authorization, and retention before adding endpoints.

### M-06 — No public seller profile/identity in catalog responses

- **Severity:** MEDIUM
- **Status:** NOT IMPLEMENTED
- **Files/models:** `server/controllers/product.controller.js` (`productData`); `Vendor` model; frontend catalog/product components.
- **Reproduction:** Load a published vendor product in public catalog/detail and inspect response/UI for seller identity or a seller store link.
- **Expected:** If the marketplace requires customer-facing seller attribution, expose approved public vendor identity/profile data.
- **Actual:** Public product serialization does not include vendor display name/slug, and no public vendor storefront route was found. Seller snapshots exist on order items only.
- **Evidence:** Serializer and route search.
- **Recommended correction:** Approve public profile fields and privacy/branding policy, then add seller identity and storefront routing.

### M-07 — Redundant customer contact phone in vendor order detail

- **Severity:** MEDIUM
- **Original status:** FAIL — the detail response included `contactPhone` even when `shippingAddress.phone` already supplied the fulfillment number.
- **Current status:** PASS — the route now includes `contactPhone` only as a fallback when the serialized shipping address has no phone.
- **Files/routes:** `server/controllers/vendor-order.controller.js`, `GET /api/vendor/orders/:id`; regression test in `server/vendor-order.controller.test.js`.
- **Evidence:** The route-level test uses the actual vendor-order router and authorization middleware with a fake persistence adapter. It verifies active membership scope, cross-vendor 404, revoked membership denial, omission of the duplicate number, and preservation of the legacy fallback.
- **Remaining limitation:** The test does not connect to PostgreSQL. Exact privacy purpose/retention and access-audit requirements remain POLICY PENDING.

## 14. Pending business decisions

Do not invent or encode expected values until the owner/accounting/legal approver resolves:

- Commission base: tax-inclusive or tax-exclusive amount, coupon funding, discounts, shipping, COD, payment fees, and commission GST basis.
- Maximum commission rate and treatment of zero/negative net seller proceeds; current category validation permits rates up to 100%.
- Returns, partial refunds, cancellations, chargebacks, disputes, post-payout reversals, reserves, and negative-balance recovery.
- Vendor verification/KYC/GST proof, seller terms, prohibited goods, rejection appeal, and evidence retention.
- Whether published product edits require re-review and which fields are controlled.
- Shipping responsibility, pickup location, one vs. multiple Shiprocket parcels per parent order, COD reconciliation, and delivery evidence per vendor.
- Payout preparation, independent approval, beneficiary verification/change cooldown, reference uniqueness, thresholds, evidence, and reconciliation.
- Platform seller representation. Existing null `Product.vendorId` items route as platform items; no explicit designated first-party Vendor record was established by this audit.
- Vendor data access/retention, customer shipping PII visibility, notification events, public seller identity, and seller-domain policy.

The architecture plan itself identifies several of these as owner/accounting decisions and recommends an append-only ledger, payout allocation/approval, and database isolation tests before launch.

## 15. External service and infrastructure limitations

- Database target isolation, deployed migration state, actual RLS state, and runtime database role were not verified.
- No SMTP/Resend email was sent. The staging-email test replaced network `fetch` with a mock and used synthetic data.
- No Razorpay, Shiprocket, Supabase Storage, WhatsApp, SMS, KYC, or bank provider was contacted.
- No persistent worker was started. No worker deployment/monitoring evidence was collected for this audit.
- The expected `seller.uvsprime.in` host is not represented in inspected local routing/hosting configuration.
- No production browser session, DNS/SSL, hosting headers, or real-device test was performed.

## 16. Recommended correction sequence

1. Keep production release blocked; create or designate a separate disposable PostgreSQL test target with an independently verified identity/marker and approved credentials.
2. Fix vendor category assignment and checkout-time commission snapshots; approve commission/tax/discount/shipping and negative-balance rules first.
3. Add suspension/reactivation controls and enforce vendor-active state in catalog visibility, cart validation, checkout, and payout eligibility. Test immediate membership revocation.
4. Decide product moderation rules for edits to published listings and add an auditable review path where required.
5. Reconcile the finance design to an append-only ledger with idempotent postings, adjustment/reversal entries, immutable source snapshots, and financial reconciliation.
6. Design payout preparation, allocation, independent approval, and role-compatible UI/API. Do not mark an unverified external transfer paid.
7. Decide per-vendor shipping/Shiprocket parcel handling and customer-facing seller identity/profile.
8. Add isolated-database API/transaction tests with two synthetic vendors for every IDOR, role, checkout, refund, payout, and rollback case. Verify runtime DB role and RLS before making any RLS claim.
9. Add Playwright tests for onboarding/review, product lifecycle, membership-denied states, cross-vendor attempts, finance roles, and responsive vendor pages with API mocks; complement them with isolated backend/database tests.
10. Add vendor activity audit and durable notification outbox only after events, privacy, retention, and provider operation are approved.
11. Repeat customer/Admin regression and browser suites against the corrected isolated implementation, then perform a separate production release review.

## 17. Final readiness verdict

# NOT READY

The passing local test runs demonstrate useful isolated UI and unit behavior, but they do not meet the tenant-isolation, financial-accounting, commission-category, suspension, payout-approval, shipping, or database verification gates required for release.

## 18. Terminal summary

- **Total distinct test cases completed in latest reruns:** 1,009
- **PASS:** 1,009 distinct cases; 1,019 completed passing case executions including focused reruns
- **FAIL:** 0
- **SKIPPED:** 0 in executed suites
- **BLOCKED:** 8 database-dependent suites; test-case count not run
- **NOT TESTED:** Feature areas in the functional matrix, plus the runtime/database/provider scenarios described above
- **Critical defects confirmed:** 0
- **High findings:** 4 (H-01 through H-04)
- **Medium findings:** 8 (M-01 through M-07, plus SEC-01 documented in Section 19)
- **Existing customer website preserved:** PASS for isolated regression; full-stack compatibility not proven
- **Existing Admin Dashboard preserved:** PASS for isolated regression; full-stack authorization not proven
- **Vendor tenant isolation proven:** No
- **Financial workflows safe for release:** No
- **Exact next actions:** verify an isolated disposable database; resolve the listed business decisions; implement the append-only ledger and complete maker-checker workflow; then obtain database-backed tenant-isolation, suspension, financial, and regression evidence before a separate release review.

## 19. Remediation update

This update supersedes the earlier finding dispositions only where explicitly stated. The audit's original status remains the baseline for untested database, RLS, integration, and production behavior.

### Corrections implemented

- **H-01 — Partially corrected:** Vendor product create/update now requires an active category. Checkout uses the category's configured commission rate and fails closed for vendor products without a valid active category/rate; the hardcoded/fallback commission behavior is removed. Immutable commission snapshots and financial policy-dependent math are still BLOCKED/POLICY PENDING.
- **H-02 — Source-level correction:** Product discovery, search, details, category/related results, cart add/update/list, and checkout now require an active vendor and active category for vendor products; platform-owned products retain availability. Seller-dependent public product responses are not cached. Source-level tests pass, but database-backed suspension/reactivation and cross-vendor runtime isolation remain BLOCKED.
- **H-03 — Unresolved / BLOCKED:** No append-only ledger, immutable financial snapshot, reversal, or database-enforced idempotency was implemented. Database isolation and accounting-policy approval remain prerequisites.
- **H-04 — Safety correction only:** Marketplace balance reads honor explicit review or finance grants. The unsafe record-as-paid endpoint fails closed with HTTP 503, and the admin UI is read-only. The persistent prepare/independent-approve/execute/reconcile workflow remains NOT IMPLEMENTED/BLOCKED.
- **SEC-01 — Corrected:** The public category API now serializes an explicit public field allowlist and does not expose `commissionRate`.
- **M-01/M-02/M-05/M-06 — Unchanged:** Product re-review policy, seller-host deployment, deletion/media/export scope, and public seller profiles remain POLICY PENDING, NOT IMPLEMENTED, or approval-gated as described in their original findings.
- **M-03/M-04 — Unchanged / BLOCKED:** Vendor activity audit coverage and a durable notification outbox were not added; database, retention, event, and provider/worker approvals remain outstanding.

### Changed files and reasons

Backend: `server/product-search.js`, `server/controllers/product.controller.js`, `server/controllers/store.controller.js`, `server/controllers/vendor-product.controller.js`, `server/vendor-order-routing.js`, `server/controllers/order.controller.js`, `server/middleware/marketplace.js`, `server/routes/finance.routes.js`, `server/routes.js`, and `server/controllers/finance.controller.js` — active-vendor/category visibility, checkout commission validation, public category privacy, and payout permission/fail-closed behavior.

Frontend: `src/components/vendor/VendorProductForm.jsx` and `src/components/admin/VendorPayoutsReview.jsx` — active category assignment and safe read-only payout review.

Tests: `server/product-search.test.js`, `server/vendor-product.test.js`, `server/vendor-order-routing.test.js`, `server/public-catalog-controller.test.js`, `server/order-routes.test.js`, `server/finance.controller.test.js`, and `qa/tests/vendor-marketplace-admin.spec.js` — regression coverage for the corrections above.

No Prisma schema, migration, authentication architecture, payment architecture, Admin Dashboard permission model, or live integration was changed.

### Verification after remediation

- Complete database-independent backend suite: **391 passed, 0 failed, 0 skipped; exit code 0** across 64 server test files, run with `--test-concurrency=1`. The eight database-dependent suites were excluded. The initial concurrent invocation was stopped without a test summary after stalling in `worker-scheduler.test.js`; that file passed in isolation and the complete serial rerun passed.
- Frontend and mocked-email tests: **42 passed, 0 failed, 0 skipped; exit code 0** across nine test files.
- Isolated Playwright suite: **576 passed, 0 failed; exit code 0**. Requests were mocked/isolated; no Express API, database, Razorpay, Shiprocket, SMTP, or other live provider was exercised.
- Lint: passed with two existing warnings in untouched `src/App.jsx` (lines 951 and 972).
- Production build: **exit code 0**; Vite reports the existing 533.05 kB main chunk warning.
- Database safety: no database was accessed in this verification. Eight database-dependent suites remain BLOCKED; prior Prisma validation was static only and did not connect to a database.

**Passing distinct test-case evidence:** 1,009 (391 backend, 42 frontend/mocked-email, and 576 isolated browser cases). The focused 6-case vendor-order rerun is included in the full backend count and is not added again. Eight database-dependent suites remain **BLOCKED**; test-case counts are unknown because they were not run. The customer website and existing Admin Dashboard retain passing isolated regression coverage, but end-to-end/database compatibility is not established.

### Current risk and readiness

No critical defect was demonstrated by the safe tests, but absence of demonstrated failure is not proof of tenant isolation. The high-risk financial ledger finding remains unresolved; the payout execution endpoint intentionally refuses writes; and no PostgreSQL runtime-role/RLS, isolated-database, payment, notification, or cross-vendor live integration test was run. Commission, tax, shipping, refund, COD, and payout policies remain pending where approval is required.

**Updated verdict: NOT READY.** Keep production release blocked until an isolated database is independently verified, pending business policies are approved, ledger and maker-checker controls are implemented and tested, and database-backed tenant-isolation and regression evidence is obtained. No staging, production, DNS, deployment, or live integration work was started.

## 20. Dated policy-alignment clarification — 2026-11-16

This addendum updates the policy context only. Sections 1–19, their findings, remediation history, and reported historical test counts are preserved unchanged and were not rerun for this clarification.

- **#7 — APPROVED DIRECTION (limited):** the hybrid commission-model direction; centrally controlled category rules may be part; preserve the original commission-rule snapshot per order. Rates, categories, base/formula, tax, allocations, adjustments, effective dates, and any vendor-specific rate/exception workflow remain **PENDING OWNER APPROVAL**. No vendor-specific rate or exception is approved. Relevant tax/accounting matters are **PROFESSIONAL REVIEW REQUIRED**.
- **#13 — APPROVED DIRECTION (limited):** D+4 eligibility after verified delivery, subject to return/refund/dispute/chargeback/COD-remittance and other applicable holds. Eligibility is not payment; cadence and any extra wait are configurable; no fixed cadence or automatic transfer; schedule changes are effective-dated, audited, and prospective only. The delivery source, hold lifecycle, execution and reconciliation remain **PENDING OWNER APPROVAL** / **PROFESSIONAL REVIEW REQUIRED** as applicable.
- **IMPLEMENTATION NOT AUTHORIZED:** existing code still uses D+7. Payout recording remains fail-closed; ledger and maker-checker lifecycle gaps remain unresolved. These owner directions do not change the prior audit's technical findings, database blockers, browser test scope, or historical test results.

The source is the owner's instruction dated 2026-11-16, “UVS PRIME — FINAL POLICY ALIGNMENT AND IMPLEMENTATION READINESS PREPARATION.” The original approval dates for #1–#3 and #14 are not established here; their previously recorded policy-only scope is unchanged.

## 21. Owner-reported database deployment — 2026-11-17

The owner reports that `npx prisma migrate deploy` and `npx prisma generate` were run manually against the live Supabase database and completed successfully. This report does not independently verify the target, migration history, deployed schema, or database trigger behavior; no database connection or DB-backed test was performed for this update.

Accordingly, migration deployment is **OWNER-REPORTED / NOT INDEPENDENTLY VERIFIED**. Tenant isolation, RLS/runtime-role behavior, snapshot immutability, payout constraints, concurrency, and checkout/shipping integration remain **NOT TESTED** against the deployed database. Applying migrations alone does not establish those acceptance criteria. The official readiness verdict remains **NOT READY** pending safe DB-backed verification and the outstanding business and operational approvals.

## 22. Vercel scheduled-worker source update — 2026-11-17

The application now defines an hourly Vercel Cron path for `GET /api/cron/worker`, protected by `CRON_SECRET`. It invokes existing expired-order cleanup and payment-outbox processing; it does not initiate a payout transfer or bypass maker-checker approval. D+4 eligibility is already time-based (`payoutEligibleAt` from the verified delivery webhook plus 96 hours) and is evaluated by payout queries, so no payout-specific cron is necessary.

This update was validated with 17 focused Node tests, targeted lint, a production frontend build, and static schedule-shape verification. No Vercel deployment, production invocation, database-backed test, or external provider call was made. Production schedule behavior and side effects remain **NOT TESTED**; the audit verdict remains **NOT READY**.
