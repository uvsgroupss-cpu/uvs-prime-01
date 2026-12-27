# UVS Prime — Multi-Vendor Security, Ledger & Payout Verification

**Verification date:** 2026-11-16  
**Repository:** `C:\Users\Welcome\uvs-frontend`  
**Database boundary:** Isolated development database only; target isolation not verified  
**Final verdict:** **NOT READY**

## 1. Executive summary

This verification reviewed the current multi-vendor source, relevant tests, Prisma models and migrations, database/test configuration, and the governing architecture, roadmap, Phase 0, Phase 1, audit, and remediation documents. It reran the safe database-independent test suites, lint, build, and static Prisma validation. It did not connect to a database or external provider.

The code has server-side vendor scoping and active-vendor/category checks on catalog, cart, and checkout paths. The vendor-order API test exercises the actual router and membership middleware with fake persistence; it verifies cross-vendor not-found behavior and revocation denial. These are source/mock results, **not proof of database-backed tenant isolation**.

The core financial safeguards are incomplete:

- No append-only marketplace ledger, balanced posting model, posting idempotency key, immutable commission snapshot, compensating reversal, or database-level immutability mechanism exists.
- Payout preparation, independent approval, execution evidence, and reconciliation are not implemented. The record-as-paid endpoint returns HTTP 503 without writing.
- Finance summaries are mutable `VendorOrder` aggregate projections. The code applies a seven-day post-delivery eligibility delay and other payout filters that are not approved business policy. These figures are not ledger-backed payable evidence.
- The database target, deployed schema/migration state, runtime role, RLS policy behavior, and pool behavior are unverified. Eight database-dependent suites were not run.

The customer and existing Admin browser regression suites passed using mocked APIs. That verifies local UI behavior only, not database/API integration. **Vendor tenant isolation is not proven; financial workflows are not safe to release.**

## 2. Scope and safety boundaries

- Read the current audit and remediation reports; architecture plan; implementation roadmap; Phase 0 assessment; Phase 1 database/foundation design; and relevant source, tests, schema, migrations, and test harness.
- Inspected source only for database targets. `server/db.js` uses `DATABASE_URL`; Prisma CLI configuration requires `DIRECT_URL` and assigns it to `DATABASE_URL`. The integration-test guard requires an explicit disposable-database opt-in and checks a loopback PostgreSQL URL plus a matching database comment marker before test writes.
- Checked only whether the current process had the database test opt-in/target variables configured; they were absent. No `.env` content or credential values were read.
- No database connection/query, migration, seed, reset, database write, schema edit, provider call, payment/refund/payout, live notification, deployment, DNS/hosting change, or application-service restart occurred.
- Playwright started only the isolated QA Vite server on the previously unused local test port. The QA network guard blocks external requests and unmocked API calls; the runner owns and stops that server.

The Phase 1 owner approvals for Decisions #1, #2, #3, and #14 are policy approvals only. Decisions #4–#13 and #15–#20 remain pending as documented; no owner/accounting/legal choice is inferred here.

## 3. Evidence-based implementation inventory

| Area | Source evidence | Verification status |
|---|---|---|
| Vendor application and review | Authenticated application submission and separately permission-gated review/decision routes exist. Approval creates a vendor and OWNER membership; audit events cover application actions. | **NOT TESTED** end-to-end; database persistence not verified. |
| Vendor membership and access | `createVendorAuthorization` looks up an OWNER membership with `status=ACTIVE`, `revokedAt=null`, and an ACTIVE vendor on each protected request, then derives `request.vendorId`. | **PASS** for source/query and mock route tests; actual database revocation timing is **BLOCKED**. |
| Vendor products | List/create/update routes scope by `request.vendorId`; create derives ownership server-side, requires an active category, and creates a draft/inactive product. Update scopes both read and write and guards inventory adjustment. | **PASS** for targeted fake-Prisma tests. Delete, vendor upload, and vendor export/report endpoints are **NOT IMPLEMENTED**. |
| Product moderation/publication | New vendor products start draft/inactive. Existing Admin product management remains a separate global path; dedicated marketplace moderation and edit re-review policy are not implemented. | **POLICY PENDING / NOT IMPLEMENTED**. |
| Inventory | Vendor stock updates use existing stock movement helpers with a vendor ownership guard. | **PASS** for unit-level behavior; database transaction behavior **BLOCKED**. Variant-specific vendor editing is not established. |
| Vendor orders | List/detail/status queries include server-derived vendor scope; status updates are conditional and enforce allowed transitions/payment state. | **PASS** for source and mock route tests; database-backed IDOR tests **BLOCKED**. |
| Multi-vendor checkout | Checkout retains a parent `Order`, creates seller `VendorOrder` groups and seller snapshots in its transaction, and rechecks product availability. | **NOT TESTED** against a database; full rollback, stock contention, and persistent group integrity remain **BLOCKED**. |
| Vendor suspension | Product discovery/search/category/detail/related, cart, and checkout query paths require active vendor status and active vendor category. Middleware denies suspended vendors. | **PASS** for source and unit/mock behavior. There is no vendor suspension/reactivation management route; lifecycle operation is **NOT IMPLEMENTED**. Runtime effects are **BLOCKED**. |
| Vendor activity audit | `MarketplaceAuditLog` exists; application submission/decision writes are present. Vendor product changes and vendor fulfillment status changes do not write equivalent audit events. | Partial; complete vendor action audit is **NOT IMPLEMENTED**. |
| Vendor notifications | A category-rate email path exists. There is no durable vendor lifecycle/order outbox with retry/idempotency and delivery evidence. | **NOT IMPLEMENTED** for a general vendor notification workflow; no live email was sent. |
| Marketplace grants | Marketplace review/finance middleware checks explicit global permission grants; ordinary Admin role alone does not grant marketplace permissions. No grant/revoke administration workflow or complete owner/delegate matrix is implemented. | **PASS** for explicit-grant source checks; grant lifecycle and database behavior **NOT TESTED/BLOCKED**. |
| Customer/Admin preservation | Existing customer and Admin routes were not modified in this verification. Isolated browser tests cover their existing flows with mocks. | **PASS** for isolated UI regression only; backend/DB integration is **BLOCKED**. |

### Resource-operation authorization matrix

| Resource / operation | Current boundary | Limitation |
|---|---|---|
| Vendor product list/read/update | Authenticated active OWNER membership; server-derived vendor ID on queries and updates. | No database-backed two-vendor test; no DELETE route. |
| Vendor inventory change | Same vendor scope; stock helper uses the vendor guard and actor. | No isolated database race/rollback test. |
| Vendor order list/detail/status | Same membership middleware; `VendorOrder` lookups and writes scope by vendor ID; status transition is conditional. | Mock route coverage is not deployed-database isolation evidence. |
| Parent-order/customer data in vendor detail | Only the scoped seller group and its items are returned; selected parent fields include fulfillment address, status, and payment method/status. Email is not selected. `contactPhone` is now emitted only if the address has no phone. | Exact PII purpose, retention, access logging, and customer-contact policy remain pending. |
| Marketplace payout read | Requires an explicit review or finance grant. | Read values are mutable aggregates and use unapproved eligibility rules; not ledger-backed financial statements. |
| Payout record/write | Finance middleware requires a finance grant and rejects a user who also has review permission; controller then fails closed with HTTP 503 before database work. | No prepared batch, independent checker endpoint, execution record, or reconciliation workflow exists. |
| Files, exports, reports, media | No vendor-scoped routes found. | **NOT IMPLEMENTED**; no cross-tenant test surface exists. |
| Background processing | No vendor-specific job was identified. | **NOT TESTED** for marketplace tenant context or replay isolation. |
| RLS | Checked-in migration enables RLS only for `AuthSession` and `PasswordResetToken`; no vendor policies or `FORCE ROW LEVEL SECURITY` were found in inspected migrations. | Actual deployed policies, roles, table ownership, `BYPASSRLS`, and pooled runtime behavior are **BLOCKED**. |

The new route-level vendor-order test uses the real Express route and `createVendorAuthorization` with fake persistence. It proves the request is scoped to the membership-derived vendor, a different vendor's order returns 404, revoked membership returns 403 before the order query, and duplicate customer phone data is omitted while legacy fallback remains. It does **not** prove SQL/FK/RLS behavior.

## 4. Product visibility, suspension, and checkout

The inspected shared predicate requires a public product to be active and published. For vendor-owned products it additionally requires an ACTIVE vendor, a non-null category, and an active category. Products with `vendorId: null` are treated as platform-owned by current code; the repository contains no verified data mapping proving that every such row is UVS Prime inventory.

The predicate is used by public search/listing and product detail/category/related queries. Cart add and update revalidate availability, the available-cart query filters unavailable entries, and checkout rechecks the full cart before creating the parent order. The category tree is cached, but product responses are not cached through that cache; product visibility is queried again. This avoids stale cached seller product responses in source.

Evidence and limits:

- Unit tests verify ACTIVE vendor, SUSPENDED vendor, uncategorized vendor, and platform-owned cases through `isAvailableProduct`.
- The cart API route test rejects a suspended vendor product and checks the active-vendor query filter.
- Public controller tests inspect vendor ownership filters on listing, detail, related, and category queries and verify the listing is queried again on subsequent calls.
- Routing tests reject vendor products missing an active category and verify active vendor/category commission inputs.
- These tests use fake persistence. No database-backed catalog/search/cart/checkout or status-change test ran.
- No marketplace control endpoint for suspension/reactivation was found. Query enforcement is present if a vendor is suspended by another authorized mechanism, but operational suspension/revocation workflows are incomplete.

## 5. Commission, ledger, and payout safety

### Commission

`Category.commissionRate` exists with a `10.00` default. Current checkout routing calculates line merchandise as server-loaded price times quantity, allocates order discount proportionally in paise, applies the category rate to the post-discount merchandise amount, then calculates 18% GST on commission. Shipping, COD, and payment-provider fees are not included in that commission base. Vendor-order totals store aggregate commission, commission GST, and net payout.

The category is validated and its configured rate is used; missing/inactive category data fails closed. However, the code does not snapshot the rate, rule version, per-item basis, tax treatment, or commission amount on each order item. The 10% default, commission base, discount allocation, tax treatment, and resulting negative-balance behavior are not owner/accounting-approved policy. The arithmetic tests demonstrate implementation, **not policy correctness**.

### Ledger

**NOT IMPLEMENTED.** The inspected schema has `VendorOrder` aggregates and `VendorPayout`; it has no `MarketplaceLedgerTransaction`, ledger-entry model, immutable commission snapshot, posting idempotency key, reversal/adjustment entries, or append-only enforcement. A migration named `add_vendor_ledger_fields` adds aggregate fields to `VendorOrder`; it does not create an accounting ledger. Neither the Prisma model nor inspected migration provides database-level append-only controls.

Policy-independent design direction only (not schema/DDL): after approvals, use an immutable policy snapshot, an idempotent source-event transaction and balanced entries, with compensating entries rather than edits/deletes. Reconcile from ledger postings and separately retain payment/COD/refund/payout evidence. Account names, eligible bases, posting events, holds, and reversals require owner and qualified finance/tax/legal approval before implementation.

### Payouts

**NOT IMPLEMENTED as a complete workflow.** `VendorPayoutStatus` only has `PENDING` and `PAID`; `VendorOrder.payoutId` can link orders to a payout record. There is no payout batch/allocation/reservation model, maker/checker identities, independent approval record, distinct execution evidence, or reconciliation state.

The `recordVendorPayout` controller throws HTTP 503 before opening a transaction, and the admin UI has no record-as-paid action. No transfer or external provider call is possible through this path. This is a safe fail-closed measure, not a maker-checker implementation.

The existing finance summary computes pending/available figures from `VendorOrder` totals. Code sets eligibility seven days after delivery for `paid`/`remitted` orders and blocks certain return/cancellation/refund-review states. Those timing/eligibility rules are unapproved; the projections are mutable and not ledger-backed. Do not treat them as reconciled vendor payables or payout authorization.

## 6. Database isolation, migrations, and RLS

**Status: BLOCKED — no isolated target verified; no database was accessed.**

- The current process had no explicit disposable test database configuration. An environment name, MCP configuration, or an unset/unknown runtime variable would not prove isolation.
- `configureDisposableIntegrationDatabase()` requires explicit opt-in, a PostgreSQL loopback host, a database name with disposable/test markers, and a matching database comment marker verified with a read-only query before it permits test writes.
- `orders.test.js` and `phase5.test.js` do not use that guard; they load dotenv, import the runtime Prisma client, and gate only on `DATABASE_URL`. They also create records and perform targeted cleanup. They remain blocked unless a verified isolated target is deliberately supplied to the test process.
- `server/db.js` selects the runtime datasource from `DATABASE_URL`. `prisma.config.ts` requires `DIRECT_URL` for CLI migrations and maps it to `DATABASE_URL`; therefore `migrate deploy` was not run.
- The inspected marketplace foundation, commission, ledger-fields, and payout migrations are additive in their checked-in SQL. Their deployment state is unknown; no migration was applied.
- Static migration search found RLS enablement on the two auth-token tables only, and no `CREATE POLICY` / vendor marketplace policy / `FORCE ROW LEVEL SECURITY` statement. This does not establish deployed database state or effective behavior.
- `npm run db:validate` is static schema validation and passed. It did not connect to PostgreSQL.

### Eight database-dependent suites not run

| Suite | Why it is database-dependent / cleanup evidence | Status |
|---|---|---|
| `server/admin-categories.integration.test.js` | Uses the disposable DB guard; creates users, sessions, categories, and a product; deletes those test IDs afterward. | **BLOCKED** — opt-in/verified target absent. |
| `server/admin-orders.integration.test.js` | Uses the disposable DB guard; creates order/customer/product records and cleans them up. | **BLOCKED** — opt-in/verified target absent. |
| `server/admin-products.integration.test.js` | Uses the disposable DB guard; creates Admin/product/session records and deletes them. | **BLOCKED** — opt-in/verified target absent. |
| `server/products-search.integration.test.js` | Uses the disposable DB guard; creates categories/products/price history and deletes test IDs. | **BLOCKED** — opt-in/verified target absent. |
| `server/reviews.integration.test.js` | Uses the disposable DB guard; creates users/sessions/product/review and deletes them. | **BLOCKED** — opt-in/verified target absent. |
| `server/storefront-hero.integration.test.js` | Uses the disposable DB guard; creates and deletes HeroSlide rows. | **BLOCKED** — opt-in/verified target absent. |
| `server/orders.test.js` | Loads dotenv and runtime Prisma; test skip depends only on `DATABASE_URL`; creates checkout/order data and performs cleanup including order, webhook, user, product, stock/coupon state. No independent isolation guard. | **BLOCKED** — URL/target not verified; cleanup makes an unknown/shared target unsafe. |
| `server/phase5.test.js` | Loads dotenv and runtime Prisma; test skip depends only on `DATABASE_URL`; creates checkout data and deletes test orders, provider-event records, users, and product. External requests are mocked in the test, but DB isolation is not. | **BLOCKED** — URL/target not verified; cleanup makes an unknown/shared target unsafe. |

No test-case count is reported for these suites because they were not executed.

## 7. Findings and severity

| ID | Severity | Finding and evidence | Status |
|---|---|---|---|
| H-01 | HIGH | Category rate arithmetic is implemented, but no immutable per-item/rule snapshot exists and the commission base/default/tax policy remains unapproved. | **POLICY PENDING** |
| H-02 | HIGH | Active-vendor/category filtering is applied to public catalog/cart/checkout code; vendor suspension/reactivation management and database-backed runtime verification are absent. | **BLOCKED** for runtime; lifecycle controls **NOT IMPLEMENTED** |
| H-03 | HIGH | No append-only marketplace ledger, balanced postings, idempotency, reversals, reconciliation, or database immutability. `VendorOrder` aggregates are not an accounting ledger. | **NOT IMPLEMENTED** |
| H-04 | HIGH | No persistent payout maker-checker workflow. Direct payout write is disabled with HTTP 503; no transfer is performed. | **NOT IMPLEMENTED** |
| DB-01 | Critical assurance blocker, not a demonstrated exploit | Actual database target, tenant rows, RLS, runtime role, privileges, and connection-pool behavior are unverified. No cross-vendor behavior can be proven without the isolated target. | **BLOCKED** |
| M-07 | MEDIUM | Vendor detail previously returned a duplicate contact phone. The route now returns it only as a fallback when the fulfillment address lacks a phone; route-level test covers scope and fallback. | **PASS** for source/mock correction; privacy policy remains pending |
| SEC-01 | MEDIUM | Public category serialization previously exposed `commissionRate`; response now uses a public field allowlist, with a regression test. | **PASS** for source/mock correction |

Other missing lifecycle controls, product/fulfillment audit events, a durable notification outbox, and vendor-scoped files/exports are recorded in the implementation inventory above. They are limitations, not additional numbered audit findings in this verification.

No confirmed critical exploit was demonstrated by the safe evidence. That is not a PASS for tenant isolation. The critical assurance blocker remains unresolved.

## 8. Test and validation results

| Command / suite | Result |
|---|---|
| Focused vendor-order route test: `node --test server/vendor-order.controller.test.js` | **6 passed, 0 failed, 0 skipped; exit 0**. This focused run is repeated within the full backend suite. |
| Database-independent backend suite: `node --test --test-concurrency=1 --test-reporter=tap <64 selected server test files>` | **391 passed, 0 failed, 0 skipped; exit 0**. Eight database-dependent suites excluded. |
| Frontend and mocked-email tests (9 test files) | **42 passed, 0 failed, 0 skipped; exit 0** |
| Complete isolated Playwright suite: `npm run qa:e2e -- --reporter=line --output <temporary directory>` | **576 passed, 0 failed; exit 0** in 10.7 minutes. |
| `npm run lint` | **PASS**, exit 0; two existing `react(set-state-in-effect)` warnings remain in untouched `src/App.jsx` at lines 951 and 972. |
| `npm run build -- --outDir <temporary directory>` | **PASS**, exit 0; existing main chunk is 533.05 kB and exceeds Vite's 500 kB warning threshold. Temporary output was removed. |
| `npm run db:validate` | **PASS**, static Prisma schema validation; no database connection. |

The first backend attempt used `--test-concurrency=4` while Playwright was running. It did not produce a summary and remained in `server/worker-scheduler.test.js` for over 11 minutes, so it was stopped; its exit code and completed test count are unavailable and it is not counted. The scheduler test file then passed 4/4 alone, and the full database-independent suite passed with serial execution. The initial stall's cause is not confirmed.

The completed suites contain **1,009 distinct passing test cases**: 391 backend, 42 frontend/mocked-email, and 576 browser. Focused vendor-order (6) and worker-scheduler (4) reruns also passed; these 10 case executions are repeats, not additional distinct cases. Counting repeats gives **1,019 completed passing case executions**. Eight database-dependent suites remain **BLOCKED**; no test-case count is claimed for them.

The isolated browser harness blocks external network requests and unmocked API calls. Its customer/Admin/vendor screens use fixtures and do not test server authorization or database behavior.

## 9. Files changed in this verification

- `server/controllers/vendor-order.controller.js` — omit redundant `contactPhone` when `shippingAddress.phone` is present; preserve legacy fallback behavior.
- `server/vendor-order.controller.test.js` — add route-level test using the real Express router and vendor authorization middleware with fake persistence.
- `docs/UVS-PRIME-MULTI-VENDOR-COMPLETE-AUDIT-AND-TEST-REPORT.md` — current findings/statuses and verification evidence.
- `docs/UVS-PRIME-MULTI-VENDOR-REMEDIATION-REPORT.md` — record the privacy correction and current verification.
- This report.

No Prisma schema, migration, configuration, customer workflow, Admin permission, authentication, payment architecture, or external integration was changed.

## 10. Readiness blockers and next safe actions

1. Provision and explicitly authorize a disposable PostgreSQL database; independently verify its identity/marker and runtime role before any DB-dependent test.
2. Obtain owner/qualified finance, tax, legal, and privacy approval for commission basis, discount/tax/shipping/COD allocation, refunds/chargebacks, payout eligibility, holds, retention, and customer-data access.
3. Keep financial balances and payout execution from being represented as ledger-backed or reconciled until an approved ledger and policy exist. Payout writes must remain disabled.
4. Design and separately approve additive immutable snapshots, idempotent balanced ledger postings, compensating entries, audit protections, and payout batch/allocation/checker/execution/reconciliation records. Do not invent policy fields or state transitions.
5. Add authorized suspension/reactivation and membership/grant revocation controls; audit product and fulfillment changes; confirm minimum customer fields and retention.
6. In the verified disposable database, run the eight blocked suites and add two-vendor IDOR, revoked/suspended membership, transaction rollback, ledger idempotency/immutability, and maker-checker tests under the intended non-owner database role.
7. Re-run customer and existing Admin regressions and obtain independent security/finance review before a separate production release review.

## 11. Final verdict

**NOT READY**

Local tests/build/static schema validation pass, but tenant isolation is not proven against a verified isolated database, deployed RLS behavior is unknown, category commission and payout eligibility policies remain unapproved, there is no append-only financial ledger, and a complete maker-checker payout workflow is not implemented. No production readiness or live financial safety is claimed.

## 12. Dated policy-alignment clarification — 2026-11-16

This addendum updates the policy context only. Sections 1–11 and their source/mock/database verification results are preserved as historical evidence; no tests were rerun for this clarification.

- **#7 — APPROVED DIRECTION (limited):** hybrid commission-model direction; centrally controlled category rules may be part; preserve the original commission-rule snapshot per order. Rates, formula/base, tax/allocation rules, and any vendor-specific rate/exception workflow remain **PENDING OWNER APPROVAL**. No vendor-specific rate or exception is approved. Tax/accounting specifics are **PROFESSIONAL REVIEW REQUIRED**.
- **#13 — APPROVED DIRECTION (limited):** D+4 eligibility after verified delivery, subject to return/refund/dispute/chargeback/COD-remittance and other applicable holds. Eligibility is not payment; cadence and any extra wait configurable; no fixed cadence or automatic transfer; schedule changes are effective-dated, audited, and prospective only. Verified-delivery authority and hold lifecycle remain **PENDING OWNER APPROVAL** / **PROFESSIONAL REVIEW REQUIRED**.
- **IMPLEMENTATION NOT AUTHORIZED:** source still uses D+7, payout write returns HTTP 503, and the ledger and persistent maker-checker workflow remain unimplemented. Database/RLS runtime behavior remains **BLOCKED** pending an authorized verified isolated database; the historical eight database-dependent test suites remain blocked as reported.

Source: owner instruction dated 2026-11-16, “UVS PRIME — FINAL POLICY ALIGNMENT AND IMPLEMENTATION READINESS PREPARATION.” The previously recorded #1–#3/#14 approvals remain policy-only; original dates are not independently established here.
