# UVS Prime Phase 1 — Database and Marketplace Foundation Design

**Status:** Design proposal only — no implementation or database authorization  
**Scope:** Current marketplace schema/source baseline; additive security, fulfillment, financial-ledger and payout design; tenant isolation; data preservation; migration and verification planning
**Planning baseline:** [Multi-Vendor Architecture Plan](./UVS-PRIME-MULTI-VENDOR-ARCHITECTURE-PLAN.md), [Implementation Roadmap](./UVS-PRIME-MULTI-VENDOR-IMPLEMENTATION-ROADMAP.md), [Phase 0 Readiness Assessment](./UVS-PRIME-PHASE-0-READINESS-ASSESSMENT.md)

> This document is not a Prisma schema, SQL migration, production data inventory, or implementation grant. Existing checked-in models are distinguished from proposed extensions. Candidate fields and constraints require owner, database, security, and (where applicable) qualified Indian professional review. Pending business values remain pending.

## 1. Executive summary

The checked-in Prisma schema and migrations already include a partial marketplace foundation: `Vendor`, `VendorApplication`, `VendorMembership`, `MarketplacePermissionGrant`, `MarketplaceAuditLog`, nullable `Product.vendorId`, `VendorOrder`, and seller identity fields on `OrderItem`. Checkout source creates a parent order and seller groups; active-vendor/category checks are present. Category commission aggregates and a minimal `VendorPayout` model also exist. These are repository facts only; the database target, deployed migration state, persisted rows, and runtime isolation were not checked.

The missing financial/accountability layer is material: there is no versioned commission-rule snapshot per order item, no append-only balanced ledger or posting idempotency, no financial-hold event history, no verified delivery-evidence record, and no persistent payout batch/allocation/independent-approval/execution/reconciliation workflow. Current vendor authorization selects an active OWNER membership without an explicit membership selector; team roles and management are absent. Vendor/order/product suspension controls are incomplete.

This design now separates **existing** schema/source behavior from **proposed** extensions. It preserves the existing customer-facing `Order`, `OrderItem`, customer identity, checkout/payment flow, inventory, Admin routes, and existing records. It specifies future tenant authorization, fulfillment, commission snapshots, ledger, holds, delivery evidence, payout workflow, additive migrations, and measurable verification, without authorizing implementation.

**Implementation is not authorized.** This task permits documentation/design only. No database target is approved or verified. Decisions #1, #2, #3, and #14 remain policy-only; #7 and #13 have limited approved directions only, with details pending. Decisions #4–#6, #8–#12, and #15–#20 remain pending. See Sections 10 and 15 and the linked Phase 1 specifications.

## 2. Scope, evidence, and non-goals

### Inspected for this design

- Architecture plan: Sections 2–6, 10–13, 18–23, and 27, including the Section 27 status register and detail relevant to ownership, access, order grouping and migration.
- Implementation roadmap: Phase 1 foundation, later phase dependencies, expand/backfill/rollback sequence, security/tenant isolation, tests and approval gates.
- Phase 0 assessment: current model, Admin boundary, decision statuses, external verification limitations and test history.
- Source: `prisma/schema.prisma`; `server/auth.js`; `server/routes.js`; `server/product-inventory.js`; `server/controllers/order.controller.js`; `server/controllers/product.controller.js`; `server/routes/admin-product.routes.js`; relevant checkout/order route modules.
- Existing tests read for future requirements only: `server/commerce.test.js`, `server/orders.test.js`, `server/product-inventory.test.js`, `server/stock-movements.test.js`, `server/order-lifecycle.test.js`, and `server/admin-products.test.js`.
- Current marketplace source: `server/middleware/vendor.js`, `server/middleware/marketplace.js`, `server/controllers/vendor.controller.js`, `server/controllers/vendor-product.controller.js`, `server/controllers/vendor-order.controller.js`, `server/controllers/finance.controller.js`, `server/vendor-order-routing.js`, `server/webhooks.js`, `server/razorpay-webhook.js`, and `server/shipping.js`.
- Current checked-in migration SQL for the marketplace foundation, aggregate commission fields, category commission rate, and legacy payout model. This is static repository inspection only; no migration ledger or database was queried.

No environment/secret files were read. No database, Supabase project, live provider, hosting account, DNS record, or production/staging system was accessed. Tests/builds/migrations were not run.

### Explicitly out of scope

- Changing `prisma/schema.prisma`, creating/editing/applying migrations, seeding or connecting to any database.
- Source code, API, Admin Dashboard, customer auth, checkout, payment, inventory, shipping, order, notification or business-logic changes.
- Collecting vendor/KYC/customer data, or deciding unapproved eligibility, tax, invoice, commission, payout, privacy, shipping, public-store or session policies.
- Declaring RLS deployed, selecting a production database role, or verifying backup/restore or external provider capability.

## 3. Existing schema facts and invariants

| Existing structure | Design consequence |
|---|---|
| `UserRole` is `customer` or `admin`; `User` includes a narrow default-off payment-reconciliation flag. Existing auth verifies a bearer JWT against a non-revoked, unexpired `AuthSession`. | Do not add a vendor identity to `UserRole`, repurpose `admin`, or treat a customer/admin account as vendor authorization. Preserve current `/api/admin/**` middleware. |
| `Product` has global unique `slug`; `ProductVariant.sku` is globally unique and variants belong to a product. | Initially preserve global slug/SKU uniqueness. Scope variants, media, cart and stock through the owning product, never by variant ID alone. |
| `Product.vendorId` exists but is nullable; current availability checks treat `NULL` as platform-owned. Current public/cart/checkout source also checks `Product.status`, `isActive`, active vendor and active category for vendor items. | No row-level mapping or proof establishes that every null-owned product is UVS Prime inventory. A migration gate must distinguish verified first-party ownership from unknown ownership; do not silently infer it. Product moderation/review state remains a separate policy gap. |
| `Order` is the parent customer order and stores totals, address/contact snapshots, payment state/IDs and one set of shipment fields. | Keep parent order IDs, totals, payment behavior and legacy shipment fields. New seller fulfillment must be represented separately. |
| `OrderItem` stores product/order/tax/return snapshots and nullable `vendorId`, `vendorOrderId`, `sellerNameSnapshot`, and `sellerSlugSnapshot`; a composite relation ties the line to a matching vendor group. | Preserve existing seller snapshots; add immutable commission-rule/amount snapshot only after policy and currency decisions. Do not recalculate history from current Category values. |
| `OrderItem` references `Order` with cascade and `Product` with restrict; stock movements and lifecycle/finance evidence have restrictive relationships. | Treat historic commerce and evidence as immutable; new marketplace relations must not enable cascade deletion of historical obligations. |
| Checkout revalidates server-side data, creates one parent order with items in a transaction, reserves stock through idempotent stock movements, and uses an existing checkout request ID. | Future seller grouping must remain atomic with parent/item creation and stock reservation; preserve idempotency and single-vendor behavior. |
| `Vendor`, `VendorApplication`, `VendorMembership`, `VendorOrder`, `VendorPayout`, `MarketplacePermissionGrant`, and `MarketplaceAuditLog` already exist in `schema.prisma`; vendor application/product/order and marketplace finance routes are present. | Treat them as a partial implementation, not a future schema from scratch. Source does not provide complete suspension/grant lifecycle, team roles, financial ledger, or payout controls. |
| `Category.commissionRate` has a `10.00` default; `VendorOrder` stores aggregate commission/GST/net payout and a payout eligibility timestamp. `VendorPayout` has only `PENDING`/`PAID`, amount/reference/paidAt. | Values/formula and payout eligibility are observable implementation behavior, not approved policy. No immutable per-item rule snapshot, authoritative ledger, or verified settlement evidence exists. |
| Cancellation and return records are parent-order limited; refund reviews are manual review records, not provider refund execution. | Do not claim this foundation enables partial seller cancellation/returns/refunds. Those policies and lifecycle changes are separately gated. |
| Existing RLS migration enables RLS on auth-token tables only; the inspected migrations contain no policy statements. Runtime DB role/policies are unknown. | No marketplace RLS is present or verified. Application-level tenant authorization remains mandatory. |

These are source observations, not evidence of deployed database state.

## 4. Existing marketplace schema and proposed additive design deltas

The following inventory distinguishes checked-in schema from design-only additions. It does not establish that the migrations are applied to any database.

| Model / field group | Checked-in state | Design disposition |
|---|---|---|
| `Vendor` | Exists with `id`, string `kind`/`status`, `displayName`, nullable unique `publicSlug`, timestamps and relations to applications, memberships, products, orders, payouts, grants and audit. | Preserve identity and restrictive commerce relations. Final status/kind vocabulary, first-party identity, closure/suspension operations and public profile rules remain owner-gated. |
| `VendorApplication` | Exists with optional applicant/vendor FKs, string status, `applicationData Json?`, submission/reviewer/decision metadata and revision. Current code stores normalized store name, GSTIN shape, and contact details in the JSON document. | Preserve history. Add revisioned review/audit and private evidence references only after onboarding and privacy decisions; no raw document store is designed or approved. |
| `VendorMembership` | Exists with unique `(vendorId,userId)`, string role/status, grant/revoke actor/time/reason fields. Current middleware permits only active OWNER membership and active vendor. | Preserve explicit tenant scope. Add team roles only after approval; do not let middleware's current first-match behavior silently define multi-membership selection. |
| `Product.vendorId` | Exists nullable, FK `RESTRICT`, indexed with status/isActive/createdAt. Current source treats null owner as platform-owned. | Retain nullable until verified backfill and writer safety. Add a verified ownership-resolution/quarantine mechanism before enabling multi-vendor public behavior for unmapped rows. |
| `VendorOrder` | Exists with `orderId`, `vendorId`, string status, aggregate `commissionAmount`, `gstOnCommission`, `netPayoutAmount`, `payoutEligibleAt`, nullable `payoutId`, timestamps, unique `(orderId,vendorId)` and composite unique `(id,orderId,vendorId)`. | Preserve as operational/snapshot aggregate only; it is not an authoritative ledger. Do not silently repurpose legacy `payoutId` for new settlement allocations. |
| `OrderItem` seller fields | Exists nullable `vendorId`, `vendorOrderId`, `sellerNameSnapshot`, `sellerSlugSnapshot`; composite FK references group/order/vendor. | Preserve past values. Add a unique, immutable per-line commission-rule snapshot only after policy/rule-version contract is approved. |
| `MarketplacePermissionGrant` | Exists with subject, string permission, nullable vendor scope, grant/revoke actor/time/reason and indexes. Current code recognizes `MARKETPLACE_ADMIN_REVIEW` and `MARKETPLACE_FINANCE_ADMIN`. | Keep explicit grants independent of `UserRole`. Future fine-grained permissions require deliberate migration; do not promote old grants automatically to payout actions. |
| `MarketplaceAuditLog` | Exists with actor/snapshot, action/target, optional vendor/reason/request/outcome and JSON evidence. | Add event taxonomy and DB-enforced append-only controls; current schema alone does not prevent update/delete. |
| `VendorPayout` | Exists with amount, enum `PENDING`/`PAID`, reference, paidAt and vendor relation. | Treat existing rows/`VendorOrder.payoutId` as legacy evidence until records are inspected in a separately authorized isolated database. New workflow must not infer execution/reconciliation from these labels. |
| `Category.commissionRate` | Exists `Decimal(5,2)` default `10.00`; checkout uses it with the current discount/commission/GST arithmetic. | Preserve current value for compatibility, but do not treat it as approved policy. Add versioned rule and order snapshot design below; no rate/formula is approved by this document. |
| `OrderTrackingEvent`, `WebhookEvent`, `PaymentAttempt`, `PaymentOutboxEvent`, `StockMovement` | Existing generic event, payment, stock and outbox evidence; several event keys are unique and stock movement has an idempotency key. | Reuse for the purposes they already safely support; they do not prove delivery authenticity, marketplace ledger posting, payout execution, or generic marketplace event delivery. |
| Commission rules/snapshots, ledger, seller shipments, delivery evidence, financial holds, payout batch/allocation/approval/execution/reconciliation, generic request idempotency | No such complete models exist in the checked-in Prisma schema. | Proposed only in linked specifications. Fields, state machines, migration SQL, and database enforcement require approval and review before any implementation. |

The subsections below retain the existing relationship and migration analysis. Any "candidate" or "proposed" fields are design additions unless the inventory above identifies them as current. Exact business states depend on pending Decisions #4–#6, #7–#13, #15, #18, and #20. For the normative role/permission matrix and finance/ledger state machines, see the [security and authorization specification](./UVS-PRIME-PHASE-1-SECURITY-AND-AUTHORIZATION-SPEC.md) and [financial ledger and payout specification](./UVS-PRIME-PHASE-1-FINANCIAL-LEDGER-AND-PAYOUT-SPEC.md).

### 4.1 `Vendor` — existing model

**Purpose:** stable seller/tenant identity used by product ownership, memberships, and seller order groups. It is not a user account and must not itself grant access. The current model already exists with string `kind` and `status`; the application currently creates an approved application as `kind: RETAIL`, `status: ACTIVE`. There is no verified one-platform-vendor row or suspension/reactivation management workflow.

| Field / design note | Purpose / constraint |
|---|---|
| `id` | Stable primary key; retain permanently once referenced by products or orders. |
| `kind` | Candidate distinction such as platform first-party vs third-party seller. Exact platform-record policy and one-platform invariant require owner/design approval. |
| `status` | Operational vendor state distinct from application, product moderation, membership, and payout state. Candidate states must be reviewed under Decision #6. |
| `displayName` | Current store display value; do not use as historical order evidence. |
| `publicSlug` | Optional and nullable only if/when Decision #19 approves public stores; unique among non-null values. Not an authorization boundary. |
| `createdAt`, `updatedAt`, activation/suspension timestamps | Lifecycle metadata. Actor/reason history belongs in audit events, not only mutable current-state columns. |

**Relations:** one vendor to many memberships, products and VendorOrders; optionally applications after approval/linking.  
**Deletion:** no hard delete once referenced; use a separately approved closure/deactivation process. Foreign keys from products/orders should use `RESTRICT`, not cascade.

### 4.2 `VendorApplication` — existing model

**Purpose:** retain an applicant’s submission/review history separately from a vendor’s operational status or a user’s membership.

The current model already includes optional `applicantUserId`, optional resulting `vendorId`, `applicationData Json?`, status, reviewer/decision fields, revision, and timestamps. Submission is authenticated; current approval creates the Vendor and OWNER membership in one application transaction. The current application schema validates/stores store name, GSTIN format, and contact details, but no external KYC verification is established. Do not treat JSON data or the current workflow as a privacy/legal approval.

| Field / design note | Purpose / constraint |
|---|---|
| `id` | Primary key/application reference. |
| `applicantUserId` | **Candidate required FK** to an existing authenticated user, matching Architecture Plan §7's verified-account application flow and Decision #3's identity boundary. It grants no vendor access. If the owner chooses unauthenticated public intake, this field must instead be nullable and a minimized applicant contact/identity snapshot plus account-linking and #15 retention rules must be designed before schema approval; that alternative is not silently selected. |
| `vendorId` | Nullable link to the resulting vendor after approval, if that lifecycle is selected. Must not imply approval by itself. |
| `source` | Optional invited/public source only if both routes are approved under Decision #4. Invitation is not approval. |
| `status` | Candidate application-only state; must not encode vendor activation, product publication, membership, or payout state. Exact state machine is pending. |
| `submittedAt`, `reviewedAt`, `reviewerUserId`, `decisionReason`, `revision` | Review/re-submission chronology and accountability. Keep audit history; do not overwrite prior decisions without an event trail. |
| `verificationReference` | At most a restricted opaque reference/result pointer after Decisions #5/#15 approval. Do not store raw identity documents, public URLs, credentials, or unrestricted file paths here. |

**Indexes:** `(applicantUserId, status, submittedAt)`, `(status, submittedAt)`, and `(vendorId)` where needed.  
**Duplicate handling:** do not impose a unique email/address/business-name rule before approved policy. Use reviewer-visible duplicate candidates only if the comparison purpose, fields and retention are approved. Preserve rejected/withdrawn/resubmitted history.  
**Deletion:** retain or anonymize according to the approved privacy/retention schedule; no cascade deletion of review/audit evidence.

### 4.3 `VendorMembership` — existing model

**Purpose:** explicitly grant a user scoped access to one vendor. This is the authorization source; `User.role`, application submission, invitation, or a browser-selected vendor ID is not.

The current model already has a unique `(vendorId,userId)` key and grant/revoke metadata. `server/middleware/vendor.js` currently searches for the earliest active OWNER membership for the user and active Vendor, with no request selector; team roles and membership administration routes were not found. The future contract below requires explicit per-request selection and fresh authorization when multiple memberships exist; do not treat the current `orderBy` as that design.

| Field / design note | Purpose / constraint |
|---|---|
| `id` | Primary key. |
| `vendorId`, `userId` | Required FKs to `Vendor` and `User`; a membership joins one user to one vendor. |
| `role` | Least-privilege vendor role, exact role set pending owner/security review. Do not overload the global `UserRole`. |
| `status` | Candidate lifecycle such as pending/active/suspended/revoked; exact meanings and transitions require Decision #4/#6 approval. Only an authorized, active membership may grant access. |
| `grantedAt`, `grantedByUserId`, `revokedAt`, `revokedByUserId` | Current state metadata. Capture all state changes in an append-only audit trail; never let a member grant or elevate their own access. |

**Constraints/indexes:** unique `(vendorId, userId)` if one current membership row is retained and revocation history is represented in audit events; indexes `(userId, status)` and `(vendorId, status)`. If the approved policy requires multiple historical membership rows, replace that uniqueness with a reviewed “one active membership per pair” design.  
**Access:** verify membership server-side on every protected request; scope every query and nested mutation. Revocation must deny subsequent API requests.  
**Deletion:** revoke/disable, do not cascade-delete audit history.

### 4.4 `Product.vendorId` — existing nullable field; migration completion proposed

**Purpose:** give each sellable listing exactly one authoritative owner, including UVS Prime’s own catalog after a controlled mapping. The nullable field and restrictive Vendor FK already exist; deployed backfill/constraint state is unknown.

- Retain nullable during ownership resolution; consider making it required only after every in-scope product is verified and all writers are safe.
- FK to `Vendor` with `RESTRICT`; no default inferred from email, URL, creator, category, or Admin account.
- New writes must assign ownership from trusted server context or a separately authorized first-party operation; reject client attempts to set/change ownership.
- Proposed query index: `(vendorId, status, isActive, createdAt)`; add only measured category/search combinations needed by approved API plans.
- Preserve existing unique `Product.slug`, variant SKU, IDs, price, stock and public URL behavior for the initial design. Any seller-specific slug/SKU policy is unresolved.
- Variants inherit ownership through their parent `Product`. A vendor cannot attach another vendor’s variant, image or stock movement by supplying its ID.
- Keep moderation separate from the existing `ProductStatus` (`draft`, `published`, `archived`). The exact added moderation field/state machine is not specified here because Decision #6 remains pending.
- **Current behavior:** source treats `vendorId == null` as platform-owned. For non-null vendor IDs, public/search/category/detail/related/cart/checkout source filters require active Vendor and active Category in addition to published/active Product. Product moderation state remains coupled to existing `ProductStatus`/`isActive`; a separate marketplace moderation workflow is not present. No data inventory proves that every null-owned product is UVS Prime inventory.
- **Fail-closed future publication invariant:** do not enable third-party marketplace listing or purchase unless ownership is verified, Vendor is active/approved, Product has the separately approved moderation state, and existing availability/category/variant conditions pass. Unknown ownership must be quarantined, not inferred. Apply the rule consistently to direct URLs, discovery/search/category/related, cart read/add/update and checkout; cache invalidation or uncacheable seller-dependent responses must prevent stale visibility after suspension. Exact states, first-party compatibility mapping and publication policy remain pending Decisions #6/#19.
- Preserve the existing first-party Admin product workflow and its routes. During a separately approved cutover, a compatibility design may map the trusted Admin publish action to the approved first-party vendor/moderation states without changing the existing UI/API contract; this mapping and treatment of historic products require owner approval under Decision #6. Until the mapping is approved and validated, do not enable vendor/public marketplace behavior for unmapped products. Do not silently equate a historic `published` value with a new moderation decision.
- Product transfer/reassignment is not a routine update. Historical seller snapshots remain authoritative; any transfer policy needs explicit owner approval, audit, and migration review.

### 4.5 `VendorOrder` — existing operational group; financial authority proposed

**Purpose:** one seller-specific operational group under the existing customer-facing `Order`, without replacing the parent.

The model, parent/vendor relations, unique `(orderId,vendorId)`, composite `(id,orderId,vendorId)` key, aggregate financial fields, `payoutEligibleAt` and legacy `payoutId` exist in the checked-in schema. Checkout currently creates a group for each non-null vendor ID and stores seller aggregates. These mutable aggregates are not a ledger and must not become payout authority.

| Field / design note | Purpose / constraint |
|---|---|
| `id`, `orderId`, `vendorId` | Stable ID plus required parent-order and seller FKs. Keep referenced rows on `RESTRICT`. |
| `status` | Seller-group lifecycle separate from parent `Order.status` and `paymentStatus`. Exact states/aggregation are pending Decisions #6/#10/#11. |
| `createdAt`, `updatedAt`, processing/fulfillment timestamps | Operational timeline; do not overwrite parent timestamps or payment evidence. |
| Amount snapshots | Candidate seller-group subtotal/discount/shipping/COD/tax/total fields only after Decisions #7–#12 define allocations. Do not choose amounts, commission bases, or tax treatment in this document. |
| `currency` | Explicit representation may be required for future finance, but allowed launch currencies and region remain pending Decision #12. |

**Constraints/indexes:** unique `(orderId, vendorId)` if a parent has at most one group per vendor; index `(orderId)` and `(vendorId, status, createdAt)`. A parent with multiple packages still has one group per seller; package records are a later, separately designed fulfillment extension.  
**Consistency:** parent status is an aggregate/compatibility view, never a substitute for seller-group state. A vendor cannot change parent payment status or sibling group state.

### 4.6 `OrderItem` seller snapshots — existing partial snapshot

Preserve `OrderItem.orderId` and current product/order snapshots. Nullable `vendorOrderId`, `vendorId`, `sellerNameSnapshot`, and `sellerSlugSnapshot` already exist and are populated by checkout for vendor items. The current model has no immutable commission rule/rate/base/tax snapshot.

| Field / design note | Purpose / constraint |
|---|---|
| `vendorOrderId` | Nullable during backfill; required for new multi-vendor-capable writes. Identifies the seller group for this line. |
| `vendorId` | Immutable transaction-time seller identity, retained even if future vendor profiles change. Must equal the group’s seller. |
| `sellerNameSnapshot` | Transaction-time customer-facing seller label. Legal seller identity/invoice wording remains pending Decision #9 and must not be inferred from this label. |
| `sellerSlugSnapshot` | Optional only if a public store/slug is approved; not a permission check. |

**Referential integrity:** retain `orderId`; constrain `(vendorOrderId, orderId, vendorId)` to the matching VendorOrder tuple (or an equivalent composite relation), so an item cannot be attached to a different parent or seller group. A normal FK to `vendorOrderId` alone is not sufficient if it permits parent/vendor mismatch. Add a matching unique key on VendorOrder only if needed by the chosen composite FK. Where Prisma cannot express the exact invariant, document and review a database constraint plus service-level validation before migration approval.

**Order-time owner invariant:** inside the same checkout transaction, read the authoritative `Product.vendorId`, verify the variant belongs to that product using the existing product/variant relation, and derive—not accept from the client—both the `VendorOrder.vendorId` and `OrderItem.vendorId` snapshot from that product owner. Before commit, require `OrderItem.productId`/`variantId`, snapshot vendor and `VendorOrder` parent/vendor tuple to agree. Reject missing or changed ownership and roll back the entire parent/group/item/stock operation. The composite group constraint protects group consistency; it does not by itself prove the line's vendor matches its product.

**Ownership changes:** ordinary product edits cannot change `Product.vendorId`. If a transfer is ever approved, require a separately designed, reasoned and audited transfer procedure; do not change prior `OrderItem`/`VendorOrder` snapshots or rewrite financial, shipment, refund or customer history. No transfer policy is approved here.

**Historical rows:** added columns begin nullable. Keep legacy rows intact until ownership is verified. Once mapping is approved and validated, legacy lines may receive a first-party group/snapshot; do not invent a third-party seller, rewrite item values, or create historical commissions. If ownership cannot be established, leave the row explicitly unmapped and block seller-facing/financial use rather than guess.

**Index:** add a reviewed index beginning with `vendorOrderId` (for example `(vendorOrderId, createdAt)` if the timestamp/order pattern warrants it). PostgreSQL does not automatically index referencing FK columns; confirm actual query plans and avoid redundant indexes.

### 4.7 `MarketplacePermissionGrant` — existing broad grant record

**Purpose:** persist explicit Marketplace Owner and delegated marketplace permissions independently of `User.role`. Neither an existing Admin role nor Vendor Membership implies marketplace-wide authority.

The model exists with a string `permission` and optional vendor scope. Current code checks global `MARKETPLACE_ADMIN_REVIEW` and `MARKETPLACE_FINANCE_ADMIN` grants. There is no verified owner identity binding, grant/revoke administration workflow, detailed operator/approver permission catalog, or durable payout checker workflow. The proposed permissions in the linked security spec are additions and must not be inferred from these existing grant values.

| Field / design note | Purpose / constraint |
|---|---|
| `id` | Stable grant-record primary key. |
| `subjectUserId` | Required FK to the specifically authorized `User`; never resolve by email, domain, signup order or request payload. `RESTRICT` deletion while grant history references the user. |
| `permission` | Explicit permission identifier; candidate examples include owner governance, vendor review, finance read, payout preparation and payout approval. Exact permission set and delegation limits remain unapproved. |
| `scopeVendorId` | Nullable for genuinely marketplace-wide grants; otherwise FK to the one vendor scope, with `RESTRICT`. Never interpret null as permission unless the permission definition explicitly requires global scope. |
| `grantedByUserId`, `grantedAt`, `grantReason` | Granting actor, timestamp and required reason. Actor FK uses `SET NULL` only with an immutable actor-ID snapshot retained in the audit event. Initial bootstrap cannot omit an accountable actor: any controlled bootstrap actor/evidence format requires separate approval. |
| `revokedByUserId`, `revokedAt`, `revokeReason` | Set once when revoked; do not delete/reuse the row. Revoker FK uses `SET NULL` with immutable actor-ID snapshot in the audit event. A later regrant creates a new grant row. |

**Constraints and authorization:** candidate uniqueness is one active grant per `(subjectUserId, permission, scopeVendorId)`; enforce active/non-revoked semantics in the authorization lookup and choose a database uniqueness strategy during schema review. Every grant/revoke is written atomically with an append-only `MarketplaceAuditLog` record. A grant is effective only when active and not revoked; stale UI state or a JWT claim cannot substitute for a fresh server-side grant check. Decision #1's owner identity/authority remains a policy-only approval; account binding, bootstrap, delegated scopes and grant implementation are not approved.

**Deletion:** no cascade deletion. A user with active grants must first have access revoked. Retain the grant record for its approved audit/retention purpose; hard deletion/anonymization of subject and actor identity is governed by pending Decision #15 and must not erase the grant/revoke trail.

### 4.8 `MarketplaceAuditLog` — existing record; append-only enforcement proposed

**Purpose:** append-only evidence for permission grants/revocations, vendor and application decisions, moderation, membership changes, security restrictions, exports, financial approvals and other sensitive marketplace actions.

The current model has actor/snapshot, action/target, optional vendor/reason/request/outcome, JSON evidence, and indexes. Application submission/review writes some events. Schema and ordinary application code do not provide database-enforced append-only semantics; vendor product/fulfillment actions also lack complete audit coverage.

| Field / design note | Purpose / constraint |
|---|---|
| `id`, `occurredAt` | Immutable event key and server-recorded timestamp. |
| `actorUserId` | Nullable FK to `User` with `SET NULL`; preserve an immutable actor ID/type snapshot so account closure does not erase attribution. System actors require a named service identity, not an unreviewable free-form user. |
| `action`, `targetType`, `targetId` | Stable action and target identifiers; do not put credentials, raw KYC documents, full payment secrets or unnecessary customer PII in these fields. |
| `vendorId` | Optional tenant scope FK with `RESTRICT`; retain a safe scope snapshot if later closure is approved. |
| `reason`, `request/correlation reference`, `outcome` | Required reason for sensitive decisions, trace correlation and result. Keep reason content minimal and access restricted. |
| `safeChangeEvidence` | Optional allowlisted/redacted before/after evidence; never a general dump of a user, order, KYC document or payment object. |

**Integrity, access and retention:** no update/delete API or cascade deletion; database privileges/constraints must enforce append-only behavior in a later approved implementation (service convention alone is insufficient). Restrict reads/exports to authorized audit/security roles and record access to sensitive audit data. Apply a documented retention trigger and legal-hold process. Decision #15 and qualified Indian privacy/legal/CA review must set retention and permitted anonymization; do not retain personal details indefinitely by default or delete financial/security evidence subject to a legitimate approved hold. Corrections are new events, never edits to prior evidence.

### 4.9 `VendorInvitation` — proposed only, conditional on Decision #4

If invitations are approved, use a separate invitation record rather than treating `VendorApplication.source` as an invitation security control.

| Field / design note | Purpose / constraint |
|---|---|
| `id`, `vendorId`, `invitedByUserId` | Invitation identity, target vendor and accountable inviter; vendor deletion is `RESTRICT`; inviter deletion is `RESTRICT` while invitation is live, then history is retained through the approved closure flow. |
| `recipientReference` | Private, minimized recipient reference; exact email/contact storage and lookup protections require Decisions #4/#15. Never expose it to other vendors. |
| `tokenHash`, `expiresAt`, `status`, `acceptedAt`, `revokedAt` | Store only a one-time token hash, never the invitation secret. Enforce expiry, single consumption and revocation server-side. |
| `applicationId` | Optional link to the resulting application, with `RESTRICT`; acceptance may create/link an application only. It never creates a Vendor Membership, approves the application or enables selling. |

Invitation actor/state changes are audited; preserve expired/revoked/accepted history under the approved retention policy. If invitations are not selected, do not build this model or infer that invitations exist. Whether account creation is required before application submission remains an owner decision.

### 4.10 Foreign-key and deletion policy summary

The checked-in schema already has several restrictive relations and composite order/vendor keys. The table records the desired policy and must be compared with each actual relation before any migration; it does not assert deployed schema state. Final schema and privacy/legal review remain mandatory.

| Relationship | Candidate deletion behavior | Reason / required handling |
|---|---|---|
| `Product.vendorId` → `Vendor`; `VendorOrder.vendorId` → `Vendor`; `VendorOrder.orderId` → `Order` | `RESTRICT` | No seller or parent deletion while commerce records refer to it; close/deactivate instead. |
| `OrderItem.vendorOrderId` / `vendorId` → `VendorOrder` / `Vendor` | `RESTRICT` | Preserve item, seller and parent-order evidence; never cascade seller closure into order history. |
| `VendorApplication.applicantUserId` → `User` | `RESTRICT` while the application is retained | Do not cascade-delete application/audit history. Account closure/anonymization must follow Decision #15; if policy instead requires nulling the FK, preserve only an approved minimal immutable applicant-ID reference. |
| `VendorApplication.reviewerUserId` → `User` | `SET NULL` plus immutable reviewer-ID snapshot | Reviewer account closure must not erase who decided the case. |
| `VendorMembership.userId` / `vendorId` → `User` / `Vendor` | `RESTRICT` | Revoke membership first; retain the membership/audit record. Vendor closure is soft. Any later identity erasure must follow #15 and cannot leave an active grant. |
| Membership grant/revoke actor FKs → `User` | `SET NULL` plus actor-ID snapshots in audit | Preserve grant/revocation attribution without cascade deletion. |
| `MarketplacePermissionGrant.subjectUserId` / `scopeVendorId` → `User` / `Vendor` | `RESTRICT` | Revoke active grants before account/vendor closure; retain grant history. |
| Permission grant/revoke actor FKs → `User` | `SET NULL` plus actor-ID snapshots in audit | Preserve accountable history if the actor account is later closed. |
| `MarketplaceAuditLog.actorUserId` / `vendorId` → `User` / `Vendor` | `SET NULL` for actor; `RESTRICT` for referenced vendor unless an approved closure process preserves a scope snapshot | Audit history must not cascade-delete; actor attribution remains through a minimized immutable snapshot. |
| Optional invitation inviter/application/vendor FKs | `RESTRICT` while live or retained | Revoke/expire first; preserve decision history and apply #15 retention/anonymization rules. |

Existing order data already uses mixed deletion semantics: `OrderItem.order` cascades from `Order`, while product references and financial/lifecycle evidence are restrictive. New marketplace FKs must not make parent order deletion bypass those existing evidence protections. The policies above are proposals, not validated Prisma relation declarations.

### 4.11 `MarketplaceOutboxEvent` (future domain-event requirement)

The existing `PaymentOutboxEvent` is payment-attempt-specific. Do not overload it for vendor lifecycle, moderation, membership, shipment or financial domain events. A separate generic marketplace outbox is not present in the inspected schema/source. If introduced, define a transactional outbox with immutable event key/source, aggregate type/ID, optional vendor scope, event type/version, allowlisted minimized payload, status/attempt/lease timestamps and processed outcome. Use a unique idempotency/source key and indexes for `(status, availableAt)` and relevant vendor/time queries. Outbox creation must commit atomically with the state transition; consumers must be idempotent and re-check current authorization/state before side effects. Keep customer/KYC/payment secrets out of payloads. Retain processed/error evidence under an approved schedule; do not cascade-delete queued or historical events. This is a proposed future model, not an implementation authorization or substitute for an operations/worker design.

## 5. Relationship and integrity summary

```text
User ──< VendorMembership >── Vendor ──< Product ──< ProductVariant
  │                              │
  └──< VendorApplication ────────┘  (optional resulting-vendor link)

Order ──< VendorOrder >── Vendor
  └──< OrderItem >── Product
             ├── vendorOrderId + orderId + vendorId must match one VendorOrder
             └── immutable seller identity/display snapshots
```

Proposed financial extension (detailed in the [financial ledger and payout specification](./UVS-PRIME-PHASE-1-FINANCIAL-LEDGER-AND-PAYOUT-SPEC.md)):

```text
OrderItem ──1:1── OrderItemFinancialSnapshot ──> CommissionRule/PolicyVersion
                           │
                           └──> LedgerJournal ──< LedgerPosting >── LedgerAccount
VendorOrder ──< DeliveryEvidence / FinancialHold
Ledger payable postings ──< PayoutAllocation >── PayoutBatch
PayoutBatch ──< PayoutExecutionAttempt / Reconciliation evidence
```

These are proposed additions; the current `VendorOrder` monetary aggregates and legacy `VendorPayout` are not a ledger or verified transfer record.

Required invariants for any later implementation:

1. A listing has one seller owner after the approved backfill/cutover; no `NULL`/ambiguous ownership on new sellable records.
2. One user can have no seller access without an active membership for that exact vendor and operation.
3. Every new `OrderItem` belongs to exactly one `VendorOrder`, and the group belongs to the same parent order and seller as the item snapshot.
4. Product/variant reads, stock changes, media operations and seller-order operations are scoped by the authorized membership, not by supplied IDs.
5. Parent order, payment attempt, customer status and current customer URL remain compatible; seller-group state is distinct.
6. Sensitive historical and financial records are never cascade-deleted through vendor closure, membership revocation or product archival.
7. Applications, vendor activation, product moderation, membership, seller order state and payout state remain separate state machines.
8. A Marketplace Owner/delegate action requires a persisted active `MarketplacePermissionGrant`; Admin role or Vendor Membership alone is insufficient. Grant/revoke and sensitive actions write append-only audit evidence in the same transaction.
9. Public listing and checkout fail closed unless the applicable vendor and product moderation approvals, existing availability checks and public-policy gates all pass. Pending Decisions #6/#19 block the corresponding vendor-public behavior.
10. At checkout, product owner, variant parent, VendorOrder owner and immutable OrderItem seller snapshot agree before commit; client seller IDs are ignored.

## 6. Tenant-isolation strategy

### Mandatory application authorization

- Authenticate through the existing session without changing customer/Admin authentication.
- Resolve active `VendorMembership` and its allowed role server-side for each request; do not cache authorization beyond approved revocation semantics.
- Derive the permitted vendor scope from that membership. Reject attempted ownership assignment or change in request payloads.
- Scope lists, details, filters, counts, pagination, search, nested relations, bulk operations, exports, uploads/media, and background jobs.
- Check ownership before each nested update; do not fetch globally by an untrusted ID and authorize only in the UI.
- Return safe denial/not-found behavior that does not reveal another vendor’s record existence.
- Marketplace-wide/owner access uses a separate explicit permission and audit; ordinary Admin remains unchanged.

### Active-vendor selection and resource authorization matrix

For a user with multiple memberships, `vendorId` may be supplied only as a **selector**. The server must validate that the selected ID has an active `VendorMembership` and the required permission for this request, then bind that single vendor scope to the request. Missing, inactive, ambiguous or unauthorized scope fails closed. Do not union a user's memberships for ordinary seller endpoints. Cross-vendor/global access requires a separate active `MarketplacePermissionGrant` and explicit audit. Re-read authorization on each request; do not rely on token claims or stale browser state. Background jobs must derive tenant scope from persisted records or a named, least-privilege system-job contract, never a caller-supplied vendor ID.

| Resource/operation | Vendor-scoped access rule | Minimum exposure / denial behavior |
|---|---|---|
| Products | Query and mutate only `Product.vendorId = selectedVendorId`; create derives owner from trusted server context. Check owner on every detail, bulk and nested write. | Do not accept client owner/moderation fields. A vendor cannot change `vendorId`; unpublished/unapproved products are not returned publicly or purchasable. |
| Variants, product media and categories | Resolve through a product already scoped to the selected vendor; enforce the existing product/variant composite relationship. | Never authorize from a variant, image or category ID alone. Reject references to another vendor's product/variant. |
| Inventory and stock movements | Scope stock actions to the selected vendor's Product and variant; check actor permission and idempotency key. | A vendor sees/mutates only its stock and permitted movement fields. No access to another seller's movement history or global stock exports. |
| VendorOrders and OrderItems | Query groups by selected vendor and require every item/group/parent tuple to satisfy the ownership invariant. Check each state transition. | Return seller-group DTOs only; never return the full parent Order, sibling groups/items or payment-attempt objects to vendor APIs. |
| Customer information | Derive only from the vendor's own order lines and fulfillment need; use purpose-specific allowlisted fields. | Expose only necessary recipient name/contact and delivery fields for the seller's assigned shipment. Do not expose customer account profile, unrelated addresses, payment credentials/references, full parent history or sibling sellers' data. |
| Shipments and tracking | Resolve shipment/package through a VendorOrder belonging to the selected vendor. | No cross-vendor packages or unrestricted parent shipment mutation. Callback/system processing uses authenticated provider evidence and persisted group mapping. |
| Exports and bulk actions | Apply the same vendor predicate before selection, aggregation, serialization and file generation; authorize the export operation separately. | Counts, pagination and errors must not reveal other vendors' existence. Record sensitive export actor, scope, outcome and reason. |
| Files and verification evidence | Product files are scoped through the owned product; application/KYC documents use a separate private, reviewer-authorized path. | No public KYC URLs, ordinary media bucket reuse, guessed object keys or cross-vendor downloads. Use short-lived authorized access only if later approved. |
| Reports and financial records | Vendor reports aggregate only that vendor's permitted orders and ledger records. | No marketplace totals, other-vendor rates, balances, payout status or global reconciliation evidence. Mask customer/beneficiary data. |
| Background jobs | Bind scope from a persisted OrderItem/Product/VendorOrder or explicitly named system operation; re-check current vendor/membership state at execution where applicable. | Ignore browser/request vendor context; log job identity and scope. No generic privileged job may serialize unrestricted tenant data to a seller. |
| Multiple memberships | Validate one explicitly selected active membership per seller request; separately check role for each operation. | Do not silently choose the first membership or merge all tenant data. Invalid/missing selection returns denial without identifying other memberships. |
| Membership revocation/vendor suspension | Check current membership and vendor status on every new request and before sensitive job side effects. | Revocation denies the next request regardless of token lifetime. Define handling for in-flight work; stop or safely reconcile it without permitting new reads/writes. Do not revoke a user's customer account or alter legacy Admin access as a side effect. |

### RLS is optional, separate, and unverified

The source migration enables RLS only for `AuthSession` and `PasswordResetToken`, with no policy statements in the inspected migration. There is no evidence of marketplace RLS or the deployed runtime role. Decision #18 remains pending.

If RLS is later chosen and approved, first verify the actual application role is not table owner/superuser/`BYPASSRLS`; design explicit fail-closed policies; evaluate `FORCE ROW LEVEL SECURITY`; set actor/vendor context transaction-locally in the same Prisma transaction as protected work; and test connection-pool reuse under the intended role. RLS must not replace application authorization. This design does not claim RLS is active or selected.

## 7. Existing-data ownership and preservation plan

No production data was inspected; actual row counts, product ownership, legacy inconsistencies and migration state are unknown.

### Proposed mapping policy

1. Under separate approval, perform a read-only inventory against an explicitly named, isolated non-production dataset whose provenance represents the intended migration target (for example, an approved sanitized copy). A local/empty development database cannot establish production ownership or row coverage. Any direct production/staging/Supabase inspection requires separate explicit authorization. Record counts and unresolved ownership cases without modifying rows.
2. Obtain owner confirmation that the selected platform Vendor record represents UVS Prime as first-party seller. Use an explicit stable seed key/operation; never infer the record from a user email or domain.
3. Map existing Products to the platform seller only after confirming the historical catalog is first-party. Preserve product, variant and SKU IDs, stock, price history and URLs.
4. Map existing OrderItems from verified order-time product ownership only. Because the current system has no seller history, do not claim historical ownership can be inferred from a future Product owner if ownership could have changed.
5. If legacy groups are needed, create one first-party VendorOrder per parent only for validated items. Preserve parent order numbers, IDs, total, payment state/attempts, shipping data, timestamps, item snapshots, cancellation/return/refund records and tracking events.
6. Mark any legacy group/source explicitly if required for reporting. Do not create retroactive commission, seller payable, refund liability or payout evidence.
7. Keep unresolved records nullable/unmapped and exclude them from seller access/financial reports until reviewed. Never “fix” totals or rewrite history to make a backfill pass.
8. Reconcile pre/post counts, orphan references, parent-to-child item coverage and sums before tightening constraints.

### Records that must not be destructively rewritten

Preserve existing User/Product/Variant identifiers, slugs/SKUs, Order/OrderItem identifiers and snapshots, parent totals/taxes/addresses/status, payment attempts and provider IDs, webhook/outbox evidence, StockMovement rows/idempotency keys, lifecycle/return/refund records, invoices and tracking/shipment evidence. Do not delete these records as a rollback strategy.

## 8. Proposed expand-and-contract migration sequence

This is a future sequence, not authorization to create or apply a migration.

| Step | Future action after explicit approvals | Gate/evidence |
|---|---|---|
| 0. Design sign-off | Freeze field dictionary, enum semantics, constraints, index rationale, tenant threat model, and legacy mapping rules. | Owner approves relevant decisions; database/security review; no unresolved field embeds a pending business value. |
| 1. Environment readiness | Provision/identify an isolated development database and verify it is not production, staging, or an existing shared Supabase target. | Explicit database approval, target identity, least-privilege role and rollback owner. No target is approved; environment configuration was not verified. |
| 2. Baseline inventory | Read-only counts and ownership/orphan analysis; preserve a reviewable baseline. | Explicitly authorized read-only access and target confirmation. |
| 3. Expand schema | The core Vendor, VendorMembership, VendorApplication, MarketplacePermissionGrant, MarketplaceAuditLog, nullable Product ownership, OrderItem seller/group snapshots, VendorOrder and legacy VendorPayout already exist in the checked-in schema/migration history. Add only reviewed missing functionality: conditional invitation, separate moderation/evidence if approved, versioned commission rules and immutable item snapshots, append-only ledger/journal/postings, holds, delivery evidence, payout batch/allocation/approval/execution/reconciliation, and any justified constraints/indexes. Existing migration deployment is unknown. | Separate written Prisma/migration implementation approval after model-by-model diff. Do not recreate, drop, rename, or repurpose existing columns/models. Expand only; do not make a pending business value a schema default. No migration or validation is authorized here. |
| 4. Platform seller creation / mapping | The Vendor model exists, but existence of a canonical first-party Vendor row and deployed product ownership are unverified. If approved, establish a deterministic platform identity and map only verified records through a repeatable operation. | No email/domain inference; owner-approved mapping and reviewed uniqueness. Leave unknown ownership unresolved; do not assume null means first-party in stored data. |
| 5. Compatibility release and writer cutover | Use an approved mixed-version safety method from §8.1. Before marketplace/public behavior is enabled, prove no old writer can create an unowned Product. | Separate source implementation authorization and compatibility tests; catalog-write pause or a specifically reviewed and tested database enforcement mechanism. |
| 6. Bounded backfill | Populate Product.vendorId only for verified ownership; populate missing seller snapshots/groups only where order-time evidence exists and policy approves. Do not fabricate commission, tax, ledger, payout or delivery evidence. | Verified ownership map; idempotency/checkpoint plan; unresolved lines remain unmapped; no retroactive money entries. |
| 7. Validate | Compare counts, FK orphans, item-to-group identity, parent totals, stock/order references and legacy API behavior. | Disposable approved database; non-owner authorization tests; reviewed evidence. |
| 8. Constrain | Tighten ownership nullability or add stronger composite ownership, snapshot, idempotency, ledger-balance and allocation constraints only after verified coverage and writer safety. If history cannot be substantiated, retain legacy/unverified state rather than force a fabricated mapping. | Explicit migration approval, lock/availability plan, backup/restore rehearsal, financial/accounting approval for ledger constraints. |
| 9. Enable by feature gate | Keep vendor onboarding, listings and seller checkout disabled until policy, authorization and regression gates pass. | Separate phase approval and acceptance record. |

Index proposals in Section 4 are hypotheses; inspect query plans on synthetic/approved data and add only necessary indexes. A partial unique index for a single platform Vendor may require reviewed SQL if Prisma cannot express the predicate. Do not add triggers, RLS or other database behavior without explicit design and migration approval.

### 8.1. Mixed-version product-writer safety

The current Admin product-create path does not assign `Product.vendorId`; the column exists but is nullable, so the path can create a null-owned product. A previously deployed binary or any other writer can also continue inserting `NULL`. Therefore, “new code writes ownership” is not a sufficient cutover guarantee.

**Recommended default: coordinated write pause and complete writer drain.** After separately approved schema expansion and platform Vendor creation, pause all product create/update/publish operations; deploy the compatibility version to every API instance/worker or other writer; verify old instances and queued old-version jobs are drained; verify first-party Admin writes assign only the approved platform Vendor; backfill existing products from a verified ownership map; validate no null/invalid owner remains for the cutover scope; then resume writes. Keep vendor selling/public listing disabled until Decision #6/#19 gates and all validation pass. If the deployment cannot prove all writers are upgraded or drained, keep writes paused.

**Alternatives considered:**

1. **Database `NOT NULL`/constraint immediately:** strongest fail-closed protection once existing rows are backfilled, but old binaries will fail product writes. It is not a safe mixed-version bridge by itself; use only after data validation and an approved maintenance/compatibility plan.
2. **Database default:** a constant default can assign only a pre-created, stable, explicitly approved platform Vendor ID. It cannot safely infer ownership dynamically. It may silently misclassify vendor writes, tests, imports or future actors; require a reviewed schema design, migration ordering, explicit write semantics and rollback plan before considering it.
3. **Database trigger:** may protect old writers, but can misattribute records, hide an incompatible binary, create unexpected behavior for imports, and complicate Prisma/rollback. Do not assume it is safe. Consider only after database/security review proves the trigger applies to every writer, handles explicit seller ownership correctly, has deterministic auditability and is tested on an isolated representative copy.
4. **Application-level compatibility gate only:** useful after all active writers are updated, but cannot protect against an old binary still running. Require deployment evidence that old instances/jobs are drained; otherwise it is insufficient.

**Approval and rollback gates:** this strategy requires separate source and database implementation approval, an explicit write-pause owner/window, verified writer inventory, safe catalog maintenance behavior, backup/restore and rollback plan. If deployment fails, keep catalog writes paused and forward-fix or restore only under separate authorization; do not roll back to a binary that writes null ownership. A rollback build must retain the compatibility write rule, or writes remain paused. No trigger/default, write pause, database constraint, or deployment action is authorized by this document.

## 9. Rollback and recovery plan

- Before marketplace writes are enabled, application rollback may disable additive routes/feature flags while leaving additive tables/columns dormant.
- Never roll back to a product-writing binary that omits `vendorId` after ownership enforcement/cutover. Keep a compatible rollback build or pause product writes until a corrected build is deployed.
- Do not use a destructive down migration to remove seller data, groups, memberships, audit history or financial evidence.
- A partial backfill must be restartable and idempotent; record progress and compare to the immutable baseline. Correct errors through a reviewed forward migration or controlled compensating data repair.
- If any seller order or financial record exists, stop new marketplace writes and reconcile forward. Preserve external payment/shipping evidence and customer order history.
- Restore from backup only in a separately authorized environment after a tested restore plan and an approved decision about data-loss window. This design does not assert backups exist.
- Rollback must preserve existing Admin/customer route behavior and all old order/payment identifiers. No migration or restore action is authorized by this document.

## 10. Decision dependencies and statuses

Section 27 of the architecture plan remains authoritative as updated on 2026-11-16. The owner’s instruction of that date confirms limited directions within #7 and #13; this design records those boundaries without approving additional terms or implementation.

| Decision(s) | Current status | Phase 1 design dependency |
|---|---|---|
| #1 Marketplace ownership | **OWNER APPROVED — Phase 1 business decision only; no implementation authorization** | Business owner identity/policy only. Vendor record bootstrap, account binding and implementation still require separate approval. |
| #2 Existing Admin boundary | **OWNER APPROVED — Phase 1 business decision only; no implementation authorization** | Keep legacy Admin authorization unchanged; marketplace permission implementation is not approved. |
| #3 Identity and Vendor Membership | **OWNER APPROVED — Phase 1 business decision only; no implementation authorization** | Membership is a separate authorization record; actual auth/session compatibility and implementation remain unapproved. |
| #4 Vendor registration/onboarding | **RECOMMENDATION PENDING OWNER APPROVAL** | Application source, lifecycle, invitations/public intake, duplicate policy and approver roles must not be finalized as business behavior. |
| #5 Eligibility, verification and KYC | **RECOMMENDATION PENDING OWNER APPROVAL** | Do not define mandatory documents, collect real data or select a KYC provider. |
| #6 Vendor/product approval, suspension/reactivation | **RECOMMENDATION PENDING OWNER APPROVAL** | Keep vendor, product, membership and application states conceptually separate; exact states/actions await approval. |
| #7 Commission | **APPROVED DIRECTION** (limited); remaining terms **PENDING OWNER APPROVAL** | Hybrid direction; centrally controlled category rules may be part; preserve original commission-rule snapshot per order. No rate, vendor-specific exception, formula/base, tax, allocation, or effective-date detail is approved. |
| #8 Discount/shipping/COD allocation | **RECOMMENDATION PENDING OWNER APPROVAL** | Any child amount columns remain candidate-only until allocation basis and rounding are approved. |
| #9 GST/invoices | **RECOMMENDATION PENDING OWNER APPROVAL** | Do not add legal seller/tax invoice assertions or statutory fields without owner and qualified CA/lawyer review. |
| #10 Shipping/COD | **RECOMMENDATION PENDING OWNER APPROVAL** | VendorOrder is a grouping concept, not carrier/package/COD capability evidence. |
| #11 Cancellation/returns/refunds/chargebacks | **RECOMMENDATION PENDING OWNER APPROVAL** | No partial lifecycle states, refund authority or accounting reversals are specified here. |
| #12 Currency/region | **RECOMMENDATION PENDING OWNER APPROVAL** | Currency representation may be designed, but allowed currencies/regions remain open. |
| #13 Payout timing/method | **APPROVED DIRECTION** (D+4 eligibility only); remaining terms **PENDING OWNER APPROVAL** | D+4 after verified delivery with stated holds and schedule constraints; eligibility is not payment. No payout method, fixed cadence, automatic transfer, reserve, or execution policy is approved. |
| #14 Payout separation of duties | **OWNER APPROVED — Phase 1 business decision only; no implementation authorization** | Preserve maker-checker policy; this design creates no payout models or transfer authorization. |
| #15 Privacy/retention | **RECOMMENDATION PENDING OWNER APPROVAL** | Keep sensitive document collection/storage/retention out of scope pending purpose and professional review. |
| #16 Authentication/subdomain sessions | **RECOMMENDATION PENDING OWNER APPROVAL** | No session/cookie/BFF design or cross-subdomain behavior is approved. |
| #17 Hosting/domains/deployment | **RECOMMENDATION PENDING OWNER APPROVAL** | No environment, DNS, route, or deployment assumption is made. |
| #18 DB security/RLS/operations | **RECOMMENDATION PENDING OWNER APPROVAL** | Application scoping is mandatory; RLS is not selected or verified. |
| #19 Public vendor stores/SEO | **RECOMMENDATION PENDING OWNER APPROVAL** | Public slug/visibility fields are optional and must remain inactive unless approved. |
| #20 Implementation/launch authorization | **RECOMMENDATION PENDING OWNER APPROVAL** | Separate written scope approval required before source, Prisma, migration, database, test, or external work. |

Qualified Indian CA, lawyer, privacy professional and other relevant experts must review applicable KYC, data handling, seller terms, GST/invoice, accounting, payout, retention and customer/seller obligations. No legal/accounting determination is made here.

## 11. Future test requirements (not executed)

Tests were read only to identify relevant compatibility and future coverage. No tests were run for this documentation task. Detailed security/finance cases and acceptance evidence are in the [security specification](./UVS-PRIME-PHASE-1-SECURITY-AND-AUTHORIZATION-SPEC.md), [financial specification](./UVS-PRIME-PHASE-1-FINANCIAL-LEDGER-AND-PAYOUT-SPEC.md), and [migration and test plan](./UVS-PRIME-PHASE-1-MIGRATION-AND-TEST-PLAN.md).

| Test area | Future cases to add/preserve |
|---|---|
| Membership/authorization | Active membership for vendor A succeeds only within A; customer/no membership, pending/revoked membership and unrelated vendor are denied; ordinary Admin and Marketplace Owner access are independent. |
| Applications | Duplicate candidate handling does not silently merge; submitted/invited application does not grant membership; reviewer cannot self-approve; status/reviewer history persists. These depend on approved Decision #4/#5/#6. |
| Product ownership | Product create derives owner from trusted server context; attempts to set/change `vendorId` fail; variant/product/media/stock access is owner-scoped; global SKU/slug behavior remains unchanged. |
| Order group integrity | Parent order can have groups for distinct vendors; every line references exactly one group with matching parent and seller; forged cross-parent/vendor group IDs fail; single-vendor legacy fixtures remain compatible. |
| Backfill/constraints | Nullable expand period, batch idempotency, orphan detection, mapping of legacy records, uniqueness and FK checks, and exact before/after count/sum preservation in an approved disposable DB. |
| Existing commerce regression | Preserve coupon/threshold/COD totals from `server/commerce.test.js`; preserve server-owned checkout, order scoping and idempotency covered by `server/orders.test.js` only in an explicitly approved isolated DB; preserve stock/idempotency tests in `server/product-inventory.test.js` and `server/stock-movements.test.js`. |
| Existing lifecycle/Admin | Preserve cancellation/return/refund semantics from `server/order-lifecycle.test.js`; retain current Admin-only product routes/authorization in `server/admin-products.test.js`. |
| RLS, if separately chosen | Test under intended non-owner role with two vendors, all reads/writes, transaction-local context and reused pooled connections. Do not treat application mocks as RLS proof. |

### Two-vendor isolation test matrix (future; not executed)

Use synthetic vendors A and B, users with only A or B membership, one user with two independently granted memberships, an ordinary Admin, and an explicitly granted Marketplace Owner. Run every case through the API/service boundary and verify no unauthorized side effect or existence leak. These tests require a separately approved implementation/test scope.

| Attempt by A-scoped user | Expected result |
|---|---|
| Read/list/search/count/paginate B products, including guessed product or slug IDs | Deny or safe not-found; no B fields/counts/search snippets. |
| Update/delete/publish B product or attach B variant/category/media to A product | Deny; no mutation. Owner/moderation fields in payload are rejected or ignored server-side. |
| Read or adjust B inventory, stock movement, reservation or idempotency result | Deny; no stock change and no disclosure of B movement history. |
| Read B VendorOrder/OrderItem by ID, order number, parent ID or nested relation; mutate status | Deny; no sibling item, parent payment or customer detail returned. |
| Read B shipment/tracking data or alter its package via a parent-order ID | Deny; no state change. |
| Request exports, bulk operations, report totals or financial statements with B filters/IDs | Deny or return A-only results; counts and errors do not reveal B data. |
| Guess/download B product files, KYC objects, private application documents or signed links | Deny; no public object path or reusable URL. |
| Trigger or replay a background job with caller-supplied B vendor ID | Ignore caller scope and deny/skip safely; job derives persisted ownership and records outcome. |
| User with A and B memberships omits vendor selector or selects a revoked/unpermitted B membership | Fail closed; do not silently select or union scopes. A valid B selection is allowed only after fresh membership/permission validation. |
| Revoke A membership while token remains valid; reuse token or queued work | Next request denied; in-flight work is stopped or safely reconciled before further side effects. |
| Create checkout where an item references a product/variant owned by B but the VendorOrder or snapshot says A | Transaction fails closed with no parent/group/item/stock partial commit. |
| Existing first-party Admin creates or publishes a product during/after ownership cutover | Approved compatibility writer assigns the platform Vendor; old binaries are drained or blocked; existing Admin UX/API contract remains unchanged. |
| Ordinary Admin calls marketplace endpoint; Marketplace Owner without legacy Admin calls `/api/admin/**` | Marketplace access denied for ordinary Admin; legacy Admin access denied for owner absent independent Admin role. |
| Explicit Marketplace Owner performs authorized global review/export | Allowed only for granted permission and scope; action and sensitive export access audited. |

## 12. Risks and open technical questions

### Assumptions still requiring owner approval

The following are design candidates or operational assumptions, not settled business policy. Approval of Decisions #1, #2, #3 and #14 remains policy-only and does not authorize implementation.

| Assumption / candidate | Approval or evidence still required |
|---|---|
| One shared PostgreSQL database, one platform seller record, and one VendorOrder per `(Order, Vendor)` | Confirm the shared-tenancy and platform-seller implementation scope under #1/#18; verify the migration target and data provenance separately. |
| Vendor applications require an authenticated existing user; invitations are optional | Decide application eligibility and invitation/public intake under #4. If anonymous intake is allowed, change applicant nullability and define privacy-safe identity linking under #15 before schema freeze. |
| Membership is represented by one current row per `(Vendor, User)` with separate grant/revoke history | Approve vendor team roles, multi-vendor behavior, membership history and revocation semantics under #3/#4/#6. |
| Exact Marketplace Owner/delegate permission set, bootstrap actor and recovery procedure | #1/#2 business boundaries are approved only. Approve delegated scopes and separately authorize bootstrap/grant implementation; existing Admin authority remains unchanged. |
| First-party Admin publishing can map to the approved first-party moderation state without changing the existing workflow | Decide the first-party and third-party moderation/publication policy under #6 and public visibility under #19. Do not equate historic `published` status with moderation approval until confirmed. |
| Product ownership is immutable in ordinary operations; any transfer is exceptional | Approve whether transfers are prohibited or allowed, and define audit/customer/financial treatment under #6 and relevant #7–#11 decisions. |
| Applicant/account closure, actor snapshots, audit retention and anonymization | #15 remains pending; qualified Indian privacy/legal/CA review must determine purposes, retention triggers, legal holds and deletion behavior before real data collection or retention policy implementation. |
| Vendor-visible customer fields are limited to fulfillment needs | Approve exact purposes/fields, timing, masking and access logging under #15 and applicable shipping/consumer policies (#10/#11); no vendor access to full parent orders is assumed. |
| Product approval/vendor active status are hard requirements for public listing and purchase | Decision #6 controls status/authority; #19 controls public store/SEO. Until approved, keep third-party public exposure and checkout blocked. |
| Commission, amounts, discount/shipping/COD allocation, tax/invoices, refunds, currency and payout are not frozen by these models | #7/#13 have limited approved policy directions only; all calculation/settlement details and #8–#12 remain pending and require qualified Indian CA/lawyer review as applicable. Do not implement financial fields or seller balances as final semantics. |
| RLS, runtime role, worker, storage, hosting and domain behavior | #16–#18 and external capabilities remain pending/unverified; prove in separately authorized non-production environments before relying on them. |
| No implementation follows from accepting this design | Decision #20 remains pending. Every source/schema/database/test/provider/hosting activity requires its own written scope and authorization. |

### Risks and open technical questions

| Risk/question | Consequence | Required resolution |
|---|---|---|
| Legacy Product/OrderItem seller ownership cannot be inferred from source | Incorrect historical seller attribution or false liabilities | Approved read-only inventory and owner-confirmed mapping; leave ambiguous rows unmapped. |
| Product ownership and historical line snapshot can diverge | Reassignment could change apparent order seller | Make order-time seller snapshot immutable; define and approve product-transfer controls before implementation. |
| Composite parent/group/vendor constraint may be awkward in Prisma | Application bug could attach a line to another seller's group | Prove representable relation/unique key in schema review; add explicit database constraint if needed, only under migration approval. |
| Public seller slug, application status, product moderation and vendor status are unsettled | Schema can encode accidental policy or expose unapproved data | Keep optional/pending fields out of public behavior; approve #4, #6, #19 before finalizing state/publication model. |
| Money fields on VendorOrder imply unsettled allocation/tax semantics | Incorrect seller balances/tax documents | Treat monetary columns as tentative; settle #7–#12 and professional review before final financial contract. |
| Shared database/pooling/RLS role is unknown | False isolation assurance or unexpected access denial | Application scope first; verify role, policies and connection behavior only after #18 approval and isolated environment authorization. |
| Unique SKU/slug policy may not fit multiple sellers | Collision pressure may prompt unsafe uniqueness changes | Preserve current global constraints in initial design; obtain a separate product/SEO decision before changing them. |
| Old application writer omits `Product.vendorId` during rollout | New unowned products can bypass the intended ownership invariant or break after constraints tighten | Require coordinated write pause/drain or a separately reviewed, verified database enforcement design before resume; retain only compatible rollback binaries. |
| Product is `published` but vendor/moderation state is absent or unapproved | Unapproved listings can enter public catalog/cart/checkout through existing status-only filters | Add a consistent fail-closed vendor+moderation predicate to every public/read/purchase path; keep #6/#19 behavior blocked until approved. |
| Grant/audit history is only described as a policy, not persisted | Owner/delegate privileges and approvals cannot be independently reconstructed or revoked safely | Add grant and append-only audit records with actor snapshots, reason, timestamps, retention and deletion rules before implementing marketplace permissions. |
| Order line snapshot disagrees with product owner | Seller attribution, fulfillment and financial reports can be inconsistent | Derive seller from Product within checkout transaction; enforce group/parent relation and reject mismatch before commit. |

## 13. Implementation approval checklist

**Not approved by this design document.** Before any Phase 1 implementation, obtain and record all applicable items:

- [ ] Owner accepts this design as the technical proposal and explicitly authorizes a bounded source/schema/migration work package.
- [ ] Decision #20 receives separate written implementation authorization with exact files, environment, scope, reviewers and rollback owner.
- [ ] Relevant pending decisions are approved or explicitly deferred with dependent behavior blocked: at minimum #4–#6, #15 and #18 for the foundational identity/lifecycle/privacy/isolation model; #7–#12 before freezing financial/order allocation fields; #16/#17 before portal/session/hosting work.
- [ ] Qualified Indian legal/privacy/CA review is obtained for fields or behavior involving seller identity, KYC, retention, tax/invoice, money and personal data.
- [ ] An isolated development database is explicitly provisioned and authorized; target identity is documented. No production, staging, or existing Supabase database is used without separate explicit approval.
- [ ] Database owner/security reviewer approves role, grants, migration procedure and whether RLS is in scope. No RLS assumptions are made from repository migrations.
- [ ] Marketplace permission-grant and append-only audit models define active/revoked semantics, actors, reasons, timestamps, FK behavior, access controls and Decision #15 retention/deletion gates.
- [ ] Product publication/purchase predicate requires approved vendor and moderation status; first-party Admin compatibility is explicitly approved without treating historical `published` as automatic moderation approval.
- [ ] Tenant matrix covers all rows in §6, active-vendor selection, multi-membership, minimum customer fields, revocation and background jobs; the two-vendor negative matrix in §11 is accepted as a future test gate.
- [ ] Migration design includes compatibility window, nullable expansion, stable platform seller key, verified backfill, idempotency, constraints/indexes, lock plan, old-writer drain/enforcement and a rollback build that cannot create null ownership.
- [ ] Applicant nullability, invitation choice/lifecycle, each actor/subject FK deletion policy and the OrderItem group index are resolved before schema freeze; pending #4/#15 are not bypassed.
- [ ] Backup/restore rehearsal and migration rollback owner are approved and demonstrated in the authorized isolated environment.
- [ ] Future test plan covers legacy Admin/customer behavior, two-vendor tenant isolation, ownership/group composite integrity, data preservation, migration retry and query performance.
- [ ] Source/schema/test execution approval is separate from any provider, hosting, DNS, staging or production approval.

## 14. Change and validation record

- **At original authoring:** this design document was the only file created; source code, `prisma/schema.prisma`, migrations, tests, configuration, Admin Dashboard, APIs, authentication, payments, orders, inventory, and shipping were not changed. The later dated policy-alignment work is recorded in Section 15 and the linked final readiness report.
- **Not performed:** database connection/access, schema edit, migration generation/application, tests, builds, service startup, provider calls, secret inspection, deployment, DNS or hosting changes.
- **Cross-check:** reviewed the existing Prisma schema, authentication/Admin middleware, route mounting, product catalog/Admin product write path, checkout/order creation and stock movement logic. These checks are source-level only.
- **Historical verification note:** at original authoring, the decision-status cross-check reflected the then-current register. The 2026-11-16 limited #7/#13 directions are recorded in Section 15; no Prisma validation or schema compatibility validation was run or claimed.

**Stop point:** Phase 1 planning/design documentation is complete. Do not begin implementation until the owner separately approves the exact source/schema scope and explicitly authorizes an isolated database environment.

## 15. Dated policy alignment and Phase 1 design-completeness review

**Alignment source:** owner instruction dated 2026-11-16, “UVS PRIME — FINAL POLICY ALIGNMENT AND IMPLEMENTATION READINESS PREPARATION.” Decisions #1, #2, #3, and #14 retain the earlier policy-only approvals recorded in the architecture plan; their original approval dates are not independently established by this design document.

### Current policy boundary

| Decision | Current status | Exact approved scope and remaining boundary |
|---|---|---|
| #1, #2, #3, #14 | **APPROVED DIRECTION** | Previously recorded governance, Admin separation, membership principle, and maker-checker principle remain policy-only. No implementation or transfer is authorized. |
| #7 Commission | **APPROVED DIRECTION** (limited) | Hybrid-model direction; centrally controlled category rules may be part; preserve the original commission-rule snapshot per order. Rates, categories, base/formula, tax, allocations, rounding, exceptions, and effective dates are **PENDING OWNER APPROVAL**; exact tax/accounting treatment is **PROFESSIONAL REVIEW REQUIRED**. No vendor-specific rate or exception is approved. |
| #13 Payout eligibility | **APPROVED DIRECTION** (limited) | D+4 after verified delivery with return/refund/dispute/chargeback/COD-remittance/other applicable holds; eligibility is not payment; cadence and any extra wait configurable; no fixed cadence or automatic transfer; schedule changes are effective-dated, audited, and prospective only. Delivery authority and hold lifecycle remain **PENDING OWNER APPROVAL** / **PROFESSIONAL REVIEW REQUIRED** as applicable. |
| #4–#6, #8–#12, #15–#20 | **PENDING OWNER APPROVAL** | No additional approval is inferred. |
| All source/schema/database/provider activity | **IMPLEMENTATION NOT AUTHORIZED** | A separate written scope and, before database-dependent work, verified isolated database authorization are required. |

### Completeness findings

| Required Phase 1 design area | Assessment | Remaining design decision/evidence |
|---|---|---|
| Vendor application and invitation lifecycle | **PARTIAL DESIGN** | Candidate application/review model exists; invitation is conditional. Decide eligible applicants, public vs. invite intake, lifecycle states, reviewer powers, resubmission/appeal and evidence requirements (#4–#6). Do not collect real KYC data before #5/#15 and professional review. |
| Membership and permission-grant persistence | **PARTIAL DESIGN** | Candidate VendorMembership and MarketplacePermissionGrant fields and revocation semantics are described. Exact roles, bootstrap, grant/revoke workflow, multi-vendor membership and identity deletion behavior require #1–#3/#15 decisions. |
| Append-only marketplace audit history | **PARTIAL DESIGN** | MarketplaceAuditLog candidate fields, restricted access, immutable corrections and database enforcement requirement are described. Event taxonomy, retention, actor anonymization and database privilege/triggers/constraints are not finalized (#15/#18). |
| Vendor ownership and product publication rules | **DESIGN DIRECTION PRESENT** | Product ownership, immutable transaction snapshots and fail-closed public visibility are specified. First-party mapping, historic `published` products, moderation states and edits/re-review remain pending (#4/#6/#19). |
| Active vendor AND approved product gates | **DESIGN DIRECTION PRESENT; IMPLEMENTATION NOT VERIFIED** | The design requires both gates on every discovery/cart/checkout path, including platform products. Exact state source and legacy Admin publish compatibility require #6/#19; repository behavior is not proof of the complete future design. |
| Resource-operation authorization matrix | **DESIGN PRESENT** | Section 6 covers products, variants/media, stock, orders/items, customer data, shipments, exports, files, reports, jobs, multi-membership and revocation. Route inventories and field-level policy still require review during implementation authorization. |
| Server-side tenant isolation | **DESIGN DIRECTION PRESENT; RUNTIME NOT VERIFIED** | Server-derived scope and fail-closed access are specified. Database role, RLS policy, `BYPASSRLS`, pool reuse, deployed schema and cross-vendor runtime behavior remain **BLOCKED** pending #18 and isolated environment proof. |
| Customer Order / VendorOrder relationships | **PARTIAL DESIGN** | Parent order and seller group relationships, composite parent/vendor/item integrity and non-destructive history are specified. Final Prisma representability, constraints and migration compatibility require technical review and explicit authorization. |
| Immutable seller and financial snapshots | **PARTIAL DESIGN** | Seller ID/display snapshots and immutable seller attribution are described. Commission-rule snapshot is an **APPROVED DIRECTION** under #7; exact fields, amounts, tax, discounts, fees, currency and reversal semantics remain **PENDING OWNER APPROVAL** (#7–#12) and CA review. |
| Order idempotency and atomic checkout | **DESIGN REQUIREMENT PRESENT; NOT IMPLEMENTED HERE** | Existing checkout transaction/idempotency are preservation constraints; seller grouping, stock reservation and snapshots must commit atomically. Exact retry/concurrency/rollback proof needs isolated synthetic database tests. |
| Commission versioning and order snapshots | **DESIGN SPECIFIED; POLICY PENDING** | The linked financial specification defines a versioned rule lifecycle, line-level inputs/outputs, effective rule reference, immutable snapshot and correction principle. Rates, formula, precedence, tax and rounding are still unapproved; implementation is not authorized. |
| Double-entry append-only ledger | **DESIGN SPECIFIED; ACCOUNTING/POLICY PENDING** | The linked specification defines proposed journal/posting/account entities, balance/idempotency invariants, append-only runtime privilege model, transactional behavior and reversals. Account chart, recognition, tax/currency treatment, source mapping and opening balances require owner and professional approval; no ledger is implemented. |
| Reversal and compensating-entry rules | **TECHNICAL PRINCIPLE SPECIFIED; EVENT ALLOCATION POLICY PENDING** | Corrections use linked append-only compensating journals; source event idempotency and no mutation are defined. Cancel/return/refund/tax/chargeback and partial reversal allocations require approved policy and CA/legal review. |
| Payout batch lifecycle and maker-checker | **CONTROL DESIGN SPECIFIED; IMPLEMENTATION NOT AUTHORIZED** | Proposed immutable batch/allocation states, distinct prepare/approve/execute/reconcile duties, hashes, idempotency, unknown outcomes and legacy constraints are in the finance specification. Exact policy, grants, reconciliation evidence and provider decisions remain pending. |
| Delivery timestamp provenance and D+4 | **DESIGN REQUIREMENTS SPECIFIED; EVENT POLICY PENDING** | Proposed immutable `DeliveryEvidence`, provenance, verification, correction and deterministic policy-versioned eligibility are documented. Authoritative source/time-zone/day boundary/holds remain unresolved; source still uses D+7 and no D+4 operation is implemented or verified. |
| Financial hold creation/release/audit | **LIFECYCLE DESIGN SPECIFIED; POLICY PENDING** | Proposed hold/event history, reason/source/actor, deny-on-open, review/release evidence and no silent deduction are defined. Reasons, duration, appeal, authority and accounting treatment require owner/finance/legal approval. |
| Reconciliation and transfer evidence | **CONTROL DESIGN SPECIFIED; PROVIDER/OPERATIONS BLOCKED** | Proposed execution-attempt and reconciliation evidence, exact-match and unknown-outcome behavior are described. Provider/bank data, match policy, operator and activation are not approved; no transfer or reconciliation is implemented. |
| Indexes, deletion policies and migration safety | **DESIGN PLAN PRESENT; DATABASE/DEPLOYMENT UNVERIFIED** | Additive rollout now distinguishes the existing foundation from missing models and requires verified ownership, writer drain, legacy preservation, financial idempotency and forward recovery. Final query plans, retention/deletion rules, actual DB/migration state, backup/restore and migration authorization remain unverified. |
| RLS defense-in-depth and runtime verification | **DESIGN REQUIREMENTS PRESENT; NOT VERIFIED** | Application authorization remains primary. Runtime role, grants, policies, `FORCE ROW LEVEL SECURITY` decision and pool-context tests are not proven; no database was accessed. |
| Existing customer website and Admin compatibility | **DESIGN REQUIREMENTS PRESENT** | Parent order/payment identity, current routes, Admin role/middleware/navigation, checkout, inventory, customer order history, shipping and refunds must remain compatible. Future integration tests are required; no compatibility is claimed from this design alone. |

### Exact design closure items before a Phase 1 implementation request

1. Owner-approved application, invitation, reviewer, moderation, suspension, appeal, privacy-purpose and retention policies (#4–#6/#15); the technical control designs do not choose these business rules.
2. Owner-approved commission rates/formula/precedence/discount/tax/rounding and professional finance/tax/legal review (#7–#12); no current Category default or hardcoded tax value is policy.
3. D+4 delivery authority, exact time/zone/boundary, verification/correction and hold policy; eligibility must not be conflated with a payment date or promise.
4. Owner/finance/security approval of the payout permission/state model, separation exceptions, legacy handling and provider/operational evidence; no transfer is approved.
5. Final tenant/resource authorization and RLS decision, owner/bootstrap and grant workflow, with independently verified isolated DB identity/runtime role before DB-dependent implementation or tests.
6. Technical review of current-vs-proposed Prisma models, constraints, additive migration/backfill, indexes, data preservation, writer cutover, backup/restore and rollback.
7. Separate written implementation authorization naming files, environment, permitted data, reviewers and rollback owner; for database work, independently verify and authorize the isolated target.

**Readiness conclusion:** The four linked technical documents now specify the authorization/security model, proposed immutable financial ledger and payout controls, and an additive migration/test plan. This closes important *design-document* gaps only. The repository already contains a partial marketplace foundation, but financial policies, legal/accounting determinations, delivery evidence authority, permissions, actual deployed database state and isolated test evidence remain unresolved. **NOT READY for implementation or production**; no source, schema, database or provider operation is authorized.
