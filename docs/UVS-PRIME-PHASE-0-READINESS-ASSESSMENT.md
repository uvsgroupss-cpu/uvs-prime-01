# UVS Prime Phase 0 Pre-Implementation Technical Readiness Assessment

**Assessment date:** 2026-11-16  
**Assessment type:** Read-only repository and planning-document review  
**Scope boundary:** No implementation, database access, test/build execution, provider contact, or deployment activity  
**Planning baseline:** [Multi-Vendor Architecture Plan](./UVS-PRIME-MULTI-VENDOR-ARCHITECTURE-PLAN.md) and [Multi-Vendor Implementation Roadmap](./UVS-PRIME-MULTI-VENDOR-IMPLEMENTATION-ROADMAP.md)

## 1. Executive summary

The repository is a usable **single-store commerce foundation**, not a multi-vendor implementation. Source contains a React/Vite storefront, Express API, Prisma/PostgreSQL data model, customer and Admin workflows, single-parent-order checkout, inventory movements, customer payment and shipping adapters, limited order lifecycle processing, and a separate worker process. It contains no Vendor, Vendor Membership, seller-scoped API, VendorOrder, marketplace permission, commission ledger, vendor payable, or payout implementation.

The existing Admin boundary is concrete and must remain protected: the frontend's Admin paths and navigation are separate from customer pages; `/api/admin/**` is authenticated and then gated by `role === 'admin'`. There is no general fine-grained marketplace permission system. Marketplace permissions therefore cannot safely be inferred from an existing Admin role.

The architecture plan and roadmap agree that the first implementation phase depends on additive data and permission design, explicit seller lifecycle/privacy decisions, and a safe database-isolation design. Only Decisions #1, #2, #3, and #14 have Phase 1 **business-policy** approval. Decision #20 and implementation authorization remain pending. External database, hosting, identity, payment, carrier, storage, backup, worker-hosting, and monitoring facts remain unverified.

**Verdict:** **CONDITIONALLY READY — SPECIFIC BLOCKERS REMAIN.** This project is suitable to continue bounded Phase 1 *planning/design* under explicit scope. It is **not ready for Phase 1 implementation**: core decisions and implementation authorization are pending, and no vendor isolation foundation exists. This verdict does not authorize implementation, database changes, integrations, staging, deployment, or production launch.

## 2. Assessment scope and limitations

- Reviewed the architecture plan and implementation roadmap as planning baselines, including the decision register/statuses, existing Admin inventory, database model, order and financial design, security/RLS, hosting/session constraints, testing strategy, migration plan, risks, phase dependencies, and final recommendations.
- Inspected repository structure and relevant source files, including `package.json`, `playwright.config.js`, `vercel.json`, `src/App.jsx`, `src/AdminPanel.jsx`, `src/adminNavigation.js`, `src/api/client.js`, server authentication/routes/controllers/inventory/payment/shipping/lifecycle/worker modules, Prisma schema, migration filenames, RLS SQL, and browser/backend test files.
- Used the existing Production Readiness Audit only for its documented test history and known external-operation limitations. Historical results were **not reproduced**.
- Did not read `.env`, `.env.local`, `.env.staging.local`, credentials, tokens, or secret values. No database or Supabase project was accessed. No Razorpay, Shiprocket, SMTP, storage, hosting, DNS, or other live service was contacted.
- Did not run tests, builds, Prisma validation, migrations, deployment commands, or application/server processes. No runtime, production, or external capability is inferred from source/configuration.
- Source statements below are repository observations, not proof of deployed versions, data, settings, or behavior. Where a capability depends on runtime/provider state, it is marked **UNVERIFIED**.

## 3. Existing project baseline

| Area | Assessment | Source-level evidence and Phase 1 relevance |
|---|---|---|
| Frontend architecture | **VERIFIED IN SOURCE** | React/Vite SPA with customer routes and a lazy-loaded `AdminPanel`; path-based route handling in `src/App.jsx`. |
| Backend architecture | **VERIFIED IN SOURCE** | Express application in `server/`, Prisma client in `server/db.js`, API mounted under `/api`; Vercel config describes a static build and API function. Deployment behavior is not verified. |
| API organization | **VERIFIED IN SOURCE** | Routers are composed from modules in `server/routes.js`; customer/catalog/cart/order and `/admin` route groups are present. No vendor or marketplace-admin API router was found. |
| Authentication | **PARTIALLY IMPLEMENTED** | `server/auth.js` verifies bearer JWTs against database-backed `AuthSession`, checks expiry/revocation, and loads the user's role. `src/api/client.js` stores the token in `localStorage` and sends it as a Bearer header. This is not a seller/subdomain session design. |
| Authorization | **PARTIALLY IMPLEMENTED** | `UserRole` contains `customer` and `admin`; `createAdminMiddleware` checks `role === 'admin'`. A separate narrow payment-reconciliation flag exists. No Vendor Membership or marketplace grants exist. |
| Existing Admin Dashboard | **VERIFIED IN SOURCE** | `/admin` UI routes, `ADMIN_NAVIGATION`, page modules and `/api/admin/**` route composition are present. The current workflow and security boundary are catalogued in Section 4. |
| Product catalog | **VERIFIED IN SOURCE** | Product/category/variant/status/stock/price-history models, public discovery routes and Admin catalog management exist. `Product` has no vendor/owner relation. |
| Cart and checkout | **VERIFIED IN SOURCE** | Authenticated cart and checkout revalidate product availability, price/stock, coupon and shipping inputs; create one parent `Order` and its `OrderItem`s transactionally, reserve stock and use checkout request idempotency. No seller grouping or per-vendor allocation exists. |
| Orders and order items | **VERIFIED IN SOURCE** | `Order` is the customer-facing parent, with financial, payment, and shipment fields. `OrderItem` snapshots product identity/price/tax/return-policy details but not seller identity. |
| Inventory | **VERIFIED IN SOURCE** | Product/variant stock writes use `StockMovement`, conditional updates, and unique idempotency keys. Inventory is product-scoped, not vendor-authorized. |
| Customer payments/Razorpay | **PARTIALLY IMPLEMENTED** | Payment attempts, environment markers, verification/webhook handling and reconciliation evidence exist. The production audit records no application capture request; the `captureMode` setting alone does not establish capture behavior. No marketplace split or seller transfer is present. |
| Shipping/Shiprocket | **PARTIALLY IMPLEMENTED** | Adapter, serviceability, shipment creation/status handling and protected callbacks exist. Shipment fields are on parent `Order`; source does not establish multi-vendor/multi-package support or live account behavior. |
| Cancellation, returns, refunds | **PARTIALLY IMPLEMENTED** | Current cancellation and return requests are parent-order scoped and each limited to one request per order. Refund review is a record/review workflow, not provider refund execution. Repeatable seller/line-level lifecycle is absent. |
| GST and invoices | **PARTIALLY IMPLEMENTED** | UVS Prime parent-order invoice and internal GST report exist. The report documents missing customer GSTIN/HSN, unclassified CGST/SGST/IGST, no discount/shipping allocation to lines, and no refund adjustments. No seller tax invoice model is established. |
| Notifications | **PARTIALLY IMPLEMENTED** | Email and in-app notification code exists; the payment outbox supports an allowlist of payment-related events. Live delivery and vendor-domain event delivery are unverified/not implemented. |
| Background workers | **PARTIALLY IMPLEMENTED** | `server/worker.js` and scheduler/outbox processing exist as a separate process. `vercel.json` does not describe a worker or scheduled job; production hosting/liveness/alerts are unverified. |
| Prisma data model and migration history | **VERIFIED IN SOURCE** | PostgreSQL Prisma schema and ordered migration files cover existing single-store entities. No marketplace models were found. Deployed migration ledger/schema state was not inspected. |
| Existing regression protection | **VERIFIED IN SOURCE** | Browser and Node test files cover customer, Admin, catalog, orders, checkout, inventory, payments, shipping, lifecycle, notifications and related behavior. Historical counts and results are in Section 9; no tests were run for this assessment. |
| Deployed/runtime behavior | **UNVERIFIED** | Source and repository configuration do not establish which version, environment settings, database state, provider accounts, domains or workers are currently live. |

### Multi-vendor foundation readiness

| Capability | Current assessment | Required later |
|---|---|---|
| Vendor ownership of products | **NOT IMPLEMENTED** | Add explicit seller ownership and a controlled platform-owned first-party seller; preserve existing product IDs/URLs and define verified legacy mapping. |
| Vendor Membership and roles | **NOT IMPLEMENTED** | Add independently approved, revocable and audited memberships; do not infer vendor access from customer or Admin role. |
| Vendor-specific permissions and API authorization | **NOT IMPLEMENTED** | Add deny-by-default middleware that resolves active membership/permission server-side and scopes every resource operation. |
| VendorOrder grouping and OrderItem seller snapshots | **NOT IMPLEMENTED** | Preserve parent `Order`; define child seller groups and immutable seller snapshots/allocations before multi-vendor checkout. |
| Vendor-specific inventory authorization | **NOT IMPLEMENTED** | Scope reads/writes by seller; maintain stock movement idempotency and audit invariants. |
| Commission snapshots and append-only marketplace ledger | **NOT IMPLEMENTED** | Approve commercial/tax rules first; record immutable per-line rule snapshots and balanced, idempotent postings with compensating entries. |
| Vendor payable balances | **NOT IMPLEMENTED** | Derive only from reconciled ledger postings; distinguish collected, earned, held, reserved, and paid. |
| Maker-checker payout workflow | **NOT IMPLEMENTED** | Decision #14 is policy-approved only. Implement separate preparation, independent approval, execution, and reconciliation controls only after separate authorization. |
| Vendor-specific fulfillment | **NOT IMPLEMENTED** | Add seller packages/tracking and independent partial/failure handling only after carrier and allocation rules are verified. |
| Marketplace Owner permissions | **NOT IMPLEMENTED** | Explicit marketplace permission grants and separate authorization boundary; owner status must not imply legacy Admin or payout permissions. |

The confirmed gap is architectural, not a finding that current single-store flows are defective. All marketplace capabilities above remain future work.

## 4. Current Admin protection assessment

| Control | Source-level finding |
|---|---|
| Existing UI routes | `src/adminNavigation.js` defines `/admin`, products, categories, brands, tags, attributes, orders, customers, inventory, coupons, shipping, payments, settings, account/security, analytics, GST reports, media, and storefront routes. `src/App.jsx` identifies `/admin/**` paths and loads `AdminPanel`. |
| Existing navigation | `ADMIN_NAVIGATION` is a single explicit list. The Admin Dashboard inventory and workflows are documented in Architecture Plan Section 3. No marketplace permissions are attached to this navigation. |
| Existing Admin API | `server/routes.js` mounts an Admin router at `/admin` under the `/api` application prefix, so its effective namespace is `/api/admin/**`. The router applies `authenticate` then `createAdminMiddleware()` before Admin subrouters. |
| Middleware boundary | `createAuthMiddleware` checks a verified, non-revoked, unexpired `AuthSession`; `createAdminMiddleware` allows only `request.user.role === 'admin'`. A narrow `paymentReconciliationEnabled` permission applies to selected payment operations; this is not a general permission framework. |
| Admin login/account security | Separate `/auth/admin-login`, setup/recovery/account routes are present. Admin login verifies an `admin` role; the general Admin route guard remains role-based. Runtime/account provisioning state was not checked. |
| Admin APIs/workflows | Source registers separate modules for catalog/product taxonomy, orders/lifecycle, customers, inventory, coupons, reviews, shipping, payment operations, analytics/GST, settings/storefront, media, and account functions. Existing APIs/middleware must be preserved. |

**Safe future boundary:** introduce Marketplace Owner/reviewer/finance permissions in a separate authorization model and separately mounted marketplace API boundary (the architecture plan recommends a separately authorized namespace). Each marketplace route must explicitly check the marketplace grant. Preserve existing `UserRole`, `/admin/**`, `/api/admin/**`, middleware, navigation, pages, authentication and payload behavior. Do not automatically grant marketplace access to an Admin; do not grant legacy Admin access to a Marketplace Owner. This design still needs technical review and explicit implementation approval.

## 5. Multi-Vendor foundation assessment

The single database/shared backend/parent-order concept is a possible evolution path, not proof that the existing system is already tenant-ready.

| Concern | Assessment and blocking implication |
|---|---|
| Shared catalog and ownership | Products are first-party in the current model, with no owner field. A future nullable/additive ownership relation and validated backfill are needed; do not infer existing ownership from email/domain. |
| Membership/tenant boundary | No membership records or tenant-aware APIs exist. Client `vendorId` cannot be trusted; all queries, nested rows, counts, exports, uploads and background jobs need server-derived membership scope. |
| Order grouping | Checkout creates one parent order and item snapshots in one `ReadCommitted` transaction; it does not group lines by seller. A parent order may need multiple seller groups while preserving old customer order IDs, totals and payment contract. |
| Financial rules | No commission policy snapshots, seller ledger, payable model, or payout records/APIs exist. Financial amounts cannot safely be derived from a mutable balance or the parent payment alone. |
| Stock | Existing stock reservation/release has idempotency and transaction controls. Vendor ownership and seller-specific authorization are missing; preserving these safeguards is necessary. |
| Fulfillment | Current parent order shipment fields do not represent multiple independent seller packages or tracking numbers. Provider capability is unverified. |
| Data and audit | Existing order lifecycle, payment/webhook, stock movement and notification evidence must be preserved. New owner grants, membership, moderation, ledger and payout decisions will need explicit audit design. |

### Security controls required before any vendor access

1. Authenticate the existing session; resolve an active `VendorMembership` and permission from the server on **every** protected request.
2. Derive vendor scope from the verified membership. Treat IDs from URL/body/query/header/cookie/client state as untrusted selectors, never authorization.
3. Enforce scope on detail/list/search/count/pagination, nested relations, writes, mass-assignment fields, exports, object storage, customer PII and background jobs.
4. Deny pending, rejected, suspended, revoked, unrelated customer, ordinary Admin, and ungranted Marketplace Owner access by default.
5. Keep application authorization primary. Database RLS, if selected, is a distinct defense-in-depth mechanism and must be tested under a runtime role subject to policies.
6. For RLS, verify role ownership/`BYPASSRLS`, policy coverage, `FORCE ROW LEVEL SECURITY` decision, transaction-local context, and pooled-connection reuse. Never reuse tenant context across requests.
7. Record auditable actor, permission, resource, action, result and reason without logging credentials, KYC payloads or unnecessary customer details.
8. Treat background jobs as privileged server actors with explicitly bound tenant scope; never inherit a browser-selected vendor ID.
9. Preserve existing customer/Admin bearer auth. Cross-subdomain sessions are not supported by evidence and require a separately reviewed session/BFF, CSRF, CORS, revocation and host design.

**IDOR finding:** cross-vendor IDOR is a critical *future design risk* because vendor endpoints do not exist yet; this assessment does not claim an existing vendor endpoint is vulnerable. Before seller access, test two independent vendors against forged IDs across all data surfaces and job paths.

## 6. Database and migration readiness

### Current schema observations

- `UserRole` is `customer | admin`; `User` has a default-off `paymentReconciliationEnabled` boolean. `AuthSession` and `PasswordResetToken` reference `User` with cascade deletion.
- `Product` owns product variants, cart items, order items, stock movements and price history; no vendor ID exists. Product-category assignment cascades; product references from `OrderItem` and `StockMovement` restrict deletion. Product deletion also cascades its variants and other dependent catalog data, so destructive product/schema operations need careful review.
- `Order` belongs to a `User` with `onDelete: Restrict` and contains subtotal/discount/shipping/COD/total, address/contact snapshots, payment status/IDs, shipment identifiers/status, and parent lifecycle references.
- `OrderItem` references `Order` with cascade and `Product` with restrict; it snapshots product name/slug/image, SKU/variant, price/quantity/line total, GST amounts and return-policy metadata. It has no seller snapshot.
- `PaymentAttempt` belongs to the parent `Order`; webhook and outbox records preserve provider/event processing evidence. The payment outbox is payment-attempt-specific, not a general marketplace event outbox.
- `OrderCancellationRequest` and `ReturnRequest` have unique `orderId` constraints. Refund reviews reference orders/payment attempts and are separate from provider execution. Lifecycle/tracking/stock records have restrictive or cascading relations as defined in the schema.
- `StockMovement` records before/delta/after, reason and a unique idempotency key. Existing order/product/payment IDs, numeric snapshots and event evidence are compatibility-critical.
- The migration directory contains ordered migration files. The RLS migration enables RLS only on `AuthSession` and `PasswordResetToken`; the inspected SQL contains no policies. This does **not** establish deployed database policy, role, migration, or access behavior.

### Future migration requirements and protected data

Only after explicit technical/database approval: use an additive expand/backfill/validate/contract sequence; create a stable platform seller identity; begin with nullable relations; map existing records only from verified data; validate counts/orphans/totals; tighten constraints only after compatibility proof; and test in a disposable approved database with a restore/rollback rehearsal.

Never destructively rewrite/delete or repurpose historical user, product, order, order-item, payment-attempt, webhook, stock-movement, cancellation/return/refund, invoice, shipment/tracking, notification/outbox, or audit evidence. Preserve identifiers, order numbers, monetary/tax/address snapshots and timestamps. Do not retroactively create third-party seller liabilities or commissions without explicit owner/accounting approval.

**Database readiness status:** sufficient source material for architecture/data-model planning; insufficient evidence for production schema state, migration application, database role/RLS behavior, backups/PITR, connection pooling or restoration. No database connection was made.

## 7. Security readiness

| Topic | Finding |
|---|---|
| Existing authentication | Source verifies signed bearer JWTs plus hashed/revocable `AuthSession`; browser client uses `localStorage` token and `Authorization: Bearer`. Do not assume cookie or cross-subdomain behavior. |
| Existing Admin authorization | `/api/admin/**` is protected by authentication then `role === 'admin'`; no general marketplace permission exists. Keep this middleware unchanged. |
| Future vendor authorization | Not implemented. Requires independent membership state/roles and server-side checks per request, including revocation and ownership checks. |
| Cross-vendor/IDOR | No vendor data surface currently exists to test. Future endpoints face critical IDOR/mass-assignment risks unless every lookup is scoped and forged-ID tests pass. |
| RLS | Only auth-token tables are enabled in source migration, with no policies in inspected migration. RLS status for application runtime and deployed PostgreSQL is unverified. RLS cannot substitute for application checks. |
| Database role/pooling | Runtime connection role, ownership, `BYPASSRLS`, transaction behavior and pooled-connection reuse are unknown. Verify under a disposable approved environment before relying on RLS. |
| Background jobs | Existing worker has trusted server-side cleanup/payment-outbox duties. No vendor-scoped jobs exist. Future jobs need explicit tenant context, idempotency, leases, replay controls and audit. |
| Auditability | Existing stock, lifecycle, webhook and payment-outbox evidence is source-visible. Marketplace grants, document access, moderation, commission changes and payouts need a distinct auditable event model. |
| Session/subdomains | Current bearer token/localStorage flow does not establish secure cross-subdomain sessions. Do not widen cookie scope or copy tokens between origins. Threat-model BFF/cookie or other approach; test CSRF/CORS/session revocation. |

## 8. Infrastructure and external dependencies

“Partially verified” here means repository configuration/code exists; it does not mean an account, deployment, domain, or live behavior was checked.

| Dependency | Status | Repository evidence / what remains unknown | Evidence needed and separate authorization |
|---|---|---|---|
| Hostinger deployment capabilities | **UNVERIFIED** | Repository documents SMTP use only; no evidence of web/API/worker hosting plan, proxy, limits or actual project. | Hosting owner supplies plan/project capabilities, runtime/proxy/limits and rollback facts; separate read-only account review authorization. No configuration change without separate approval. |
| Vercel configuration | **PARTIALLY VERIFIED** | `vercel.json` describes one static build, API function and SPA fallback. Domain aliases, deployed project, runtime limits, worker scheduling and actual routes are unknown. | Owner-authorized project inspection and staging routing/limit evidence; separate deployment/configuration approval for changes. |
| `www.uvsprime.in` | **UNVERIFIED** | Appears as a proposed/current-facing hostname in planning docs; no DNS/TLS/host assignment was checked. | Authorized DNS/hosting owner provides current records, project mapping, TLS and rollback evidence; read-only verification only unless separately approved. |
| `seller.uvsprime.in` | **UNVERIFIED** | Proposed seller portal origin only; no live assignment or session/API routing proof. | Owner-approved staging origin, DNS/TLS, route/API/CORS/session tests; no DNS or portal deployment under this assessment. |
| `admin.uvsprime.in` | **UNVERIFIED** | Proposed hostname; existing Admin source is `/admin` path-based. No alias or separate deployment is established. | Hosting owner verifies route/project mapping and rollback blast radius; changes require separate authorization and Admin regression plan. |
| DNS and SSL | **UNVERIFIED** | No external records or certificate state inspected. | Authorized owner/provider evidence for exact records, certificate coverage/renewal/redirects and safe rollback. No DNS/SSL changes authorized. |
| Cross-subdomain authentication | **UNVERIFIED** | Source uses bearer token/localStorage; no cross-origin seller session exists. | Security-approved session/BFF, CSRF, CORS, revocation and browser-origin design, proven in authorized staging; separate auth implementation approval. |
| Supabase/PostgreSQL access roles | **UNVERIFIED** | Prisma datasource uses `DATABASE_URL`; no environment values or database were read. Runtime role, owner, grants and `BYPASSRLS` are unknown. | Database owner provides role/grant evidence and disposable non-owner test environment; separate explicit database-access approval. |
| PostgreSQL RLS | **PARTIALLY VERIFIED** | Source migration enables RLS only on auth-token tables; no policies found in inspected migrations. Deployed policies and runtime effect unknown. | Authorized role/policy inspection; policy tests under intended non-owner role and pooled transactions; separate security/database approval before changes. |
| Backup and restore | **UNVERIFIED** | No backup, PITR, retention, RPO/RTO or restore evidence inspected. | Database operator provides backup/PITR evidence and conducts separately authorized disposable restore rehearsal before data migration. |
| Razorpay marketplace payout | **UNVERIFIED** | Customer order/payment verification exists; no vendor transfer/split/payout implementation. No capture account behavior or Route/payout capability verified. | Owner and finance/legal approval of payout model, then provider-documented capability and authorized isolated Test-mode proof. No provider calls or money movement here. |
| Shiprocket multi-package fulfillment | **UNVERIFIED** | Adapter/status code exists, but shipment data is parent-order scoped. No provider evidence for multiple seller packages/tracking, partial shipment, returns or COD reconciliation. | Written provider capability/API/callback/COD evidence and separate owner/provider approval for isolated sandbox testing; no carrier calls here. |
| Worker hosting/scheduling | **PARTIALLY VERIFIED** | Worker process/scheduler exists in source; Vercel config does not deploy/schedule it. Production host/liveness is unknown. | Operations owner confirms single persistent worker or approved scheduler, monitoring, recovery and authorized staging proof; no restart/deployment here. |
| Vendor-document storage | **UNVERIFIED** | Existing media code/storage covers catalog media, not private KYC. Bucket ACLs and deployed storage are unknown. | Security/privacy review of private storage, encryption, access logs, signed access and deletion; owner/provider approval before configuring or uploading documents. |
| Monitoring and alerting | **UNVERIFIED** | No production evidence for API/worker/job alerts, tenant/finance monitoring or incident ownership. | Operations owner provides dashboards/alert routes/runbooks and exercises recovery in an approved environment; separate monitoring/deployment authorization. |

## 9. Testing and regression baseline

The repository has QA Playwright specs under `qa/tests/` for auth, customer/catalog, cart/checkout, orders/reviews, wishlist, Admin and responsive flows. Backend Node tests cover authentication, Admin APIs, product/inventory, order lifecycle, payments/webhooks, shipping, notifications, invoice/GST, worker scheduling and related services.

The Production Readiness Audit documents a historical result of **571/571 isolated browser tests** and **354/354 database-independent backend tests across 59 files**; eight database-gated/integration files were excluded. It also documents a prior 10-failure browser run and subsequent fixes. These are historical report claims and were **not reproduced** in this assessment; no test command was run.

| Regression area to preserve | Existing source suites/examples |
|---|---|
| Customer registration, login and recovery | `qa/tests/auth.spec.js`; `server/auth.test.js` |
| Existing Admin login, authorization and routes | `qa/tests/admin.spec.js`; `qa/tests/homepage-admin-phase3.spec.js`; `server/admin*.test.js` |
| Product catalog/search/variants | `qa/tests/customer.spec.js`; `server/products-search.integration.test.js`; `server/product-variations.test.js` |
| Cart and checkout | `qa/tests/cart-checkout.spec.js`; `server/commerce.test.js`; order/controller tests |
| Razorpay/payment evidence | `server/payment*.test.js`; `server/razorpay-webhook.test.js`; browser mock cases in `qa/tests/customer.spec.js` |
| Customer orders and order details | `qa/tests/orders-reviews.spec.js`; `server/orders.test.js`; `server/order-routes.test.js`; `server/order-serialization.test.js` |
| Inventory | `server/product-inventory.test.js`; `server/stock-movements.test.js`; `server/admin-inventory.test.js` |
| Returns/refunds | `server/order-lifecycle.test.js`; `server/admin-orders.test.js` |
| Shipping/tracking | `server/shipping.test.js`; `server/tracking-events.test.js`; browser tracking tests |
| Notifications/workers | `server/notifications.test.js`; `server/order-emails.test.js`; `server/worker-scheduler.test.js`; `server/payment-outbox.test.js` |
| GST/invoices | `server/gst.test.js`; `server/gst-reports.test.js`; `server/invoice.test.js` |
| Responsive UI | `qa/tests/responsive.spec.js` and per-suite responsive cases |

Future regression gate: preserve all existing suites unchanged. Add deterministic tests with two independent synthetic vendors covering forged IDs across list/detail/search/count/pagination/nested resources, mass assignment/ownership changes, exports/uploads, background jobs, hidden existence, membership pending/revoked/suspended states, and customer/ordinary-Admin/Marketplace-Owner separation. If RLS is selected, test under the actual intended non-owner role, including transaction-local context and pooled connection reuse in a disposable approved database. Use fake providers and synthetic records only. No tests were run and historical results were not reproduced.

## 10. Prioritized findings

| Priority / finding | Evidence and certainty | Why it matters / impact if ignored | Recommended action and approval | Blocking phase |
|---|---|---|---|---|
| **P0 — No seller identity or tenant authorization foundation** | **Confirmed in source:** no Vendor/VendorMembership models or vendor endpoints; `UserRole` is only customer/admin. | Any exposed seller data without membership-scoped checks risks cross-vendor IDOR, unauthorized writes and disclosure. | Design explicit memberships, grants and scoped data access. Owner approval of policies plus separate technical/security implementation approval. | Blocks Phase 1 schema implementation and all vendor access. |
| **P0 — Implementation authority and core lifecycle/privacy decisions remain pending** | **Confirmed in planning documents:** #4–#6, #15 and #20 pending; #1–#3/#14 are policy-only approvals. | Proceeding could encode unsettled seller eligibility, privacy, moderation, identity or payout choices; approval of planning can be mistaken for permission to modify systems. | Obtain explicit owner decisions and written phase-specific source/schema scope. No approval is implied by this report. | Blocks Phase 1 implementation; decisions also gate Phases 2–10. |
| **P1 — Parent-only commerce cannot safely serve mixed-vendor orders** | **Confirmed in source:** checkout creates one parent and its items; no seller grouping; shipment fields are on parent. | Totals, discount/tax/shipping allocations, partial cancellation/refund, stock and fulfillment can diverge between seller and parent obligations. | Specify VendorOrder/line snapshots, exact minor-unit reconciliation, parent-state aggregation and partial lifecycle before checkout changes. Owner/business and qualified CA/lawyer review as applicable. | Blocks checkout/fulfillment implementation and live marketplace sales. |
| **P1 — No commission ledger or payout workflow** | **Confirmed in source:** no commission, vendor payable, ledger, or payout model/API; #14 is approved policy only. | Customer-collected funds could be misrepresented as payable/paid; duplicate or incorrect settlement can occur without ledger and independent controls. | Approve commission/tax/settlement terms; design balanced append-only ledger, reconciliation and distinct prepare/approve/execute/reconcile duties. Owner, finance/CA and separate implementation approval. | Blocks Phase 5 financial implementation and Phase 7 payouts. |
| **P1 — Existing Admin has no safe marketplace permission layer** | **Confirmed in source:** broad `admin` gate plus one narrow reconciliation flag; no marketplace grants. | Reusing Admin role risks automatically granting vendor, KYC or financial powers and changing legacy security. | Preserve all existing Admin behavior; add separate server authorization and negative role-matrix tests. Owner and security/technical approval required. | Blocks marketplace management and seller data access. |
| **P1 — Seller identity/KYC data handling is not built or approved** | **Confirmed in source/plans:** no vendor onboarding/KYC; catalog media storage is not a KYC document boundary; #5/#15 pending. | Sensitive document exposure, over-collection, inappropriate retention, or unsupported KYC obligations. | Approve minimum-purpose collection, private storage/access logging/deletion model after qualified Indian legal/privacy/CA advice. Separate storage/security implementation approval. | Blocks real onboarding and document collection. |
| **P1 — External, database and recovery facts are unknown** | **Unknown/unverified:** deployed DB role/policies/migration state, backup/restore, domains, TLS, provider behavior and worker hosting not checked. | Assumptions can create data loss, RLS bypass/lockout, failed callbacks, unavailable jobs or unrollbackable deployment. | Obtain scoped owner-authorized evidence per dependency; use non-production verification. No production/database/provider access under this assessment. | Blocks migration/RLS, staging, provider integration and release as applicable; not needed to finish conceptual design. |
| **P2 — RLS and connection-pool behavior are not a tenant control today** | **Confirmed source gap / deployed unknown:** RLS SQL covers only auth tables and has no policies; runtime role/context unknown. | Assuming RLS protects future vendor tables could result in false assurance or fail-closed outages. | Make application scoping primary; decide RLS separately and test policies under intended non-owner role with transaction-local context/pool reuse. Database/security approval required. | Blocks any RLS-dependent implementation; must be proven before relying on RLS. |
| **P2 — Worker and monitoring are not deployment-proven** | **Confirmed source/config:** worker code exists but Vercel config does not host/schedule it; monitoring/liveness unverified. | Missed retries, notifications, reconciliation or stale financial statuses. | Confirm worker/scheduler ownership, idempotent jobs, alerting, dead-letter recovery and backup/restore before staging financial workflows. Operations/hosting approval. | Blocks operational/financial staging and production, not design. |
| **P2 — Current tax/invoice outputs are not a seller tax solution** | **Confirmed in source/docs:** parent UVS Prime invoice and internal GST limitations; no seller tax identity/issuer model. | Incorrect issuer/tax reporting or customer documents. | Decide seller/marketplace invoice roles with qualified Indian CA/lawyer; preserve existing invoice/report behavior. Owner and professional review. | Blocks seller tax document changes and statutory reporting. |
| **P3 — Public seller stores and SEO are unsettled** | **Confirmed pending decision:** #19 pending; no public seller pages in source. | Incorrect public visibility/pricing/status can harm conversion, expose data or conflict with active customer commitments. | Defer until seller/product moderation, privacy, hosting/cache and owner publication policy are approved. | Blocks public-store/SEO feature only. |

Priority is relative to marketplace implementation; P0/P1 findings are not claims of defects in existing single-store behavior.

## 11. Phase 1 entry requirements

| Prerequisite | Required classification | Current status / evidence |
|---|---|---|
| Reconciled read-only source and planning baseline; existing Admin/customer invariants documented | **MUST COMPLETE BEFORE PHASE 1** | Assessment baseline is documented here and in the two planning documents; it remains repository evidence only. |
| Define additive Vendor/VendorMembership/ownership/parent-child order model and compatibility boundaries before schema work | **MUST COMPLETE BEFORE PHASE 1**; **REQUIRES TECHNICAL IMPLEMENTATION APPROVAL** before code/schema changes | No vendor model exists. Phase 1 roadmap provides proposed concepts, not final approved schema or migration scope. |
| Confirm Decisions #4–#6 and #15 sufficiently to define application, verification, moderation, privacy and retention data | **REQUIRES BUSINESS OWNER APPROVAL** | All remain pending; do not collect real vendor/KYC data. |
| Preserve approved #1–#3 and #14 policy boundaries without expanding them | **MUST COMPLETE BEFORE PHASE 1** | Approved as business policy only; owner identity bootstrap, membership/session implementation and payout execution remain unauthorized. |
| Approve Decision #18 application-isolation approach and determine whether RLS is required | **REQUIRES BUSINESS OWNER APPROVAL**; role/policy verification **CAN BE COMPLETED DURING PHASE 1** only with separate access authorization | #18 pending. Application scoping is mandatory; actual DB role/policy/pool behavior is unknown. |
| Obtain separate written scope, affected files, allowed environment/data and rollback owner for any implementation | **REQUIRES TECHNICAL IMPLEMENTATION APPROVAL** and **REQUIRES BUSINESS OWNER APPROVAL** | Decision #20 pending; no implementation authorization exists. |
| Resolve #7–#12 financial, tax, shipping and lifecycle contracts before checkout/ledger work | **REQUIRES BUSINESS OWNER APPROVAL**; applicable tax/legal review **MUST COMPLETE BEFORE dependent implementation/launch** | All pending. These may be separately analyzed during design but cannot be treated as defaults in production logic. |
| Resolve #13 payout timing/method before payout implementation; preserve approved #14 maker-checker | **REQUIRES BUSINESS OWNER APPROVAL** | #13 pending; #14 control is approved only as policy. No automated/real transfer authorized. |
| Verify deployed migration state, DB role/RLS, backups and restoration | **REQUIRES EXTERNAL VERIFICATION**; **NOT REQUIRED YET** for repository-only conceptual planning | Must be separately authorized and performed in an approved non-production workflow before migration/RLS reliance. No database was accessed. |
| Verify domains, TLS, host routing, callbacks, worker, storage, monitoring and providers | **REQUIRES EXTERNAL VERIFICATION**; **NOT REQUIRED YET** for Phase 1 model design | Each remains unverified; required before dependent staging/integration/release. |
| Run existing test suites and new tenant tests | **CAN BE COMPLETED DURING PHASE 1** only under an authorized implementation/test scope; not run now | Historical audit results exist; future changes must preserve and rerun them. |
| Live payment/shipping/notification/KYC calls, production database inspection, DNS/hosting changes | **NOT REQUIRED YET** and require separate authorization if later necessary | Explicitly out of scope and not performed. |

**Gate interpretation:** Phase 1 documentation/design can proceed under an expressly approved planning scope. Phase 1 code/schema/migration implementation cannot begin safely or be inferred from the current approvals. External verification is not a prerequisite for drafting the model, but is a hard prerequisite before relying on external/runtime facts or taking dependent actions.

## 12. Approval requirements and decision-status verification

Statuses below match Section 27 of the architecture plan. No decision is approved by this assessment.

| Decision | Status |
|---|---|
| #1 — Marketplace ownership and authority | **OWNER APPROVED — Phase 1 business decision only; no implementation authorization** |
| #2 — Existing Admin versus Marketplace Owner | **OWNER APPROVED — Phase 1 business decision only; no implementation authorization** |
| #3 — User identity and Vendor Membership | **OWNER APPROVED — Phase 1 business decision only; no implementation authorization** |
| #4 — Vendor registration and onboarding | **RECOMMENDATION PENDING OWNER APPROVAL** |
| #5 — Vendor eligibility, identity verification and KYC | **RECOMMENDATION PENDING OWNER APPROVAL** |
| #6 — Vendor approval, product moderation, suspension and reactivation | **RECOMMENDATION PENDING OWNER APPROVAL** |
| #7 — Commission calculation | **RECOMMENDATION PENDING OWNER APPROVAL** |
| #8 — Discounts, shipping/COD allocation and rounding | **RECOMMENDATION PENDING OWNER APPROVAL** |
| #9 — GST and invoices | **RECOMMENDATION PENDING OWNER APPROVAL** |
| #10 — Shipping and COD | **RECOMMENDATION PENDING OWNER APPROVAL** |
| #11 — Cancellation, returns, refunds and chargebacks | **RECOMMENDATION PENDING OWNER APPROVAL** |
| #12 — Currency and launch region | **RECOMMENDATION PENDING OWNER APPROVAL** |
| #13 — Vendor payout timing, minimums and methods | **RECOMMENDATION PENDING OWNER APPROVAL** |
| #14 — Payout approval and separation of duties | **OWNER APPROVED — Phase 1 business decision only; no implementation authorization** |
| #15 — Privacy, personal data, retention and deletion | **RECOMMENDATION PENDING OWNER APPROVAL** |
| #16 — Authentication and subdomain session security | **RECOMMENDATION PENDING OWNER APPROVAL** |
| #17 — Hosting, domains and deployment | **RECOMMENDATION PENDING OWNER APPROVAL** |
| #18 — Database security, RLS and operations | **RECOMMENDATION PENDING OWNER APPROVAL** |
| #19 — Public vendor stores and SEO | **RECOMMENDATION PENDING OWNER APPROVAL** |
| #20 — Implementation and launch authorization | **RECOMMENDATION PENDING OWNER APPROVAL** |

**Approval limits:** the four approved decisions grant business-policy direction only. They do not approve schema/data changes, auth/session work, API/UI code, Admin changes, payment/shipping behavior, vendor document collection, database/provider access, hosting/DNS, testing execution, staging, deployment or production release. Decision #14 does not authorize payouts or automatic transfers.

Indian GST/tax/invoice, KYC/eligibility, seller terms, privacy/retention, refunds/chargebacks, payout/withholding and accounting treatment require appropriate qualified Indian CA, lawyer, privacy professional or other specialist review before dependent launch decisions. This report is not legal or accounting advice and makes no compliance claim.

## 13. Recommended next action

1. Keep the existing storefront and Admin boundary unchanged; do not begin code/schema work under this assessment.
2. Obtain owner decisions for #4–#6, #15 and #18 at the policy level needed to define safe membership, privacy, lifecycle and isolation boundaries. Obtain qualified Indian professional guidance for KYC, privacy/retention, tax/invoice and financial terms.
3. Prepare a bounded Phase 1 design package: entity/data dictionary, API permission matrix, order/line/seller invariants, audit events, migration/backfill/rollback design, security threat model, and acceptance tests. Keep proposed values explicitly pending.
4. Request separate written technical/owner authorization before any source/schema/test activity. Obtain distinct authorization before database, provider, staging, DNS/hosting or production verification.
5. Before any database/RLS or staging work, secure approved non-production evidence for runtime role/policies, migration state, backup/restore, worker operation, exact origins and external provider capabilities.

## 14. Final readiness verdict

**CONDITIONALLY READY — SPECIFIC BLOCKERS REMAIN.**

This verdict applies only to **technical planning readiness**. The project can proceed with carefully bounded design work, but core business decisions and implementation authorization remain pending. There is no multi-vendor tenant foundation, and source review cannot verify deployed database, providers, hosting, backups, RLS, sessions or worker operation.

No application/source code, Prisma schema, migration, database, Admin Dashboard, authentication, payment integration, hosting, DNS, deployment or external configuration was changed or accessed. No tests/builds/migrations were run. Only this new assessment document was created. Separate owner authorization is required before any implementation or external-system activity.

## 15. Dated policy-alignment clarification — 2026-11-16

This clarification preserves the assessment-time decision table above as historical evidence; it does not rewrite the prior assessment or change its technical findings. The owner's instruction dated 2026-11-16, “UVS PRIME — FINAL POLICY ALIGNMENT AND IMPLEMENTATION READINESS PREPARATION,” adds only these limited directions:

- **#7 — APPROVED DIRECTION:** hybrid commission-model direction; centrally controlled category rules may be part; preserve the original commission-rule snapshot per order. Rates, categories, base/formula, tax, allocations, vendor-specific exceptions/workflow, and effective dates remain **PENDING OWNER APPROVAL**; exact tax/accounting treatment is **PROFESSIONAL REVIEW REQUIRED**. No vendor-specific rate or exception is approved.
- **#13 — APPROVED DIRECTION:** D+4 eligibility after verified delivery, subject to return/refund/dispute/chargeback/COD-remittance and other applicable holds. Eligibility is not payment; cadence and any extra wait are configurable; no fixed cadence or automatic transfer is approved; schedule changes are effective-dated, audited, and prospective only. Delivery source, hold lifecycle, method, reserves, execution, and reconciliation remain **PENDING OWNER APPROVAL** / **PROFESSIONAL REVIEW REQUIRED** as applicable.
- **IMPLEMENTATION NOT AUTHORIZED:** source still uses D+7. No Phase 1 implementation, database operation, provider action, or live work is authorized. The historical Phase 0 verdict remains a planning-only verdict and does not establish implementation readiness.

The original approval dates for #1–#3 and #14 are not established in this assessment; their previously recorded policy-only scope is unchanged. Historical test results and all original Phase 0 findings remain unchanged.
