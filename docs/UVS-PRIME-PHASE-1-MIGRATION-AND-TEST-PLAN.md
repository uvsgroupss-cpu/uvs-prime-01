# UVS Prime Phase 1 — Migration and Test Plan

**Status:** Planning only; no migration, database connection, test, seed, build, deployment, or provider call is authorized or executed by this document.  
**Evidence date:** 2026-11-16  
**Prerequisite specifications:** [foundation design](./UVS-PRIME-PHASE-1-DATABASE-AND-FOUNDATION-DESIGN.md), [security and authorization](./UVS-PRIME-PHASE-1-SECURITY-AND-AUTHORIZATION-SPEC.md), [financial ledger and payout](./UVS-PRIME-PHASE-1-FINANCIAL-LEDGER-AND-PAYOUT-SPEC.md).

## 1. Scope and safety boundary

Plan an additive implementation and regression sequence for UVS Prime's existing partial multi-vendor foundation. Checked-in `Vendor`, `VendorApplication`, `VendorMembership`, `MarketplacePermissionGrant`, `MarketplaceAuditLog`, nullable `Product.vendorId`, seller snapshots on `OrderItem`, `VendorOrder`, category commission rate, and legacy `VendorPayout` are not new migration targets. Their actual applied state and database data are unknown.

Do not:

- Connect to production, staging, Supabase, or any database whose isolation is not independently established.
- Infer database isolation from environment variable/file names. Do not display connection strings, credentials, or environment values.
- Generate/apply a migration, run Prisma against a DB, seed, reset, delete, truncate or alter data under this documentation-only task.
- perform provider activity, real payments, payouts, refunds, external notifications, KYC, deployment, DNS, hosting or service restarts.
- Change source, schema, package manifests, dependencies, tests, configuration or business policy.

No commands/tests were run for this plan. A future task must receive explicit, bounded authorization for each required source/schema/database/provider action.

## 2. Current baseline and unknowns

### Source-level baseline only

- Prisma schema includes the marketplace foundation and legacy payout model. Checked-in migration SQL contains additive marketplace migrations; this does not prove which migrations are applied anywhere.
- `Product.vendorId` is nullable and has a Vendor relation. Source currently treats null as platform-owned. No inventory proves that all existing null-owned products are first-party or that every migration completed.
- `OrderItem` carries nullable seller/group and display-name snapshots. Checkout groups non-null vendor lines into `VendorOrder`; current financial aggregates are mutable.
- Existing `VendorPayout` has only PENDING/PAID and limited references; payout write route fails closed. No financial journal/ledger, line-level commission rule snapshot, full payout batch/check/execute/reconcile, or verified delivery-evidence model was found.
- `server/middleware/vendor.js` selects the earliest active OWNER membership; it does not implement explicit multi-membership selection or staff permission workflow.
- Application-layer product queries contain active-vendor filters for non-null vendor products; current null behavior and product moderation do not provide a verified ownership/moderation migration.
- RLS migrations inspected cover only auth-session/reset-token tables; runtime role/RLS/deployed schema are unknown.

### Mandatory target verification gate

Before any database-dependent command:

1. Receive explicit authorization naming the database host/project/environment and allowed read/write operations.
2. Independently establish that the database is a dedicated isolated development/test target, not production, staging, a shared website DB, or an unknown Supabase project. Record non-secret provenance (project ID/branch, owner, purpose, isolation boundary and approver); never echo credentials.
3. Confirm no shared application or user workload can read/write the target; capture a safe database identity using approved non-secret identifiers.
4. Verify `current_user`, role memberships, ownership, superuser/`BYPASSRLS`, connection pooler and applied migration state using a read-only procedure before tests. Do not assume the runtime role from Prisma config alone.
5. Confirm the exact test fixture strategy and that no pre-existing user data will be read or changed. Prefer a disposable isolated DB created specifically for tests; a reset is still a destructive operation and requires separate explicit approval.
6. If any fact is missing/conflicting, stop database-dependent work and record **BLOCKED**. Continue only source-level tests explicitly authorized and genuinely database-independent.

Repository source inspection or a green mocked test does not satisfy this gate.

## 3. Design and policy gates before schema freeze

Resolve these before converting the candidate design into Prisma migrations:

- Owner decisions #4–#6/#15: application/invitation/reviewer lifecycle, approval/moderation/suspension/appeal, privacy purposes and retention.
- Owner and professional finance/tax/legal decisions #7–#12: commission scope, rules/formula, category/vendor precedence, discount/shipping/COD/refunds/tax, rounding/currency and accounting treatment. Existing 10% default and hardcoded 18% are not approved terms.
- Decision #13 details: D+4 delivery proof, exact event source, calendar/elapsed time, zone/boundary, holds, partial delivery, dispute/reversal and what “eligible” means.
- Decision #14 implementation: owner/bootstrap identity, permission catalog, delegation, independent preparer/approver, execution/reconciliation and any exception model.
- Decision #18: RLS decision, actual least-privilege app/worker roles, pool context and bypass controls.
- Decision #20: separate implementation authorization with exact scope/files/environment, reviewers, rollback owner, test data and explicit exclusions.

Do not encode unresolved rates, tax percentages, status semantics, policy dates or payout outcomes as enums/defaults/schema checks.

## 4. Additive migration and compatibility sequence

This sequence is proposed only. It is not approval to edit Prisma or execute migrations.

### Phase A — Inventory and design freeze

1. Diff the current `prisma/schema.prisma` and checked-in migration history against each proposed model in the [financial specification](./UVS-PRIME-PHASE-1-FINANCIAL-LEDGER-AND-PAYOUT-SPEC.md).
2. Confirm model names/relations, unique and composite constraints, nullable legacy columns, enum mappings, FK actions, existing indexes and Prisma/PostgreSQL support. Inspect every generated SQL statement offline and manually identify `DROP`, `TRUNCATE`, `DELETE`, `ALTER ... TYPE`, non-null enforcement, table rewrite/lock, cascade or destructive rename.
3. Record unapplied-vs-applied migration provenance only after the isolated target gate. Never infer applied state from repo files.
4. Freeze data dictionary, policy-version format, financial precision, source/idempotency identities, actor/permission scopes, retention and API compatibility before migration approval.
5. Keep a safe schema copy and migration diff as review artifacts only in the approved implementation worktree; do not generate or store secrets.

### Phase B — Expand only

Add missing tables/nullable references/indexes with no old-column removal or existing value reinterpretation. Depending on approved policy and final schema review, proposed additions may include:

- Versioned commission policy/rules and immutable order-item financial snapshot.
- Ledger account, journal, posting and reversal references.
- Financial hold and immutable hold events.
- Delivery evidence and source-event uniqueness.
- Payout batch/allocation/state-transition, approval, execution-attempt and reconciliation evidence.
- Transactional marketplace outbox, if operational consumers are approved.
- Carefully designed audit immutability and DB privilege enforcement.
- Permission/grant lifecycle refinements and explicit membership selection support only after owner/security approval.

The existing `Vendor`, `VendorOrder`, `VendorPayout`, `Category.commissionRate`, `OrderItem` seller fields and `Product.vendorId` are not to be recreated. Avoid a migration that silently adopts existing aggregate amounts as trustworthy ledger entries.

### Phase C — Compatible writers before public behavior

1. Inventory all API instances, Admin product writers, workers, imports, tests and scripts that create/update Products, Orders, VendorOrders or financial records.
2. Preserve current Admin route/UI behavior while ensuring first-party ownership is server-derived only after the mapping decision.
3. Because nullable ownership permits an old writer to create a null record, use a separately approved coordinated product-write pause and drain, or another reviewed mechanism proven to cover every writer. A default/trigger is not assumed safe.
4. Verify old instances and queued jobs are drained; deploy compatible writer code only after source approval. No vendor public listing or seller checkout until ownership and moderation invariants are verified.
5. If any old writer cannot be drained, do not resume writes/enable marketplace. Do not roll back to a binary that omits ownership writes.

### Phase D — Verified mapping and bounded backfill

1. Only after explicit read/write approval on the isolated dataset, capture a non-PII baseline of rows/counts, identifiers, null/invalid ownership, relations, and reconciliation totals.
2. Map existing Products to the platform seller only with owner-approved historical ownership evidence. `vendorId IS NULL` is not proof of first-party ownership; preserve unresolved rows as unknown and exclude them from seller access/payout.
3. Populate historical order seller groups only from order-time evidence. Current Product ownership is not sufficient if ownership could have changed.
4. Backfill in small restartable, idempotent batches with checkpoints, per-batch counts and failure quarantine. Never alter product/order/stock/payment/refund/shipping identifiers or monetary history to make validation pass.
5. Do not backfill commission, tax, ledger journals, delivery proof, payout allocation, or successful payment status without approved original-source evidence and accounting sign-off.
6. Preserve legacy PENDING/PAID VendorPayout rows; mark unverified status in an additive compatibility field only after approved design. Never reinterpret legacy PAID as executed/reconciled.

### Phase E — Validate before constraints

On the verified isolated target, validate:

- Ownership null/ambiguity and Vendor/Product status coverage.
- Parent Order, VendorOrder, OrderItem, Product, Variant and Vendor composite-consistency.
- No orphaned references or duplicated seller groups/items.
- Snapshot completeness and immutability.
- Ledger double-entry balance per currency, source-event uniqueness and reversal linkage.
- No duplicate payable allocation to open payout batches.
- Holds and delivery evidence linked to the correct vendor group and event.
- Audit/outbox write atomicity and non-mutation role privileges.
- Customer totals, order IDs, payment attempts, stock counts, invoice/refund/shipping/tracking records unchanged within approved comparison.

If mismatches exist, stop; preserve data, report exact safe counts, and obtain a forward-repair decision. Do not delete, truncate, reset or use a destructive rollback.

### Phase F — Contract only after proof

- Add non-null/unique/FK/check constraints only after reviewed coverage, data reconciliation and application compatibility evidence.
- Prefer `NOT VALID` then validated constraints or low-lock patterns only when supported and reviewed for the target PostgreSQL version. Confirm lock duration on a disposable representative target.
- Keep Product nullable if any unresolved legacy owner exists. Keep legacy payout records explicitly unverified rather than filling missing evidence.
- Add `RESTRICT` deletion policies on financial and historical identity. Avoid cascade paths that erase records on vendor closure.
- RLS and DB write restrictions require separate role/grant proof and tests under the real intended app role, not the migration owner.

### Phase G — Feature gating and post-deploy observation

Keep vendor onboarding/public listing/checkout, financial posting, payouts and provider calls off until their individual acceptance gates are documented. Use a staged, reversible feature flag only if source code and operational plan are separately approved. Monitor authorization denials, unowned rows, integrity exceptions, duplicate source events, outbox failures and reconciliation mismatches; establish alert/rollback owner before enablement. No deployment is authorized here.

## 5. Migration safety and recovery

- Every migration is forward-compatible/additive first. Avoid rename/drop/repurpose until old binaries are retired, data is verified and separate contract approval exists.
- Run Prisma generation/validation only after authorized schema edit, with no DB connection if the tool mode supports offline validation. Review generated SQL and run a non-executing diff first.
- Never apply migration on an unverified target. No `migrate deploy`, `db push`, migration reset, seed, or destructive command without separate explicit authorization.
- Backfill has deterministic idempotency key and checkpoint; rerun must not duplicate groups, snapshots, journals, allocations or events.
- Roll back app via a compatible feature flag/build. Do not remove additive financial/audit data or restore a pre-ownership writer while writes are active.
- If an operation times out or outcome is unknown, inspect durable state read-only before retrying. Do not blind-retry non-idempotent migration/backfill/provider actions.
- Forward repair/reconciliation is the default for financial/historical data. Restoring from backup requires separate approval, verified backup and restore plan, acceptable data-loss window and explicit owner.
- Verify backup/restore only on a separate approved disposable target. No assumption that backups exist.

## 6. Test execution gates and order

Testing requires separate explicit scope. Prefer smallest focused database-independent tests first, then progressively broader suites. Do not claim test coverage from files present or mocks alone.

| Order | Test class | Gate / evidence | Stop condition |
|---:|---|---|---|
| 0 | Source/static inventory | Read package scripts/test config; avoid secrets and prohibited config. No install or service startup. | Missing tooling: report; do not install without explanation and approval. |
| 1 | Unit/pure function | Commission logic only against an approved policy oracle; permission matrix, idempotency helper, snapshot DTO and state transitions with synthetic data. | Policy not signed: assertions requiring expected rates/tax/eligibility are **POLICY PENDING**. |
| 2 | Mocked API/controller | Authenticated customer/vendor A/B, ordinary Admin, marketplace grants, request ID tampering, malformed ownership, mock persistence and fake providers. | Mock success is not DB/RLS evidence. |
| 3 | Frontend component/browser mocks | Customer site, existing Admin dashboard, vendor portal workflows, permission denial, responsive and cross-vendor attempts. | Use only existing local-compatible browser setup; do not download browser or start/restart app services absent approval. |
| 4 | Build/lint/static analysis | Run existing scripts if authorized and dependencies already present. | No package install/upgrade. Record exact command and exit status. |
| 5 | Isolated DB integration | Requires Section 2 verification and separate DB/test authorization. Use non-owner runtime role and synthetic fixture only. | If isolation/role cannot be proven, mark **BLOCKED** and do not connect. |
| 6 | Migration dry-run/replay | Disposable verified DB only, explicit schema/migration authorization; test upgrade from representative prior state, rerun and recovery. | No production/staging/shared target; no destructive test except separately authorized disposable target. |
| 7 | Broad regression | Backend/frontend/API/auth/customer/Admin/vendor/browser tests and build. No live providers. | Existing failing tests remain visible; do not skip/hide. |
| 8 | Production readiness | Separate release review with actual infrastructure, legal/tax, security, provider and data evidence. | Local test pass never implies production readiness. |

Always capture exact command, environment identity (non-secret), start/end time, exit code and test summary. Separate tests *executed now* from historical results. Preserve failures and blocked cases; do not combine PASS with BLOCKED, POLICY PENDING, NOT IMPLEMENTED or NOT TESTED.

## 7. Required test matrix

### Authorization and tenant isolation

- Synthetic vendor A and B; a customer; ordinary Admin; marketplace reviewer; finance preparer; different finance approver; executor/reconciler; owner; revoked and suspended identities.
- Attempt all cross-tenant product, variant, media, inventory, order, customer PII, shipment, export, report, financial, audit and payout access via path/body/query, nested IDs, list/search/count/pagination, file key and background job.
- Change/revoke membership/grant/vendor state after login; verify next protected request/job fails closed.
- Attempt multi-membership ambiguity and duplicate/conflicting permission, stale auth cache and RLS context omitted/misused.
- Assert no cross-vendor object, count, private field, export or side effect; ordinary Admin and Marketplace Owner privileges remain independent.

### Seller lifecycle and catalog/checkout

- Application submission/approval/rejection/revision/suspension/reactivation under approved rules; no invitation or review state grants membership prematurely.
- Active third-party product works only with active seller, approved product moderation, valid category/variant and stock; suspended seller, missing owner or unapproved item is unavailable.
- Verify direct detail, category, search, featured/related, cached catalog, cart view/add/update, checkout revalidation and async job all use the same policy.
- Platform products remain available only after verified first-party mapping and backward-compatible Admin publish behavior.
- Multi-vendor checkout preserves one parent Order, correct VendorOrder group per seller, matching OrderItem seller snapshot, current customer payment/order contract and stock transaction atomicity.
- Tampered prices, seller IDs, ownership transfer, duplicate checkout idempotency, concurrent stock/order attempts, rollback and out-of-order product changes.

### Financial integrity, delivery and payout

- Approved-policy oracle for versioned commission, exact decimal inputs, discounts, taxes, currency, rounding and per-order snapshots; without sign-off, dependent expected amounts remain POLICY PENDING.
- Ledger journal balances per currency, source uniqueness, retry/concurrency, failure atomicity, reversal/compensation, no update/delete, audit/outbox atomicity.
- D+4 verified event source, time zone/day boundary, holds, partial deliveries, disputes, webhook duplication/reordering/tampering, suspension and stale cache.
- Payout preparation/approval self-dealing, altered digest, allocation reuse, holds, distinct actors, self-grant, unknown execution outcome, duplicate callback, partial transfer and reconciliation mismatch with fake provider only.
- Vendor statement ties to own ledger only; never use mutable VendorOrder aggregate as authority.

### Regression and accessibility

- Existing customer registration/login, product list/search/category/detail, cart, checkout/Razorpay mock flow, order history/details, inventory, GST/invoices, shipping/Shiprocket mocks, refund/cancel and responsive pages.
- Existing Admin Dashboard route/navigation/API/permission, product writing/publication, order/shipping/refund/inventory/finance pages and mocks. Normal Admin must not silently gain marketplace-owner or payout grants.
- Vendor onboarding/product/inventory/order/finance, permission denial, cross-vendor attempts, responsive layout and accessibility using existing compatible browser installation.
- API contract tests assert route/status/shape compatibility; tests with fakes are explicitly labeled mocked.
- No real email/WhatsApp/SMS/KYC, bank, Razorpay/Shiprocket provider operation, payout, refund, or transfer.

## 8. Acceptance and reporting format

For each migration/test, record:

| Field | Required report content |
|---|---|
| ID / scope | Unique migration or test suite ID, files/models/routes covered. |
| Authorization | Specific approval reference and allowed environment/operation. |
| Environment proof | Non-secret target/project/branch, isolation boundary, runtime DB role and verifier; `BLOCKED` if not established. |
| Command/action | Exact command and arguments, no secrets. |
| Evidence | Actual output/summary, exit code, migration diff and review, synthetic fixture ID. |
| Result | `PASS`, `FAIL`, `BLOCKED`, `NOT IMPLEMENTED`, `POLICY PENDING`, or `NOT TESTED`. Never infer pass. |
| Data protection | Pre/post counts and approved invariants; no sensitive row dumps. |
| Remediation | Failure detail, owner, forward fix, retest result and approval. |

Minimum promotion gates:

1. No unresolved critical authorization or financial integrity failure.
2. Database ownership and RLS claims verified under actual intended least-privilege role if RLS is selected.
3. A/B isolation and vendor lifecycle tests pass against server/API and DB layers.
4. Customer checkout/payment and existing Admin regression tests pass without contract/permission changes.
5. Ledger/posting/idempotency/immutable history and payout maker-checker/reconciliation are implemented and verified with fake providers and isolated DB.
6. Business/tax/accounting/privacy decisions are approved; no critical expected amount is POLICY PENDING.
7. Browser tests, builds, migration/backfill and rollback evidence are current and recorded.
8. Separate production release review approves external services/infrastructure. This plan provides no production readiness verdict.

## 9. Remaining blockers and stop rule

Current blockers: financial/business terms; delivery authority and D+4 exact semantics; vendor lifecycle/privacy/member permissions; existing ownership/data completeness; exact database migration state; actual app DB role/RLS; missing ledger/payout state machine; incompatible/unknown historical payout evidence; owner/security/finance implementation approval.

Stop and report **BLOCKED** if the target or intended role is unclear, any production/shared data may be touched, authorization is broader than granted, unexpected destructive SQL appears, any migration/test would mutate unapproved data, a provider response is ambiguous, or user data could be exposed. Do not switch to a different target or use a local connection as a substitute without approval.

**Status:** **NOT READY** for database-dependent implementation or production. This is a technical rollout/test plan, not evidence that migrations, isolation, tests or readiness gates have passed.
