# UVS Prime Multi-Vendor Marketplace Architecture Plan

**Status:** Planning only; no implementation authorized  
**Prepared:** 2026-11-16  
**Scope:** Repository-level architecture planning. No database was accessed, no secret values were read, and no existing source, configuration, schema, migration, or dashboard file was changed.

## 1. Executive summary

UVS Prime is currently a single-store React/Vite storefront backed by an Express API and PostgreSQL through Prisma. Its existing `Product`, `Order`, `OrderItem`, customer, payment, stock, shipping, refund-review, and Admin workflows do not have vendor ownership, vendor settlement, or seller-scoped authorization. The current user role enum contains only `customer` and `admin`; the admin role is the single gate for the existing Admin API.

The safest evolution is additive:

1. Keep the existing UVS Prime store as a first-party seller represented by a designated platform-owned vendor record.
2. Keep the existing `Order` as the customer-facing parent order and existing product/order URLs and identifiers.
3. Add vendor ownership to products and immutable seller snapshots to order lines; group each parent's lines into seller-specific fulfillment orders.
4. Add a separate vendor membership and permission layer without repurposing the existing customer/admin role values or weakening existing admin authorization.
5. Add an append-only, idempotent double-entry marketplace ledger. Treat calculated balances as projections, not the accounting source of truth.
6. Record vendor payouts separately from customer payment collection. No automatic transfer or Razorpay Route capability is assumed.
7. Expose vendor and marketplace management through isolated routes and components. Preserve the existing Admin Dashboard's routes, order, labels, pages, styling, and workflows.

The database changes, authorization design, order/payment changes, and financial controls are high-risk, coupled work. Business decisions about commission basis, tax treatment, returns, seller verification, shipping responsibility, COD reconciliation, and payout operations must be approved before implementation.

## 2. Existing system architecture and feature status

The status labels below describe repository evidence, not live-system certification:

- **Confirmed implemented**: behavior or structure is present in source and/or existing tests.
- **Partially implemented**: code exists, but an important part of the requested capability is missing or unverified.
- **Not implemented**: no corresponding marketplace capability was found in the inspected source/schema.
- **Requires further verification**: external account, deployed database, or runtime behavior cannot be established from source.

| Area | Status | Repository finding and marketplace relevance |
|---|---|---|
| React/Vite storefront and Express API | Confirmed implemented | A single frontend and API are built from the root project. API requests are routed under `/api`. |
| PostgreSQL/Prisma persistence | Confirmed implemented | Existing schema and ordered Prisma migrations cover the current single-store application. Deployed schema state was not inspected. |
| Existing Admin Dashboard | Confirmed implemented | `/admin` is guarded by the administrator identity check and renders the navigation and page modules listed in Section 3. |
| Admin permission granularity | Partially implemented | The current application uses `UserRole.customer` and `UserRole.admin`. `User.paymentReconciliationEnabled` is a narrow, default-off permission used for selected payment/outcome review actions. No general marketplace, vendor-management, or finance permission model exists; all `/api/admin` route families retain the admin middleware. |
| Customer identity and sessions | Confirmed implemented | Customer registration/login and separate admin login create database-backed sessions; requests authenticate a bearer token against `AuthSession`. |
| Vendor identity, onboarding, dashboard | Not implemented | No vendor/seller entities, membership, onboarding, or scoped vendor API/UI were found. |
| Product catalog and variants | Confirmed implemented | Products, categories, variants, stock, statuses, price history, taxonomy, product images, and storefront discovery exist. No product owner/vendor field exists. |
| Cart and checkout | Confirmed implemented | Authenticated cart and a single customer checkout create a single parent `Order`. No seller split, seller shipping allocation, or vendor settlement exists. |
| Order and order-line history | Confirmed implemented | `Order` and `OrderItem` hold order and item snapshots; each order has order-level payment/status/shipment fields. Order lines do not preserve a seller identity. |
| Stock management | Confirmed implemented | Product/variant stock changes use `StockMovement` with a unique idempotency key. There is no vendor-specific stock authorization. |
| Razorpay customer payments | Partially implemented | Payment order creation, verification, environment separation, webhook verification, and captured-payment handling exist. No application capture request or vendor transfer is implemented. |
| Vendor commissions, ledger, payouts | Not implemented | No commission rules, seller balance, marketplace financial ledger, payout entities, or payout APIs were found. |
| Shiprocket/shipping | Partially implemented | Adapter, shipment status handling, callbacks, and admin shipment updates exist. Current order shipment fields are parent-order scoped; live account behavior is unverified. |
| Customer cancellation/return/refund review | Confirmed implemented | Lifecycle request and manual refund-review workflows are present. Refund review approval does not issue a provider refund. Partial vendor-level reversals do not exist. |
| Admin payments/reconciliation | Confirmed implemented | Admin can review payment attempts, callback evidence, conflicts, and safe outbox/manual-review fields. It is not a vendor-payable ledger. |
| Email and in-app notifications | Partially implemented | SMTP email and in-app notices exist; an outbox/worker is used for follow-up. Live delivery was not tested. |
| WhatsApp/browser-push provider delivery | Not implemented | Existing readiness evidence identifies these modes as mock-only. |
| Media uploads/storage | Partially implemented | File handling and Supabase Storage code exist, with production fail-closed behavior; bucket, permissions, and deployed upload-size compatibility are unverified. |
| Analytics/GST reports | Partially implemented | Store-level analytics and GST exports exist. Some dashboard/report values are explicitly unavailable; seller-level reporting does not exist. |
| Row-level security | Partially implemented | A migration enables RLS on `AuthSession` and `PasswordResetToken`; no marketplace tables or vendor policies were found. No `CREATE POLICY` statement was found in the inspected migrations. Deployed database policy state is unverified. |
| Background processing/deployment | Partially implemented | A separate worker runs scheduled cleanup and outbox work. The existing production-readiness audit notes that Vercel does not deploy/schedule that worker. |

Repository evidence includes [`prisma/schema.prisma`](../prisma/schema.prisma), [`server/routes.js`](../server/routes.js), [`server/auth.js`](../server/auth.js), [`server/admin-routes.js`](../server/admin-routes.js), [`src/App.jsx`](../src/App.jsx), and [`docs/UVS-PRIME-PRODUCTION-READINESS-AUDIT.md`](./UVS-PRIME-PRODUCTION-READINESS-AUDIT.md). This is not a live database or provider audit.

## 3. Existing Admin Dashboard inventory

`ADMIN_NAVIGATION` is defined in [`src/adminNavigation.js`](../src/adminNavigation.js). The current API is assembled under `/api/admin` in [`server/routes.js`](../server/routes.js) and protected by `createAuthMiddleware` followed by `createAdminMiddleware`. The existing baseline is `request.user.role === 'admin'`; there is also a narrow `paymentReconciliationEnabled` check for selected payment/outcome review operations. No general section-permission system or marketplace permission was found.

| Existing section and routes | Confirmed current workflow/features | Current authorization |
|---|---|---|
| Dashboard: `/admin`, `/admin/dashboard` | Store overview, order activity, product/customer/stock metrics, recent orders, business alerts, and quick links. Some sales, payment, refund, and chart metrics deliberately render unavailable when absent from the API response. | Existing authenticated `admin`; read dashboard API. |
| Products: `/admin/products`, `/admin/products/new`, `/admin/products/:id/edit` | Product listing/search/filter, create/edit/deactivate, duplicate, visibility/featured actions, simple/variable products, variants, category and taxonomy assignment, stock/pricing fields, compliance metadata, media, SEO, and publishing status. | Existing authenticated `admin`; product APIs. |
| Categories: `/admin/categories`, `/admin/categories/new`, `/admin/categories/:id/edit` | Category hierarchy, options, product associations, search, bulk selection/actions, create/edit, and deactivate. | Existing authenticated `admin`; category APIs. |
| Brands and tags: `/admin/brands`, `/admin/tags` | Taxonomy listing, create/edit/delete or deactivate, filtering and bulk operations. | Existing authenticated `admin`; product-taxonomy APIs. |
| Attributes and terms: `/admin/attributes`, `/admin/attributes/:idOrSlug/terms` | Attribute definitions, terms, term ordering, bulk actions, and product-attribute associations. | Existing authenticated `admin`; product-taxonomy APIs. |
| Orders: `/admin/orders`, `/admin/orders/:id` | Search and filter by order/payment/shipment status, method and date; inspect totals, customer, items and address; update permitted order status; review cancellation, return and manual refund requests; issue invoice. Cancellation and return approvals are explicitly separate from courier cancellation and money transfer. | Existing authenticated `admin`; order and order-management APIs. |
| Customers: `/admin/customers`, `/admin/customers/:id` | Paginated customer directory and customer profile, saved addresses, and order history. | Existing authenticated `admin`; customer APIs. |
| Inventory: `/admin/inventory` | Inventory matrix, product/category filters, stock updates, inventory metrics, and stock movement history. | Existing authenticated `admin`; inventory APIs. |
| Coupons: `/admin/coupons`, `/admin/coupons/new`, `/admin/coupons/:id/edit` | Coupon list, create/edit/deactivate, expiry, usage and discount rules. | Existing authenticated `admin`; coupon APIs. |
| Reviews: `/admin/reviews` | Product review queue/list and moderation status updates. | Existing authenticated `admin`; review APIs. |
| Shipping: `/admin/shipping` | Shipment queue/list and admin updates to order shipment details. | Existing authenticated `admin`; shipping APIs. |
| Payments: `/admin/payments` | Payment list, payment reconciliation, environment-scoped callback/webhook evidence and conflicts, exact-match recheck of eligible events, and safe outbox/manual-review queues. Raw private provider evidence and resend/replay controls are not exposed by the UI. | Existing authenticated `admin`; selected reconciliation/outcome operations additionally require `paymentReconciliationEnabled`. |
| Settings: `/admin/settings` | Shipping/free-threshold/COD fee configuration, checkout availability/settings, brand/store identity and logo, footer content, policy and FAQ content. | Existing authenticated `admin`; settings/store APIs. |
| Admin Account & Security: `/admin/settings/account`, `/admin/settings/password` | Update administrator name/email and change password; credential changes invalidate sessions as implemented. | Existing authenticated `admin`; admin account APIs. |
| Analytics: `/admin/analytics` | Store-level revenue/order trends, top products, statuses, payment/coupon summaries, inventory indicators and CSV export where available. | Existing authenticated `admin`; analytics API. |
| Reports: `/admin/reports/gst` | GST sales register, period selection and workbook export. It is an accounting report, not a seller settlement report. | Existing authenticated `admin`; GST report APIs. |
| Media: `/admin/media` | Product media list, image URL/path updates, upload readiness and image/video upload controls; uploads are disabled when durable storage is unavailable. | Existing authenticated `admin`; media APIs and storage capability check. |
| Storefront: `/admin/storefront` | Homepage hero slide configuration, ordering/activation and content updates. | Existing authenticated `admin`; storefront APIs. |
| Admin authentication routes (outside the dashboard navigation) | `/admin/login`, `/admin/setup`, password recovery/reset flows and logout. Admin login is separate from customer login. | Admin-only login/provisioning rules and authenticated session checks. |

The matching backend route families include `/api/admin/dashboard`, `/products`, `/products/categories`, `/categories`, `/brands`, `/tags`, `/attributes`, `/product-taxonomies`, `/product-attributes`, `/orders`, `/orders/lifecycle-requests`, `/customers`, `/inventory`, `/coupons`, `/reviews`, `/shipping`, `/payments`, `/payment-reconciliation`, `/outbox-manual-review`, `/email-outcome-review`, `/media`, `/settings`, `/site-content`, `/storefront`, `/analytics`, and `/gst-reports`. Existing route definitions and tests remain the compatibility baseline.

## 4. Existing functionality protection checklist

These are architectural constraints for any later approved implementation, not changes made by this plan:

- [ ] Keep all existing Admin menu labels, order, groups, paths, page components, visual styles, and workflows unchanged.
- [ ] Keep the existing `/admin` and `/api/admin/**` behavior and `admin` role protection unchanged.
- [ ] Do not repurpose `UserRole.admin` as a vendor Super Admin or as a seller role.
- [ ] Do not make existing admin users marketplace owners by default.
- [ ] Keep current customer login, cart, checkout, order identifiers, product URLs, and first-party order history working.
- [ ] Keep existing order, payment, shipping, notification, media and stock semantics as the compatibility baseline.
- [ ] Add vendor UI/API routes separately; do not insert seller actions into existing Admin forms or reuse admin APIs with untrusted client-supplied vendor IDs.
- [ ] Add any approved Marketplace navigation entry as a distinct, appended group; do not move, rename, hide, or replace current entries.
- [ ] Preserve every existing Playwright and backend test; extend with regression cases rather than editing out failures.
- [ ] Keep this plan as documentation only until the marketplace owner explicitly approves a separate implementation task.

## 5. Proposed marketplace architecture

Use the existing application stack and one PostgreSQL database. The marketplace is a multi-tenant domain inside the current UVS Prime application, not a second storefront, database, or replacement Admin Dashboard.

```text
Customer SPA (existing)
  -> existing /api catalog, cart, checkout and parent-order APIs
  -> Product records owned by a platform seller or an approved vendor
  -> one customer Order with OrderItems grouped into VendorOrders
  -> existing customer payment collection on the parent Order
  -> append-only marketplace ledger and reconciliation

Vendor workspace (new, isolated)
  -> /vendor/* UI and /api/vendor/* API
  -> authenticated user + active VendorMembership
  -> vendor-scoped products, VendorOrders, stock, statements and payouts

Marketplace management (new, isolated)
  -> separate admin.uvsprime.in/marketplace/* UI and /api/marketplace-admin/* API
  -> authenticated session + explicit marketplace permission (not an implicit admin role)
  -> seller review, rules, ledger visibility, settlement review and audit
```

Keep the existing `Product` as the sellable listing initially. Assign every listing to an explicit seller record; create one designated platform seller for UVS Prime and one seller per approved business. A shared canonical-product/offer catalog would be a later, materially larger redesign; do not introduce it in the first marketplace release without a separate product decision.

## 6. Role and permission matrix

Current identity is `User` plus `AuthSession`; current roles are only `customer` and `admin`. The roles below are proposed marketplace capabilities, not current permissions.

| Actor | Current state | Proposed access |
|---|---|---|
| Marketplace Owner (original UVS Prime owner) | No owner-specific field or role was found in the repository. | Marketplace-wide visibility and governance through the separately approved marketplace permission boundary, with explicit, limited and audited delegation. Owner status alone does not grant payout preparation, independent payout approval, payment execution, or legacy Admin access. Each financial capability requires its own authorization and audit trail. The payout maker-checker rule always applies: the preparer cannot approve the same batch, an unavailable independent approver leaves it pending, and no automatic vendor transfer is approved. Never infer ownership from a public email domain, registration order, or client request. |
| Marketplace operator (permission-based; not a `UserRole`) | No marketplace permission model found. | Only explicitly assigned marketplace permissions. Global vendor/catalog/order/finance access should be permission-scoped and audited. Owner-only actions such as changing the owner or payout policy may require stronger confirmation/separation of duties. |
| Existing Admin | Current `UserRole.admin`, broad existing Admin Dashboard/API access. | Keep every existing permission and workflow exactly as today. Marketplace powers are an additional, explicit permission grant; existing admins receive no new financial/vendor access automatically. |
| Vendor owner/staff | Not implemented. | Active `VendorMembership` with a vendor ID and least-privilege membership role. Access only to assigned vendor's data; cannot grant themselves roles, change ownership, approve own application or access global reports. |
| Customer | Current `UserRole.customer`, own account/cart/orders and public catalog access. | Retain current customer permissions. Vendor membership may be attached to the same user identity without changing that user's customer role or exposing unrelated customer records. |
| Anonymous visitor | Public storefront reads. | Published catalog/storefront only; no private vendor, order, customer, commission or payout data. |

An application authorization middleware must derive identity and vendor scope from the verified `AuthSession` and server-side membership lookup. A `vendorId` in a request body, URL, query, cookie, or client-side state is a selector at most; it is never proof of authorization.

## 7. Vendor registration and approval workflow

1. A customer with a verified account submits a vendor application and store profile. A separate account-registration workflow is a business decision; the lowest-blast-radius initial design reuses the authenticated `User` identity and adds a vendor membership after approval.
2. Persist application status as `pending`; require server-side validation and rate limits. Store verification documents in a private, access-controlled storage area with retention rules, not public catalog storage.
3. Show the application only to explicitly authorized marketplace reviewers. Capture reviewer, decision, timestamp and reason in an append-only audit log.
4. Approve or reject. Approval creates/activates the `Vendor` and its initial `VendorMembership`; it does not automatically publish any products.
5. Require profile, policy, tax/KYC and payout-readiness checks before the seller can submit/publish or receive a settlement, according to owner/legal approval.
6. Vendor product submissions remain non-public until moderation is approved if moderation is enabled.
7. Suspension blocks new listings, edits that affect selling, order acceptance and payout changes as policy requires. Preserve historical orders and ledger records.
8. Reinstatement is an audited action. Vendor deletion is not a normal workflow; use soft deactivation and retain financial and order history.

**Decisions required:** verification evidence and retention, seller terms, GST/tax identifiers, prohibited products, rejection appeal path, and whether sellers can submit products before verification is complete.

## 8. Vendor Dashboard design

Use a distinct responsive vendor workspace (for example `/vendor/*`), not the existing Admin Dashboard. Resolve the active vendor membership server-side on every request.

| Workspace | Proposed screens and visible data |
|---|---|
| Overview | Own products/orders, pending fulfillment, cancellations/returns, stock alerts, sales and payout status. Every metric must have a defined source and period; unavailable values should be explicit, not inferred. |
| Products | Own product list, draft/submitted/approved/rejected/suspended state, variants, price and inventory. The vendor may only mutate listings owned by its membership scope. |
| Orders | Own `VendorOrder` records and permitted item/customer-fulfillment fields. Show only the minimum customer/address details needed to fulfill that vendor's items. |
| Returns | Own order-line return/cancellation information and the permitted response workflow. Admin/marketplace policies remain authoritative; a vendor action never implies a refund occurred. |
| Finance | Commission snapshots, posted ledger entries, pending/reserved/available balance explanation, statements and payout history. Do not label an amount “paid” without recorded settlement evidence. |
| Store profile | Store name, public slug, approved profile/logo and contact/policy fields subject to moderation. |
| Team (future) | Invite/disable staff and assign vendor-scoped roles only after membership management is designed and tested. |

Do not expose another vendor's identity, order totals, fees, balances, payout status, private customer data or marketplace-level analytics in vendor responses or exports.

## 9. Marketplace management additions

Provide a separate Marketplace management area, with a possible new top-level “Marketplace” navigation group appended after existing navigation only after owner approval. Do not move or nest existing dashboard pages under it.

- **Vendor applications:** queue, profile, verification checklist, approve/reject with reason and reviewer audit.
- **Vendor management:** active/pending/suspended state, store profile, products, membership, verification and activity history.
- **Marketplace overview:** defined counts and sales totals for all sellers, including UVS Prime first-party sales, commissions and settlement states.
- **Catalog moderation:** vendor listing queue and moderation history; preserve existing product administration for UVS Prime products.
- **Commission policies:** versioned global, category and vendor rates with effective dates; preview and audit rule changes.
- **Financial operations:** read-only ledger/statement views, adjustment workflow, payout approval/recording and reconciliation. Use maker-checker approval for material financial actions.
- **Reports:** vendor/date sales, commission, refund, cancellation and payout reconciliations, with server-side scoped exports and audit.
- **Audit:** immutable who/what/when/why trail for approval, suspension, rule, ownership, adjustment and settlement actions.

No marketplace feature should silently expand a normal Admin user's permissions. Sensitive changes should be explicit, server-validated and logged.

## 10. Proposed database model and relationships

These are conceptual additions/extensions only. Names and exact columns require a schema review and owner approval. Reuse existing `User`, `Product`, `ProductVariant`, `Order`, `OrderItem`, `StockMovement`, `RefundReview`, `PaymentAttempt`, and payment outbox where their semantics fit; do not create duplicate customer orders, product catalogs, or refunds.

| Proposed entity/change | Purpose and key fields | Relationships, constraints, indexes and deletion behavior |
|---|---|---|
| `Vendor` | Seller account/store: ID, kind (`platform` or `seller`), status, public slug, store profile, approval/suspension timestamps, actor IDs. | Unique public slug; enforce exactly one platform seller (a partial unique index or equivalent). Index status/createdAt. Products, memberships and finance records reference it. Soft-deactivate; restrict hard deletion. |
| `VendorApplication` | Separate onboarding history: applicant user, submitted profile/status, submitted/reviewed timestamps, reviewer, decision reason and controlled references to verification documents. | FK to `User` and reviewer with `RESTRICT`/nullable reviewer as retention policy requires; index status/submittedAt and applicant/status. Preserve rejected/resubmitted applications; do not cascade-delete audit evidence. |
| `VendorMembership` | User-to-vendor access: `vendorId`, `userId`, membership role, status, granted/revoked actors/timestamps. | Unique `(vendorId,userId)`; indexes `(userId,status)` and `(vendorId,status)`. User and vendor FKs; revoke/soft-disable rather than deleting audit history. |
| `Product` extension | Add authoritative `vendorId` (required after staged backfill) and separate vendor moderation state/review version; keep existing `ProductStatus` for draft/published/archived. | FK to `Vendor` with `RESTRICT`; index `(vendorId,status,isActive,createdAt)` and vendor/category/search filters. Keep unique slug and variant SKU constraints until an explicitly reviewed migration changes them. Do not reassign historical products silently. |
| `VendorOrder` | One seller fulfillment/accounting group under parent `Order`: `orderId`, `vendorId`, status, currency, amounts and fulfillment timestamps. | Unique `(orderId,vendorId)`; indexes `(vendorId,status,createdAt)` and `(orderId)`. FK to parent order/vendor with `RESTRICT`. One parent order can have many groups. |
| `OrderItem` extension | Add vendor/order-group FK and immutable seller ID/name/slug snapshot; preserve current product, variant, name, unit-price, quantity, line-total, tax and return-policy snapshots. | Enforce that `vendorOrder.orderId` equals `OrderItem.orderId` and group vendor equals line vendor (composite FK/check or transactional validation if Prisma cannot express it). Index `(vendorId,createdAt)` or via group; restrict deletion. |
| `VendorShipment` (or equivalent) | Support one or more packages per vendor group: carrier/provider, status, AWB/reference, tracking URL, event references and timestamps. | FK to `VendorOrder` with `RESTRICT`; unique provider event/reference in its correct scope; index `(vendorOrderId,status)` and tracking status/time. Do not overload the current parent `Order` shipment columns for multiple packages. |
| `VendorCommissionRule` | Global/category/vendor rate policy: scope, basis/percentage in integer basis points, effective interval, priority, enabled state, creator and reason. | FK to vendor/category; effective-date and scope indexes. Enforce no ambiguous overlapping rules at a given precedence (application transaction plus appropriate database constraints). Preserve versions; never update historical snapshots. |
| `OrderItemCommissionSnapshot` | Immutable checkout-time rule and basis: order item, selected rule/version, eligible amount, rate basis points, calculated commission, tax/discount treatment and currency. | Unique per order item and calculation version; FK to item/rule with `RESTRICT`; index by vendor/order. Do not recalculate when a future rate changes. |
| `MarketplaceLedgerTransaction` and `MarketplaceLedgerEntry` | Append-only accounting: unique source event/idempotency key, event type, order/vendor, currency, posting time; entries identify account, debit/credit and exact decimal amount. | FK to transaction/vendor/order/item with `RESTRICT`; unique idempotency key; indexes by vendor/account/time and source. Enforce balanced transactions within a serializable posting transaction and, if needed, a deferred DB constraint trigger. Never edit/delete posted entries; correct with reversals. |
| `VendorPayout` and `VendorPayoutAllocation` | Settlement request/batch, amount/currency/state, approval/processor actors, external reference and timestamps; allocations identify payable ledger lots. | Unique idempotency key and unique provider reference where available; indexes `(vendorId,status,createdAt)`. FKs to vendor/ledger with `RESTRICT`. A payout cannot exceed available payable funds; no cascade deletion. |
| `MarketplaceAuditLog` | Actor, action, entity type/ID, reason, request/correlation ID, timestamp and safe before/after evidence for sensitive changes. | Index `(entityType,entityId,createdAt)` and `(actorUserId,createdAt)`; actor deletion should be restricted or actor reference retained as a safe snapshot. Append-only. |

**Existing records:** Current products have no vendor owner, and current order items do not snapshot one. Do not assume database contents without a controlled read-only inventory. A proposed cutover would designate the UVS Prime platform seller and map verified legacy products/orders to it. Do not create historical commission liabilities for UVS Prime orders. Preserve current IDs, order numbers, amounts, tax snapshots, and timestamps.

**Amounts and currency:** Use exact `Decimal`/minor-unit calculations and explicit currency. Avoid floating point. Confirm whether existing `Decimal(10,2)` capacity is sufficient for forecast marketplace volume before choosing column precision.

## 11. Single-database data-isolation strategy

1. **Server-side scope first:** authenticate the current session, query active `VendorMembership`, and attach the allowed vendor IDs to trusted request context. Every vendor list/detail/mutation, nested relation, export, count, bulk action and file path must be scoped in the database query.
2. **Ignore caller ownership:** on create, assign vendor ownership from trusted context. On update, reject attempts to change `vendorId`, `vendorOrderId`, owner snapshot, commission, ledger or payout state. Verify ownership before every nested write.
3. **Admin separation:** existing `/api/admin/**` continues using existing admin middleware. New marketplace endpoints add explicit marketplace permission checks; a normal admin is not implicitly a Super Admin. Owner/admin cross-vendor access is deliberate, logged and read/action scoped.
4. **Composite integrity:** constrain line-to-vendor-order and line-to-parent-order relationships so a valid item ID cannot be attached to another vendor's group. Use database composite constraints where possible, backed by service validation.
5. **RLS as defense-in-depth:** existing migrations enable RLS only for `AuthSession` and `PasswordResetToken`; no vendor policies were found. If later adopted, use a non-owner/non-`BYPASSRLS` application DB role, `FORCE ROW LEVEL SECURITY`, explicit policies, and transaction-local vendor/actor context. With Prisma pooling, set context and execute scoped queries in the same interactive transaction using `SET LOCAL`/`set_config(..., true)`; never use persistent session settings that can leak to the next pooled request. Test the actual runtime DB role. RLS must not replace application authorization.
6. **Cross-tenant tests:** create at least two vendors and prove vendor A cannot read, update, delete, export, upload to, or infer vendor B records by changing IDs, filters, parent IDs, slug, pagination, nested references or request payloads.
7. **Customer privacy:** vendors see only item fulfillment data needed for their shipment. Avoid vendor access to full account profile, unrelated addresses, payment credentials, other sellers' items or full parent-order information not needed for fulfillment. Define access/audit/retention for shipping PII.

Do not claim RLS is currently enabled for marketplace data or that deployed database policies match repository migrations.

## 12. Product ownership and unified catalog

- Every sellable listing, including UVS Prime's own, has one authoritative `vendorId`. The platform seller is a normal owner record with special marketplace policy treatment, not a `NULL`/ambiguous owner.
- Keep each current product record and `/product/:slug` URL. Initially, another seller offering the same physical item is a separate `Product` row with its own owner, price, stock and seller profile; do not create a shared canonical product abstraction without approval.
- Preserve `ProductVariant` ownership through its parent product. New seller APIs must scope variants, images and stock through the owning product, never by variant ID alone.
- Do not change global unique `Product.slug` or `ProductVariant.sku` assumptions casually. Seller-specific duplicate SKU policy and slug generation are explicit migration/design decisions; current global uniqueness can remain for the first release.
- Add seller identity/approved store details as optional, backward-compatible catalog fields. Existing product payloads, storefront cards, search, category filters, ratings and product links remain valid for existing records.
- Only active vendor accounts and approved/published vendor listings are public. Suspension should unpublish/disable new purchases while preserving past order snapshots and refund/return workflows.
- Existing UVS Prime catalog management remains in the current Products workflows; vendor product create/update endpoints are separate and cannot choose another owner.
- Product and media moderation, prohibited category rules, duplicate listings, review integrity, variant limits and stock reservations require explicit policy.

## 13. Multi-vendor order architecture

Keep the existing customer `Order` as the parent purchase, payment, customer history and compatibility identifier. Add one `VendorOrder` child per vendor represented in the cart, and attach each existing `OrderItem` to exactly one child while preserving its parent `orderId` and item snapshot.

**Checkout flow (proposed):**

1. Server reloads cart products/variants and seller status; ignores client-supplied prices, commissions, seller IDs and totals.
2. Validate every listing is approved, active and in stock. Reserve stock through the existing transactional/idempotent stock mechanism, extended to the scoped seller's product.
3. Compute each line and seller group; allocate item/order discounts deterministically, compute tax and shipping under approved policy, then produce one parent total.
4. Create parent `Order`, seller groups, item snapshots and commission snapshots atomically with the existing checkout idempotency key. Roll back all groups/reservations on failure.
5. Keep one customer payment collection on the parent order unless a separate payment architecture is approved. Verify/capture evidence continues to gate success; do not imply suborder creation has transferred money.
6. Fulfill each seller group independently. The parent status is a defined aggregate; seller status/shipment does not let a vendor change another group or rewrite the parent's payment status.

**Lifecycle behavior:**

- Customer order history/details keep `/account/orders/:id`; return the same parent order identity and existing fields, adding optional vendor group/item data.
- Admin continues to see the full parent order and all groups. Vendor routes show only the seller's `VendorOrder` and its item subset.
- Order cancellation, return and refund operate at line/group granularity where partial actions are permitted. Current parent-level cancellation/return uniqueness and refund-review workflow need a designed compatibility extension; never silently mark the whole parent canceled for one seller's item.
- Allocation of order-level discounts, minimum/free shipping thresholds, COD fees, tax, shipping cost and coupon use must sum exactly to the existing parent total. Handle rounding by a deterministic largest-remainder policy.
- A `VendorShipment` model supports multiple packages/carriers. The existing single set of shipment fields on `Order` remains for legacy/single-seller compatibility; do not treat it as sufficient for multi-vendor parcels.
- COD vendor payables remain unavailable until carrier collection/remittance has been reconciled, not merely when an order is marked delivered.

This design preserves existing single-seller orders as one vendor group and avoids replacing the parent `Order` or current customer route. The split must not launch until current checkout, payment, stock, order, cancellation and invoice regressions pass.

## 14. Commission calculation rules

The example below is illustrative only: if approved eligible merchandise is ₹10,000 and the applicable rate is 10%, commission is ₹1,000 before any explicitly defined fee/tax adjustments. It does not imply a payout.

**Recommended calculation contract (requires finance/legal approval):**

1. Compute each line's gross amount using the server-calculated unit price and quantity.
2. Apply item discounts; allocate order-level discounts proportionally across eligible lines. Use integer paise and deterministic rounding so line allocations equal the parent discount exactly.
3. Define an `eligible commission base` at order placement using a versioned rule. A proposed default is net merchandise value after allocated discounts, excluding separately stated GST/tax, shipping, COD fee and payment-provider fee. Because the current catalog/order tax semantics and fee allocation are business/tax decisions, do not implement this default until approved.
4. `commission = round(eligibleBase * rateBasisPoints / 10,000, 2)` in INR. Snapshot rule ID/version, basis, rate, discount allocation, tax treatment and amount per order item.
5. Commission policy precedence should be explicit: vendor+category override, vendor override, category default, global default; fail closed on ambiguous or expired rules. Every rule has effective dates and an immutable change audit.
6. New policy changes apply only to orders placed after the effective time. Never recalculate existing snapshots when a rate changes.
7. Canceled/unpaid orders earn no commission. Refunds/partial returns reverse the affected item-level commission and vendor payable using compensating ledger entries. Chargebacks, shipping subsidies, platform promotions and payment fees need separately approved treatment.
8. Only post/reconcile commission once per source event; unique idempotency keys protect retries, duplicate webhooks and worker replays.

Before any code, the owner/accountant must approve inclusion of GST, order coupons, vendor-funded discounts, platform-funded coupons, shipping/COD charges, payment fees, cancellation fees, refunds after settlement, and negative-balance recovery.

## 15. Financial ledger design

Use an append-only, double-entry marketplace ledger as the source of truth. Do not treat a mutable `Vendor.balance` column or an order aggregate as accounting evidence.

- Define chart-of-account buckets for customer cash/clearing, platform commission revenue, seller payable (pending/available/reserved), refunds/adjustments, shipping/fees and suspense/reconciliation.
- Every posted `MarketplaceLedgerTransaction` has a unique idempotency/source key and balanced debit/credit entries in one database transaction. Record currency, source order/item, seller and event type.
- Keep immutable commission snapshots on order lines. Ledger entries reference them; ledger entries themselves carry no mutable calculated value.
- Represent earned, held, available, reserved-for-payout, paid, refund, reversal and dispute states with explicit postings/transfers between accounts. Define timing and transitions before implementation.
- Use compensating entries for errors/reversals; never update or delete a posted entry. Require an audited adjustment reason and authorized maker/checker for manual journal entries.
- Compute balance statements from posted entries (or a rebuildable projection reconciled against the ledger). Prevent negative available balance unless an approved credit/chargeback policy explicitly handles it.
- Enforce money precision and balanced transaction checks in service logic and database constraints/triggers where practical. Post with transactions/appropriate isolation and retry only idempotently.
- Reconcile parent payment captures, COD collections, refunds and payouts to provider/courier evidence. Separate provider state from internal ledger state.

## 16. Vendor payout and settlement

Distinguish four different things in UI and reporting: customer money collected; marketplace commission recorded; amount payable to a vendor; and an external bank transfer actually confirmed.

Proposed flow:

1. Payable funds become available only under owner-approved eligibility rules (captured online payment or reconciled COD, fulfillment, return-window/hold and dispute checks).
2. A payout request/batch atomically reserves eligible payable ledger lots. Check threshold, vendor state, currency, balance and outstanding disputes.
3. Require approval and, for high-risk changes, maker/checker. Record amount, vendor, ledger allocations, operator, approval, destination token/reference and idempotency key.
4. Process transfer manually outside this initial system unless a separately approved payout provider/architecture is introduced. Record the actual external transaction reference and verified status; never label a payout sent merely because it was approved or a balance was reserved.
5. On verified success, post the settlement entries once. On verified failure, release the reservation with compensating entries and retain evidence; do not retry an uncertain transfer automatically.
6. Produce vendor statements that reconcile opening balance, order earnings, commission, adjustments, holds, payouts and closing payable.

`Razorpay Route`, automatic split settlement, escrow and bank transfers are not supported by repository evidence. The first payout release should be controlled manual settlement with independent reconciliation. Bank/KYC details should be minimized, masked, access-audited and stored only after approved security/compliance review.

## 17. Razorpay compatibility

Current code supports customer payment order/attempt handling, signature verification, environment separation, webhook event deduplication and captured-payment evidence. The existing audit found no application capture request; automatic-capture behavior for the selected account is unverified. Existing manual refund review does not issue a provider refund.

**Compatibility rules:**

- Preserve one parent customer payment and current payment/webhook idempotency. Do not create a Razorpay payment order per vendor.
- Do not add vendor subaccounts, Route transfers, split settlement, automatic capture, live credentials or refund calls as part of this plan.
- A captured parent payment is evidence of customer collection, not proof of seller settlement. Ledger entries use verified payment evidence and separate payout evidence.
- Map parent payment state to each seller group only as a derived operational signal; vendors cannot authorize/verify/cancel payment attempts.
- Multi-vendor refunds require line allocation, provider amount limits, capture verification, parent payment attempt linkage and idempotent evidence. Retain the current manual-review safety until any provider-refund change receives separate approval.
- Require isolated Test-mode provider architecture approval and new focused tests before any later payment integration. No test/live calls are authorized by this document.

## 18. Security risk assessment

| Risk | Severity if mishandled | Required mitigation before seller launch |
|---|---|---|
| IDOR/cross-vendor reads or writes | Critical | Server-derived membership scope on every query and nested mutation; forged-ID and list/export tests; composite database integrity. |
| Vendor elevates privileges or edits another seller's ownership/status | Critical | Separate marketplace permission middleware; immutable owner fields; explicit server allowlists; owner-only grants; audit all sensitive actions. |
| Duplicate commission or payout from retries/races | Critical | Append-only double-entry ledger, unique idempotency keys, transactional reservation, serializable/conditional updates, provider reconciliation and replay tests. |
| Parent and seller order state diverge | High | Defined parent aggregation, seller-specific fulfillment states, legal transition table, atomic order group creation and lifecycle tests. |
| Excess customer/address exposure | High | Field-minimized vendor DTOs; reveal only fulfillment address when needed; log access and define retention/redaction. |
| Product/media abuse or cross-seller file access | High | Vendor-owned upload namespace, type/signature/size validation, private staging, moderation, ownership-checked object operations, durable storage policy. |
| RLS ineffective due to pool/DB role | High | Treat application scoping as mandatory; test under real non-owner DB role, transaction-local context, `FORCE RLS` and connection reuse. |
| Admin dashboard regression | High | Separate modules/routes/APIs and append-only navigation addition; keep all current Admin tests and execute unchanged on every release. |
| Seller/bank/KYC data breach or payout diversion | Critical | Minimize and encrypt sensitive data, mask UI, enforce dual control and destination-change hold, audit access, legal retention review. |
| Tax/consumer-protection/accounting error | High | Owner and India-qualified finance/legal approval of GST basis, invoices, seller terms, refunds, settlement timing and reporting. |
| Abuse/spam/credential attacks | High | Existing auth/session protections plus endpoint-specific application, login, upload and invitation rate limits; device/IP handling must be validated in hosting. |

Current evidence: existing API CORS/Helmet, validation, admin role checks, signed payment/shipping callbacks, idempotency and token hashing exist. Existing bearer tokens are stored in frontend local storage; frontend security headers/CSP and distributed rate-limit behavior are separate open production concerns already recorded in the readiness audit. Do not claim a live security review or RLS isolation.

## 19. API and frontend implementation compatibility plan

| Area | Current behavior | Future additive plan | Risk/dependencies/testing |
|---|---|---|---|
| Existing Admin routes/navigation | Existing `AdminPanel` resolves the current routes and `ADMIN_NAVIGATION`; `/api/admin/**` has the existing `admin` gate, with a narrow extra payment-reconciliation permission on selected actions. | Add a separate marketplace workspace and APIs; if approved, append one distinct nav group without changing current items. | High regression priority; route snapshot and workflow tests for every current section. |
| Authentication | Customer/admin login, one `UserRole` and DB-backed bearer sessions. | Reuse authenticated user identity plus explicit vendor membership checks; add registration/application flow separately. Keep current customer/admin login and role values. | High; role-confusion, revoked membership, session expiry and privilege tests. |
| Vendor API | Not present. | New `/api/vendor/**` list/detail/mutation endpoints. Derive vendor ID from authenticated membership and expose least-privilege DTOs. | Critical; cross-vendor/IDOR and mass-assignment tests before UI. |
| Marketplace management API | Not present. | The approved business boundary is separate from legacy Admin: the Primary Marketplace Owner receives marketplace permissions separately; existing Admin users receive no marketplace permissions automatically; marketplace permissions do not grant legacy Admin access. Recommend a separately authorized marketplace API boundary, preferably a separately mounted `/api/marketplace-admin/**` namespace with explicit permission middleware and audited actions. Exact route prefix and router implementation are technical design decisions requiring separate implementation approval. Preserve every existing `/api/admin/**` endpoint and its middleware behavior. | Critical; permission-matrix, unauthorized role, audit and export-scope tests. |
| Customer catalog/product pages | Existing products/discovery/category/related/review routes and stable product slug URLs. | Include optional approved vendor/store information; query only active/approved listings; preserve old response fields and URLs. | High; search, category, duplicate listing, variant/SKU and page regression tests. |
| Product administration | Current admin tools manage the store-wide catalog. | Keep current product creation assigned to the platform seller; vendor products use separate moderation-aware APIs. Existing admin can continue managing first-party products. | High; ownership cannot be changed by seller or client payload. |
| Cart and checkout | Cart rows refer to product/variant; checkout creates one parent order and payment. | Server groups cart lines by seller into child orders while parent total/payment remains the customer checkout contract. | Critical; discount/tax/shipping allocation, stock race, retry, COD and rollback tests; do not launch before all sums reconcile. |
| Orders/customer history | Parent `Order` and order-item snapshots, current `/orders` and `/orders/:id` APIs and customer detail routes. | Add optional vendor groups to parent details; add vendor-only group endpoints; preserve parent IDs/status summary/invoice routes. | Critical; old-order fixture and partial cancel/return/refund tests. |
| Shipping/fulfillment | Current parent order has one shipment field set and Shiprocket adapter. | Add seller group and shipment records; seller operations do not mutate sibling groups. Provider-specific multi-package support is separately verified. | High; carrier capability, labels, COD allocation, callbacks and cancellation failure tests. |
| Payments/refunds | Parent order and payment attempt/webhook processing; refunds are manual-review records. | Preserve customer collection. Add order-line refund allocation and ledger reversals only after a separate payment/refund approval. | Critical; no Route/split/payout inference; idempotency and provider evidence tests. |
| Notifications/outbox/worker | Existing customer email/in-app events and a separate worker. `PaymentOutboxEvent` is payment-attempt-specific and has a fixed payment-event allowlist; WhatsApp/push are mock-only. | Add vendor-specific lifecycle events through a separately designed generic transactional outbox or a deliberately generalized, backward-compatible outbox. Do not assume the current payment outbox can carry arbitrary vendor events. | High; privacy, transactional enqueue, duplicate/retry, provider ambiguity and worker-liveness tests. |
| Storage | Admin product/logo media via current media adapter and capability checks. | Vendor-scoped upload ownership, moderation and object paths; no public exposure before approval. | High; upload permissions, signature, size, persistence and orphan cleanup tests. |
| Analytics/reports | Existing store-level analytics and GST exports. | Separate seller-scoped and owner-wide reports sourced from order snapshots and ledger entries, not gross parent order sums. | High; accounting reconciliations, timezone, pagination and export authorization tests. |
| Background tasks | Separate persistent scheduler for cleanup/outbox. | Add only idempotent marketplace jobs with leases/recovery and alerting after worker deployment is planned. | High; duplicate/lease-loss/outage/replay tests; Vercel deployment does not prove worker execution. |

## 20. Testing strategy

The existing **571 Playwright tests** and **354 database-independent backend tests** are a protected baseline. Do not skip, weaken, delete, or change them to achieve a passing result. Add new tests alongside them.

**Existing Admin regression (mandatory):**

- Exercise each route and workflow in Section 3 before/after marketplace work.
- Cover dashboard metrics/unavailable states, catalog CRUD/taxonomies, inventory history/adjustments, coupon, reviews, customer privacy, order status and lifecycle decisions, shipping, payment review/reconciliation, settings/site content, admin account security, media fail-closed behavior, reports and storefront.
- Assert old navigation labels/order, page routes, API payload compatibility, current admin access and non-admin denial.
- Retain the entire current 571-test suite and all 354 backend tests in CI gates.

**New vendor/marketplace tests:**

- Registration validation, duplicate applications, approval/rejection/audit, suspension and reactivation.
- Vendor session/membership revoked or pending; seller staff role limits; existing customer and admin behavior unchanged.
- Cross-vendor denial for every route, nested relation, list count, search, pagination, export, media ID, order/item/variant ID and forged `vendorId`.
- Product ownership on create/update/delete, draft/moderation visibility, SKU/slug collision, variants, inventory reservation and stock ledger idempotency.
- Multi-vendor cart checkout creates one parent and correct per-seller groups; exact total/discount/tax/shipping allocation and rollback on any group failure.
- Parent order status aggregation; vendor cannot change another group's state; seller-level cancellation/return/refund allocation preserves parent history.
- Commission boundary/rounding/rate-effective-date/refund tests; changing rates never rewrites past snapshots.
- Duplicate webhook, worker retry, transaction retry and concurrent ledger-posting tests; every financial transaction balances.
- Payout request/reserve/approve/succeed/fail/release, repeated request and concurrent overdraw tests; fake transfer references only.
- Vendor DTO privacy tests and export scoping; no cross-seller/customer private fields.
- RLS integration tests using an explicitly provisioned disposable local database and the same non-owner role/configuration pattern as application runtime. Never point tests at production or a shared database.
- Responsive vendor and marketplace-admin workspace tests, keyboard navigation, focus, reduced motion and accessibility checks.

Use deterministic synthetic users/vendors/orders and fake payment/shipping/storage providers. No real payment, notification, seller payout, or provider call should occur in ordinary automated tests.

## 21. Migration and rollback plan

No migration was authored or run. Before any future migration, obtain owner approval, database target verification, backup/PITR evidence, migration ledger checks and a disposable restore rehearsal as already required by the production-readiness audit.

**Expand/contract sequence:**

1. **Baseline and inventory:** on an approved, read-only target, count/catalog products, order items, variants, status distributions and references; verify backups and current migration history. Do not infer records from source alone.
2. **Expand schema:** add vendor/application/membership and audit/finance tables. Add nullable `Product.vendorId` and nullable order-line/group relations first. Add safe indexes/constraints without dropping or renaming existing fields.
3. **Create platform seller:** create one explicitly designated UVS Prime first-party vendor record using a controlled, repeatable seed/operation with a unique stable key. Never infer it from public email.
4. **Compatibility release:** deploy code that writes explicit first-party ownership for all existing Admin-created products and continues to accept old records. During mixed-version deployments, prevent null ownership with a reviewed database default/trigger or a controlled write pause; do not allow old binaries to create unowned products.
5. **Backfill in bounded batches:** map verified existing products and their variants/stock movements to the first-party seller. Map historical items only after confirming product ownership. Preserve every ID and snapshot. Do not retroactively assess commissions. Validate row counts/orphans and financial totals.
6. **Order-group backfill:** if legacy order groups are needed for seller reporting, create first-party groups from existing line items without changing parent order numbers, totals, payment, status or shipment records. Mark them as legacy and exclude from commissions unless the owner explicitly approves otherwise.
7. **Validate and constrain:** after every row is owned and application writes are compatible, add validated foreign keys/indexes and then `NOT NULL` constraints. Review lock behavior and use staged/concurrent indexing where supported.
8. **Enable marketplace by feature flag:** no vendor application/product/order path until cross-tenant authorization, accounting and operational tests pass. First pilot with controlled synthetic/disposable data.
9. **Financial ledger rollout:** start ledger posting in shadow/reconciliation mode, reconcile to verified payment/COD evidence, then separately approve payable display and manual payouts.

**Rollback:** application rollback must remain possible while additive fields/tables stay in place. Disable seller writes/feature flags and route sellers to a safe maintenance state; do not drop vendor/order/ledger data. If seller orders or money records exist, rollback is forward-fix/reconciliation, not a destructive down migration. Any reversal migration must preserve evidence, financial entries and current parent orders.

## 22. Development phases and dependencies

| Phase | Deliverable | Depends on / exit gate |
|---|---|---|
| 0. Existing architecture and compatibility audit | Confirm owner identity, legacy data shape, existing Admin baseline, provider/worker hosting and finance/legal decisions. | This plan is not a substitute for approved live-target verification; no database access until separately authorized. |
| 1. Data model and permission design | Finalize first-party ownership, vendor membership, schema, migration/backfill, order groups, RLS strategy and threat model. | Phase 0 decisions; owner and security review. No schema changes until separately approved. |
| 2. Vendor registration and Admin approval | Application, verification state, decisions, audit and vendor memberships. | Phase 1 schema/auth; explicit owner delegation model. |
| 3. Vendor product management | Scoped product/variant/media flows and moderation, while existing Admin continues first-party catalog operations. | Phase 2 active seller scope; catalog/slug/SKU policies. |
| 4. Vendor-specific order management | Parent + VendorOrder/line groups, seller fulfillment and customer order compatibility. | Phases 1-3; shipping, coupon, COD and partial lifecycle rules approved. |
| 5. Vendor Dashboard and reporting | Operational seller dashboard and scoped reports; expose only reconciled measures. | Seller data available; finance metrics must wait for Phase 6 source-of-truth. |
| 6. Commission ledger and accounting | Versioned commission, discount/tax allocation, double-entry ledger, reversals and reconciliation. | Finance/legal policy and stable seller order groups; independent accounting review. |
| 7. Vendor balance and payout management | Reserve/approve/record payouts with manual reconciliation first. | Phase 6 balanced ledger; KYC and payout controls; no automated transfers without separate payment approval. |
| 8. Security, isolation and regression testing | Cross-tenant/IDOR, RLS, payout race, Admin regression, accessibility and privacy validation. | Phases 1-7; disposable database only for DB integration checks. |
| 9. Staging validation and production readiness | Owner-approved staging test, provider verification, operational runbook, rollback/restore and monitoring. | All earlier exits; separate approval for database, staging, payment and provider actions. |

The existing core storefront and Admin Dashboard remain operational throughout. Feature flags, additive schema and backward-compatible API responses are prerequisites, not optional cleanup.

## 23. Dependencies, risks and unresolved owner decisions

**Current status:** the later Section 27 register is authoritative for owner approvals. Decisions #1, #2, #3, and #14 are **OWNER APPROVED — Phase 1 business decision only; no implementation authorization**. All other decisions remain pending. The list below is updated to distinguish those approvals from remaining decisions and technical prerequisites.

1. The original business owner is the Primary Marketplace Owner, with dedicated marketplace permissions and explicit, limited, auditable delegation. The owner-to-user-account bootstrap and recovery procedure remain technical prerequisites; no existing admin is automatically a Marketplace Owner.
2. Existing user identity may be reused where safely compatible, with independently approved, revocable and audited Vendor Membership. A customer account alone never grants vendor privileges. Vendor team roles, invitation, recovery and session controls remain pending.
3. Seller application/KYC documents, verification level, retention period, privacy/legal basis and seller agreement requirements.
4. Commission base and timing: GST-inclusive/exclusive, discounts, platform-funded promotions, shipping, COD, payment fees, refunds, return windows, chargebacks and negative balances.
5. Shipping/courier contracts, per-seller shipping calculation, return addresses, SLA, COD remittance proof and partial fulfillment.
6. Customer invoice/GST document ownership, marketplace tax responsibilities and seller invoices.
7. Product moderation, prohibited product policy, seller content ownership, duplicate product/SKU rules and first-party price precedence.
8. Payout method, minimum threshold, cadence, destination verification, failure/retry/reconciliation and whether a payout provider will ever be considered. Maker-checker separation, independent reconciliation and pending status when no independent approver is available are approved; no automatic transfer is approved.
9. Worker hosting/liveness/alerting and database connection-pool/RLS-compatible runtime. Existing audit says Vercel does not provide the required persistent worker.
10. Data retention, vendor suspension effects on existing orders, dispute/appeal policy and customer data access limits.

**Unverified operational evidence:** deployed database schema/migrations/roles/RLS, actual product ownership/content, backup/restore, Supabase bucket policy, Razorpay capture setting, Shiprocket multi-parcel/COD behavior, SMTP delivery, seller payout/provider capability and deployed worker health. None were inspected by connecting to external systems for this planning task.

## 24. Subdomain, Portal Separation and Hosting Architecture

This is an additive architecture clarification for the proposed `www`, `seller`, and `admin` subdomains. It preserves the planned single authoritative backend/database, parent `Order` plus `VendorOrder` design, vendor ownership, commission snapshots, append-only ledger, payout records, and existing customer/admin permissions. Subdomains are presentation and deployment boundaries only; they do not replace API authorization or database isolation.

The statements below distinguish:

- **Confirmed repository evidence:** directly visible in repository source/configuration.
- **Recommendation:** proposed future design, not implemented or approved for release.
- **UNVERIFIED:** requires authorized review of the relevant hosting, DNS, SSL, provider, or deployed-runtime account. No external account was accessed for this plan.

### 24.1. Confirmed repository evidence and limits

| Topic | Evidence |
|---|---|
| Current frontend/deployment shape | [`vercel.json`](../vercel.json) defines one Vite static build and one `@vercel/node` API build from `server/index.js`. `/api` is routed to that API, filesystem assets are served, and remaining paths fall back to `/index.html`. [`package.json`](../package.json) has one frontend build and no separate customer/vendor/admin app or workspace build scripts. |
| Existing route behavior | [`src/App.jsx`](../src/App.jsx) selects the current SPA route from `window.location.pathname`; no hostname-based portal selection was found. Existing `/admin` routes are application routes and must remain unchanged. |
| API origin | [`src/api/client.js`](../src/api/client.js) defaults to same-origin `/api`; [`vite.config.js`](../vite.config.js) permits a production-target `VITE_API_URL` of `/api` or an absolute HTTPS URL without credentials. A separately hosted seller frontend therefore needs an explicitly configured API origin or an approved same-origin proxy. |
| Existing authentication | [`server/auth.js`](../server/auth.js) accepts bearer JWTs, verifies the persisted `AuthSession`, and applies the current `admin` role check through `createAdminMiddleware`. The session lifetime is seven days. The current frontend API client stores the bearer token in `localStorage`. Keep this existing behavior unchanged; do not copy it into a new portal without a separate security decision. |
| CORS | [`server/config.js`](../server/config.js) requires an explicit production `FRONTEND_URL` and validates configured production origins as HTTPS. [`server/http-security.js`](../server/http-security.js) allows exact configured origins, does not enable credentialed CORS, and allows the `Authorization` header. There is no wildcard-origin configuration in this middleware. |
| Security headers | API responses use Helmet in `server/index.js`. The inspected [`vercel.json`](../vercel.json) contains no static security-header rules, and [`public/.htaccess`](../public/.htaccess) only supplies an SPA fallback. The production-readiness audit also records that static frontend CSP/security headers are not configured in repository deployment settings. API Helmet does not establish headers for the static HTML/JavaScript documents. |
| Backend and worker | The Vercel configuration routes the HTTP API, not the persistent worker. The existing audit identifies a separate worker requirement and no Vercel worker/cron configuration. A new hostname does not solve this deployment issue. |
| Hostinger evidence | Repository references to Hostinger establish SMTP configuration only; they do not establish that the website/API is hosted on Hostinger or that Hostinger supports the proposed Node/API routing. |
| DNS, hosting and certificates | **UNVERIFIED:** no DNS records, Vercel project-domain assignments, Hostinger website plan, reverse-proxy rules, TLS certificates, deployed frontend origins, or live callbacks were inspected. The repository configuration does not prove any of these are active. |

### 24.2. Recommended domain mapping

| Proposed hostname | Responsibility | Routing and compatibility recommendation |
|---|---|---|
| `www.uvsprime.in` | Existing public customer marketplace | Keep the current customer SPA and API behavior. Public product/store pages and canonical customer URLs remain here. Keep existing `/admin` routes available if they work there today; do not remove or redirect those paths as part of subdomain work. |
| `seller.uvsprime.in` | New isolated Vendor/Seller Portal | Serve a separately built seller frontend. Use the same authoritative backend and database. Call the existing API through an explicitly configured HTTPS API origin or a verified same-origin proxy; never treat this hostname as the vendor authorization boundary. |
| `admin.uvsprime.in` | Existing Admin Dashboard and separately permission-controlled marketplace management | Attach this host to the existing Admin deployment only if the hosting account supports it. Keep the existing dashboard at its unchanged `/admin` paths. A future optional root-only redirect from `/` to `/admin` must not rewrite, rename, or otherwise alter `/admin/**`, `/api/admin/**`, or customer routes. |

**Marketplace management UI recommendation:** give new marketplace-management screens a separate namespace such as `admin.uvsprime.in/marketplace/*` and, preferably, a separately mounted API namespace such as `/api/marketplace-admin/**`. This avoids inheriting the legacy `/api/admin/**` router's blanket admin-role middleware and supports the owner-approved separate marketplace permission boundary. Marketplace access does not require the owner to become an existing `UserRole.admin`; any access to legacy Admin APIs continues to require their unchanged admin authorization. A nested `/api/admin/marketplace/**` route is only acceptable if it adds explicit marketplace authorization without changing other legacy behavior. Prefer isolated page modules and a permission-controlled entry point that does not alter current `ADMIN_NAVIGATION` entries, labels, ordering, groups, components, or styles. If the selected host cannot route a distinct management frontend at that path, stop for a technical/owner decision rather than silently reorganizing the existing dashboard. The legacy dashboard remains at `/admin`; a domain alias alone does not make an otherwise public path private.

**Public vendor stores:** if approved, render public seller profiles under the customer marketplace, for example `www.uvsprime.in/stores/{slug}`. Keep the authenticated management application on `seller.uvsprime.in`; do not make vendor dashboards or verification pages public to obtain search indexing. Use one canonical URL per public store/product and explicit redirect rules for any later URL change.

### 24.3. Frontend/backend architecture comparison and recommendation

| Approach | Benefits | Disadvantages and repository/hosting fit | Authentication, API and maintenance |
|---|---|---|---|
| **A. One existing frontend with host-based routing** | Lowest number of deployments; one build and shared UI code; existing Vercel path routing could serve the same SPA on configured domain aliases; same-origin `/api` can work if every alias reaches the same Vercel project. | The current SPA is path-based, not host-based, so host-aware selection and host-specific root behavior would be new work. Every portal's code ships in one bundle and uses one frontend release/rollback. Host routing is not a security control; the legacy Admin path remains reachable on `www` unless changed, which this plan forbids. Custom-domain aliases are **UNVERIFIED**. | Browser origins differ by hostname, so local storage is not shared across them even though the same API/session store may be used. A single `VITE_API_URL=/api` works only where `/api` on that host reaches the correct backend. One portal release can regress all portals. |
| **B. Separate customer, seller, and admin frontend applications** | Strongest independent UI bundle, access surface, release cadence and rollback boundary. Each portal can have its own CSP and deployment configuration. | The repository currently has one frontend build, no portal workspaces, and one existing Admin SPA. Splitting/rebuilding the existing Admin application conflicts with the protected-legacy requirement and creates unnecessary migration risk. It adds multiple builds, shared-code/versioning work, hosting configuration and deployment contracts. Vercel/Hostinger support is **UNVERIFIED**. | Each SPA calls the shared API; cross-origin API calls require exact CORS origins and explicit public API build configuration. Share only client-safe components/types; do not share server modules or credentials. Independent frontends still require server-side authorization. |
| **C. Hybrid: preserve the existing customer/Admin app, add isolated portal frontend(s)** | **Recommended.** Keeps the current customer/Admin build, routes, backend and behavior intact; an `admin` alias can point at the same existing deployment if verified. The new seller UI can be built and rolled back independently while using the same API/database. New management screens can be isolated under a dedicated namespace rather than refactoring the legacy dashboard. | Adds at least one separate frontend build/deployment and explicit API origin/CORS configuration. A separately deployed management UI under `admin.uvsprime.in/marketplace/*` requires reliable path routing/rewrite support; this is **UNVERIFIED**. If it cannot be done without touching legacy paths, obtain owner approval for an alternative rather than rewriting the existing Admin app. | Existing customer/Admin API behavior stays unchanged. New portal calls use the same backend with new vendor/marketplace authorization guards. New app deployments can be rolled back separately; API/schema changes must remain backward compatible with the legacy frontend. |

**Recommendation:** use Approach C. Keep the current Vite/Express deployment serving the existing customer and Admin applications; if verified, assign `www.uvsprime.in` and `admin.uvsprime.in` as aliases of that existing deployment. Build `seller.uvsprime.in` independently. Add marketplace management only through a separately permission-controlled namespace and explicitly tested path routing. This minimizes risk to the current Admin Dashboard while retaining the previously planned single backend/database. Do not split or rebuild the existing Admin frontend merely to obtain a new hostname.

If an isolated management path cannot be hosted without changing existing routing, pause and ask the owner to choose between an approved standalone management hostname or a separately reviewed additive route in the current frontend. Do not treat either option as already approved.

### 24.4. Existing Admin Dashboard compatibility and explicit owner permissions

- Keep all current `/admin` routes/pages, `ADMIN_NAVIGATION` entries and groups, labels/order, components, appearance, and workflows byte-for-byte in behavior. Keep the existing `/api/admin/**` endpoints and response/authorization behavior unchanged.
- Keep current admin authentication and `createAdminMiddleware` behavior unchanged. Do not rename or expand `UserRole.admin`, create an implicit `Super Admin`, or grant marketplace access to all existing admins.
- Routing `admin.uvsprime.in` to the existing project is only an additional origin/alias. The existing dashboard remains addressable at `/admin` and continues to rely on the same authentication and API authorization. If a root redirect is desired, make it an edge-only redirect for `/` after testing; do not rewrite existing paths.
- Implement new marketplace administration behind new endpoints and permission checks, separate from the legacy route group. A marketplace Owner must pass the existing authentication gate and an explicit marketplace-owner permission check for marketplace operations. Existing admin-only endpoints continue to require only their current gate and must not gain marketplace semantics.
- Designate the original UVS Prime owner only through an owner-approved, audited assignment to a verified immutable `User.id` (and/or the separately approved marketplace permission model). Do not infer the owner from email domain, signup order, or a request parameter. Do not put an owner ID or secret in a public `VITE_` variable.
- The owner has approved a separate marketplace permission boundary. It does not change `UserRole`, create or alter an existing admin account, or make marketplace permissions imply access to otherwise protected Admin APIs. To enter the existing Dashboard, the person must independently satisfy its existing admin authorization. The specific new route/API namespace and account bootstrap remain design and implementation matters requiring separate authorization.
- Existing admins without a marketplace permission must receive denial from new marketplace APIs even if they can use the current dashboard. Marketplace permission grants and revocations must be audited and take effect server-side.

### 24.5. Vendor Portal isolation

The seller portal is a separate application experience, not a seller mode in the existing Admin Dashboard. Reusing the same user identity and PostgreSQL database does not confer any vendor authority by itself.

- Vendor sign-in may use the existing account identity, subject to owner approval, but every vendor API request must authenticate a valid session and then reload an active `VendorMembership` and its permitted scope from the server/database.
- Never trust a browser-supplied `vendorId` in a route, query, body, cookie, storage value, or page state. Assign ownership server-side on product creation and scope all product, variant, stock, order, report, commission, payout, export and file queries by authenticated membership.
- Vendor screens may cover registration/application status, overview, own products/variants, inventory, own `VendorOrder` fulfillment, sales, reports, commission statements, pending/available/reserved/paid balances, payout requests/history, profile and explicitly permitted team access. Payment of a payout is shown only when supported by verified settlement evidence.
- Vendor responses expose only the minimum customer/order data required to fulfill that vendor's items. Vendor-created uploads and private application documents are owner-scoped. Seller API endpoints must not reuse unrestricted Admin endpoints.
- A suspension, membership revocation or permission change must be checked server-side and take effect without waiting for a long-lived token to expire. Enforce the single-database isolation, composite relationships, ledger rules and cross-vendor tests from Sections 10, 11, 15 and 20.
- A shared backend/database is intentional. Separate UI origins do not create tenant boundaries, and a user authorized for one vendor must never gain access to another vendor or marketplace-admin data by changing hostnames or IDs.

### 24.6. Authentication, cookies, CORS, CSRF and browser security

**Existing behavior to preserve:** customer and admin sign-in use the existing bearer-token/session implementation. The API currently requires `Authorization: Bearer ...`; the frontend stores that token in `localStorage`. The backend stores a token hash in `AuthSession` and checks revocation/expiry. Existing login, admin login, logout, reset and password-change behavior must not be changed as part of this addendum.

**Recommended new-portal model:**

1. Reuse the authoritative user identity and database session/revocation system only after explicitly designing the seller session flow. Keep portal sessions separately scoped and independently revocable; verify vendor membership on every protected API request. Do not copy a token from one origin's local storage to another or add a wildcard `.uvsprime.in` cookie.
2. Prefer a same-origin seller API/BFF path on `seller.uvsprime.in` and a host-only session cookie named with the `__Host-` prefix, using `Secure`, `HttpOnly`, `Path=/`, no `Domain` attribute, and an approved `SameSite` setting (normally `Lax`). The current API accepts bearer headers, not cookies; this cookie flow therefore requires a separately approved seller-session/BFF design and must not be assumed to work with current code.
3. If the seller frontend instead calls `https://www.uvsprime.in/api` directly, a host-only cookie for `seller.uvsprime.in` will not be sent to `www.uvsprime.in`. Do not solve that by broadening the cookie to every subdomain. Select and test a same-origin proxy/BFF or another owner-approved session design before implementation. Do not persist new long-lived seller tokens in `localStorage`.
4. If cookie authentication is used, protect state-changing requests with CSRF defenses (token validation plus strict Origin/Referer checks as appropriate). CORS is not a CSRF defense. Do not enable credentialed CORS globally for convenience.
5. Keep CORS restricted to exact HTTPS origins. If seller calls the current API cross-origin with an Authorization header, add only the confirmed seller origin to the existing production allowlist and test preflight/denial. Keep `Access-Control-Allow-Credentials` disabled unless a narrowly scoped, reviewed cookie architecture requires it; never use `*` with credentials.
6. Preserve current Admin authentication on `admin.uvsprime.in`; a hostname, shared identity provider, matching cookie or access to the same API must never imply admin or marketplace permissions. API routes independently enforce `admin` or the explicit marketplace permission as designed.
7. Portal logout should revoke the current portal session. Provide a separately designed “sign out all sessions” path only if desired. Existing password changes/session revocation continue to apply. New redirects after login/reset must use an allowlist of known HTTPS portal URLs, reject open redirects, and keep existing customer/admin reset URLs working.
8. Apply CSP and other static security headers at the frontend hosting/edge for each portal. API Helmet headers do not protect static SPA documents. Add CSP/HSTS/frame/content-type/referrer rules in a later tested deployment change, accounting for the existing Google/Razorpay flows. Do not weaken existing API headers to accommodate a new frontend.

### 24.7. DNS, SSL, hosting and API routing requirements

No values below are active DNS instructions. The DNS provider, target hostnames/IPs, Vercel project assignments, certificate status and Hostinger plan must be independently verified before any change.

| Requirement | Future verification/implementation requirement |
|---|---|
| DNS for `www.uvsprime.in` | Configure the record type/target supplied by the verified frontend host. Preserve existing records until the current production routing and rollback target are known. |
| DNS for `admin.uvsprime.in` | Point it to the verified existing Admin deployment/alias. Confirm the host accepts an additional custom domain and preserves the current `www` domain and all `/admin` paths. |
| DNS for `seller.uvsprime.in` | Point it to the separately built seller frontend only after its hosting project and API routing are approved. Do not use a wildcard record as a substitute for explicit domain ownership and access review. |
| HTTPS certificates | Issue and verify valid certificates covering each exact hostname; confirm renewal and redirect behavior. Enforce HTTPS for production portals, APIs, callbacks and assets. Enable HSTS `includeSubDomains` only after every affected subdomain is confirmed HTTPS-ready. All certificates and issuance are **UNVERIFIED**. |
| Existing Vercel deployment | `vercel.json` currently serves one static build and the API function with an SPA fallback. Vercel custom-domain assignment, same-project aliases, path-based routing to an isolated `/marketplace` app, function/runtime limits and actual production deployment are **UNVERIFIED**. |
| Hostinger | The repository documents Hostinger SMTP only. Website hosting, Node.js support, reverse proxy, static rewrites, certificate management and suitability for the API/worker are **UNVERIFIED**. The public `.htaccess` file provides an SPA fallback only; it is not evidence that the API or worker is deployed there. |
| API origin/build values | Keep the existing API authoritative. The existing app may continue using same-origin `/api` on the existing deployment. A standalone seller build needs a public HTTPS `VITE_API_URL` such as the approved existing API origin, or an approved same-origin proxy. The value is not secret; credentials and server keys must never be embedded in the frontend build. |
| CORS configuration | Add the final seller origin only to the backend's exact `FRONTEND_URL` allowlist after DNS/TLS and API-origin tests. Production validation requires HTTPS. Do not add a wildcard. If all traffic is same-origin via a verified proxy, avoid unnecessary cross-origin permissions. |
| SPA fallback and route refresh | Test direct navigation and refresh on `/admin`, `/admin/login`, seller login/deep links, and `/marketplace/*`. Any new rewrite must be scoped to the new app's namespace and must not shadow `/api`, existing `/admin/**`, static assets or customer paths. |
| Callback and redirect URLs | Verify reset URLs (`PASSWORD_RESET_URL`), public links (`PUBLIC_SITE_URL`), Google OAuth redirect/origin allowlists if used, and Razorpay/Shiprocket callback/webhook URLs in the responsible provider accounts. Keep provider callbacks on a stable HTTPS backend route. Update only through separately authorized provider/hosting work; no callback was checked here. |
| Media/assets/uploads | Preserve current public product/media URL behavior. Confirm CORS/CSP for images and seller uploads, correct app asset base paths, durable storage and request-size limits. Seller verification/KYC documents must use private storage and authorization/signed access, never the existing public storefront-media path. |
| Monitoring and limits | Verify per-host availability, API health, request/error logs, rate limits behind the actual proxy, function limits and worker liveness. Current in-memory API rate limiting and the separate worker are not made deployment-wide by adding domains. |

### 24.8. SEO and public-access policy

- Allow indexing of public customer marketplace pages on `www.uvsprime.in`, including only approved public product and seller-profile pages. Choose canonical HTTPS URLs and redirect duplicates consistently.
- Serve any approved public seller page under the customer-facing host (for example `/stores/{slug}`); seller account, application, order, report and finance paths remain private.
- Require authentication and authorization on `seller.uvsprime.in` and `admin.uvsprime.in` protected routes. Add `noindex`/`nofollow` metadata and, where supported, response headers/robots rules to private portals, but treat those as crawler guidance only—not access control.
- Protect Admin and seller pages, APIs, exports and uploaded files with server-side authorization even if a crawler ignores robots directives or requests a direct URL.
- Never put verification/KYC documents, payout details, customer addresses, commission statements, private invoices or admin reports in a public bucket. Use private object access, short-lived signed URLs where appropriate, and audit access.
- Product/store canonical links must remain on `www.uvsprime.in`. Do not canonicalize a private portal or its authenticated data to a public page.

### 24.9. Deployment and rollback considerations

1. **Preflight (read-only):** obtain owner approval, identify the actual Vercel/Hostinger projects, current domains/DNS/TLS, backend API origin, storage/CDN behavior, callback allowlists and current rollback deployment. This plan has not performed those checks.
2. **Staging first:** provision separate staging frontend/API origins and a dedicated non-production database. Use test-mode provider configuration only when separately authorized. Do not let staging routes, cookies, reset links, webhooks or uploads target production.
3. **Prove routing:** test custom-domain aliases, direct SPA refresh, API rewrite/proxy, CORS preflight, cookie scope, login/logout, Admin access, seller cross-tenant denial, static security headers and callback reachability on staging.
4. **Preserve API contracts:** deploy additive, backward-compatible backend/API support before enabling new frontends. Existing customer and Admin builds must remain valid during rollout. Do not run any migration or provider integration under this documentation task.
5. **Enable independently:** keep vendor signup/listing/marketplace management behind approved server-side permissions and feature controls. A seller frontend deployment must not expose the new portal merely because DNS resolves.
6. **Rollback:** seller UI can be reverted to the prior seller build or a controlled maintenance page without changing the existing customer/Admin frontend. Keep the shared backend compatible with old clients. If `www` and `admin` are aliases of one Vercel project, an application deployment rollback affects both aliases; do not make them separate projects by moving/rebuilding the legacy Admin app without approval. DNS/alias rollback requires verified prior records and hosting access.
7. **Operational boundary:** continue to plan a separately hosted/monitored worker. Neither a subdomain nor a serverless API function establishes reliable periodic-job execution. Validate upload/function limits and shared rate-limit/client-IP behavior before launch.

### 24.10. Risks and unresolved owner decisions

| Risk/decision | Required resolution |
|---|---|
| Domain aliases appear to create authorization boundaries | Treat domains as UI origins only. Keep server-side authentication, role/permission checks, vendor membership scoping and database isolation mandatory. |
| Existing Admin becomes coupled to new routing/deployment | Preserve current app/project and `/admin` paths. Prove any `admin` alias or `/marketplace` path routing on staging; stop if it requires a legacy-path rewrite or dashboard reorganization. |
| Hostinger/Vercel support is assumed | Verify actual project, plan, custom-domain, Node function, path-proxy, TLS, file-size and worker capabilities with the owner/provider. No account evidence was inspected. |
| New seller sessions expand localStorage or wildcard-cookie risk | Owner/security review must choose the seller session/BFF design. Prefer host-only secure HttpOnly cookies and same-origin routing; do not change current Admin/customer auth in this work. |
| Cross-origin credential/CORS mistakes | Keep exact origins, avoid wildcard credentialed CORS, define CSRF behavior if cookies are used, and test the actual browser/network path. |
| Marketplace owner assignment broadens all Admins | Record an explicit, audited owner/permission assignment to a verified user; keep `UserRole` and existing Admin checks unchanged. Existing admins receive no automatic marketplace permission. |
| Seller/private content indexed or exposed | Separate public store pages from seller portal routes; use server auth, `noindex`, private object storage and authorization-checked downloads. |
| Redirects/callbacks point to stale or wrong environments | Verify production and staging redirect, OAuth, reset, payment and shipping callback URLs with the responsible owner/provider before release. |
| Shared deployment means shared rollback | Keep new seller deployment isolated and backend changes backward-compatible. Understand that aliases of the current deployment roll forward/back together. |
| Existing single-worker/serverless limitation remains | Approve a separate worker deployment/scheduler and monitoring plan; a new portal host does not resolve it. |

### 24.11. Phased implementation recommendations

| Phase | Recommendation and exit gate |
|---|---|
| 0. Hosting/domain fact-finding | With owner authorization, inspect hosting project/domain settings, DNS, SSL, API origin, path routing and rollback target. Do not change any records. Mark each external fact verified or unresolved. |
| 1. Owner and access model | Identify the original owner through trusted records; approve explicit marketplace permission grants, vendor membership/session flow, CSRF strategy, CORS origins, and whether marketplace management uses a separate routed frontend or isolated additive route. |
| 2. Staging routing/auth proof | Establish isolated staging origins and prove HTTPS, SPA fallbacks, seller API reachability, exact-origin CORS, session revocation, marketplace permissions and vendor data isolation against a disposable non-production environment. |
| 3. Seller application deployment | Build and deploy the independent seller frontend to staging `seller` origin. Verify its backend API remains the same authoritative environment and its API requests cannot select another vendor. Keep all existing Admin assets/routes untouched. |
| 4. Marketplace management isolation | Add the separately permission-controlled management namespace and backend guard only after proving path routing. Keep all existing `ADMIN_NAVIGATION` entries/groups and `/api/admin/**` behavior unchanged. If this cannot be achieved safely, return to the owner rather than refactoring the Admin Dashboard. |
| 5. Public SEO and private content | Validate canonical public store/product pages, private seller/admin `noindex`, private file access, and redirects/reset/OAuth/callback URLs on staging. |
| 6. Rollback and operational readiness | Rehearse seller-only rollback, existing app alias behavior, API compatibility, error/health monitoring, rate limits, upload limits and the separate worker plan. Obtain a distinct release approval before production domain/provider changes. |

**Decision compatibility:** This addendum does not change the prior single-database, shared-backend, parent-order, ledger, payout or legacy-Admin protection decisions. It recommends separate seller presentation/deployment while keeping the existing customer/Admin application intact. The custom-domain aliases, isolated management-path routing, seller session mechanism, and actual hosting/provider capabilities remain owner decisions or **UNVERIFIED** facts. This is planning only; no DNS, hosting, authentication, code or external integration was changed.

## 25. Final Multi-Vendor Architecture Review

This review evaluates the earlier plan against the repository evidence. The design below is a recommendation, not an implementation specification or authorization to change the application.

### 25.1. Final architecture review and findings

- **VERIFIED** — The repository is a single React/Vite SPA and Express/Prisma API with one `UserRole` enum (`customer`, `admin`), a single parent `Order`, product/variant stock, and no vendor entities or seller-scoped APIs. See [`prisma/schema.prisma`](../prisma/schema.prisma), [`server/routes.js`](../server/routes.js), and [`server/auth.js`](../server/auth.js).
- **VERIFIED** — Checkout currently creates one parent order, snapshots line/product/tax data, uses a unique checkout request ID, reserves stock and coupon usage in a transaction, and then creates a payment attempt for online payment. Its transaction is `ReadCommitted`; it does not split lines into sellers. See [`server/controllers/order.controller.js`](../server/controllers/order.controller.js).
- **VERIFIED** — Payment attempts and webhook evidence are associated with the parent order. Payment-provider POST outcomes can be uncertain; the code blocks blind retries/reconciliation when evidence is ambiguous. Razorpay capture mode is configured/checked, but the application does not issue a capture request. No vendor transfer capability exists. See [`server/payment.js`](../server/payment.js), [`server/payment-provider.js`](../server/payment-provider.js), and the production-readiness audit.
- **VERIFIED** — Existing admin authorization is generally authentication plus `role === 'admin'`. There is one narrow, default-off `paymentReconciliationEnabled` permission used for selected reconciliation/outcome operations; this is not a general permission system and does not grant marketplace access. See [`server/routes.js`](../server/routes.js), [`server/controllers/admin-remaining.controller.js`](../server/controllers/admin-remaining.controller.js), and the `User` model.
- **VERIFIED** — Current cancellation requests and return requests are each unique per parent order. A return can include quantities of multiple lines, but a second independent return request for the same order is currently rejected. Refund reviews are manual-review records and their decisions explicitly do not transfer money. These are insufficient for repeated vendor/line-level partial lifecycle events. See [`prisma/schema.prisma`](../prisma/schema.prisma) and [`server/order-lifecycle.js`](../server/order-lifecycle.js).
- **VERIFIED** — The existing invoice is a UVS Prime-branded parent-order document. The GST report documents missing customer GSTIN/HSN, unclassified CGST/SGST/IGST, no discount/shipping allocation to lines, and no refund adjustments; it is expressly an internal report, not an official return format. Vendor tax invoices cannot be inferred from it. See [`server/invoice.js`](../server/invoice.js) and [`server/gst-report.js`](../server/gst-report.js).
- **VERIFIED** — `PaymentOutboxEvent` is related to a payment attempt and the worker accepts a fixed set of payment events. It is not a generic seller/order domain-event outbox. The worker is separate from the Vercel API/static configuration. See [`prisma/schema.prisma`](../prisma/schema.prisma), [`server/payment-outbox.js`](../server/payment-outbox.js), and [`vercel.json`](../vercel.json).
- **VERIFIED** — The existing RLS migration enables RLS only on `AuthSession` and `PasswordResetToken`, and contains no policies. For a database role subject to RLS, no policy means default-deny; table owners/superusers can bypass RLS unless forced. The deployed application's role and policy behavior were not checked. See [`prisma/migrations/20261007120000_enable_auth_token_rls/migration.sql`](../prisma/migrations/20261007120000_enable_auth_token_rls/migration.sql).
- **VERIFIED** — The subdomain addendum accurately records one Vercel static/API build configuration, path-based frontend routing, exact-origin CORS configuration, and the absence of repository evidence for live DNS, certificates, Hostinger website hosting, or Vercel domain assignments. See [`vercel.json`](../vercel.json), [`src/App.jsx`](../src/App.jsx), [`server/config.js`](../server/config.js), and [`server/http-security.js`](../server/http-security.js).
- **RECOMMENDED** — The original single-database/shared-backend/parent-order architecture can support a marketplace, but only after its authorization, line-level lifecycle, legal seller/tax identity, finance ledger, reconciliation, and payout contracts are made explicit. The earlier document is a sound concept, not yet a safe build-ready specification.
- **OWNER APPROVED — Phase 1 business decision only; no implementation authorization** — The original business owner is the Primary Marketplace Owner, and marketplace governance permissions are separate from existing Admin permissions. The actual account binding/bootstrap and recovery procedure have not been implemented or verified.
- **UNVERIFIED** — Production database role/RLS behavior, DNS/SSL, Vercel/Hostinger project routing, payment account capture configuration, shipping carrier multi-package/COD capabilities, private storage policy, and worker hosting require external verification.

### 25.2. Confirmed existing functionality versus proposed functionality

| Capability | Verified existing functionality | Marketplace capability still proposed or missing |
|---|---|---|
| Identity/admin | **VERIFIED** — Customer/admin bearer sessions are persisted and revocable. Admin APIs are protected. A narrow payment-reconciliation flag exists. | **RECOMMENDED** — Explicit marketplace permissions, vendor memberships, seller session boundary, and marketplace-owner assignment. No current admin receives them by default. |
| Catalog/inventory | **VERIFIED** — Products, variants, stock movements and conditional checkout stock reservations exist; SKU and product slug are globally unique. | **RECOMMENDED** — Product ownership, listing moderation, vendor-scoped writes/reads, seller inventory and owner-specific product policy. |
| Checkout/orders | **VERIFIED** — One customer order and payment attempt are created; checkout request ID, stock reservation ID, coupon usage and item/tax snapshots are persisted. | **RECOMMENDED** — One parent order with seller groups, seller ownership snapshots, exact seller allocations and parent-status aggregation. |
| Payments/refunds | **VERIFIED** — Razorpay order/payment verification and webhook evidence handling exist; uncertain provider outcomes are guarded. Refund approvals are review records, not provider refunds. | **RECOMMENDED** — Capture/refund behavior remains unchanged unless separately approved; add line-level refund allocation and ledger reversals, not per-vendor customer payment orders. |
| Cancellation/returns | **VERIFIED** — One parent-level cancellation and one parent-level return request are supported; a return request can include partial quantities of lines. | **RECOMMENDED** — Multiple independent line/group cancellation, return and refund lifecycles with cumulative quantity/amount controls and idempotent reversals. |
| Shipping/notifications | **VERIFIED** — Parent-order shipment fields, shipping adapters/callbacks, customer notifications and payment-specific outbox/worker exist. Live provider behavior is not established. | **RECOMMENDED** — Vendor-group shipments, per-seller COD/remittance reconciliation, privacy-safe vendor notifications and a generic durable marketplace event outbox. |
| GST/invoices/finance | **VERIFIED** — Inclusive GST item snapshots, UVS Prime parent invoice and an internal GST workbook exist with documented limitations. | **RECOMMENDED** — Seller legal profiles, seller-specific tax documents, approved allocations, commission snapshots, balanced ledger and externally evidenced payouts. |
| Isolation/RLS | **VERIFIED** — Existing API scopes customer orders to the authenticated user; RLS is enabled only on the two auth-token tables in the inspected migration. | **RECOMMENDED** — Tenant query scoping and integrity constraints for every vendor entity; decide whether tested RLS is additional defense-in-depth. |
| Portals/deployment | **VERIFIED** — One SPA/API Vercel configuration; no domain assignments are present in repository evidence. | **RECOMMENDED** — Hybrid portal deployment described in Section 24, conditional on host/path routing proof. |

### 25.3. Critical risks and missing requirements

| Risk | Assessment and required treatment |
|---|---|
| Cross-vendor IDOR or mass assignment | **VERIFIED gap:** there is no vendor authorization model today. **RECOMMENDED:** derive vendor scope from active membership on every server request; enforce parent/group/vendor relationships in the database; reject client ownership fields; test every read, write, count, bulk action, export and upload. |
| Owner/admin permission collision | **VERIFIED:** existing admin role is broad; only the payment-reconciliation feature has a distinct permission flag. **RECOMMENDED:** use a separately granted marketplace permission and endpoint namespace. Do not equate `admin` with `marketplace_owner`. |
| Partial lifecycle gaps | **VERIFIED:** one cancellation and one return request per parent order. **RECOMMENDED:** model repeated line-level quantity requests, acceptance/receipt outcomes and cumulative refundable quantity/value. Lock the parent/line during decisions so concurrent requests cannot exceed ordered quantity or captured amount. |
| Accounting incomplete at design level | **RECOMMENDED:** add explicit ledger accounts, legal-entity/currency scoping, journal balancing, immutability enforcement, a complete event-to-posting map, reversals, reconciliation and suspense handling before recording seller balances. A mutable balance is not a ledger. |
| Provider uncertainty / duplicate effects | **VERIFIED:** external provider POST outcomes can be uncertain and no provider idempotency guarantee is established. **RECOMMENDED:** preserve one parent payment, retain attempt state, reconcile uncertain provider calls, and never retry a transfer/capture/refund just because the client timed out. |
| Tax/invoice responsibility | **VERIFIED:** current report lacks seller identity/tax classification and does not allocate discounts, shipping or refunds. **OWNER DECISION REQUIRED:** seller versus marketplace invoice issuer, legal numbering, GSTIN/HSN/place-of-supply, credit notes, tax collection and applicable marketplace obligations. Obtain qualified India tax/legal advice before implementation. |
| RLS role ambiguity | **VERIFIED:** current RLS migration has no policies. **UNVERIFIED:** whether runtime credentials bypass or are subject to RLS. Confirm before interpreting current behavior or adding vendor policies; a non-owner role could be default-denied, while an owner role would not gain row isolation from current RLS. |
| Outbox/worker mismatch | **VERIFIED:** current outbox is payment-specific, with attempt relation/event whitelist, and the worker is separately hosted. **RECOMMENDED:** design a transactional domain outbox for seller lifecycle events and confirm durable worker execution/monitoring. |
| Financial abuse | **RECOMMENDED:** dual control for payout approvals, destination-change holds, authorized adjustments, unique idempotency keys, no vendor-created ledger postings, and immutable audit evidence. |
| Commerce policy and fulfillment | **OWNER DECISION REQUIRED:** commission base, discounts, fee split, seller SLA, shipping/returns responsibility, COD remittance, refund windows, dispute reserves, first-party seller treatment and suspension effects. |
| Hosting and domains | **UNVERIFIED:** existing deployment config is not proof of custom-domain, path-rewrite, TLS, function-size, worker or Hostinger support. Stage and verify without altering production DNS. |

### 25.4. Recommended final architecture

- **RECOMMENDED** — Maintain one authoritative PostgreSQL/Supabase database and one trusted backend API for all three portals. Do not expose service-role/database credentials to any SPA.
- **RECOMMENDED** — Represent UVS Prime as one explicit platform-owned `Vendor` and every third-party seller as a separate vendor. Existing products/orders must be inventoried and deliberately backfilled; do not assume production data ownership without an approved read-only inventory.
- **RECOMMENDED** — Keep the existing `Order` as the sole customer checkout/payment identity. Add one `VendorOrder` per seller and attach immutable seller/item/price/tax/commission snapshots to each line.
- **RECOMMENDED** — Keep the current customer/Admin Vite deployment and its `/admin` application intact. If verified, `www.uvsprime.in` and `admin.uvsprime.in` may alias that same deployment. Build `seller.uvsprime.in` independently and use the same backend. The existing Admin remains available at its current route; domain aliases do not change its authorization.
- **RECOMMENDED** — Place new marketplace management behind a separately permission-controlled UI and API boundary. Prefer a new router outside the legacy `/api/admin/**` middleware to keep the owner boundary independent; the exact path prefix is a technical design choice and remains subject to separate implementation authorization. See the compatibility note in Section 25.5.
- **RECOMMENDED** — Make application-level membership scoping mandatory. Add PostgreSQL RLS only as defense-in-depth after proving transaction-local context, pool reuse, policy behavior and the non-owner runtime role.
- **OWNER APPROVED — Phase 1 business decision only; no implementation authorization** — Marketplace management requires a separate permission boundary and API authorization, and existing Admin permissions remain unchanged. The exact route namespace and router mounting have not been implemented or approved as a code change.
- **UNVERIFIED** — The hybrid domain setup is feasible only if the actual host permits the required aliases and isolated path routing. Confirm with the authorized hosting owner before selecting final build topology.

### 25.5. Marketplace owner and admin permission matrix

Use permissions separate from `UserRole`; deny by default. The matrix describes proposed authorization, not existing grants.

| Principal | Existing access | Proposed marketplace access |
|---|---|---|
| Original UVS Prime Marketplace Owner | **VERIFIED:** no owner-specific identity/field is established in the repository. | **RECOMMENDED:** an explicit, audited `MarketplacePermissionGrant` to a verified immutable `User.id`, with `marketplace_owner` scope. It supports marketplace-wide governance, vendor/catalog/commission oversight, financial and payout visibility, audit and delegation. Payout preparation, independent approval, execution and reconciliation require distinct authorization and recorded actors; owner status alone grants none of them or bypasses maker-checker. It does not change `UserRole`, grant arbitrary user impersonation, or silently change existing Admin access. |
| Existing Admin without marketplace grant | **VERIFIED:** existing `/api/admin/**` admin role access remains as currently implemented; selected payment operations additionally check `paymentReconciliationEnabled`. | **RECOMMENDED:** no new marketplace/vendor/finance access. Deny new marketplace endpoints by default. |
| Marketplace operator/reviewer | **RECOMMENDED:** may be an existing admin or a separately authenticated account, subject to owner approval. | Only explicitly assigned scopes such as vendor review, catalog moderation, read-only finance reporting or payout preparation. Cannot change owner grants, approve their own sensitive action, or post arbitrary ledger adjustments. |
| Marketplace finance maker/checker | Not implemented. | Separate `finance_read`, `payout_prepare`, `payout_approve`, `commission_policy_manage` and `ledger_adjust` grants; sensitive actions require independent approval. Do not let one operator initiate and approve the same payout/adjustment. |
| Customer | **VERIFIED:** customer role and own-order APIs exist. | No marketplace administration or seller data access. |

**RECOMMENDED authorization boundary:** mount `/api/marketplace-admin/**` separately from the current `router.use('/admin', adminRouter)` stack in [`server/routes.js`](../server/routes.js). Require a valid authenticated session and an explicit active marketplace permission for every route. Keep the existing `/api/admin/**` middleware and handlers untouched. Record grant/revoke actor, target user ID, permission, reason, time and approval in append-only audit evidence. Do not let the owner self-grant after initial provisioning; require a separately controlled owner/bootstrap process with recovery rules.

**OWNER APPROVED — Phase 1 business decision only; no implementation authorization:** the original business owner is the Primary Marketplace Owner; existing Admin and marketplace permissions remain separate. The owner-to-account binding and bootstrap/recovery process must be explicitly and auditably established before implementation. A marketplace permission alone must not satisfy `createAdminMiddleware`; conversely, an admin role alone must not satisfy marketplace authorization.

### 25.6. Vendor permission matrix

| Vendor actor/state | Allowed actions | Explicitly denied |
|---|---|---|
| Applicant, pending/rejected | View/update only their own permitted application fields and submission status; upload verification documents to a private, scoped location. | No vendor catalog, order, customer, commission, balance or payout access before approval. Cannot choose `vendorId` or reviewer. |
| Vendor owner, active | Manage own approved profile; submit own products; manage own variants/stock within policy; view own seller orders, statements and payout history; invite/revoke permitted own-team memberships; request payout. | Cannot approve own application/listing, access another seller, mutate parent payment/order totals, change immutable ownership/snapshots, set commission rules, post ledger entries, approve own payout, or claim a transfer completed. |
| Catalog staff | Create/edit own-vendor listings and images; view own inventory. | No other vendor, customer, payout, commission-policy or global analytics access. |
| Fulfillment staff | View assigned vendor-group items and minimum delivery/contact data; update allowed fulfillment/shipment states. | No payment credentials, sibling-vendor items, global customer profile, commission rates or payouts. |
| Finance viewer | View only own vendor statements, commissions, held/available balances and payout outcomes. | No other vendor/global finance data, ledger edits, payout destination changes or approval. |
| Suspended/revoked membership | Read only a narrowly approved appeal/status surface, if the owner chooses. | No writes, new fulfillment actions or financial destination changes; preserve historical access only under explicit privacy/retention policy. |

**RECOMMENDED:** resolve the active `VendorMembership` server-side for every request, including when a user belongs to multiple vendors. Re-check status on each request or through a revocation-safe cache. Never authorize by a seller ID supplied by the browser. Restrict addresses and personal data to the minimum needed for the seller's own shipment; log sensitive access.

### 25.7. Final database entity and relationship recommendations

All entities below are proposed. Do not edit the Prisma schema or create migrations without separate approval.

| Entity or change | Final recommendation |
|---|---|
| `Vendor` | **RECOMMENDED:** one platform seller and multiple third-party sellers; status, public slug, business/legal profile reference and lifecycle metadata. Exactly one platform seller; soft-deactivate; never hard-delete financial/order history. |
| `VendorApplication` | **RECOMMENDED:** application status, applicant, reviewer, decision/reason, accepted terms version/time, verification state and private document references. Keep documents outside the public media bucket. |
| `MarketplacePermissionGrant` | **RECOMMENDED:** explicit subject `User.id`, permission/scope, grant/revoke actor/time, reason and approval reference. Unique active grant semantics; auditable and not derived from `UserRole.admin`. |
| `VendorMembership` | **RECOMMENDED:** unique `(vendorId,userId)`, vendor-scoped role/status, grant/revoke metadata; no client-assigned ownership. Use soft revocation. |
| `Product` / `ProductVariant` | **RECOMMENDED:** add authoritative `Product.vendorId`; variants inherit ownership through the parent and must be scoped through it. Backfill before making `vendorId` non-null. Keep current slug and globally unique SKU constraints for initial compatibility unless the owner approves a separate seller-specific SKU policy. Add distinct vendor moderation state instead of overloading customer publication status. |
| `Order` / `VendorOrder` / `OrderItem` | **RECOMMENDED:** preserve the current parent `Order` and its customer/payment identity. One `VendorOrder` per `(orderId,vendorId)`. Each `OrderItem` references exactly one seller group and stores immutable vendor ID/display/legal-name snapshot. Enforce with composite uniqueness/FKs that the line's order and vendor match its `VendorOrder`, not only service-layer checks. |
| `VendorShipment` | **RECOMMENDED:** one or more seller-group packages with carrier, status, tracking/provider references and idempotent events. Keep current `Order` shipment fields for backward compatibility; define parent shipment status as a documented aggregate. |
| Line lifecycle/adjustment records | **RECOMMENDED:** add repeatable order-line or vendor-group cancellation/return/refund requests with quantity, reason, policy snapshot, status transitions, decision actors, received/restocked state and financial outcome. Enforce cumulative accepted/returned/cancelled quantity no greater than ordered quantity under a row lock/serializable transaction. Preserve current legacy request models for existing orders or provide a tested compatibility adapter. |
| `VendorLegalProfile` / invoice snapshots | **RECOMMENDED:** version seller legal/tax identity and address; snapshot the seller/invoice issuer identity on each relevant order/invoice. Keep legal identity and KYC data access-controlled. Exact invoice/document model depends on the approved tax policy. |
| `VendorCommissionRule` / `OrderItemCommissionSnapshot` | **RECOMMENDED:** immutable, effective-dated rule versions and one line-level snapshot of rule ID/version, eligible base, discount/tax treatment, currency, rate, rounding and result. Never recalculate historical snapshots after a policy change. |
| `MarketplaceLedgerAccount` | **RECOMMENDED:** explicit account owner/legal entity, account type and currency; model clearing, seller payable, platform commission, tax payable, refund liability, payout-in-transit, reserves, fees and suspense as approved by an accountant. |
| `MarketplaceLedgerTransaction` / `MarketplaceLedgerEntry` | **RECOMMENDED:** unique source-event/idempotency key; entries with non-negative exact amounts and debit/credit direction; balanced per currency/legal entity in one database transaction. Restrict app DB-role `UPDATE`/`DELETE` on posted entries and correct via reversal transactions. Add database constraints/triggers where cross-row invariants require them; app-level “append-only” wording alone is not enforcement. |
| `VendorPayout` / allocations / transfer attempts | **RECOMMENDED:** payout batch, reserved payable allocations, maker/checker approvals, destination reference/version, idempotency key, external transfer attempts/references, outcome evidence and reconciliation state. Prevent concurrent over-reservation; never infer “paid” from request/approval alone. |
| Marketplace audit and domain outbox | **RECOMMENDED:** append-only audit entries for permissions, vendor state, rules, adjustments and payouts. Add a transactional generic marketplace outbox for seller events; do not reuse the payment-attempt-specific `PaymentOutboxEvent` without a separate approved redesign. |

**VERIFIED relationship constraints to preserve:** `OrderItem` already relates to `Order` and product/variant; `ReturnRequestItem` has composite order/item relations; `StockMovement` has a unique idempotency key. **RECOMMENDED:** extend this pattern for `OrderItem` → `VendorOrder` consistency and order-line lifecycle events.

**UNVERIFIED data assumptions:** no production data was queried. The platform-seller backfill must verify every current product, variant, stock movement and historical order before assigning ownership. Historical first-party orders must not create retroactive third-party commission liabilities.

### 25.8. Checkout, commission, ledger and payout workflow

1. **Cart validation — RECOMMENDED:** reload each product/variant and active vendor from the server; verify sellable/moderated status, current price, tax, inventory and destination eligibility. Ignore client amounts, vendor IDs and commission values.
2. **Allocation — OWNER DECISION REQUIRED:** define coupon eligibility, vendor/platform-funded discount attribution, threshold shipping, express shipping, COD fee, tax and rounding. **RECOMMENDED safe default:** no marketplace order is enabled until line/group allocations sum exactly to the parent total in integer paise/exact decimal arithmetic and policies are approved.
3. **Atomic order creation — RECOMMENDED:** within a database transaction, use one customer-scoped idempotency key for the parent checkout; create the parent, one seller group per vendor, immutable item/legal/tax/commission snapshots, stock reservations, coupon usage and per-group shipping allocations. Conditional stock updates/locks and unique constraints must prevent concurrent oversell or duplicate groups. The parent total must reconcile to all children and charges.
4. **Customer collection — VERIFIED existing / RECOMMENDED preserve:** keep one payment attempt for the parent order, not a separate charge per seller. Current checkout request id and payment-attempt protections are useful but do not establish a provider-side idempotency guarantee. If a provider POST outcome is unknown, retain a reconciliation state and do not blindly create/charge again.
5. **Failed/expired payment — RECOMMENDED:** define retry eligibility and release stock/coupon reservations exactly once after confirmed failure/expiry; keep uncertain provider outcomes reserved or manually reconciled. A retry must reuse or safely replace a known payment operation without duplicate parent orders, vendor groups, captures or ledger postings.
6. **Commission snapshot — RECOMMENDED / OWNER DECISION REQUIRED:** record the effective rule version, order-line basis, allocation, tax treatment and rate at checkout. Do not settle commission from a mutable future rule. The owner/accountant must approve whether GST, discounts, shipping, COD, payment fees and returns are included. Commission calculation is not itself a ledger posting or payout.
7. **Ledger posting — RECOMMENDED:** after verified capture (or reconciled COD remittance) and the approved fulfillment/return eligibility milestone, post balanced transactions across clearing, seller payable, platform revenue, tax/refund/fee/reserve accounts. Use one immutable source key per event and currency; reconcile totals against parent payments, orders, refunds and courier evidence. UVS Prime's platform-owned sales should not create a commission payable to itself.
8. **Partial cancellation/return/refund — VERIFIED gap / RECOMMENDED:** current models allow only one parent cancellation and one return request per order. Add repeatable line/group lifecycle events with cumulative quantity/amount limits, item-specific refund allocation, stock restock decision, ledger reversal and parent aggregate state. Provider refund execution remains out of scope until separately approved; current `RefundReview` approval is not proof money moved.
9. **Settlement/payout — RECOMMENDED:** make funds available only after payment/COD reconciliation, shipment/fulfillment, return/dispute hold and approved reserve policy. Atomically reserve payable ledger lots; require maker/checker and verified beneficiary changes; use manual payouts first. Record external reference/evidence and reconcile success/failure. An uncertain transfer is not automatically retried and is never displayed as paid without evidence.
10. **Notifications/reports — RECOMMENDED:** create seller-group outbox events transactionally with state changes, with idempotent fan-out and no cross-vendor PII. Parent customer notifications should summarize the customer order without implying every seller parcel has the same status. Generic vendor events need a supported worker; current payment outbox is not sufficient.

### 25.9. Subdomain, authentication and deployment architecture

- **VERIFIED:** the repository has one path-based SPA, one Vercel static/API configuration, a `/api` default, exact HTTPS-origin CORS configuration, and no repository evidence of custom-domain assignments. Hostinger evidence is SMTP-only. The API uses bearer auth; localStorage is used by the existing frontend.
- **RECOMMENDED:** retain `www.uvsprime.in` for the customer marketplace; alias `admin.uvsprime.in` to the existing app only if the actual host confirms it; serve the unchanged existing Admin pages at `/admin`; deploy `seller.uvsprime.in` as a separate frontend against the same backend/database. Keep public seller stores, if approved, on canonical `www` paths such as `/stores/{slug}`.
- **RECOMMENDED:** put marketplace management on a distinct `admin.uvsprime.in/marketplace/*` namespace and a separately mounted `/api/marketplace-admin/**` route guarded by explicit grants. Existing `/admin/**`, `ADMIN_NAVIGATION`, and `/api/admin/**` stay unchanged. A domain alias or `noindex` does not provide authorization.
- **RECOMMENDED:** use exact HTTPS CORS origins only where calls are cross-origin. Do not add a wildcard or broad `Domain=.uvsprime.in` cookie. Prefer a verified same-origin seller BFF and host-only `Secure`, `HttpOnly`, `__Host-` cookie with CSRF protection; current API does not accept such cookies, so this needs separate design. Keep all existing customer/Admin auth unchanged.
- **RECOMMENDED:** apply static CSP/security headers independently from API Helmet. Use `noindex` for private portals but continue server auth. Keep KYC/payout files private.
- **UNVERIFIED:** Vercel custom domains/rewrites, Hostinger web/API hosting, DNS targets, TLS issuance/renewal, staging domains, provider callback URLs, upload limits, proxy IP/rate-limit behavior and worker hosting.
- **OWNER DECISION REQUIRED:** approve the seller session/BFF design, whether management UI is separately routed or an additive route, the exact production/staging origins, and any domain/path redirection. No DNS/hosting change was made.

### 25.10. Migration and rollback strategy

1. **OWNER DECISION REQUIRED:** approve scope, owner identity, financial/legal rules and target environment before any database inventory or migration work.
2. **UNVERIFIED prerequisite:** an authorized read-only inventory must establish current product/order/variant ownership, migration state, database roles/RLS, backups and recovery evidence. Do not assume repository migrations equal deployed state.
3. **RECOMMENDED expand phase:** add nullable owner/group references and new tables/indexes first; keep all old columns/routes. Create one stable UVS Prime platform seller only through an approved repeatable operation.
4. **RECOMMENDED backfill:** batch-map verified legacy products/variants/stock to the platform seller; optionally create legacy seller groups without changing order IDs, amounts, statuses, payment evidence or shipment fields. Do not create historical commission entries.
5. **RECOMMENDED compatibility gate:** deploy code that handles legacy rows and new rows; prevent older application versions from creating unowned products during mixed deployment. Validate counts/orphans and financial totals before adding `NOT NULL`/constraints.
6. **RECOMMENDED staged enablement:** shadow-compute seller allocations and ledger entries, reconcile them against source totals, then enable vendor-facing actions with flags and synthetic/staging data. Payouts remain disabled until ledger and legal review pass.
7. **RECOMMENDED rollback:** disable new portal/marketplace writes and revert isolated frontends; retain additive schema, order groups, audit and financial evidence. Do not delete ledger entries or vendor history. If payouts/financial postings exist, use compensating postings/forward reconciliation, not destructive rollback.
8. **UNVERIFIED deployment dependency:** separately establish/monitor the worker and test any Vercel/host routing. No staging, migration, database connection, DNS change or deployment occurred in this review.

### 25.11. Required automated tests and security tests

- **RECOMMENDED Admin regression:** run the unchanged existing Playwright/backend suites and assert every current Admin route, navigation entry/order/label, component workflow, authorization result and `/api/admin/**` contract. The previously recorded 571 Playwright and 354 database-independent backend counts are historical baseline results; they were not rerun for this documentation review.
- **RECOMMENDED permission matrix:** Marketplace Owner, operator, existing admin with/without `paymentReconciliationEnabled`, ordinary customer, vendor owner/staff, pending applicant, suspended vendor and revoked membership across every new endpoint.
- **RECOMMENDED isolation/IDOR:** two or more synthetic vendors; alter every vendor/product/variant/order/group/item/stock/upload/payout ID, filter, parent reference, pagination, export and nested write. Assert no data disclosure, counts or side effects.
- **RECOMMENDED checkout/idempotency:** duplicate request replay, concurrent checkout, stock contention, coupon limits, provider timeout/unknown outcome, failed/expired payment, retries, one parent payment, exact parent-child totals and atomic rollback.
- **RECOMMENDED lifecycle:** multiple partial returns/cancellations on one order, cumulative quantity bounds, concurrent requests, repeated refund event, item-level stock restock, partial ledger reversal and parent-order aggregate consistency.
- **RECOMMENDED money/accounting:** integer/decimal boundaries, largest-remainder allocations, GST/discount/shipping treatment, commission effective-date snapshots, no historical recalculation, balanced debits/credits per legal entity/currency, append-only enforcement, correction reversals and rebuildable balances.
- **RECOMMENDED payout:** concurrent reservations/overdraw prevention, dual approval, self-approval denial, destination change/cooldown, duplicate transfer reference, ambiguous success/failure, reconciliation and evidence required before “paid”.
- **RECOMMENDED tax/invoice:** approved seller profiles, invoice issuer/numbering, GSTIN/HSN/place-of-supply cases, inter/intra-state behavior, discount/shipping allocation, seller-level invoices, credit notes and parent customer statement. Expected behavior must be supplied by an accountant/legal owner before tests are authored.
- **RECOMMENDED RLS:** disposable local/staging database only; test under the actual non-owner/non-`BYPASSRLS` app role, default-deny behavior, explicit tenant policies, `FORCE RLS` where intended, Prisma transaction-local context, pooled-connection reuse and admin/service separation.
- **RECOMMENDED notification/worker:** seller-specific event fan-out, PII minimization, transaction/outbox atomicity, duplicates/retries, provider-unknown outcomes, lease loss and worker outage/recovery.
- **RECOMMENDED portal/browser:** direct deep-link refresh, all three host origins, allowed/denied CORS preflight, cookie scope/CSRF/logout/revocation, CSP, `noindex`, accessible responsive seller UI, public/private SEO separation, and inability to reach protected content without server authorization.
- **RECOMMENDED test safety:** deterministic fake providers and synthetic users/orders; no production or shared customer database, real payment/refund/payout, or live notification in automated tests.

### 25.12. Phased implementation roadmap with dependencies

| Phase | Deliverable | Dependency and exit condition |
|---|---|---|
| 0. Owner decisions and evidence | Confirm owner identity, hosting/DNS facts, business model, legal entity, seller terms and operational owners. | Explicit owner approval; external checks read-only and staged. |
| 1. Threat model and domain model | Freeze actor/permission matrix, order/line state machines, partial lifecycle, money/ledger model, RLS strategy and API boundaries. | Security, finance/accounting and tax/legal review; resolve `/api/marketplace-admin` versus nested admin route. |
| 2. Identity, ownership and migration design | Finalize vendor, membership, owner grants, audit, first-party mapping, data constraints and rollback rehearsal. | Phase 1; verified legacy data and database role/backup facts. No migration until separately authorized. |
| 3. Vendor onboarding/catalog/inventory | Application review, scoped membership, product ownership/moderation, variants, stock and private document storage. | Phases 1-2; cross-vendor tests pass. |
| 4. Parent/seller checkout and payment compatibility | Parent + VendorOrder/line groups, checkout allocations, stock/coupon handling, aggregate states and payment reconciliation. | Phases 1-3; owner approves coupon/shipping/tax/COD allocation; old customer order API remains compatible. |
| 5. Fulfillment, cancellation, return, invoice and notifications | Vendor shipments, repeated line lifecycle, legal invoice design, privacy-safe generic outbox and worker operations. | Phase 4; carrier, COD, tax/legal and worker capability verified. |
| 6. Commission, ledger and seller reports | Effective rules, immutable snapshots, chart of accounts, balanced postings, reversals, reconciliation and read-only statements. | Phase 5; signed-off financial policy and independent accounting review. |
| 7. Payout controls | Manual payout request/reservation/dual approval/evidence and reconciliation; automated providers remain out of scope absent new approval. | Phase 6; KYC/beneficiary controls, no unresolved ledger discrepancies. |
| 8. Portal and host staging | Seller app, `www`/`admin` aliases/path isolation, session model, static headers, CORS, callbacks and rollback rehearsal. | Hosting owner confirms capabilities; all external origins and staging boundaries verified. |
| 9. Launch-readiness gate | Full existing regression, vendor security/accounting suites, backup/restore and runbooks/monitoring. | All previous exits; separate owner approval for production data, hosting and integrations. |

### 25.13. Decisions requiring explicit business-owner approval

1. **OWNER APPROVED — Phase 1 business decision only; no implementation authorization — Marketplace ownership:** the original business owner is the single Primary Marketplace Owner; delegation is explicit, limited and auditable. Account binding, bootstrap and recovery remain implementation prerequisites.
2. **OWNER APPROVED — Phase 1 business decision only; no implementation authorization — Existing Admin boundary:** preserve current Admin behavior; marketplace management has a separate permission boundary. An owner who needs the legacy dashboard must separately satisfy its existing admin authorization; no admin receives marketplace access automatically.
3. **RECOMMENDED; implementation authorization still required — API namespace:** use a separately authorized marketplace API boundary outside the legacy `/api/admin/**` middleware where practical. The exact prefix/router structure is a technical choice; preserve the approved separation and all existing endpoints.
4. **OWNER APPROVED in part — Phase 1 business decision only; no implementation authorization — Identity/team:** existing identity may be reused only when safely compatible, with independently approved, revocable, audited Vendor Membership; a customer account alone grants no vendor authority. Team roles, invitations, recovery, MFA and session policy remain pending in the relevant decisions.
5. **OWNER DECISION REQUIRED — Seller verification/legal:** acceptable KYC, seller agreement, prohibited products, document retention, appeals, suspension and owner-of-record obligations.
6. **OWNER DECISION REQUIRED — Money/commission:** eligible base, rate precedence, discount funding, GST, shipping, COD, payment fees, reserves, refunds, chargebacks, negative seller balances and first-party commission treatment. Safe default: no marketplace sales/settlement until approved rule snapshots and ledger reconciliation exist.
7. **OWNER DECISION REQUIRED — Order/lifecycle:** multiple partial cancel/return windows, seller response roles, customer remedies, returned-stock condition, replacement, parent/order status aggregation and refund service authority.
8. **OWNER DECISION REQUIRED — Shipping/COD:** seller/marketplace shipping liability, pickup locations, package splitting, free-shipping thresholds, COD collection/remittance proof, lost/damaged parcel and return freight.
9. **OWNER DECISION REQUIRED — GST/invoice:** seller vs marketplace invoice issuer, seller legal identity/GSTIN/HSN, tax geography, discount/shipping allocations, numbering, credit notes and statutory reporting. Safe default: only internal/preview statements until qualified Indian tax/legal approval.
10. **OWNER DECISION REQUIRED — Payout:** manual vs provider, schedule, threshold, holds, beneficiary verification, destination-change cooldown, failed/ambiguous transfer and evidence retention. **OWNER APPROVED in part — Phase 1 business decision only; no implementation authorization:** maker-checker separation, independent reconciliation, and no payout approval by the same person who prepared the batch; if an independent approver is unavailable, the batch remains pending. No automatic transfer is approved.
11. **OWNER DECISION REQUIRED — Currency/region:** safe initial default is INR-only because current payment and commerce flows are INR-specific; expanding currencies requires explicit rounding, exchange, ledger and provider policy.
12. **OWNER DECISION REQUIRED — Hosting/domains/session:** actual provider/projects, custom-domain aliases, isolated `/marketplace` routing, seller BFF/cookie approach, production/staging origins, DNS/TLS and rollback. These remain **UNVERIFIED** until the authorized hosting owner checks them.
13. **OWNER DECISION REQUIRED — RLS and operations:** verify current database connection role and decide whether vendor-table RLS is required; choose persistent worker, rate-limit store, monitoring and restore objectives.
14. **OWNER DECISION REQUIRED — Public storefront:** public seller page content, moderation, canonical path and whether seller logos/contact details are indexable. Private seller/admin files and data remain private regardless.

### 25.14. Final readiness verdict

**NOT READY — not ready to begin implementation planning as an executable specification.**

- **VERIFIED:** the repository provides a useful foundation (single parent checkout/order, product/variant stock control, persisted payment attempts, exact event matching, customer/admin authentication, and existing Admin workflows), but has no marketplace ownership, vendor authorization, suborders, commission ledger or payout implementation.
- **VERIFIED:** current return/cancellation constraints do not support repeated partial seller-group lifecycle operations; current invoice/GST outputs do not establish seller tax-invoice correctness; the current payment outbox is not a generic marketplace outbox.
- **UNVERIFIED:** production database/RLS role, hosting/domain aliases, seller-path routing, TLS, callback settings, media policies, worker execution and carrier/payment account behavior.
- **OWNER APPROVED — Phase 1 business decision only; no implementation authorization:** Primary Marketplace Owner identity/authority, separate existing-Admin boundary, independently approved/revocable/audited Vendor Membership, and payout maker-checker separation. **OWNER DECISION REQUIRED:** remaining seller eligibility, commission/tax/discount/shipping rules, invoice issuer, return/refund policy, COD reconciliation, payout method/timing/thresholds and portal session architecture.
- **RECOMMENDED:** approve this review as an architecture discovery baseline only. Resolve the listed decisions, validate external deployment/database facts under separate authorization, then prepare a detailed implementation specification and threat model for owner review.

Implementation remains unauthorized. No application source, API, Prisma schema/migration, database, Admin Dashboard, authentication, payment integration, DNS, hosting, deployment or external configuration was changed as part of this review.

## 26. Professional Marketplace Operating Model and Governance

This section combines recommended professional operating defaults with the Phase 1 business decisions explicitly marked **OWNER APPROVED**. Approval applies only to those stated business decisions; it does not mean they are implemented or authorize changes. Other recommendations remain unapproved. **VERIFIED** labels describe only current repository evidence. No legal or regulatory compliance is claimed; applicable requirements must be verified by qualified advisors.

### 26.1. Business roles and responsibility matrix

| Role | Responsibilities and authority |
|---|---|
| Marketplace platform / UVS Prime | **RECOMMENDED** — UVS Prime owns and operates the marketplace platform, customer storefront, marketplace policies and platform-level oversight. The platform is not automatically the legal seller or invoice issuer for every third-party transaction; that depends on approved business and tax policy. |
| Original business owner / Marketplace Owner | **OWNER APPROVED — Phase 1 business decision:** the original business owner is UVS Prime's primary Marketplace Owner with dedicated governance permissions. Delegation is limited, explicit and auditable; implementation and provisioning are not authorized. Keep payout approval as a separate financial permission. |
| Existing Administrator | **VERIFIED** — Existing administrators use the current `admin` role and existing Admin Dashboard/API authorization; a narrow payment-reconciliation permission exists for selected actions. **OWNER APPROVED — Phase 1 business decision:** preserve the existing dashboard, permissions and workflows; no existing admin automatically receives marketplace-owner or financial privileges. |
| Marketplace Operations Reviewer | **RECOMMENDED** — Review applications, verification status, listing exceptions and vendor lifecycle cases only within assigned scopes. Cannot approve their own application, grant themselves permissions, change financial policy or release a payout they prepared. |
| Marketplace Finance Maker | **RECOMMENDED** — Prepare commission-policy changes, payout batches, reconciliations and documented ledger adjustment proposals. Cannot approve their own sensitive financial action or create arbitrary ledger postings. |
| Marketplace Finance Approver / Reconciler | **RECOMMENDED** — Independently review and approve/reject eligible payout batches or adjustments, and reconcile external evidence. This is a distinct grant; marketplace-owner or legacy-admin status alone does not imply it. |
| Vendor Owner / Vendor Team | **RECOMMENDED** — Manage only the approved vendor's profile, products, inventory, fulfillment, permitted team access and own statements/payout requests, according to least-privilege team roles. |
| Customer / Public visitor | **VERIFIED** — Existing customer and public storefront access is present. **RECOMMENDED** — Preserve it; customers retain their own order/payment access and public visitors see only approved public listings/stores. Neither role receives vendor or marketplace-management access. |

### 26.2. Vendor onboarding lifecycle

**RECOMMENDED lifecycle:** support both invitation-based onboarding and public vendor applications. An invitation is an onboarding channel, not an approval or a bypass of verification.

1. **RECOMMENDED — Invited or applicant:** record inviter/source when applicable, applicant identity, vendor business profile and consent to the applicable terms. Public applicants receive only their own application status and permitted editing capability.
2. **RECOMMENDED — Submitted / pending review:** validate required fields server-side, assign a case/reference, rate-limit submissions and route only to authorized reviewers. Keep applications and documents private.
3. **RECOMMENDED — Under review / information requested:** record reviewer, requested evidence, reason and timestamps. Applicant resubmission returns to review; it does not self-approve or activate selling.
4. **RECOMMENDED — Approved, not yet sell-enabled:** create/activate the vendor and initial owner membership only after required approvals and policy checks. Complete seller agreement, business/tax verification and payout-readiness gates as required by the approved policy. Approval does not automatically publish any product.
5. **RECOMMENDED — Active:** permit only approved operations. Product listing approval/moderation remains distinct from vendor approval.
6. **RECOMMENDED — Rejected / appeal:** record reason and reviewer. Permit appeal or resubmission only under an owner-approved policy; a new application must not erase prior audit history.
7. **RECOMMENDED — Suspended:** restrict new selling and the specific risky capabilities defined by policy; preserve customer obligations, historical orders, evidence and accounting. Apply holds only under an approved, documented rule and never silently erase earned or disputed amounts.
8. **RECOMMENDED — Reactivated / closed:** reactivation requires an authorized review, resolved suspension cause and audited decision. Closure/deactivation is soft; retain legally and operationally required history under an approved retention schedule.

**VERIFIED** — No invitation-based onboarding, vendor application, approval/suspension state machine or seller membership currently exists in the inspected repository. **OWNER DECISION REQUIRED** — applicant eligibility, invitation authority, review SLA, appeals, suspension triggers, seller agreement and the exact gates for sell-enabled status.

### 26.3. Vendor verification and approval workflow

- **RECOMMENDED** — Use a configurable, versioned verification policy with risk-based requirements and statuses such as `not_started`, `pending`, `needs_information`, `verified`, `rejected` and `expired`. These are proposed statuses, not current schema values.
- **RECOMMENDED** — Review business identity, authorized representative, business address, relevant tax identifiers and payout beneficiary only to the level necessary for the approved seller type, geography, transaction risk and applicable law. Separate identity verification from product moderation and payout readiness.
- **RECOMMENDED** — Collect the minimum necessary evidence; do not request or retain sensitive documents without a defined purpose, access policy, retention period and deletion/expiry process. Prefer recording verification result, reference and expiry over retaining duplicate raw documents where legally and operationally suitable.
- **RECOMMENDED** — Store any approved documents in private, access-controlled storage; restrict access to assigned reviewers, log every sensitive view/download, encrypt in transit/at rest as supported, and prohibit public URLs. Applicant/vendor-supplied status is never proof of verification.
- **RECOMMENDED** — Require a reviewer different from the applicant/vendor member for approval. Use a second reviewer for high-risk or exception cases, configurable by policy. Record decision, reviewer, timestamp, reason, policy version and evidence reference.
- **UNVERIFIED** — No KYC provider, verification method, legal entity requirements, document storage policy, retention rule or applicable jurisdiction-specific obligation has been confirmed.
- **OWNER DECISION REQUIRED** — Approve verification tiers, required fields/documents, accepted verification methods, exception/escalation path, retention/deletion schedule and whether any third-party verification provider may be used. Obtain qualified legal/privacy advice; this plan does not assert compliance.

### 26.4. Marketplace Owner permissions

**OWNER APPROVED — Phase 1 business decision:** UVS Prime has one primary Marketplace Owner with dedicated marketplace governance permissions; delegation is explicit, limited and auditable, and existing admins receive no automatic marketplace authority. The following capability details remain **RECOMMENDED** design and are not implementation approval. Keep them separate from existing Admin Dashboard authorization and enforce each permission server-side.

| Capability | Recommended boundary |
|---|---|
| Marketplace-wide vendor management | **RECOMMENDED** — View all vendor/application states; approve, reject, suspend and reactivate within policy; view verification outcomes and scoped evidence. High-risk decisions may require independent review. |
| Marketplace-wide catalog and order oversight | **RECOMMENDED** — Review approved-product status, marketplace-wide order/sales metrics and operational exceptions. Customer data remains purpose-limited; sensitive fields are exposed only when needed and logged. |
| Commission policy management | **RECOMMENDED** — Create/version/effectively date policy changes, preview their effect and approve publication under maker/checker controls. Existing order-item snapshots are immutable and never recalculated. |
| Marketplace finance visibility | **RECOMMENDED** — Review marketplace revenue, vendor payable liabilities, holds, reconciliation exceptions and payout history from ledger-backed reports. A display balance is a projection, not the accounting authority. |
| Payout approval | **RECOMMENDED** — Require a separate `payout_approve` permission. A Marketplace Owner may hold it only by an explicit grant; they must not approve a batch they prepared. Large or exceptional payouts may require a second approver. |
| Audit history and delegation | **RECOMMENDED** — Read immutable marketplace audit events; grant/revoke scoped marketplace permissions through a controlled and logged process. Owner transfer, recovery and emergency access require separately approved safeguards. |
| Prohibited actions | **RECOMMENDED** — No direct editing/deletion of posted ledger entries, silent modification of historical commission snapshots, access by changing a UI route, or unlogged vendor impersonation. Corrections use authorized compensating entries. |

**VERIFIED** — The repository has no general marketplace permission system or marketplace-owner record. Existing `UserRole.admin` is not a substitute. **OWNER APPROVED — Phase 1 business decision:** the original business owner is the primary Marketplace Owner, with limited, explicit and auditable delegation. **OWNER DECISION REQUIRED** — implementation bootstrap/recovery details, exact delegated scopes and limits, and who receives the separate payout permission.

### 26.5. Vendor permissions

**OWNER APPROVED — Phase 1 business decision:** use the existing user identity where safely compatible, with independently approved, revocable and audited Vendor Membership records and least-privilege vendor roles. Customer identity alone grants no vendor authority. Cross-subdomain session compatibility remains subject to security review.

**RECOMMENDED implementation control** — Every vendor action is authorized by authenticated identity plus an active server-side `VendorMembership`; the vendor identifier supplied by a browser is never proof of access.

| Vendor capability | Allowed scope and restrictions |
|---|---|
| Business profile and team | **RECOMMENDED** — Read/update only permitted fields of the vendor's own profile; invite/revoke only approved team roles within that vendor. Owner/legal/verification changes may require re-review. |
| Products and inventory | **RECOMMENDED** — Create/edit own-vendor listings and variants within policy; submit for moderation; view/update own stock. Cannot assign/reassign ownership, alter another seller's listing or bypass publication approval. |
| Orders and fulfillment | **RECOMMENDED** — Access only the vendor's own seller-order groups and minimum customer information required to fulfill them; update only permitted fulfillment transitions. Cannot read sibling-vendor lines or alter parent payment/refund totals. |
| Sales, commission and balances | **RECOMMENDED** — View own statements, immutable commission snapshots, ledger-derived payable/held/available/reserved/paid summaries and reconciliation status. Cannot change rates, snapshots, ledger entries or another vendor's reports. |
| Payout requests | **RECOMMENDED** — Request payout against the vendor's own eligible payable amount and view own payout history. Cannot approve, execute, mark paid, change verified beneficiary without controls or create a ledger entry. |
| Application/suspension | **RECOMMENDED** — View own status, submit permitted evidence and appeal according to policy. Pending/rejected/suspended membership grants no selling or unrelated financial access. |

**VERIFIED** — No vendor API or membership exists in the current repository. **RECOMMENDED** — Repeat authorization checks on every request (or through a revocation-safe mechanism); apply the same scope to nested relations, search, counts, exports, uploads and background jobs. Frontend hiding is only presentation, never authorization.

### 26.6. Separation of duties

- **OWNER APPROVED — Phase 1 business decision:** use maker-checker for payouts; the preparer cannot approve the same batch; execution and reconciliation are separately recorded; if no independent authorized approver is available, the payout remains pending. This does not authorize automatic vendor transfers or implementation.
- **RECOMMENDED** — Separate applicant/vendor, application reviewer and final approver for vendor activation; no self-approval. Apply risk-based second review for exceptions and reactivation after serious suspension.
- **RECOMMENDED** — Separate commission-policy author from approver. Show a versioned impact preview, effective time and affected vendor/order scope; preserve prior policy and immutable order snapshots.
- **RECOMMENDED** — Separate payout maker, payout approver, transfer executor where applicable, and reconciler. A person cannot approve their own payout request or attest their own external settlement evidence.
- **RECOMMENDED** — Require independent review for manual ledger adjustments, write-offs, reserve releases, high-value payouts and beneficiary changes. Use transaction limits and escalation thresholds set by the owner.
- **RECOMMENDED** — Apply a beneficiary-change hold/cooldown and independent verification before payouts to a changed destination. Do not allow vendor profile editors to bypass payout verification.
- **RECOMMENDED** — Provide a time-limited, reason-coded break-glass path only if operationally necessary; notify the owner, log all actions and require post-event independent review.
- **OWNER DECISION REQUIRED** — Set monetary thresholds, number of approvers, exceptions and staffing/coverage model. The maker-checker business policy is **OWNER APPROVED — Phase 1 business decision only; no implementation authorization**; no current capability is implied.

### 26.7. Commission and financial governance

- **RECOMMENDED** — Freeze an immutable commission snapshot for every order item using an effective-dated rule version, defined eligible base, approved discount/tax/shipping treatment, currency, rounding method and calculated amount. Later policy changes apply only to eligible future orders.
- **OWNER DECISION REQUIRED** — Approve commission rates and precedence, eligible base, GST/tax treatment, platform/vendor-funded promotions, order discounts, shipping/COD charges, payment-provider fees, cancellation/return reversals, chargebacks, reserves and negative seller balances. The example/defaults in earlier sections are proposals only.
- **RECOMMENDED** — Use exact decimal/minor-unit arithmetic and deterministic allocation so item, seller-group and parent totals reconcile. Do not use JavaScript floating-point calculations as a financial source of truth.
- **RECOMMENDED** — Use an append-only, double-entry ledger as the source of truth for seller liabilities and platform revenue. Enforce balanced postings, unique source-event idempotency, database-role restrictions against posted-entry updates/deletes and correction by compensating entries. A mutable `Vendor.balance` is not accounting evidence.
- **RECOMMENDED** — Separate customer collection, commission earning, vendor payable recognition, payable availability, payout reservation and confirmed external payment. Customer payment capture does not itself settle a vendor.
- **RECOMMENDED** — Reconcile online payment evidence, COD remittance, refunds/reversals, ledger postings and payout records on a scheduled basis. Provide a suspense/exception queue with owner, reason, age, resolution evidence and escalation; do not silently force totals to match.
- **UNVERIFIED** — No accounting policy/chart of accounts, commissioned fee basis, tax allocation, legal entity, provider settlement contract or production reconciliation evidence has been verified.
- **OWNER DECISION REQUIRED** — Obtain qualified accounting/tax/legal approval for financial statements, tax documents, seller liabilities, statutory reporting, retention and dispute treatment. This section does not claim regulatory compliance.

### 26.8. Payout approval and reconciliation

**RECOMMENDED payout lifecycle:** `requested` → `under_review` → `approved` or `rejected` → `reserved` → `execution_recorded` → `confirmed` or `failed`/`exception`. Exact state names are illustrative; every transition must have an authorized actor and evidence.

1. **RECOMMENDED** — Validate active vendor, verified payout destination, currency, holds, disputes and ledger-derived available payable funds.
2. **RECOMMENDED** — Atomically reserve eligible ledger lots; enforce unique payout request/idempotency keys and prevent concurrent requests from reserving the same funds.
3. **RECOMMENDED** — A maker submits the batch with vendor, amount, currency, allocations, destination reference/version and reason. A separately authorized checker approves/rejects; high-risk batches may require dual approval.
4. **RECOMMENDED** — Record execution separately from approval. Initially prefer controlled manual execution unless a separate provider integration is explicitly approved. Store only necessary masked destination references and external transaction evidence.
5. **RECOMMENDED** — Mark paid only after independently verified success and reconciliation to the external reference. An ambiguous timeout remains an exception for investigation; do not blindly retry or show paid.
6. **RECOMMENDED** — On confirmed failure, release the reservation through an idempotent compensating posting and retain failure evidence. Never delete or rewrite the original ledger event.
7. **RECOMMENDED** — Reconcile payout totals to ledger allocations, transfer evidence and vendor statements; route unmatched, duplicate, over-limit, stale or failed records to a monitored exception queue.

**VERIFIED** — No payout API/provider or vendor payable ledger currently exists. Existing Razorpay customer collection is separate, and current refund review does not itself transfer money. **OWNER APPROVED in part — Phase 1 business decision only; no implementation authorization** — maker-checker separation, independent reconciliation, and pending status when no independent approver is available. **OWNER DECISION REQUIRED** — payout schedule, minimum/maximum, hold/return windows, manual/provider method, approver assignments, beneficiary verification, failure handling and evidence retention. No payment or payout integration is authorized by this plan.

### 26.9. Security, authentication and audit requirements

- **RECOMMENDED least privilege** — Deny marketplace access by default; grant explicit, scoped, revocable permissions; separately authorize each API operation; prevent privilege inheritance from `UserRole.admin` or frontend route visibility.
- **RECOMMENDED strong authentication** — Require a suitably strong authentication policy for marketplace owners and finance approvers, including MFA and re-authentication/step-up for owner grants, commission changes, payout approvals and beneficiary changes. This is a future requirement, not a claim about current MFA support.
- **VERIFIED existing boundary** — Current application authentication is bearer-token/session based and existing customer/Admin flows are protected by their current behavior. Preserve them unchanged; design and approve any new portal/session mechanism separately.
- **RECOMMENDED session governance** — Support prompt revocation on user, membership, vendor or permission suspension; limit session lifetime for sensitive roles; protect recovery and redirect flows; do not introduce wildcard subdomain cookies or persistent long-lived seller secrets.
- **RECOMMENDED tenant isolation** — Derive vendor scope server-side for every query and asynchronous job; use database integrity constraints and test under multiple tenants. Treat RLS as additional defense-in-depth only after runtime DB role, pooling and policy behavior are verified.
- **RECOMMENDED administrative audit** — Record actor, effective permission, target vendor/entity, action, reason, request/correlation ID, timestamp, outcome and safe before/after details for approval, rejection, suspension, reactivation, access grants, rules, adjustments and payouts. Exclude passwords, tokens, full bank credentials and unnecessary sensitive documents.
- **RECOMMENDED audit integrity** — Make audit records append-only through database privileges/constraints and restricted service access; provide protected export/read access and monitor tampering/deletion attempts. Audit logs are not a substitute for balanced financial ledger entries.
- **RECOMMENDED sensitive-action confirmation** — Require explicit confirmation and a reason for high-impact actions; present amount/vendor/destination/effective date before final approval. Confirmation UX does not replace server-side permission checks or maker/checker.
- **RECOMMENDED privacy/retention** — Minimize vendor/customer PII and KYC collection, restrict purpose-based access, define configurable retention/deletion and legal holds, and audit sensitive document access. Apply private storage and short-lived authorized download links where appropriate.
- **UNVERIFIED** — Current MFA support, production session settings, deployed RLS role/policies, storage access rules, log immutability, retention schedules and legal basis have not been independently verified.
- **OWNER DECISION REQUIRED** — Approve MFA/step-up policy, session lifetimes, audit retention, privacy/data deletion rules, incident escalation and any external identity/KYC service. Obtain qualified legal/privacy review before making compliance claims.

### 26.10. Recommended implementation phases

Every phase below is **RECOMMENDED** and remains gated by separate owner approval; this document authorizes no implementation.

| Phase | Scope | Exit gate |
|---|---|---|
| 0. Governance and accountable ownership | **RECOMMENDED** — Bind the owner-approved Primary Marketplace Owner to a verified account through an explicitly authorized bootstrap/recovery procedure; define delegated scopes, finance approvers, operational owners and decision records. | Account binding and recovery are independently reviewed and authorized; existing Admin access remains separate. |
| 1. Business, legal and finance policy | **RECOMMENDED** — Decide onboarding/KYC, seller terms, product moderation, commissions, tax/invoices, discounts, returns, COD, payout and retention. | Qualified accounting/tax/legal input where applicable; no compliance assumption. |
| 2. Security and domain design | **RECOMMENDED** — Freeze role matrix, session/MFA/revocation model, vendor isolation, audit, separation of duties, API namespace and external-host facts. | Threat model and hosting/database-role verification complete under authorized, non-production procedures. |
| 3. Vendor onboarding and permissions | **RECOMMENDED** — Add invitation/application workflow, review/verification states, audit and server-enforced vendor memberships. | Cross-vendor authorization and self-approval denial tests pass. |
| 4. Catalog, inventory and fulfillment | **RECOMMENDED** — Add vendor-owned products, moderation, scoped inventory, seller order groups and minimal-data fulfillment. | Existing customer/Admin regressions pass; multi-vendor lifecycle and privacy tests pass. |
| 5. Commission and ledger | **RECOMMENDED** — Add effective-dated commission snapshots, balanced append-only postings, reversals, exception handling and reconciliation. | Finance/accounting sign-off; idempotency, concurrency and ledger-integrity tests pass. |
| 6. Payout governance | **RECOMMENDED** — Add request/reservation, separate approval, execution recording, evidence and reconciliation; initially manual if approved. | Maker/checker, duplicate prevention, destination controls and failure/ambiguous-outcome tests pass. |
| 7. Staging and operational readiness | **RECOMMENDED** — Validate security controls, monitoring, retention, support runbooks, rollback and separately hosted workers. | Owner-approved staging evidence and a distinct production go-live approval. |

### 26.11. Business decisions requiring explicit owner approval

Section 27 is the authoritative status register. The items below summarize the remaining business decisions; approved portions are explicitly identified and do not authorize implementation. Any paired safe default is **RECOMMENDED**, not an assumed decision.

1. **Marketplace ownership and delegation — OWNER APPROVED in part:** the original business owner is the single Primary Marketplace Owner, with dedicated marketplace governance permissions and explicit, limited, auditable delegation. **Still pending:** bootstrap/account binding, recovery/transfer safeguards and exact delegated scopes. Do not infer identity from email or legacy admin role.
2. **Existing Admin relationship — OWNER APPROVED:** preserve the existing Admin Dashboard and permission boundary; marketplace authority is separate and no existing admin receives it automatically. If the owner uses the legacy dashboard, the existing Admin authorization remains independently required.
3. **Payout approval authority — OWNER APPROVED in part:** use maker-checker; the preparer cannot approve the same batch; execution and reconciliation are separate; without an independent approver the payout remains pending. **Still pending:** assignment of approvers, staffing/coverage, limits and implementation details.
4. **Vendor eligibility/onboarding:** decide public application versus invitation eligibility, review SLA, required terms, appeals, rejection/reapplication and suspension/reactivation grounds. **RECOMMENDED default:** support both invitation and public application; neither bypasses review.
5. **KYC/business verification:** decide risk tiers, permitted evidence, reviewer requirements, exception handling and verification expiry. **RECOMMENDED default:** collect only necessary, policy-versioned evidence in private storage and seek qualified advice on applicable obligations.
6. **Retention/privacy:** decide KYC/customer-data purpose, retention/deletion periods, legal holds, document access and incident response. **RECOMMENDED default:** minimize data and retain only for defined, approved purposes.
7. **Vendor/team authority:** decide permitted vendor roles, number of team members, product moderation, staff visibility of customer data and suspension effects. **RECOMMENDED default:** vendor-scoped roles and minimum fulfillment data.
8. **Commission/financial policy:** decide rates, precedence, eligible base, discount funding, tax, shipping/COD/payment fees, refunds, chargebacks, reserves and negative balances. **RECOMMENDED default:** do not enable selling/settlement until immutable snapshots and ledger rules are approved and reconciled.
9. **Tax/invoice/legal obligations:** decide seller versus marketplace issuer, seller GST/business evidence, tax allocations, credit notes and statutory reporting with qualified Indian tax/legal advice. No compliance determination is made here.
10. **Payout operations:** decide cadence, limits, currency, method, beneficiary verification, hold period, approvals, execution evidence, failure/ambiguous transfer and reconciliation SLA. **RECOMMENDED default:** controlled manual payouts with independent approval and reconciliation before considering automation.
11. **Authentication/security:** decide MFA, step-up, session lifetime/revocation, break-glass, audit retention and monitoring thresholds. **RECOMMENDED default:** MFA and re-authentication for owner/finance-sensitive actions; preserve all existing customer/Admin auth behavior.
12. **Implementation and launch authority:** approve each phase and separately authorize any source/schema/database/hosting/provider work. **RECOMMENDED default:** remain documentation-only until the corresponding owner decision and release gate are recorded.

**Final status:** **VERIFIED** repository evidence supports the need for additive marketplace controls; **RECOMMENDED** operating defaults above define a professional baseline; vendor onboarding, permissions, audit, ledger and payouts remain unimplemented; legal requirements and external capabilities remain **UNVERIFIED**; owner decisions remain open. No legal/regulatory compliance is claimed.

## 27. Business Owner Decision Register — Final Approval Required

This is the single Business Owner Decision Register. The recommendations are not choices made on the owner's behalf. Decisions #1, #2, #3, and #14 retain their previously recorded policy-only approval. The owner has since confirmed limited directions within #7 and #13; these decisions are **APPROVED DIRECTION** only within the stated scope, with all remaining terms **PENDING OWNER APPROVAL**. The other 14 decisions—#4–#6, #8–#12, and #15–#20—remain **PENDING OWNER APPROVAL**. The #7/#13 clarification source is the owner's instruction dated 2026-11-16, “UVS PRIME — FINAL POLICY ALIGNMENT AND IMPLEMENTATION READINESS PREPARATION”; the original approval dates for #1–#3/#14 are not established in this repository. “Configurable later” means a value can be changed through an approved, audited policy; the governing rule and data model still need to be settled before dependent functionality is built. Legal, tax, privacy and accounting topics require qualified Indian professional verification; this register makes no compliance determination. All implementation remains **IMPLEMENTATION NOT AUTHORIZED**.

**Implications across the register:** **Financial** — commission, allocations, refunds, currency and payout choices determine seller liabilities and reconciliation. **Security** — owner/admin separation, vendor scoping, KYC access and session decisions determine who can see or change sensitive data. **Operational** — onboarding reviews, suspensions, fulfillment, payout exceptions, hosting and worker choices require accountable staff and runbooks. **Legal/accounting** — seller terms, KYC, privacy/retention, GST, invoices, refunds, payouts and reporting require qualified Indian legal, privacy, tax and accounting verification; none is declared compliant here.

| Decision | Recommended default | Reason | Must decide before implementation? | Owner approval status |
|---|---|---|---|---|
| #1 — Marketplace Owner identity and authority | Designate the original business owner as UVS Prime's one Primary Marketplace Owner with dedicated governance permissions; delegation is explicit, limited and auditable. | One accountable owner avoids ambiguity; limited, logged delegation reduces privilege creep and unauthorized access to seller/financial data. | Owner identity and authority are decided; implementation/bootstrap is separate. | **OWNER APPROVED — Phase 1 business decision only; no implementation authorization** |
| #2 — Existing Admin versus Marketplace Owner | Preserve existing Admin Dashboard, routes, navigation, APIs, authentication, permissions and workflows. Marketplace management uses a separate permission boundary and API authorization; no automatic marketplace privileges for admins. | Preserving the legacy boundary prevents weakening existing admin security and avoids implicit vendor/finance access. | Separation principle is decided; exact route structure and implementation remain subject to design/authorization. | **OWNER APPROVED — Phase 1 business decision only; no implementation authorization** |
| #3 — User identity and vendor membership | Reuse existing identity where safely compatible; require independently approved, revocable, audited Vendor Membership and least-privilege roles. Customer status alone grants no vendor access. | Explicit membership prevents role confusion and limits cross-vendor access; cross-subdomain session behavior still requires security review. | Membership approach is decided; session design and implementation remain separate. | **OWNER APPROVED — Phase 1 business decision only; no implementation authorization** |
| #4 — Vendor registration and onboarding | Support invitation and public applications through one gated review process; submission or invitation alone grants no vendor/selling access. | Consistent gates prevent invite bypass and uncontrolled self-activation; workflows, duplicates and appeals need a traceable state model. | Workflow before onboarding design; exact SLA/fields can be configured later. | **RECOMMENDATION PENDING OWNER APPROVAL** |
| #5 — Vendor eligibility, identity verification and KYC | Use risk-based verification, minimal necessary information, private storage and defined expiry/deletion; do not prescribe a universal document list. | Minimization lowers privacy/breach exposure while appropriate checks reduce fraud; requirements depend on seller type and law. | Policy before collecting evidence or enabling sales; exact evidence awaits Indian professional review. | **RECOMMENDATION PENDING OWNER APPROVAL** |
| #6 — Vendor approval, product moderation, suspension and reactivation | Keep vendor approval, product approval, account suspension and membership revocation distinct; require independent decisions, appeals and audit. | Separate controls limit unauthorized sales without erasing order/customer/financial history; fund restrictions require legal basis. | State boundaries and authority before lifecycle implementation; thresholds can be configured later. | **RECOMMENDATION PENDING OWNER APPROVAL** |
| #7 — Commission calculation | Preserve the owner-approved hybrid-model direction; centrally controlled category rules may be part of it; retain the original commission-rule snapshot for every order. | This supports seller transparency, disputes and reconciliation; the base affects platform revenue and seller liability. | Rates, categories, base, precedence, calculation, taxes, allocations, exceptions and rounding before checkout/ledger work. Any vendor-specific rate/exception requires a separately approved explicit workflow; none is approved. | **APPROVED DIRECTION** (hybrid direction and order snapshot only); remaining details **PENDING OWNER APPROVAL**; **IMPLEMENTATION NOT AUTHORIZED** |
| #8 — Discounts, shipping/COD allocation and rounding | Allocate discounts/fees deterministically at item/vendor level with exact parent-to-seller reconciliation and immutable snapshots. | Prevents seller under/overpayment and parent-total mismatches; allocations affect tax, commission and refund reversals. | Allocation rules before multi-vendor checkout; commercial amounts can be configured later. | **RECOMMENDATION PENDING OWNER APPROVAL** |
| #9 — GST and invoices | Do not assume marketplace operator, platform seller and third-party seller are the same tax/invoice entity; obtain qualified Indian CA/lawyer model. | Incorrect issuer/tax treatment risks financial reporting and statutory/customer issues; entity choice affects invoice and ledger design. | Resolve before tax/invoice implementation or issuing marketplace documents. | **RECOMMENDATION PENDING OWNER APPROVAL** |
| #10 — Shipping and COD | Preserve one parent customer order with seller-level fulfillment groups/packages; verify carrier split, tracking, pickup, COD remittance and return capability. | Unreconciled COD and unclear shipping responsibility create seller liability and customer-service risk; Shiprocket support is unverified. | Provider/policy facts before fulfillment integration; fee values can be configured after allocation rules. | **RECOMMENDATION PENDING OWNER APPROVAL** |
| #11 — Cancellation, returns, refunds and chargebacks | Add repeatable line-level lifecycle records and idempotent ledger reversals; keep refund approval distinct from actual provider refund execution. | Prevents duplicate refunds, stock errors and overpaid vendors; current parent-level lifecycle is insufficient for repeated partial events. | Lifecycle and accounting model before implementation; exact windows need owner/legal review. | **RECOMMENDATION PENDING OWNER APPROVAL** |
| #12 — Currency and initial launch region | Recommend INR-only launch, with explicit currency in financial data; treat international expansion as a separate approval. | Avoids exchange, tax, rounding and provider settlement complexity at launch. | Currency/region before ledger/checkout design; expansion can follow later. | **RECOMMENDATION PENDING OWNER APPROVAL** |
| #13 — Vendor payout timing, minimums and methods | Eligibility begins D+4 after a verified delivery timestamp, subject to return/refund/dispute/chargeback/COD-remittance and other applicable financial holds. Eligibility is not a payment promise. Frequency and any post-eligibility wait are Marketplace Owner-configurable; no fixed cadence or automatic transfer is approved. Changes must be effective-dated, audited, and prospective only. | Separating collection from eligibility and settlement limits duplicate/uncertain payment risk; provider capabilities remain unverified. | Verified delivery evidence, hold lifecycle, method, minimums/reserves, beneficiary controls, execution evidence, and reconciliation remain pending. | **APPROVED DIRECTION** (D+4 eligibility and stated constraints only); remaining terms **PENDING OWNER APPROVAL**; **IMPLEMENTATION NOT AUTHORIZED** |
| #14 — Payout approval and separation of duties | Use maker-checker; preparer cannot approve same batch; execution and reconciliation are separate; without an independent approver, payout remains pending. No automatic vendor transfer. | Independent review reduces fraud/duplicate settlement and prevents approval being misrepresented as payment. | Control is decided; implementation/transfer remains separately unauthorized. | **OWNER APPROVED — Phase 1 business decision only; no implementation authorization** |
| #15 — Privacy, personal data handling, retention and deletion | Minimize and purpose-limit data; scope access; define category-based retention, deletion and legal holds without inventing statutory periods. | Limits breach impact while preserving legitimate accounting, dispute and security evidence. | Data purposes/access before collection; retention periods after qualified professional review. | **RECOMMENDATION PENDING OWNER APPROVAL** |
| #16 — Authentication and subdomain session security | Preserve existing auth; design a separately reviewed seller session, revocation and strong authentication; do not assume cross-subdomain session sharing. | Session/cookie mistakes can cause CSRF, token exposure or privilege escalation; portals have distinct origins. | Session model before portal implementation; exact timeout/MFA controls can be configured within policy. | **RECOMMENDATION PENDING OWNER APPROVAL** |
| #17 — Hosting, domains and deployment | Preserve the current customer/Admin deployment; verify DNS, SSL, routes, API/CORS/callbacks, worker and rollback before staging. | Misrouting can break Admin or expose private pages; provider support is unverified. | Host/domain topology before staging/deployment, not before conceptual planning. | **RECOMMENDATION PENDING OWNER APPROVAL** |
| #18 — Database security, RLS and operations | Keep server-side vendor scoping mandatory; verify runtime DB role before RLS; plan workers, idempotent retries, monitoring and recovery. | Incorrect RLS can fail open or block access; unreliable background processing can lose/delay financial events. | DB role before RLS design; operational controls before financial processing/production. | **RECOMMENDATION PENDING OWNER APPROVAL** |
| #19 — Public vendor stores and SEO | Keep approved public stores on customer-facing canonical URLs; protect seller/admin portals and private files with server authorization. | Public pages help discovery but can leak personal/business details; `noindex` is not access control. | Public fields/canonical paths before indexing; details can be configured later. | **RECOMMENDATION PENDING OWNER APPROVAL** |
| #20 — Implementation and launch authorization | Gate each phase with separate scope, owner approval, preconditions, acceptance/security evidence and rollback plan. Planning is not implementation approval. | Prevents accidental changes to customer checkout, existing Admin, finance or production data. | Explicit owner authorization before each implementation or external-system activity. | **RECOMMENDATION PENDING OWNER APPROVAL** |

**Qualified-professional verification:** Indian tax/GST, invoicing, seller legal terms, KYC requirements, privacy/retention, payout and accounting treatment require appropriate qualified Indian legal, tax, privacy and accounting professionals. The recommended defaults above are not legal advice and do not establish compliance.

**Owner action:** decisions #1, #2, #3, and #14 retain their previously approved policy-only scope. The 2026-11-16 owner instruction adds only the limited #7 hybrid-model direction/order-snapshot requirement and #13 D+4 eligibility/hold/schedule constraints recorded above. The remaining parts of #7 and #13 and all of #4–#6, #8–#12, and #15–#20 are **PENDING OWNER APPROVAL**. Record future owner choices with source and date. No decision authorizes source/schema/database changes, authentication or payment changes, hosting/deployment, or implementation.

### 27.1. Detailed Policy Review for Decisions #4, #5, #6, and #15

The following profiles expand the corresponding rows in this single Decision Register; they are not a second register. Each status is **RECOMMENDATION PENDING OWNER APPROVAL**. No policy below is implemented or legally approved. Phase 1 approvals remain unchanged; they do not authorize implementation. Any statutory KYC, tax, privacy, recordkeeping or consumer-protection requirement must be confirmed by qualified Indian professionals.

#### 27.1.1. Decision #4 — Vendor onboarding: invitations and public applications

1. **Current status:** **RECOMMENDATION PENDING OWNER APPROVAL**.
2. **Recommended default:** support both invitations and public applications, using one application/review workflow. An invitation identifies the source but never bypasses eligibility, verification, approval or product moderation.
3. **Why this is professional:** both channels can expand supply, while one review path makes treatment consistent, auditable and less vulnerable to privileged invite shortcuts.
4. **Recommended lifecycle:** `invited` or `draft` → `submitted` → `under_review` ↔ `information_requested` → `approved_pending_activation` or `rejected`; applicants may `withdraw`. Resubmission creates a dated revision and returns to review without erasing prior decisions. A suspended seller is a vendor-account state, not an application state.
5. **Duplicate applications:** normalize and compare appropriate identifiers, flag likely duplicates for a reviewer, and link records only after review. Do not automatically reject based only on a shared email, address or business name; retain the decision trail and avoid merging personal records without a defined basis.
6. **Access and selling gate:** submission gives no vendor membership or access to products, orders or marketplace data. A pending applicant may access only their own application status and a restricted evidence-submission flow. Selling requires completed approval and verification gates, active vendor status, a separately approved/revocable membership, and applicable product approval. Vendor approval alone does not publish a product.
7. **Approval authority:** only the Marketplace Owner or a person with an explicit, limited, auditable delegated application-review permission may decide applications. The applicant/vendor member cannot approve their own application. Exceptions, appeals and high-risk cases should be escalated to the Owner or a separately designated reviewer. Existing Admin status alone grants no marketplace authority.
8. **Alternatives considered:** invitation-only is simpler but constrains supply and can create informal exceptions; instant public self-activation creates fraud and quality risk; separate invitation/public review systems create inconsistent controls. The recommended single process avoids these weaknesses.
9. **Security, privacy, operational and financial implications:** server-side authorization is required at every step; keep application evidence private and expose no order data before activation. Staff need review queues, duplicate resolution, appeal handling and response targets. Unverified sellers must not incur payable/payout status; approval is not proof of payout readiness. Define only necessary personal-data collection.
10. **Dependencies and professional review:** depends on the approved Marketplace Owner/delegation boundary, compatible identity and membership design, vendor verification policy, private document handling and seller terms. A qualified Indian lawyer/privacy professional should review eligibility, terms, appeals, applicant notices and data use before public applications open; no legal compliance is asserted.
11. **Exact owner confirmation and timing:** confirm whether public applications are open to all or invited cohorts, permitted seller types/regions, minimum application fields, reviewer/delegate roles, review SLA, duplicate escalation, appeal/resubmission rules, and the sell-enabled gates. The workflow and authority should be decided now before onboarding design; exact SLA and form fields may be configurable later. Public intake must wait until legal/privacy review and private evidence handling are ready.

#### 27.1.2. Decision #5 — Vendor eligibility, identity verification, and KYC

1. **Current status:** **RECOMMENDATION PENDING OWNER APPROVAL**.
2. **Recommended default:** use a risk-based, configurable verification policy that distinguishes individuals from registered businesses and asks only for information needed for a documented purpose. Do not assume every seller must upload every possible identity document, and do not select a KYC provider in this phase.
3. **Why this is professional:** a tiered process avoids both under-verification and indiscriminate document collection. Verification evidence and decisions should be traceable without keeping unnecessary copies of sensitive identity material.
4. **Recommended stages:** determine seller type and jurisdiction; collect minimum profile details; establish the purpose and policy tier; request only approved evidence; have an independent reviewer record result, evidence reference, date and expiry; allow `needs_information`, `rejected` and appeal outcomes; re-verify on policy-defined expiry, material business/ownership changes or documented risk triggers. A self-declared field is not a verified result.
5. **Minimum-information starting point:** business/display name, contact channel, seller type, operating address and an authorized representative may be needed for operations. Tax identifiers, formal registration evidence, beneficial-owner details and beneficiary matching should be requested only when the seller type, payout process or professionally confirmed law requires them. This is a design baseline, not a definitive document list.
6. **Pending/rejected restrictions:** pending verification may use only the restricted application/evidence flow; it cannot sell, publish products, access orders or request payouts. Rejected/incomplete cases receive only their own status and permitted resubmission/appeal path. Do not expose reviewer notes, fraud signals or another seller's information.
7. **Document security:** if documents are justified, store them in private storage separate from product media; use encryption in transit and at rest where supported, narrow reviewer/Owner access, access logging, least-privilege service access and defined expiry/deletion. Do not expose documents through public URLs, ordinary vendor APIs, product media or broad staff access. A vendor may see status and use a restricted submission channel, not obtain general document-bucket access.
8. **Alternatives considered:** require every applicant to submit a fixed stack of documents (unnecessary collection and access risk); rely only on self-attestation (weak assurance); use a third-party KYC provider (possible future option but introduces data-sharing, cost and vendor risk). No alternative is selected without owner and professional review.
9. **Security, privacy, operational and financial implications:** minimize identity theft exposure, segregate reviewers from vendors, log access and revoke access promptly. Operations need expiry reminders, manual exceptions, reviewer capacity and secure deletion. Verification status gates selling and payout readiness but is not itself proof of a legally valid seller or bank transfer. Do not copy complete documents into audit logs or support tickets.
10. **Dependencies and Indian professional review:** requires a confirmed seller/business model, application process, data-protection design, private storage and payout model. A qualified Indian lawyer/privacy professional must verify applicable collection, notice, purpose, access, retention and deletion obligations. An Indian CA/tax professional must identify which tax/business information is needed for the planned invoicing and settlement model. This document does not prescribe statutory KYC requirements or claim compliance.
11. **Exact owner confirmation and timing:** approve eligible seller categories, whether individuals and which business forms are accepted, verification tiers, minimum fields, accepted evidence/methods, reviewers, expiry/re-verification triggers, appeal path, and whether a provider may later be evaluated. Approve the risk-based policy framework now; defer exact legal evidence lists and retention periods until qualified Indian review, and do not collect documents before those approvals.

#### 27.1.3. Decision #6 — Vendor approval, product moderation, suspension, and reactivation

1. **Current status:** **RECOMMENDATION PENDING OWNER APPROVAL**.
2. **Recommended default:** keep four independent controls: vendor application approval; vendor activation/suspension; product listing approval; and individual Vendor Membership grant/revocation. Passing one control must not silently pass the others.
3. **Why this is professional:** separate states allow the marketplace to block a risky seller or listing without corrupting history, granting broad access, or unnecessarily cancelling valid customer commitments.
4. **Recommended governance:** application reviewers may approve/reject or request corrections only with delegated permission; no applicant or vendor member approves their own application. Product submissions remain non-public until any required moderation passes. Product rejection should include a reason and a correction/resubmission path. Approval must be recorded with actor, timestamp, policy version and rationale.
5. **Suspension and membership:** a vendor suspension blocks new selling/listing activity as policy defines, but does not automatically delete the vendor, revoke every team member or erase records. Membership revocation removes a specific user's vendor access; it is distinct from vendor suspension. Scope each action and audit it. An authorized security incident responder may apply an immediate temporary restriction where necessary, record reason/evidence, alert the Owner and trigger prompt independent review.
6. **Existing orders and customer commitments:** preserve order, shipment, return, refund and support history. Define how active orders are fulfilled or safely reassigned, how customers are informed, and what seller data remains available for those tasks. A suspension should not silently mark orders complete/cancelled or remove evidence.
7. **Funds and payout restrictions:** during an investigation, a payout may be delayed or funds reserved only under a documented, approved contractual/policy basis with reason, scope, review date and appeal/escalation path. Do not confiscate or forfeit vendor funds by status change alone. Confirm any hold, set-off, reserve or withholding authority with a qualified Indian lawyer and CA before use.
8. **Reactivation and appeals:** provide a reasoned appeal/reconsideration route reviewed by someone not responsible for the original decision where practical. Reactivation requires resolution of the suspension cause, current required verification, an authorized decision and audit entry. Memberships and listings must be explicitly restored only to the approved scope.
9. **Alternatives considered:** one combined `vendor_status` that controls applications, products, memberships, orders and money is simpler but causes overbroad access/removal and poor auditability; automatic approval or unreviewed reinstatement is operationally faster but raises fraud and customer risk. Separate state dimensions are recommended.
10. **Security, privacy, operational and financial implications:** least-privilege reviewer permissions, reason-coded changes and immutable audit history reduce abuse; restrict investigation evidence to need-to-know staff. Operations need an incident path, service-level expectations, customer-commitment handling and appeal coverage. Financial holds affect vendor cash flow and require controlled reconciliation, not silent balance edits.
11. **Dependencies, professional review, exact owner confirmation and timing:** depends on Decisions #4 and #5, vendor membership controls, seller terms, product moderation policy and order/return/payout workflows. Obtain qualified Indian legal review for suspension, appeal, customer obligations and any fund hold; obtain CA/accounting review for payable/reserve treatment. The Owner must confirm approval/delegation roles, product categories requiring moderation, rejection/appeal rules, suspension triggers, emergency authority, existing-order treatment, reactivation gates and any permitted payout hold. Decide state boundaries and authority now; have counsel review financial restrictions before launch.

#### 27.1.4. Decision #15 — Privacy, personal data handling, retention, and deletion

1. **Current status:** **RECOMMENDATION PENDING OWNER APPROVAL**.
2. **Recommended default:** maintain an inventory of personal and financial data, collect the minimum needed for each documented purpose, restrict access by role/vendor, set retention triggers rather than inventing fixed statutory periods, and support verified access/correction/deletion requests subject to lawful retention and legal holds.
3. **Why this is professional:** purpose limitation and minimization reduce breach impact and unnecessary operational burden; consistent retention and legal holds preserve evidence needed for legitimate accounting, disputes and security response.
4. **Data-category policy matrix (all retention periods remain subject to professional review):**

| Category | Purpose and minimum data | Access and vendor visibility | Retention, deletion/hold and audit |
|---|---|---|---|
| Customer personal data | **RECOMMENDED:** account/contact details and only necessary delivery/contact data for an active order. | Customer sees own data. A vendor sees only the assigned order's minimum fulfillment fields; mask fields not needed for its task. Support/Admin access is role- and purpose-limited. | **RECOMMENDED:** retain while account/order operations require it; after closure, delete or anonymize fields when no longer needed, except for approved accounting, dispute, safety or legal holds. Log sensitive access. **Indian privacy/legal review required** for purposes, requests and periods. |
| Vendor and vendor-team personal data | **RECOMMENDED:** name, business contact, role/membership and only profile details needed to operate the seller relationship. | Vendor owner manages permitted fields for their own team. Other vendors have no access; reviewers see only assigned cases. | **RECOMMENDED:** on membership revocation or vendor exit, disable access and remove public profile data as policy allows; retain minimal decision/audit references for approved business, dispute or legal purposes, then delete/anonymize where allowed. Log role changes and access. |
| KYC and verification records | **RECOMMENDED:** verification outcome, method/category, reviewer, timestamp, expiry and reference; retain raw documents only when there is a defined need. | Restricted to assigned verification reviewers and explicitly authorized Owner roles. Vendor-facing views show status and submission capability, not general document retrieval or internal notes. | **RECOMMENDED:** delete raw documents after the approved verification/appeal purpose expires unless a documented legal hold or professionally confirmed retention need applies; retain minimal audit result as permitted. Log every view/download/change. **Indian legal/privacy/CA review required** to define document and result retention. |
| Order and payment records | **RECOMMENDED:** parent/order-line snapshots, required delivery details, payment references, amounts and event evidence. Do not store unnecessary payment credentials. | Customer sees own order. Vendor sees only its order group and minimum fulfillment fields. Finance/Admin access is permission-limited; sensitive payment evidence is masked/restricted. | **RECOMMENDED:** retain financial/order evidence for a period confirmed by qualified Indian CA/tax/legal review; remove or anonymize unnecessary personal fields when allowed. Preserve disputes, refunds and legal holds; audit privileged access and changes. |
| Marketplace financial and audit records | **RECOMMENDED:** immutable commission snapshots, ledger postings, payout references, decision actor/reason and reconciliation evidence. | Owner/authorized finance roles can see marketplace-wide details; vendor sees only its own statement and payout history. Mask bank/payment references. | **RECOMMENDED:** do not delete posted accounting/ledger evidence merely because an account closes; use reversals and retain according to professionally confirmed periods. Keep append-only access/change audit; apply legal holds. **Indian CA/legal verification required** for required records and duration. |
| Support and dispute records | **RECOMMENDED:** case reason, necessary communications, evidence references, decisions and customer/vendor identifiers needed to resolve the case. Avoid copying full KYC documents or payment secrets into tickets. | Assigned support, dispute and authorized legal reviewers only. Vendor sees only the portion necessary for its own case; redact unrelated customer or seller data. | **RECOMMENDED:** start retention at case closure, with a policy-defined period approved by legal/accounting reviewers; preserve open disputes and legal holds, then delete or anonymize where allowed. Audit access, exports and decisions. |
| Access logs and security events | **RECOMMENDED:** actor/session, time, action, target category, outcome and correlation reference; exclude tokens, passwords and full sensitive documents. | Security/authorized administrators only; vendors do not receive raw cross-tenant logs. Provide only a safe event summary if needed for their own case. | **RECOMMENDED:** retain according to documented security/incident purpose and professionally reviewed schedule; expire routine logs and preserve incident evidence under a hold. Restrict, monitor and audit log access/export; alert on tampering. |

5. **Data-subject requests, closure and legal holds:** verify the requester and scope before responding. Route access/correction/deletion requests to a trained owner; delete or anonymize data when permitted and no longer needed, but do not erase legally or operationally necessary financial, order, dispute or security evidence. Record the request, decision, redactions, rationale and completion. Suspend routine deletion only for a documented, scoped legal/dispute hold, with periodic review and release when it ends.
6. **Alternatives considered:** indefinite retention (unnecessary exposure and cost); immediate deletion of all records on account closure (can destroy legitimate accounting/dispute evidence); one blanket retention period for every category (does not reflect different purposes). The recommended purpose/category schedule with holds avoids these extremes.
7. **Security, privacy, operational and financial implications:** enforce access on the backend, use private storage and encryption where supported, mask information, log sensitive access and define breach/incident escalation. Operations need data inventory, request handling, deletion jobs, legal-hold ownership and restore-safe deletion procedures. Preserve accounting records needed for reconciliation while removing personal detail when lawful; do not make a mutable ledger deletable.
8. **Dependencies and Indian professional review:** depends on vendor roles, KYC purposes, order/payment/invoice design, private storage, support processes and operational audit. A qualified Indian privacy lawyer must verify applicable data-subject rights, notices, processing purposes, cross-border/vendor processing and deletion/hold rules. A qualified Indian CA/tax professional and lawyer must confirm accounting, tax, invoice and dispute-record categories and retention periods. No statutory period is invented here.
9. **Exact owner confirmation:** approve the data inventory and purposes; which customer fields sellers may access and when; who can view KYC; whether vendors can view their submitted documents or only status; deletion/anonymization triggers; request handling and escalation owner; legal-hold authority/review; and the retention schedule after professional advice. Approve the minimization/access principles now; do not set final statutory periods until qualified review.
10. **Decision timing:** the privacy principles, access boundaries and data categories should be approved before collecting new personal/KYC data or exposing customer data to vendors. Final retention durations and statutory exceptions must wait for qualified Indian legal, privacy, CA and tax review before launch.

The Phase 2 profiles above expand rows #4, #5, #6 and #15 of the single register; they do not create a second register. No Phase 2 recommendation is approved by this document. The four Phase 1 approvals remain unchanged. No implementation, data collection, KYC provider, storage configuration, authentication change, payout, database work or deployment is authorized.

### 27.2. Detailed analysis for Decisions #7–#13 and #16–#20

The following are detailed analyses of the corresponding rows in the single Section 27 register. For #7 and #13, the limited owner-confirmed direction is recorded separately from unresolved terms; all recommendations remain unapproved. Recommendations are not settled business values or legal/accounting determinations.

#### 27.2.1. Decision #7 — Commission calculation

1. **Current status:** **APPROVED DIRECTION** only for the hybrid commission-model direction, centrally controlled category rules as a possible component, and preserving the original commission-rule snapshot for each order. Exact components, category scope, rates, vendor-specific exceptions/workflow, base, precedence, tax, discount/fee treatment, rounding, adjustments, and effective dating are **PENDING OWNER APPROVAL** and **PROFESSIONAL REVIEW REQUIRED** as applicable. **IMPLEMENTATION NOT AUTHORIZED.** Source: owner instruction dated 2026-11-16.
2. **No calculation default selected:** percentage, fixed, category, vendor-specific, or hybrid components and any base are unapproved. Do not calculate or invoice commission until the Owner and qualified Indian CA/tax advisor approve the rule and tax treatment. No commission percentage is proposed here.
3. **Why and alternatives:** percentage-of-sale is understandable and scales with order value. Fixed fees can suit specific services but are less proportional; centrally controlled category rules may be one component of the approved hybrid direction, but no rate or category schedule is approved. Any vendor-specific rate or exception requires a separately approved, explicit workflow; none is approved. Other models remain proposals only.
4. **Business and technical implications:** disclose the applicable rule/version to sellers; record its effective interval and applicability before checkout. Snapshot rate, basis, discount allocations, currency, rounding, result and rule version per order item. Never recalculate past orders when a rate changes.
5. **Security and privacy implications:** only explicit commission-policy permissions may propose or approve changes; maker/checker and audit each change. Vendors can view their own snapshots/statements only, not global rates or another seller's terms unless policy authorizes it.
6. **Financial/accounting risks:** a wrong base changes platform revenue and vendor payable; tax/discount misallocation creates reconciliation errors. Apply deterministic minor-unit rounding; tie partial refunds/cancellations to item-level reversal snapshots; handle disputes/adjustments through reasoned compensating ledger entries, not mutation.
7. **Dependencies and alternatives:** depends on Decision #8 allocations, #9 tax/invoice model, #11 returns/refunds, #12 currency and #13 payout/settlement. Alternative fixed or hybrid fees must be separately evaluated and versioned; do not mix models without clear seller disclosure and accounting.
8. **Professional review:** qualified Indian CA/tax advisor must verify tax treatment, commission invoicing, discount base, rounding and accounting entries; a qualified lawyer should review seller disclosure/contract terms. No GST treatment is assumed.
9. **Exact owner confirmation:** decide hybrid components, category scope, any rate precedence, eligible base, discount funding, tax/shipping/COD/payment fee treatment, rounding, refund/chargeback treatment, dispute/adjustment authority, effective-date rules, and whether any explicit vendor-specific exception process is desired. Do not invent or presume a percentage, category rate, or vendor-specific exception.
10. **Timing:** calculation contract and snapshot schema must be decided before checkout/ledger implementation. Numeric rates may be configured prospectively after approval; tax/accounting treatment must be professionally confirmed before settlement or production invoices.

#### 27.2.2. Decision #8 — Discounts, shipping allocation, COD fees and rounding

1. **Current status:** **PENDING OWNER APPROVAL**. The previously documented options below are recommendations only, not selected allocation rules.
2. **Recommended default:** retain one customer-facing parent order and allocate every discount, fee, tax and refund to explicit parent, seller-group and item components. Use exact minor-unit arithmetic and a deterministic allocation rule; frozen allocations must reconcile exactly to the parent amount.
3. **Recommended allocation model:** identify each discount as platform-funded, vendor-funded or explicitly split-funded. Allocate order coupons only to eligible lines using a documented proportional method and deterministic largest-remainder tie-break; preserve each line's amount and funder. Allocate shipping per seller package or another owner-approved rule; do not apply the existing single-store free-shipping threshold to the entire marketplace cart without approval. Allocate COD fees, taxes and other parent-level amounts only under a stated policy.
4. **Partial lifecycle:** cancellation/refund reverses the original affected line/group allocations, not a newly recomputed amount. Record tax and fee treatment in the same immutable snapshot; the sum of child seller groups plus any platform-level charges must equal the customer-facing parent total.
5. **Alternatives considered:** assign all discounts/fees to the platform (simple but may distort margin); assign them to vendors (can cause unexpected seller deductions); split equally (not value-based); recompute at refund time (breaks auditability). A published, deterministic source-and-allocation rule is safer.
6. **Business, technical and security implications:** seller statements and customer receipts must explain the same totals. Checkout needs server-authoritative prices, eligibility, vendor grouping and transactional snapshots; client-supplied values are untrusted. Changes to allocation policies need role-controlled approvals and audit.
7. **Financial/accounting risks:** rounding drift, double-funded coupons, seller underpayment, tax mismatch and refund over/underpayment. Reconciliation tests must prove child lines, seller totals, parent total, payable, fees, tax and refunds balance in minor units under mixed vendors and concurrent/idempotent checkout.
8. **Dependencies and professional review:** depends on #7 commission basis, #9 tax, #10 shipping/COD and #11 refunds. Qualified Indian CA/tax advice must validate tax/discount/shipping treatment and ledger posting; carrier pricing/COD behavior must be confirmed with the provider. No existing shipping threshold or COD rule is presumed valid for multi-vendor carts.
9. **Exact owner confirmation:** define coupon eligibility and funding, mixed funding, threshold basis (parent versus seller group), shipping charges/free-shipping, COD fee payer, tax allocation, platform-level fees, rounding/tie-break and cancellation/refund reversals.
10. **Timing:** allocation semantics, exact reconciliation invariant and rounding must be set before changing checkout or creating VendorOrders. Rates, thresholds and coupon values can be configured later only under the approved rule.

#### 27.2.3. Decision #9 — GST and invoices

1. **Current status:** **PENDING OWNER APPROVAL**. No seller/invoice model or legal tax treatment is selected.
2. **Recommended default for planning:** distinguish (a) UVS Prime sales as a first-party seller, (b) third-party seller sales, and (c) marketplace/platform services or commission. Do not assume one parent-order PDF is the statutory invoice for every seller, or assume the platform is the legal seller/invoice issuer for third-party goods.
3. **Models to assess:** each seller issues its own product invoice and UVS Prime separately invoices its approved platform/commission service; UVS Prime acts as reseller/principal for some/all goods; or a hybrid where first-party and third-party items have different legal sellers. A customer-facing order summary may consolidate fulfillment/amounts but must not be presented as a tax invoice unless qualified review confirms it.
4. **Why and alternatives:** clear seller/issuer assignment supports correct customer disclosure, tax reporting and reconciliation. The simplest single UVS Prime invoice may be wrong for some marketplace structures; seller invoices for every transaction may also be wrong absent entity/contract facts. No model is selected without professional advice.
5. **Business and architecture implications:** capture seller legal identity and approved tax profile/version at transaction time; design invoice numbers, line allocation, credit notes, corrections and customer access without changing historical documents. Map every document to the relevant seller, order group, parent payment and refund.
6. **Security and privacy implications:** invoices include customer and seller information; expose them only to the customer, the issuing seller for its lines, and authorized finance/admin roles. Prevent cross-vendor invoice access and protect private tax identifiers.
7. **Financial/accounting risks:** wrong registration assumptions, tax calculation, place-of-supply, invoice issuer/numbering, discount/shipping allocation or credit-note treatment can create liabilities, inaccurate returns and irreconcilable books. Preserve issued documents and corrections; never silently rewrite an issued invoice.
8. **Dependencies and professional review:** depends on business/entity structure, seller eligibility/KYC (#5), commission (#7), allocations (#8), shipping/refunds (#10/#11), currency (#12) and ledger (#18). **Qualified Indian CA and lawyer must confirm the applicable marketplace/operator/first-party roles, GST registrations, tax responsibility, invoice issuer, reporting, numbering and credit-note requirements before implementation of tax documents.** No GST compliance is claimed.
9. **Exact owner confirmation:** confirm the intended operating model(s), legal seller for each transaction type, who calculates/collects/remits tax, seller invoice obligations, UVS Prime platform-service invoice treatment, customer-facing document types and reporting ownership, subject to CA/lawyer validation.
10. **Timing:** business model and invoice responsibility must be settled before invoice/tax/ledger implementation. Statutory treatment must wait for qualified Indian review; keep any interim reports clearly internal/non-statutory.

#### 27.2.4. Decision #10 — Shipping and COD

1. **Current status:** **RECOMMENDATION PENDING OWNER APPROVAL**.
2. **Recommended default:** preserve one parent customer order and create one seller-level fulfillment group per vendor, with one or more packages and independent shipment/tracking state per package. Derive a documented parent fulfillment status; do not let one vendor update another vendor's shipment or the parent's payment status.
3. **Capabilities to verify:** Shiprocket/carrier support for multiple seller origins/pickups, child packages, labels, rates, independent tracking IDs, split/partial fulfilment, cancellations, returns, COD beneficiary/remittance reports and reliable webhook correlation. Existing repository adapter/status callbacks do not prove these external capabilities.
4. **Business and technical implications:** decide whether UVS Prime or each seller owns packing, pickup, delivery SLAs, customer service, packaging and loss/damage claims. Customer notices should present one parent order with seller-specific parcel updates. Inventory and order reservations must remain tied to each seller group.
5. **Financial/accounting implications:** allocate shipping charges, shipping subsidies, COD fees and return freight under Decision #8; record carrier remittance separately from customer COD order status. Do not make COD vendor funds payable until actual collection/remittance evidence reconciles. Track failed, lost, damaged and undelivered parcels and fees.
6. **Security/privacy implications:** vendors receive only their own package details and minimum delivery PII, for limited fulfillment purposes; mask unrelated parent/sibling seller fields. Verify carrier webhook signatures and idempotency before changing status; provider callbacks are not proof of COD bank settlement.
7. **Alternatives considered:** one parcel/one seller per parent is incompatible with mixed-vendor carts; one carrier booking for all items may not support seller origins or split parcels; separate parent orders harm the existing customer order/payment identity. Parent plus seller groups/packages is recommended.
8. **Dependencies and risks:** depends on #8 allocation, #9 tax/invoice, #11 returns, #13 COD/payout settlement and verified provider behavior. Wrong assumptions can cause missed pickups, duplicate labels, stranded inventory, customer confusion and seller overpayment.
9. **Professional/provider review:** obtain written capability confirmation from the shipping/logistics provider for package splitting, COD remittance, callbacks and return flows. Indian CA/accounting review is needed for COD settlement and fee postings; qualified legal review should confirm seller/customer shipping and loss allocation terms.
10. **Exact owner confirmation:** choose seller versus platform fulfillment responsibility, shipping/threshold basis, allowed carriers/origins, COD eligibility/remittance recipient, customer notification model, returns freight and loss/damage responsibility.
11. **Timing:** business rules and a provider capability proof are prerequisites before shipping/COD integration or live staging. Rates and SLAs can be configured later after a provider-backed model is approved.

#### 27.2.5. Decision #11 — Cancellation, returns, refunds and chargebacks

1. **Current status:** **RECOMMENDATION PENDING OWNER APPROVAL**.
2. **Recommended default:** add repeatable order-line/vendor-group lifecycle requests with cumulative quantity/amount controls, explicit states, decision actors, reason, evidence and idempotency. Preserve the parent customer order and distinguish seller fulfillment state from payment/refund state.
3. **Current verified limitation:** existing parent-level cancellation/return models permit only limited requests per order; manual refund review is not an executed provider refund. Do not claim existing code supports marketplace partial/refund lifecycle.
4. **Recommended lifecycle/accounting:** validate refundable amount against verified captured parent payment; record approval separately from an actual provider refund; execute a provider refund only after separate authorization and provider-specific design. On confirmed refund/chargeback, post idempotent compensating ledger entries for the affected line, commission, tax/fee allocation and vendor payable. Restock only after the defined physical return/condition decision. Preserve external references and evidence.
5. **Alternatives considered:** whole-parent cancellation for one seller's item is simple but harms unrelated sellers/customer commitments; mutating old order/ledger values destroys traceability; automatic refunds on reviewer approval confuse permission with money movement. Line-level state plus separately evidenced provider action is recommended.
6. **Business/technical/security implications:** support full-order and partial cancellation/return, vendor-specific decisions, repeat requests and appeals. Lock/conditionally update line quantities to prevent concurrent over-return/refund. Scope sellers to their own items; only authorized marketplace roles decide exceptions. Communicate customer state clearly.
7. **Financial/accounting risks:** duplicate refunds, duplicate commission reversals, over-refunded captured value, incorrect tax credit notes, stock over-restoration and negative seller balances. Unique source-event keys, parent-payment caps, compensating postings and exception queues are required. Chargebacks and disputes must not be treated as ordinary returns.
8. **Dependencies and professional review:** depends on #7 commission snapshots, #8 allocations, #9 invoices/tax, #10 shipment/returns, #13 payout holds and #18 ledger/outbox. Qualified Indian lawyer must review customer/seller rights and terms; Indian CA/tax professional must confirm refund, credit-note, tax and payable treatment; payment provider must confirm refund/dispute API limitations before any integration.
9. **Exact owner confirmation:** approve eligibility windows, seller response rights, partial/full rules, return shipping/condition/restocking, refund decision authority, actual provider-refund authority, chargeback/reserve treatment, customer communications and post-payout recovery.
10. **Timing:** lifecycle and accounting invariants before order/refund implementation; legal/accounting rules before launch. Provider-refund execution remains a separate explicit authorization and is not approved here.

#### 27.2.6. Decision #12 — Currency and initial launch region

1. **Current status:** **RECOMMENDATION PENDING OWNER APPROVAL**.
2. **Recommended default:** launch domestic/INR-only, subject to owner approval and provider/legal verification; keep currency explicit on order, commission, ledger, payout and provider references. Do not accept international sellers/customers or silently convert currency in the initial model.
3. **Why and alternatives:** INR-only matches the current repository's INR-oriented checkout and reduces exchange-rate, rounding, tax and settlement complexity. Multi-currency at launch is possible but requires FX snapshots, conversion spreads, provider settlement and international tax/legal work.
4. **Technical/financial implications:** use integer paise or exact decimal arithmetic at approved precision; define currency-specific minor units and rounding. Future FX requires an immutable rate/source/timestamp snapshot per transaction and ledger entries by currency; never net different currencies without explicit conversion entries.
5. **Security/privacy and business risks:** regional expansion changes fraud, sanctions/identity checks, data transfer, support and payment risk. Currency selection must not be user-controlled to alter amounts or bypass eligibility.
6. **Dependencies and professional review:** affects #7 commission, #8 allocation, #9 tax/invoices, #10 shipping, #13 payout and payment-provider coverage. Indian CA/tax/legal advice and written payment-provider availability/settlement confirmation are needed before expanding beyond the proposed domestic model.
7. **Alternatives considered:** INR-only domestic launch (recommended), multiple currencies from day one (more complexity), or international browsing with domestic checkout only (requires clear controls and still needs legal/provider review).
8. **Exact owner confirmation:** approve launch regions/customer eligibility, currency, whether foreign sellers or addresses are blocked, and whether future multi-currency is a later separately approved phase.
9. **Timing:** currency/region and data representation before financial/order design; any region expansion must wait for legal, CA, shipping and payment-provider review before staging/launch.

#### 27.2.7. Decision #13 — Vendor payout timing, minimums and methods

1. **Current status:** **APPROVED DIRECTION** only for D+4 eligibility after a verified delivery timestamp, subject to return, refund, dispute, chargeback, COD-remittance, and other applicable financial holds; eligibility is not payment; cadence and any post-eligibility wait are configurable; no fixed cadence or automatic transfer; schedule changes are effective-dated, audited, prospective, and not retroactive. The delivery source, hold lifecycle, method, minimums/reserves, beneficiary controls, execution, reconciliation, and implementation are **PENDING OWNER APPROVAL** and **PROFESSIONAL REVIEW REQUIRED** as applicable. **IMPLEMENTATION NOT AUTHORIZED.** Source: owner instruction dated 2026-11-16.
2. **Recommendation only:** if later separately approved, consider manual, ledger-backed settlements after the approved eligibility point; make payout amount, minimum and schedule configurable within approved policy. This is not an owner-approved payout method. Do not authorize automatic transfers, Razorpay Route or any provider integration.
3. **Eligibility:** distinguish captured online payment from COD remittance; decide shipment/return/dispute holds, reserve policy, negative seller balance treatment, currency, tax/fee deductions and vendor status. A delivered order or mutable displayed balance alone does not establish payable funds.
4. **Workflow and evidence:** calculate available funds from append-only ledger entries; atomically reserve selected payable lots; record request, approval under approved Decision #14, execution reference, bank/provider evidence, failure/ambiguous state and reconciliation. Use idempotency and unique external references; never retry an uncertain transfer automatically or mark paid on approval alone.
5. **Vendor statements:** provide own-vendor opening/closing payable, earnings, commission, adjustments, holds and payout lines with references; reconcile each displayed total to the ledger. Mask beneficiary data.
6. **Alternatives considered:** instant/automatic payout (not approved); fixed schedule (not approved); manual controlled payout (a proposal only, not an approved method). Do not implement any method or cadence absent separate owner and professional/provider approval.
7. **Security/financial/operations risks:** destination takeover, over-reservation, duplicate payout, unreconciled COD and unsupported holds. Require verified beneficiary changes, maker-checker (already approved), independent reconciliation, aging exception queue and documented evidence.
8. **Dependencies and professional review:** depends on #7 commission, #8 allocation, #9 tax, #10 COD, #11 refunds/chargebacks, approved #14 maker-checker, and #18 ledger/worker. Indian CA/accounting and legal review must confirm settlement timing, tax/withholding and seller terms; bank/payment provider must confirm transfer capabilities and reference/confirmation semantics.
9. **Exact owner confirmation:** approve eligibility milestones, holds/reserves, currency, manual method, minimum, frequency, failed/ambiguous handling, statement format, beneficiary verification and escalation. No specific rupee value is invented.
10. **Timing:** eligibility/ledger states and controls before payout workflow development; minimum and cadence can be configured after policy approval. External transfer integration requires separate later approval.

#### 27.2.8. Decision #16 — Authentication and subdomain session security

1. **Current status:** **RECOMMENDATION PENDING OWNER APPROVAL**.
2. **Verified current boundary:** the repository documents bearer-token authentication backed by `AuthSession`, existing customer/Admin flows, localStorage use in the current frontend, exact-origin CORS and no credentialed CORS. This is repository evidence, not proof of deployed settings or cross-subdomain session support.
3. **Recommended default:** preserve customer and Admin authentication unchanged; design a separate seller portal session and authorization flow. Reuse user identity only as approved in Decision #3, but require active Vendor Membership on each API request. Host-only secure HttpOnly cookie through a verified same-origin BFF is a candidate design, not an assumption or implementation decision.
4. **Security controls:** do not share broad `.uvsprime.in` cookies or introduce long-lived seller secrets in localStorage. If cookies are chosen, specify `Secure`, `HttpOnly`, narrow host scope, `SameSite`, CSRF defenses, exact CORS and trusted Origin checks. Require MFA/step-up for Marketplace Owner/finance-sensitive actions; promptly revoke sessions after account, role or membership revocation. Protect password recovery and redirects with origin allowlists.
5. **Alternatives considered:** reuse current bearer/localStorage flow for seller (lower integration effort but increased token exposure); broad cross-subdomain cookie (convenient but expands compromise scope); per-portal session/BFF (more work but isolates origins and revocation). Select only after threat modeling and host proof.
6. **Business/technical implications and dependencies:** browser origins differ; API origin, CORS, cookies, CSRF, MFA and logout/recovery must be tested together. Depends on approved #3 identity/membership, #17 hosting and #18 API/DB access model.
7. **Financial/privacy risks:** account takeover could expose customer addresses, seller documents, commission or payout settings. Privilege separation must hold even when users switch portals; UI route hiding is not authorization.
8. **Professional review:** security architect should review session, CSRF, MFA, recovery and step-up design. Qualified privacy/legal review should confirm notices/data processing where relevant. No auth behavior is verified for new subdomains.
9. **Exact owner confirmation:** approve seller authentication approach, MFA expectation for owners/finance, session duration/revocation policy, whether seller login uses BFF/host-only cookie, account recovery and access to legacy Admin.
10. **Timing:** security boundary/session architecture before portal implementation; validate with security tests and verified staging origins before release. Do not modify existing authentication without separate authorization.

#### 27.2.9. Decision #17 — Hosting, domains and deployment

1. **Current status:** **RECOMMENDATION PENDING OWNER APPROVAL**.
2. **Verified repository facts:** one Vite static build and one API function are configured in `vercel.json`; frontend routing is path-based; repository evidence for Hostinger is SMTP-only. Existing config does not prove custom domains, DNS, SSL, project assignments, worker hosting or provider callbacks.
3. **Recommended default:** preserve the existing customer/Admin deployment and paths; add an independently deployable seller frontend only after host capability is confirmed. Use the same backend/database. Treat `www`, `seller` and `admin` as proposed hosts, not active configuration.
4. **Provider checks:** verify ownership/availability of DNS records; TLS issuance and renewal; Vercel domain aliases/rewrites; Hostinger website/API capability; `/api` routing; SPA refresh; static security headers; CORS and cookie constraints; payment/password/OAuth/shipping callback origins; image/upload URLs; worker/scheduler and function limits.
5. **Security, business and financial implications:** bad rewrites can bypass login surfaces, break existing Admin/customer checkout, misroute callbacks or expose private data. A single deployment alias may share rollback blast radius. Require staging, monitoring, exact origin allowlists and a tested rollback before switching traffic.
6. **Alternatives considered:** host-based routing in one app (less deployment work but couples releases); split all apps (strong isolation but would require risky Admin rebuild); hybrid preserving existing app plus new seller frontend (recommended subject to verified routing).
7. **Dependencies and professional review:** depends on #16 session/CORS, callback providers, worker, rate-limits and storage. Hosting/DNS owner must verify provider/project capabilities; payment and shipping providers must verify callback support. No external account has been checked.
8. **Exact owner confirmation:** approve provider/project topology, whether `admin` is an alias to existing deployment, seller hosting/API origin, staging hosts, callback ownership and rollback authority. No provider capability is inferred.
9. **Timing:** architecture can be planned now; external facts and host decisions must be settled before staging/domain configuration. DNS/hosting changes require separate explicit authorization.

#### 27.2.10. Decision #18 — Database security, RLS and operations

1. **Current status:** **RECOMMENDATION PENDING OWNER APPROVAL**.
2. **Verified boundary:** the planned system uses PostgreSQL/Prisma; inspected migrations enable RLS only on auth-token tables and contain no marketplace vendor policies. Actual deployed database role, policies and `BYPASSRLS` status are unverified. No database was accessed for this review.
3. **Recommended default:** use one authoritative shared PostgreSQL database and backend. Make application-level authorization mandatory: authenticate the actor, resolve active Vendor Membership server-side, and scope every vendor query and mutation to that membership. Consider database-level RLS only as defense-in-depth after verifying the runtime role, explicit policies and pooled-connection behavior. RLS must not replace or weaken application authorization.
4. **Rationale:** shared tenancy avoids duplicating the current commerce database and enables one consistent parent order, inventory and ledger, but creates cross-tenant exposure risk if any API query is unscoped. Server-side checks remain the primary authorization decision because they can apply business permissions and object ownership; RLS can provide an additional database boundary if correctly configured and executed under a role subject to those policies.
5. **Alternatives considered:** (a) shared database with application-level scoping only is operationally simpler but has no database-level backstop for an omitted application check; (b) shared database plus RLS is the recommended layered option only if the runtime role cannot bypass RLS and policies are complete; (c) separate database/schema per vendor could strengthen isolation boundaries but adds substantial migration, cross-vendor marketplace reporting, operations and reconciliation complexity and is not recommended for the initial design absent a specific isolation requirement. None of these alternatives is implemented or selected by this recommendation.
6. **Technical controls and distinction:** application authorization must validate the authenticated user, active membership, permission and resource ownership in every route, nested relation, export, upload and background job. Database RLS is a separate row-filtering control enforced by PostgreSQL only for roles subject to it; table owners, superusers or `BYPASSRLS` roles may bypass policies unless appropriately configured. If RLS is approved, use explicit fail-closed policies, evaluate `FORCE ROW LEVEL SECURITY`, and set actor/vendor context transaction-locally in the same Prisma transaction as scoped queries. Ensure pooled connections cannot retain context across requests. Never expose database/service credentials to a browser.
7. **Operations:** design a durable generic marketplace outbox separate from the payment-specific `PaymentOutboxEvent`; idempotent workers/retries/dead-letter handling; scheduled reconciliation; monitoring/alerts; rate limiting at the actual proxy; backup/restore and incident runbooks. Never assume a serverless API function is a persistent worker.
8. **Security/financial risks and operational complexity:** owner/bypass credentials can defeat RLS; absent or misconfigured policies can deny legitimate runtime access or provide false confidence; stale or leaked tenant context can cross-contaminate tenants; missed jobs can leave payable/reconciliation state stale. A shared system requires policy testing across routes, nested data, jobs and connection reuse, plus role/policy administration and monitoring. Application-level fail-closed authorization and independent reconciliation remain required regardless of RLS.
9. **Dependencies and professional review:** depends on #3 membership, #16 auth, ledger/outbox (#7–#13) and actual host/worker arrangement (#17). Database/security architects must review application scoping, role/policy design, transaction-local context and pool behavior; operations must verify backup and recovery. No database access or deployed RLS claim is made.
10. **Exact owner confirmation:** approve shared PostgreSQL tenancy as the target and whether RLS is required as an additional control; assign responsibility for worker/reconciliation/alerts and recovery objectives. Runtime DB role/policy verification is a technical prerequisite before any RLS decision is implemented.
11. **Timing:** define application-level isolation and threat model before schema implementation; prove database role/policy and transaction/pool behavior before enabling RLS; establish worker, backup and monitoring readiness before financial staging or production.

#### 27.2.11. Decision #19 — Public vendor stores and SEO

1. **Current status:** **RECOMMENDATION PENDING OWNER APPROVAL**.
2. **Recommended default:** keep public seller profiles and approved public products on canonical customer-marketplace URLs; keep seller/admin portals private and authenticated. A suspended seller is not eligible for new public listings; preserve historical customer order access and support.
3. **Public/private boundary:** publish only owner-approved profile fields and approved active products. Never expose application status, KYC, team details, payout/commission reports, order/customer data or private files. `noindex`/robots is crawler guidance, not access control.
4. **Architecture and operational implications:** define slug uniqueness, canonical URL, redirects, sitemap eligibility, metadata, seller content moderation and suspension behavior before indexing. Keep canonical URL generation independent from private seller UI. Do not assume current hosting supports host/path SEO routing beyond repository evidence.
5. **Security, financial and reputational risks:** incorrect vendor visibility can suppress legitimate listings and reduce sales/conversion, or expose products outside the approved seller scope. Incorrect active/suspended vendor or product status can advertise unavailable or unauthorized goods while customers still have open orders, delivery, return or refund commitments. Indexing unpublished or restricted products can expose information that should not be public and leave stale search results after moderation or suspension. Inaccurate public availability or pricing may lead to abandoned purchases, cancellations, refund/support costs, lost revenue, customer complaints and reputational harm. An overly broad profile can expose personal contact details; private pages may leak through APIs, search or caches. Enforce server-side publication eligibility, accurate price/availability, cache invalidation and a documented policy for suspended vendors' existing customer commitments.
6. **Alternatives considered:** no public seller profiles (simpler/privacy-preserving but limits discovery); profiles on separate subdomains (potentially more host/SEO complexity); public store pages on `www` (recommended with curated fields and canonical links).
7. **Dependencies and professional review:** depends on #4–#6 seller/product approval, #15 privacy, #17 routing and content policy. Qualified privacy/legal review should confirm public business/person data and consent/notice; SEO provider/host capabilities remain unverified.
8. **Exact owner confirmation:** decide whether public stores launch, permitted profile/contact fields, slug format, canonical path, seller logo/content policy, suspended-store behavior and sitemap inclusion.
9. **Timing:** decide before building public-store routes and before indexing; exact marketing copy/metadata can be configured later. Private access controls are required from the first portal release.

#### 27.2.12. Decision #20 — Implementation and launch authorization

1. **Current status:** **RECOMMENDATION PENDING OWNER APPROVAL**.
2. **Recommended default:** treat architecture/decision approval as planning only. Require a separate written scope, accountable approver, preconditions, acceptance evidence, security review and rollback plan for every implementation or external-system phase. No production readiness is declared.
3. **Gated phases and acceptance evidence:**
   - **Architecture finalization:** decisions resolved or explicitly deferred; threat model, API boundaries and finance/legal model reviewed.
   - **Schema/migration design:** owner-approved schema scope, data/backfill inventory, compatibility plan, backup/restore rehearsal and migration rollback evidence; separate database/migration authorization.
   - **Backend vendor authorization:** least-privilege middleware, ownership constraints and cross-vendor/IDOR tests pass before UI exposure.
   - **Vendor Portal UI:** only approved server APIs; membership revocation, privacy, accessibility and deep-link tests pass; no auth redesign without separate approval.
   - **Marketplace management UI:** separate permission boundary; existing Admin routes/navigation/APIs/workflows regression-tested unchanged.
   - **Commission and ledger:** finance/CA sign-off, balanced append-only/idempotent postings, partial refund reversals and reconciliation tests.
   - **Payout workflow:** approved maker-checker roles, no self-approval, pending state without approver, duplicate prevention, execution evidence and reconciliation; no automatic transfer without separate authorization.
   - **Payment integration:** separate provider approval, test-mode design, idempotency and callback evidence; no live payment/refund/capture until specifically authorized.
   - **Shipping/COD:** logistics-provider capability confirmation, seller package/return flow, COD remittance reconciliation and safe callback tests.
   - **Security testing:** tenant isolation, role matrix, RLS under correct DB role, privacy/KYC access, CSRF/session, audit integrity and remediation evidence.
   - **Staging validation:** isolated environment/data, fake/sandbox providers where authorized, end-to-end workflows, monitoring, rollback and backup evidence.
   - **Production release:** explicit release approval, external configuration authorization, incident/support runbooks, go/no-go checklist and verified rollback.
4. **Business, technical, security and financial implications:** phased gates reduce blast radius and avoid treating successful UI work as safe accounting/payment behavior. Any missing test, professional sign-off, provider fact or reconciliation blocks the dependent phase.
5. **Alternatives considered:** one combined approval for all development is less traceable and can blur sensitive external actions; incremental scoped approval creates review overhead but protects legacy workflows, finances and production data.
6. **Dependencies and professional review:** depends on the decisions above, qualified Indian legal/CA/privacy reviews, hosting/provider verification and documented test evidence. Existing Admin/customer/payment regression must remain a release gate.
7. **Exact owner confirmation:** authorize or reject each phase separately, with scope/environment, allowed data and providers, reviewers, acceptance criteria and rollback owner. Approval of this plan or any recommendation is not authorization to implement.
8. **Timing:** this governance decision is required before any development. Database, payment, KYC, hosting, staging and production actions each require their own explicit approval at the relevant gate.

## 28. Cross-Architecture Consistency Audit and Documentation Validation

This audit reconciles the proposed marketplace model with the existing application evidence summarized in Section 25 and the business decisions recorded in Section 27. **VERIFIED** means repository evidence only, not confirmation of production configuration. The four approved Phase 1 decisions remain business-policy approvals only. No implementation, staging, database, payment, hosting, or deployment work is authorized.

### 28.1. Existing application and permission boundaries

- **VERIFIED** — The existing customer storefront, checkout, Admin Dashboard, route structure, APIs, authentication and payment behavior are part of the current application baseline. Section 27 Decision #2 records the owner's approval to preserve these existing workflows and permissions.
- **OWNER APPROVED — Phase 1 business decision only; no implementation authorization** — Marketplace authority is separate from existing Admin permissions. An existing `admin` role alone must not confer marketplace-owner, vendor-review, financial or payout permissions; marketplace grants must not imply access to protected legacy Admin APIs.
- **OWNER APPROVED — Phase 1 business decision only; no implementation authorization** — Reuse of the existing user identity is conditional on safety and compatibility. Vendor authority comes only from a separately approved, revocable and audited Vendor Membership; a customer account alone never grants seller access. Vendor authorization must be enforced by the backend on every request, not by hiding frontend controls.
- **RECOMMENDED** — Preserve the current Admin routes, navigation, APIs, authentication and workflows as regression invariants. Add new marketplace UI/API capabilities behind explicit marketplace permission checks, with denial-by-default behavior and audit events for sensitive grants and actions.

### 28.2. Commerce, order lifecycle and financial integrity

- **VERIFIED** — Current checkout is based on one parent order and customer payment attempt. Existing cancellation/return behavior is parent-order scoped and does not provide repeated independent vendor/line-level workflows. Current refund review approval is not proof of provider refund execution.
- **VERIFIED limitation / UNVERIFIED provider capability** — Existing shipment fields are parent-order scoped. The repository's Shiprocket adapter and callbacks do not prove support for multi-vendor or multi-package fulfillment. One parent customer order may require several seller-specific packages and tracking numbers; partial fulfillment and shipment failures therefore need seller-level state, recovery and customer-commitment handling. Shipping fees, return freight, COD collection/remittance and reconciliation need separate approved allocation/accounting rules. Verify the provider's capabilities, API behavior, callback correlation and operational limits before implementation; do not assume Shiprocket supports this proposed workflow.
- **RECOMMENDED** — Keep customer payment collection distinct from seller settlement. Before marketplace sales, specify vendor-order/item ownership, immutable commission and allocation snapshots, cumulative partial cancellation/refund controls, and an append-only balanced financial ledger. A mutable displayed balance is not the accounting source of truth.
- **OWNER APPROVED in part — Phase 1 business decision only; no implementation authorization** — Payout batches require maker-checker approval, independent execution/reconciliation evidence, and must remain pending when an independent approver is unavailable. This does not approve any payout schedule, minimum, provider, automatic transfer, reserve policy, or live payment action.
- **RECOMMENDED** — Reconcile captured payments, COD remittances, refunds, chargebacks, commissions, adjustments and executed payouts to external evidence. Use idempotent posting/reservation and unique transaction references; ambiguous external outcomes must be investigated rather than treated as success or blindly retried.
- **OWNER DECISION REQUIRED / PROFESSIONAL REVIEW REQUIRED** — Commission base/rates, discounts, shipping and COD allocation, tax/invoice issuer, refund and chargeback allocation, payout eligibility/timing, reserves and negative-balance treatment remain pending. A qualified Indian CA and lawyer must review applicable accounting, tax, seller-contract and payment obligations before launch; no legal or regulatory compliance is claimed.

### 28.3. Vendor lifecycle, moderation and privacy

- **RECOMMENDED; OWNER APPROVAL PENDING** — Invitation and public-application entry points must converge on one review process. Application submission is not Vendor Membership approval or permission to sell. Vendor approval, product approval, account suspension and membership revocation are distinct states/actions with separate authorization and audit history.
- **RECOMMENDED; OWNER APPROVAL PENDING** — Verification should be risk-based and purpose-limited. Store any sensitive verification evidence privately with restricted access, encryption, access logging and a defined deletion/retention rule; never expose it through public URLs, ordinary media paths or vendor-facing APIs.
- **RECOMMENDED; OWNER APPROVAL PENDING** — Vendor access should be scoped to that vendor's approved products, inventory, orders, fulfillment, team, business profile and statements. Customer and other-vendor data must be masked or denied unless a documented operational need and permission justify access.
- **OWNER DECISION REQUIRED / PROFESSIONAL REVIEW REQUIRED** — Decisions #4, #5, #6 and #15 remain `RECOMMENDATION PENDING OWNER APPROVAL`. Eligibility, verification evidence, appeal/suspension rules, privacy notices, retention triggers and statutory retention periods require qualified Indian legal, privacy and CA advice as applicable. Do not retain identity documents indefinitely or delete financial evidence subject to legitimate accounting, dispute or legal holds.

### 28.4. Authentication, database isolation and operations

- **VERIFIED** — The inspected application uses bearer-session authentication and the current frontend stores its token in `localStorage`; repository evidence does not establish safe cross-subdomain session behavior. Do not infer that existing authentication can be shared across new subdomains.
- **VERIFIED** — The inspected RLS migration enables RLS only for auth-token tables and contains no marketplace vendor policies. The deployed database role, RLS bypass behavior, production policies and pooled connection behavior have not been verified; no database was accessed for this audit.
- **RECOMMENDED** — Enforce membership and resource ownership in every backend operation, including nested relations, bulk actions, exports and uploads. Treat RLS only as defense-in-depth after its runtime role, transaction-local context and pool behavior are proven. Never expose database/service credentials to a browser.
- **RECOMMENDED** — Design a durable marketplace domain outbox, worker/retry/dead-letter process, idempotency, monitoring, exception queues and backup/restore runbooks before financial workflows. The existing payment-specific outbox is not evidence that these marketplace operations exist.
- **UNVERIFIED** — Runtime database role/RLS behavior, persistent worker hosting, backups/restore, private object-storage policy, rate limiting, alerting and incident operations require separately authorized verification. No external service or database was inspected here.

### 28.5. Hosting, routes and release boundaries

- **VERIFIED** — Repository configuration documents one Vite static build and one API function; current frontend routing is path-based. This does not prove live custom-domain assignments, DNS, SSL, isolated subdomain routing, callback behavior or provider capabilities.
- **UNVERIFIED** — Hostinger website/API capability, Vercel aliases/rewrites, staging origins, payment/shipping callbacks, private uploads and persistent worker hosting require confirmation by the authorized service owners. Do not change DNS, hosting, CORS or deployment based on architectural assumptions.
- **RECOMMENDED** — Preserve the existing customer/Admin deployment and establish any seller portal only after reviewing origin/session security, routing, rollback, monitoring and existing-workflow regression. Stage and release only under separate explicit approval.

### 28.6. Decision-status and completeness check

| Register items | Current status | Scope of approval |
|---|---|---|
| #1 Marketplace ownership; #2 Existing Admin boundary; #3 Identity and Vendor Membership; #14 Payout separation of duties | **OWNER APPROVED — Phase 1 business decision only; no implementation authorization** | Business-policy decisions only; no implementation, schema, authentication, payment or deployment authorization. |
| #4–#6, #8–#12, #15–#20 | **PENDING OWNER APPROVAL** | No direction approved. |
| #7 Commission | **APPROVED DIRECTION** (limited); remaining details **PENDING OWNER APPROVAL** | Hybrid direction; centrally controlled category rules may be part; original commission-rule snapshot per order. No rate, vendor-specific exception, base, tax, or calculation approval. |
| #13 Payout eligibility | **APPROVED DIRECTION** (limited); remaining terms **PENDING OWNER APPROVAL** | D+4 eligibility and stated holds/schedule constraints only; not payment, no fixed cadence, no automatic transfer. |

Section 27 is the single decision register. Subsections 27.1 and 27.2 contain supporting analysis rather than competing approval tables. This document remains an architecture and decision record, not an executable specification or evidence of production readiness. Any implementation, database access, migration, authentication change, payment/payout operation, staging integration, hosting/DNS change or release requires a separate explicit authorization.

**Documentation validation:** reviewed the decision statuses, cross-references, known repository facts and final section order in this document. This documentation-only review did not run tests, builds, Prisma validation, migrations or external verification.

## 29. Final Recommendations

1. Resolve the 14 fully pending decisions and the remaining terms within #7 and #13 in Section 27, obtaining qualified Indian legal, CA, privacy and security review where identified. Keep configurable values configurable, but do not defer legal/accounting prerequisites needed to define safe behavior.
2. Maintain the four Phase 1 approvals within their stated scope. They do not authorize code, schema, database, Admin Dashboard, authentication, payment, hosting, DNS, staging or deployment changes.
3. Before any implementation, prepare a separately approved, testable specification covering vendor authorization, order-item allocation, ledger postings/reversals, payout reconciliation, privacy/retention, operations and preservation of existing customer/Admin behavior.
4. Verify hosting, database-role/RLS, storage, worker and provider capabilities only under separate authorization and without production-impacting actions.
5. Proceed by separately authorized phases with security, accounting, legal, regression, backup/restore and rollback evidence at each applicable gate. Do not declare production readiness until those gates are independently met and reviewed.

**Implementation is not authorized by this plan. No application code, database, migration, provider, or existing Admin functionality was changed in this documentation update. Stop here and wait for explicit Marketplace Owner approval before implementation, staging database access, or live integration work.**
