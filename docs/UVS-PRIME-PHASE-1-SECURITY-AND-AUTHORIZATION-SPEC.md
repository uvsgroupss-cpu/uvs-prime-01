# UVS Prime Phase 1 — Security and Authorization Specification

**Status:** Design proposal; implementation, database access, and RLS verification are not authorized.  
**Evidence date:** 2026-11-16  
**Scope:** Server-side marketplace authorization, tenant isolation, role boundaries, privacy-minimized access, audit, and future RLS verification.

## 1. Purpose and evidence boundary

This specification defines a deny-by-default authorization design for the existing shared UVS Prime application. It extends—not replaces—the customer identity, parent order, customer checkout, existing Admin Dashboard, or `/api/admin/**` authorization.

### Existing verified repository behavior

- `UserRole` remains `customer | admin`; auth loads the persisted User via a bearer JWT and `AuthSession`. Existing Admin APIs use `role === 'admin'`.
- `Vendor`, `VendorMembership`, and `MarketplacePermissionGrant` models exist in `prisma/schema.prisma`. A `VendorMembership` has one `(vendorId,userId)` pair, string role/status, grant/revoke metadata; `MarketplacePermissionGrant` has a string permission and optional vendor scope.
- `server/middleware/vendor.js` requires an active `OWNER` membership and active vendor, then sets `request.vendorId`. It chooses the earliest matching membership; it does not accept or validate an explicit selected membership. There is no vendor staff role/management workflow.
- `server/middleware/marketplace.js` checks explicit global grants for `MARKETPLACE_ADMIN_REVIEW` and `MARKETPLACE_FINANCE_ADMIN`. The finance-write middleware denies users who also have the review grant. `recordVendorPayout` returns 503; no payout write occurs.
- Vendor product/order routes and marketplace review/finance routes exist. Route/controller tests use fake persistence; they do not prove deployed SQL/RLS isolation.
- Current vendor-order DTOs expose only a subset of parent order data, but do include fulfillment contact/address fields; exact access purpose, retention, support access, and logging remain unapproved.
- Checked-in RLS SQL enables RLS for auth-session/reset-token tables only. No marketplace policy, runtime role, `FORCE ROW LEVEL SECURITY`, connection-pool context, or deployed DB state was verified.

These are source observations, not proof of deployed behavior. No database or application test was run for this design task.

## 2. Authorization invariants

1. **Authenticate, then authorize each operation.** A verified active session proves only user identity. It does not prove a vendor membership or marketplace grant.
2. **Server-derived ownership.** `vendorId`, `userId`, role, status, monetary values, ownership, approval, and beneficiary data from body/query/path/header/client state are untrusted. A `vendorId` may select one tenant only after the server confirms the user's active membership and operation permission for that tenant.
3. **One tenant context per request.** Never union a vendor user's memberships. Require an explicit selection when multiple active memberships exist. Missing, ambiguous, inactive, suspended, revoked, or conflicting membership fails closed; do not silently select the first row.
4. **Fresh revocation check.** Resolve current vendor status, membership status/revocation, and the required permission on every sensitive request and before asynchronous side effects. Any future cache requires an explicit revocation-safe invalidation/version design.
5. **Authorize resource and operation together.** Filter the database read/write itself by tenant and resource identity; do not fetch globally by an untrusted ID and rely on UI hiding or a later check.
6. **Least-data DTOs.** Return allowlisted fields required for the authorized purpose. Never return another seller's items, full parent-order history, unnecessary customer profile/address data, credentials, KYC documents, payment secrets, or finance across tenants.
7. **Separate Admin and marketplace authority.** Existing Admin permission remains exactly as implemented. An Admin is not automatically marketplace support, administrator, or finance operator. A Marketplace Owner is not automatically a legacy Admin.
8. **Separate financial duties.** Preparing, approving, executing, and reconciling a payout are distinct permissions and recorded actors. The preparer must not approve their batch. Owner status does not bypass this control.
9. **Fail closed.** Missing context, DB lookup error, invalid grant, malformed/unknown resource relationship, failed RLS context setup, or inconsistent composite ownership means no sensitive read/write/side effect.
10. **Audit sensitive decisions.** Grant/revoke, vendor lifecycle, moderation, data export/access, finance rule activation, ledger correction, hold state, payout approval/execution/reconciliation and denied privileged attempts produce minimized audit evidence.

## 3. Principal and permission definitions

The table differentiates existing account roles from proposed marketplace permissions. The proposed names below are permission identifiers for review, not current grants or implementation.

| Principal / permission | Current repository state | Proposed authority boundary |
|---|---|---|
| Customer | Existing `UserRole.customer`; own customer APIs. | Own account, addresses, cart, parent orders, returns/refund requests, and public catalog only. No vendor/marketplace data. |
| Vendor applicant | Existing authenticated application route; no applicant-specific role. | Own application submission/status and permitted correction only. Application does not create membership or product/order/financial access. |
| Vendor owner | Existing active OWNER membership only. | Own vendor scope; administer profile/product/stock/order actions only under separately approved operation-level policy. Cannot self-assign role, transfer ownership, approve own application, change global category rules, write ledger, or approve own payout. |
| Vendor staff/member | No team-role grant workflow; current middleware does not authorize staff. | Future explicit vendor-scoped least-privilege permission set. No member receives owner or finance power through membership alone. Until approved/implemented, deny. |
| Marketplace support | No distinct support permission currently defined. | Case-scoped customer/vendor/order support, minimum necessary PII, no global finance write, commission changes, payout approval or unrestricted exports. |
| Marketplace finance operator | Current `MARKETPLACE_FINANCE_ADMIN` is broad and direct write is disabled. | Proposed `MARKETPLACE_FINANCE_READ` and `MARKETPLACE_PAYOUT_PREPARE`; may build/submit an immutable batch. Cannot approve, execute, reconcile, alter a posted ledger entry or set payout destination. |
| Marketplace finance approver | No persistent approval workflow exists. | Proposed `MARKETPLACE_PAYOUT_APPROVE`; approve/reject a submitted immutable batch only if actor differs from every preparer/editor and applicable beneficiary/rule author. Cannot execute or reconcile. |
| Marketplace administrator | Current `MARKETPLACE_ADMIN_REVIEW` protects review/application operations; no complete admin permission catalog. | Explicit grants for named tasks (for example `MARKETPLACE_VENDOR_REVIEW`, `MARKETPLACE_CATALOG_MODERATE`, `MARKETPLACE_MEMBERSHIP_ADMIN`, `MARKETPLACE_TAXONOMY_MANAGE`). No implicit finance or owner authority. |
| Primary Marketplace Owner | Governance direction is owner-approved; no persisted identity binding/bootstrap workflow is verified. | Explicitly bound and audited identity with `MARKETPLACE_OWNER_GOVERN`. Controls delegation/policy governance only through audited workflows. Cannot self-approve a payout or turn an approval into a transfer. |
| Executor / reconciler / security auditor | Not established as distinct permissioned roles. | Future `MARKETPLACE_PAYOUT_EXECUTE`, `MARKETPLACE_PAYOUT_RECONCILE`, and `MARKETPLACE_AUDIT_READ` grants, if approved. Each is separated from prepare/approve as required by the approved #14 principle and operational risk review. |

### Existing permission compatibility

Do not silently expand existing grant strings:

- `MARKETPLACE_ADMIN_REVIEW` may continue to authorize only its current review boundary until an explicitly reviewed mapping is approved.
- `MARKETPLACE_FINANCE_ADMIN` may not be converted to prepare, approve, execute, or reconcile authority by migration or naming convention. Current payout recording fails closed.
- Any future split into granular grants requires an inventory of persisted grants in a separately authorized verified isolated database, owner approval of subject/scope, explicit regrant/migration review, audit, and regression tests.
- `User.role=admin` and `paymentReconciliationEnabled` remain unrelated to new marketplace permissions.

## 4. Resource-operation authorization matrix

Legend: `Public` = approved public fields only; `Own` = user's own resource; `V` = selected active vendor only; `Case` = assigned/authorized support case; `Grant` = separately named explicit permission; `Read`/`Prepare`/`Approve`/`Execute`/`Reconcile` = restricted finance action. `—` means denied. Every cell is subject to Section 2; no role gets access from this table without a valid authenticated identity and current persisted state.

| Resource / operation | Customer | Applicant | Vendor owner | Vendor member | Support | Finance operator | Finance approver | Marketplace admin | Primary Owner |
|---|---|---|---|---|---|---|---|---|---|
| Vendor profile | Public seller fields only; no private record | Own application only | `V` read/edit permitted non-legal fields | `V` only fields assigned | `Case` minimal | — | — | `Grant` review/manage fields | `Grant` governance; audited |
| Vendor membership | — | — | `V` view; invite/revoke only after #4/#6 approval and explicit permission | Own membership status only | `Case` status/minimum | — | — | `Grant` manage; never self-grant | Governance/delegation, auditable |
| Vendor products | Public published/available catalog | — | `V` create/edit own listings within moderation rules | `V` operation-specific permission | `Case` read; moderation only with separate grant | — | — | `Grant` moderation/taxonomy as separated | Oversight; changes audited |
| Categories and brands | Public active values | Public active values | Read permitted active values; cannot change global taxonomy | Same, limited | Read for assigned case | — | — | `Grant` taxonomy administration; ordinary Admin remains unchanged | Governance/approval only if separately authorized |
| Inventory / stock movement | Public availability only | — | `V` own products and allowed adjustments | `V` assigned stock permission | `Case` read, no stock write absent explicit grant | — | — | `Grant` inventory support; no unlogged mutation | Oversight; audited |
| Vendor orders / order items | Own parent order and customer-facing summary only | — | `V` own group/items and permitted status | `V` assigned fulfillment/order permission | `Case` assigned case only | Finance references needed for ledger, no unnecessary line/customer detail | Batch evidence only, minimum fields | `Grant` support; scope limited | Audited oversight |
| Customer addresses / personal information | Own information | Own application contact only | Assigned order fulfillment minimum only | Same, only assigned order | Assigned case minimum | — | — | Explicit need-to-know case grant | Exceptional audited access only |
| Vendor shipments / tracking | Own order tracking | — | `V` own shipment updates, if shipping policy permits | `V` assigned shipment permission | `Case` read/resolve | — | — | `Grant` shipment support | Oversight, audited |
| Returns / refunds / chargebacks | Own request/status | — | Respond to own vendor-group case; no unilateral refund/financial posting | Assigned response only | `Case` review/route; no payment execution by default | Read ledger/event facts only | No refund action by payout approval | `Grant` adjudication only if specifically defined | Governance, no bypass |
| Commission rules / snapshots | — | — | Read only own immutable applied snapshot | Same, if authorized | No rate access unless case needs it | Read effective rule and batch calculations | Read approval digest | `Grant` propose/manage only with versioned approval | Approve/govern only via auditable policy process |
| Ledger entries / statements | — | — | Own-vendor read-only statement/projection from ledger | None unless explicit finance-view permission | Case-scoped redacted view | Read and prepare postings through controlled service; no arbitrary row edits | Read submitted evidence; cannot post/rewrite | No finance access unless separately granted | Audited global oversight; cannot mutate posted rows |
| Payout batches / allocations | Own status/history only | — | Own payout status and statement | No batch access by default | Support status only, no financial action | `Prepare`/submit; may not approve own batch | `Approve`/reject a different preparer's immutable batch | No financial action by admin role alone | Governance/visibility; cannot self-approve or bypass execution evidence |
| Audit history | Own permitted action history, if product exposes it | Own application status, not reviewer data | Own-vendor redacted events only | Own relevant events only | `Case` relevant events | Finance event subset | Approval/batch event subset | `Grant` audit-read subset | Explicit audited `MARKETPLACE_AUDIT_READ` |
| Marketplace settings | — | — | Own permitted profile settings | — | — | No global policy setting | No global policy setting | `Grant` named non-financial setting only | Governance via approved, audited change |
| Exports / files / reports | Own downloadable customer records only where existing contract permits | Own application attachment access only | Own-vendor scoped exports, only after product/privacy policy | Explicitly assigned scope | Case-scoped, purpose-limited | Finance exports under separate permission, audited | Batch evidence only | No blanket export permission | Audited, reason-bound access |

### Vendor membership and lifecycle decisions

- The database lookup must require `membership.userId = authenticatedUser.id`, selected `vendorId`, active membership, non-revoked membership, and active/approved Vendor. Validate `membership.role` against an allowlist and the requested operation.
- The current `VendorMembership` uniqueness `(vendorId,userId)` supports one current membership row, not multiple historical grant rows. Preserve revocation metadata and audit; if reinstatement is needed, do not erase/reopen history without an approved state model.
- Pending applications and rejected applications grant no vendor access. An application update cannot set `vendorId`, reviewer, status, grant, or product owner.
- Suspended/inactive/closed Vendor: deny new product/order/fulfillment/finance writes and public availability; define separately whether owners may access appeal/history. Preserve existing customer orders and ledger records.
- Revoked/inactive/suspended membership: deny new requests even if the user's session remains valid. Do not log out or alter the user's unrelated customer/legacy Admin access as a side effect.
- Conflicting or duplicate active memberships/grants: deny and alert; do not select one arbitrarily. A request selector is never authority.
- A background worker uses a named service identity and persisted relation scope; it never trusts a browser-provided vendor ID. Before side effects, re-check current vendor/membership/order state where relevant.

## 5. Route and data-access contract

1. Preserve existing `/api/admin/**` router and middleware exactly. Add new marketplace routes in a separately mounted namespace with explicit authentication and permission middleware; never use the Admin router as a shortcut.
2. For every endpoint, validate inputs with strict schemas and reject ownership, status, permission, totals, commission, payout state, and actor fields supplied by clients.
3. For vendor routes, bind a single verified `request.marketplaceScope = { vendorId, membershipId, membershipRole }` after checking explicit selection, membership, vendor status, and operation permission. Current `request.vendorId` first-match behavior is not the future contract.
4. Use tenant predicates in the same query or transaction as the resource operation. For nested resources, enforce the complete chain (e.g. `OrderItem.orderId`, `vendorOrderId`, `vendorId`, and product ownership). Use composite FKs where schema supports.
5. Lists, counts, pagination, search, aggregates, filters and exports use the identical scope predicate before query and serialization. Never return cross-tenant counts or error differences that disclose existence.
6. For update/delete, use conditional `updateMany`/row lock with ID + vendor scope + expected state/version; verify exactly one row changed. Create owner IDs from server context.
7. Return safe `404` for another vendor's guessed resource where appropriate; `401` for no authenticated session; `403` for authenticated but unauthorized actions. Do not include foreign resource metadata in errors.
8. PII endpoints and exports require a purpose-specific permission, safe allowlist, minimal selected fields, audit event, and approved retention.
9. Approval/preparation/execute routes use idempotency keys and compare the submitted immutable snapshot digest on every transition.
10. Permission lookup failure, DB unavailable, scope mismatch, stale version or missing audit write fails the sensitive operation; no success-shaped fallback.

## 6. Audit and privacy specification

`MarketplaceAuditLog` exists but needs a reviewed event taxonomy and integrity enforcement. Proposed event families include:

- Grant creation/revocation/expiry and owner bootstrap/delegation.
- Vendor application submission/revision/decision; suspension/reactivation/closure.
- Membership grant/revoke/role change and rejected cross-tenant access attempts.
- Product creation/ownership change/moderation/visibility and cache-invalidation result.
- Customer PII/identity/document access, download/export, and support override.
- Commission policy draft/approval/effective date, applied rule version, and void/reversal.
- Ledger posting/reversal/duplicate/conflicting source event and reconciliation exception.
- Financial hold open/release/reopen/expire/override.
- Payout prepare/submit/approve/reject/cancel/execute/failure/unknown/reconcile and beneficiary change.

Minimum event fields: event ID, event time UTC, actor ID and actor type snapshot, permission/grant ID, selected vendor scope, action, resource type/key, request/correlation ID, reason where required, outcome, relevant state version, and a redacted allowlisted change/evidence digest. Do not store passwords, tokens, secrets, full KYC documents, full webhook body, unnecessary address/contact data, or bank credentials in audit JSON.

Future database enforcement should deny application-role `UPDATE`/`DELETE` on append-only audit events, use `RESTRICT` on financial/resource relationships, and expose only a controlled insert path. Corrections are new events. Retention period, anonymization, legal hold and who may read audit history remain pending Decision #15 and qualified Indian privacy/legal review; do not invent duration.

## 7. RLS and database-role defense-in-depth

### Repository evidence and limitation

The checked-in RLS migration enables RLS on `AuthSession` and `PasswordResetToken`; no marketplace policy or `FORCE ROW LEVEL SECURITY` was found in the inspected migrations. No actual database was queried. Current app connection role, ownership, superuser/`BYPASSRLS`, pooler, deployed policies, and production grants are **NOT TESTED/BLOCKED**.

### Future design if RLS is selected and approved

1. Use a distinct migration owner and a restricted application runtime role; it must not be a superuser, table owner that bypasses ordinary RLS behavior, or `BYPASSRLS` role. Verify effective grants, `current_user`, role memberships, schema/table owners, and `rolbypassrls` in the approved isolated database.
2. Keep application-layer authorization mandatory. RLS is an additional protection against accidental unscoped queries, not a substitute for application checks or a guarantee against arbitrary SQL execution under a compromised application role.
3. Use default-deny policies for vendor-owned tables. Tenant rows require explicit, validated transaction-local context set by trusted server code after session/grant resolution. Missing/empty/invalid context must match no tenant row.
4. Set tenant/actor context only inside the same Prisma `$transaction` as every protected query/write (e.g. parameterized `set_config(..., true)` for transaction-local scope). Do not use session-level `SET`, unparameterized raw SQL, a pooled connection global, or context from client-supplied IDs.
5. A custom PostgreSQL GUC is not a cryptographic boundary against arbitrary SQL executed as the same application role; treat it as defense against accidental omissions. Security review must include SQL injection, raw query paths, stored procedures and privilege escalation.
6. If `FORCE ROW LEVEL SECURITY` is proposed, test table-owner and migration/maintenance behavior. Define a separate least-privilege, audited path for approved marketplace-wide Admin/finance jobs; do not simply bypass RLS via a broadly shared superuser.
7. Background workers, provider webhooks, migrations, support routes and financial jobs require their own explicit, least-privilege context/permissions and negative tests. Never inherit context from an earlier request.
8. Fail closed if setting context fails, if the transaction ends before protected work, or if context mismatches persisted row ownership.

The specific RLS selection and DB role design remain pending Decision #18. Do not claim RLS protection until the actual authorized isolated database and real app role have passed verification.

## 8. Security risks and unresolved decisions

| Risk / unresolved item | Current status | Dependency and required decision |
|---|---|---|
| Current vendor middleware selects earliest OWNER membership | **FAIL — design gap** | Replace with explicit single-vendor selector validated per operation; decide multi-membership/team policy under #3/#4 before implementation. |
| Marketplace permission strings are broad and no grant management exists | **NOT IMPLEMENTED** | Approve owner binding/bootstrap, delegation, permission catalog, regrant mapping and independent checker rules (#1/#2/#14/#20). |
| Vendor suspension/reactivation controls absent | **NOT IMPLEMENTED / POLICY PENDING** | Define authority, effect on active orders/funds, appeals, reactivation and public listing (#6/#11/#13/#15). |
| Vendor membership state transitions and multi-member roles absent | **NOT IMPLEMENTED / POLICY PENDING** | Decide owner/staff roles, invitations, revocation/reinstatement, session and support requirements (#3/#4/#6/#16). |
| Customer data needs for fulfillment vs privacy | **POLICY PENDING** | Define purpose, minimal fields, access duration, vendor contact permission, logging and retention with qualified privacy/legal review (#10/#15). |
| Application JSON contains contact/GSTIN-like data | **EXISTING; NOT LEGALLY VERIFIED** | Define field purpose, validation vs actual verification, access, encryption/storage, deletion and legal hold (#5/#15). No KYC provider integration is implied. |
| Product null vendor treated as platform-owned | **EXISTING BEHAVIOR; OWNERSHIP UNVERIFIED** | Inventory and explicitly map products; quarantine unknown records. No database inventory has been approved. |
| Caches/public visibility after suspension | **PARTIAL SOURCE SAFEGUARD; RUNTIME NOT TESTED** | No category cache may expose suspended seller product data; define cache keys/invalidation/version fencing before launch and test all delivery paths (#6/#19). |
| Actual DB/RLS isolation | **BLOCKED** | Obtain separate DB authorization, verify isolated target and intended non-owner role, then run RLS and two-vendor tests (#18/#20). |

## 9. Future verification matrix and acceptance criteria

These are plans, not executed tests. Use synthetic A/B vendors, synthetic customers/orders, fake providers, and a separately verified disposable database. Do not run against production, staging, or a shared website database without separate approval.

| Test type | Required test | Measurable acceptance |
|---|---|---|
| Unit | Permission resolution with customer, applicant, owner/member, support, finance roles, ordinary Admin, Owner, expired/revoked/duplicate grants. | Every unlisted permission denied; conflicting state denies; Admin and marketplace grants never imply one another. |
| API | Alter every vendor/product/variant/order/group/item/inventory/file/export/hold/payout ID in URL/body/query; test list/count/search/pagination and nested relations. | Vendor A receives only A-authorized fields; all B attempts deny/no side effect/no B count or existence leak. |
| Membership lifecycle | Pending, active, suspended, revoked, conflicting and multi-membership; token remains valid after revoke. | Next protected request uses fresh state; no arbitrary first-membership selection; user’s unrelated customer/Admin access is unchanged. |
| Vendor lifecycle | Suspend/reactivate product visibility, direct URL, category/search/related, cart read/add/update, checkout, vendor API, cache and queued jobs. | Suspended/unmapped items unavailable at every surface; platform products remain under verified platform ownership; cache does not reveal stale listing. |
| Admin compatibility | Ordinary Admin calls marketplace routes; Owner without admin calls `/api/admin/**`; old navigation/endpoints still function. | No implicit access; every existing Admin API/UI contract remains unchanged. |
| Privacy/DTO | Order, support, export, logs, attachments and audit access. | Only allowlisted minimum data; no sibling seller/customer profile/payment secret; all sensitive access logged without PII payload. |
| RLS integration | Actual non-owner/non-`BYPASSRLS` app role; missing/invalid context; transaction-local scope; pool reuse; raw SQL; worker/webhook/Admin/finance. | No cross-vendor rows or writes; no prior context leaks after commit/rollback; elevated paths work only via separately reviewed least privilege. |
| Database integrity | Cross-parent/vendor composite FKs, ownership mismatch, double assignment, delete/restrict, foreign memberships. | Every invalid relation rejected by DB; no cascade erases historical order/ledger/audit. |
| Audit | Successful and denied sensitive decisions; audit write failure; PII leakage; correction events. | Correct actor/scope/request/outcome, transaction atomicity, no update/delete by application role, and no secret/PII payload. |

### Test categories are not interchangeable

- Mock/fake-Prisma tests prove controller/query intent only.
- Local unit tests do not prove PostgreSQL constraints or RLS.
- Browser/API mocks do not prove live API authorization.
- Isolated database tests do not prove deployed DB role, staging, provider, or production behavior.
- Production verification requires separate explicit authorization and must not be inferred from this plan.

No tests, database checks, build, lint, or provider calls were run for this design-only task.

## 10. Approval and implementation gates

Before any code/schema/database work, obtain:

1. Owner decisions for onboarding/membership, vendor/product suspension and moderation, data purposes/retention, seller and customer access, and owner/bootstrap identity (#1–#6/#15).
2. Security approval of the role/permission catalog, grant migration (no implicit privilege inheritance), route namespace, revocation semantics, and RLS decision (#2/#3/#18).
3. Financial policy and professional review for data exposed in finance contexts; use the [financial ledger and payout specification](./UVS-PRIME-PHASE-1-FINANCIAL-LEDGER-AND-PAYOUT-SPEC.md).
4. A separate bounded implementation authorization naming files, APIs, environment, test data, approvers, rollback owner, and excluded live operations (#20).
5. For database-dependent work, independently verified isolated database provenance and role before any connection or write. Database authorization is not granted by this design.

Related design: [Phase 1 foundation design](./UVS-PRIME-PHASE-1-DATABASE-AND-FOUNDATION-DESIGN.md), [migration and test plan](./UVS-PRIME-PHASE-1-MIGRATION-AND-TEST-PLAN.md), and [implementation readiness review](./UVS-PRIME-PHASE-1-IMPLEMENTATION-READINESS-REVIEW.md).
