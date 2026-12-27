# UVS Prime Phase 1 — Financial Ledger and Payout Specification

**Status:** Design proposal only; financial policy is not approved and no ledger, payout, migration, database, or provider operation is authorized.  
**Evidence date:** 2026-11-16  
**Currency assumption:** Existing application behavior is INR-oriented; any supported currency and minor-unit convention must be confirmed before implementation.

## 1. Purpose and non-negotiable limits

Specify a traceable, append-only financial record from customer order through seller payable, adjustments, holds, payout approval, execution, and reconciliation. Preserve the existing customer payment/order contract and Razorpay collection flow. A marketplace ledger is not permission to collect money from customers, move funds, refund, or access provider credentials.

No commission rate, calculation basis, tax treatment, refund allocation, shipping/COD treatment, reserve, payout cadence, payment rail, rounding rule, or automatic transfer is approved by this specification. Existing code behavior is evidence, not policy:

- `Category.commissionRate Decimal(5,2) @default(10.00)` exists. The default and category-level rate are not evidence of owner-approved rates.
- Checkout currently calculates the commission base from product unit price × quantity less a proportional allocated line discount, then applies the Category rate. Current code applies 18% GST to that commission. Those values/formula require business and qualified India tax/legal approval before they may be treated as expected policy.
- `server/vendor-order-routing.js` currently sets payout eligibility after seven days. The owner direction for D+4 is limited to eligibility timing; it does not approve the current D+7, a payment date, or an automatic transfer. The code's D+7 must not be changed as part of this documentation task.
- Current `VendorOrder` stores aggregate commission/GST/net payout and `payoutEligibleAt`. These are mutable aggregates, not an immutable ledger.
- `VendorPayout` exists with only `PENDING`/`PAID`, amount, reference number, `paidAt`, vendor relation and `VendorOrder.payoutId`. Finance GET routes exist; payout recording fails closed with HTTP 503. There is no verified maker-checker approval, transfer execution, provider idempotency or reconciliation workflow.

The approved directions referenced here are only the owner-approved hybrid-commission direction/per-order rule snapshot concept and D+4 payout eligibility direction. Rates, formula, tax, scope/exceptions, delivery evidence source and time boundary, payout cadence, and execution remain pending. See the [policy alignment and readiness report](./UVS-PRIME-FINAL-POLICY-ALIGNMENT-AND-PHASE-1-READINESS-REPORT.md).

## 2. Current versus proposed financial model inventory

“Existing” means present in checked-in schema/source only; it does not prove that the migration is deployed or data conforms. Proposed entities are a conceptual additive design and require schema review, owner decisions, security review, and a separately verified isolated database before implementation.

| Model / entity | Status | Purpose and relationship |
|---|---|---|
| `Order` | Existing | Customer-facing parent order; preserve existing payment, invoice, refund, shipment and customer history contract. |
| `OrderItem` | Existing partial snapshot | Child of `Order`; stores product/order values and nullable `vendorId`, `vendorOrderId`, seller name/slug snapshots. Add a separate immutable financial snapshot relationship; do not overwrite existing customer-facing totals. |
| `VendorOrder` | Existing mutable seller group | Unique seller group per parent/vendor; links vendor-specific `OrderItem`s and stores mutable commission/GST/net payout aggregates, eligibility time and legacy `payoutId`. Keep operational grouping; it cannot be financial source of truth. |
| `Category` | Existing policy input | Has `commissionRate Decimal(5,2)` with 10.00 default. Preserve compatibility but do not assume the value is approved or complete as a versioned rule. |
| `Vendor` / `VendorMembership` | Existing | Seller entity and access; financial postings must reference the actual seller ID and be denied for invalid ownership/status as policy dictates. |
| `VendorPayout` | Existing legacy record | Two states (`PENDING`, `PAID`) and minimal payout evidence. Do not equate `PAID` with verified transfer. Assess old rows before any state migration. |
| `PaymentAttempt` / payment events | Existing | Customer payment collection/idempotency structures. Do not reuse as seller payout execution records or change customer payment architecture. |
| `WebhookEvent` | Existing | Provider event idempotency/support for current integrations; does not establish trusted delivery evidence or a complete payout outbox. |
| `MarketplaceAuditLog` | Existing partial | Sensitive action evidence; no database-enforced append-only guarantee verified. |
| `CommissionPolicyVersion` + `CommissionRule` | Proposed | Versioned approved effective rule-set and scoped rules; immutable once approved/effective. References category/vendor scope only as approved. Defines formula/tax/rounding by version, not client-supplied values. |
| `OrderItemFinancialSnapshot` | Proposed | One immutable calculation record per seller order item (or explicitly approved aggregation grain). Links `OrderItem`, `VendorOrder`, vendor, exact `CommissionRule`/version and currency; preserves calculation inputs and outputs. |
| `LedgerAccount` | Proposed | Account chart keyed by account code/type, currency and applicable entity/scope. Prevent arbitrary account creation/posting by runtime role. |
| `LedgerJournal` | Proposed | Immutable balanced event header: source, idempotency key, effective/recorded time, currency, event type, actor/system identity, rule/snapshot version, reversal link, request/correlation ID, digest and audit linkage. |
| `LedgerPosting` | Proposed | Immutable debit/credit legs referencing journal and account; amount in approved precision, currency and optional vendor/order/item/payout dimensions. |
| `FinancialHold` / `FinancialHoldEvent` | Proposed | Separate hold status and immutable lifecycle evidence with subject, reason code, source, actor, scope, effective period, review and release condition. No undocumented deductions. |
| `DeliveryEvidence` | Proposed | Immutable delivery/custody facts with source, event/provider reference, occurred/received/verified timestamps, signature/verification result, and linked `VendorOrder`/`Order`. Does not itself mean money is due. |
| `PayoutBatch` | Proposed | Immutable submission/approval snapshot and state transitions for a set of seller allocations. Includes creator, approver, optional executor/reconciler, total, currency, version/digest and idempotency evidence. |
| `PayoutAllocation` | Proposed | Immutable allocation from a batch to one vendor and eligible ledger payable entries. Unique allocation of each payable entry prevents simultaneous batches. |
| `PayoutExecutionAttempt` | Proposed | Append-only attempt/outcome for an approved batch, safe idempotency key, provider/rail reference, actor, timestamps, response classification and sanitized evidence. Never store credentials. |
| `FinancialReconciliation` / `ReconciliationItem` | Proposed | Append-only comparison of expected ledger/batch to provider/bank evidence, exceptions and resolution/reversal references. Provider activation and live use are separately gated. |
| `MarketplaceOutboxEvent` | Proposed | Transactional event dispatch/retry record for approved internal notifications or downstream work; idempotency and tenant scope. Does not authorize external notifications or transfers. |

### Relationship and constraint principles

- Preserve one `Order` with zero or more `VendorOrder`s; every seller line references exactly one consistent vendor group and one vendor, or is explicitly platform-owned under an approved mapping.
- `OrderItemFinancialSnapshot` references the source line and the immutable effective commission rule/version; enforce uniqueness at the chosen calculation grain and require all order/vendor/product/category relationships to agree.
- Journals have one or more postings and balance within each currency (`sum(debits) = sum(credits)`) before commit. No cross-currency balancing without an approved FX model.
- Every financial source event has a stable unique idempotency identity. The database, not an in-process check alone, rejects duplicate posting of the same source event.
- Payout allocation is derived only from posted, available payable credits less prior allocations, reversals, holds and policy-approved adjustments. Enforce unique allocation of a payable source to avoid double payout.
- Use restrictive FKs for vendors, order items, rule versions, journals, allocations, approvals, and evidence. Do not cascade delete financial history when a Vendor/User/Order is closed.
- Use indexes for tenant-scoped history, source-event idempotency, effective rule lookup, payout state/eligibility, open holds, and reconciliation exceptions. Indexes do not replace uniqueness/constraints.
- Money uses exact decimal/integer minor units under an approved currency and scale; prohibit JavaScript binary-float arithmetic for persisted calculations. Store both inputs and rounded results plus a versioned rounding rule. No precision/rounding policy is selected here.
- Immutable records have `createdAt`/recorded actor and appropriate effective/source time. Corrections are reversal or compensating entries, never in-place edits/deletes.

## 3. Commission policy versioning and order snapshots

### 3.1 Rule lifecycle (proposed)

`DRAFT -> REVIEWED -> APPROVED -> SCHEDULED -> EFFECTIVE -> SUPERSEDED/RETIRED` is a conceptual lifecycle, not final enum names or business policy. Version activation requires:

- An immutable rule-set/version and exact scope, currency, effective-time semantics, formula identifier/version, eligible inputs, taxes, rounding, discount/refund treatment, vendor exceptions and precedence.
- Authorized creator, reviewer and approver evidence. The author cannot be the sole approver; exact separation is an owner/security decision.
- No overlapping/conflicting rules for a product/order calculation instant. Missing or ambiguous rule fails closed for a marketplace checkout instead of silently falling back to 10%.
- Historical order snapshots always reference the exact rule version used. Updating Category's current rate does not rewrite existing snapshots or ledger.
- Version is locked after approval/effectiveness. Correction creates a new version and, where needed, an explicit prospective adjustment/reversal with reason and approval.

Do not infer a rate from the present Category default or apply a blanket fallback for categories without an explicitly approved applicable rule. Category-specific, vendor-specific or hybrid precedence details are pending.

### 3.2 Snapshot inputs and outputs

At the same atomic checkout transaction that creates/updates the parent order, vendor group and order items, create a durable calculation snapshot. At minimum, the design must retain:

- Identifiers: order, order item, vendor order, vendor, product, category, rule/version, currency, calculation version and stable idempotency/source key.
- Input facts: quantity; exact charged unit amount; line gross; discounts/credits and documented allocation basis; product tax inputs if relevant; shipping/COD/fees only if an approved rule uses them; relevant timestamps and ownership/seller identity snapshot.
- Outputs: commission base, rate or rule operand, commission amount, tax type/jurisdiction/rate/taxable base/tax amount, adjustments, vendor payable contribution, and rounding result.
- Integrity: actor/system, calculation timestamp, digest of canonical inputs/rule/output, relation consistency, and audit/correlation identifiers.

This list preserves evidence; it does not approve which input enters the formula. Existing checkout's proportional discount allocation, Category rate and hardcoded 18% GST-on-commission are not safe expected values absent approval. If any required policy input is missing, checkout behavior must follow an owner-approved fail/hold decision, never invent a fallback.

### 3.3 Refund, cancellation, and dispute events

No refund, cancellation, return, chargeback, COD failure, partial shipment, shipping charge or stock-restoration allocation policy is selected. Each financial impact must be represented by a new source event and balanced compensating journal referencing original snapshots/postings; never delete or mutate the original order calculation. Keep customer refund/payment process distinct from vendor payable adjustment and avoid double reversal on repeated provider events.

Pending policy decisions include proportional vs line-specific discount allocation, commission refundability, tax reversal, shipping/collection fees, chargeback responsibility, partial quantity/return treatment, rounding, and when customer refund completion is evidenced. Until approved, mark dependent financial test cases **POLICY PENDING**, not pass.

## 4. Proposed double-entry marketplace ledger

### 4.1 Journal and posting contract

Each financial event posts one balanced journal in the same DB transaction as its source state transition, idempotency record, and audit/outbox evidence. Each posting is debit or credit (not both), non-negative exact amount; same journal currency must balance. Store a deterministic source event type/key and reject duplicate keys at the database.

An illustrative accounting shape, not approved accounting advice:

| Event | Example accounts/legs | Status |
|---|---|---|
| Customer order/payment settlement recognized | A clearing/receivable/settlement account and a seller-payable/platform-revenue/tax-liability allocation as established by approved accounting policy. | **POLICY PENDING**; no accounts or revenue-recognition point selected. |
| Commission/tax obligation | Seller payable and platform revenue/tax liability, with the exact tax treatment dictated by signed-off rules. | **POLICY PENDING**; do not assume current 18% code is correct. |
| Payout executed | Reduce seller payable and credit cash/clearing only after execution evidence and reconciliation state appropriate to approved policy. | No transfer operation authorized. |
| Refund, correction, return or chargeback | New reversing/adjusting journal linked to original source and reason. | Allocation and treatment **POLICY PENDING**. |
| Hold | Track separately as an encumbrance/availability classification or approved journal, without silently extinguishing payable. | Accounting treatment **POLICY PENDING**. |

The final chart of accounts, principal/agent accounting, GST treatment, revenue recognition, customer funds/custody treatment and statutory books must be reviewed by qualified finance/tax/legal advisors before implementation.

### 4.2 Append-only enforcement

- Runtime app role receives `INSERT` only through a narrow posting service/procedure and `SELECT` per permission; no direct `UPDATE`/`DELETE` on journals, postings, snapshots, payout approvals/execution events, delivery evidence, reconciliation events, or audit history.
- Database constraints/triggers or a controlled append-only procedure reject mutation/deletion. Privilege design and bypass paths (table owner, migration role, superuser, `BYPASSRLS`) must be verified in the separately authorized isolated database.
- A reversal is a new balanced journal with `reversalOfJournalId` and unique reversal source. One source journal may be reversed only under approved reversal semantics; partial reversals need explicit remaining-balance constraints.
- A correction/duplicate detection is a new exception/audit event. Never silently update a posting to make totals agree.
- Reconciliation reads append-only records and emits new evidence; it cannot rewrite them.
- Audit and ledger writes should be atomic with the business transition. If audit/outbox/ledger insert fails, the order/financial transition fails/rolls back; no success-shaped partial commit.

### 4.3 Idempotency and concurrency

- Derive idempotency key from immutable business source identity + event type + version, not from a random retry token alone. Add unique DB constraints for source event and intended posting.
- Request idempotency for checkout remains separate from ledger idempotency. Provider event IDs are separately unique; verify provider signature/authenticity before accepting a financial source event.
- Use transaction isolation/row locks or compare-and-swap for payable allocation and payout state transitions; concurrent requests cannot allocate the same journal twice.
- Use a transactional outbox with unique event key for retries. A delivery/payment notification or provider callback does not independently create duplicate financial postings.
- Test repeated, concurrent, out-of-order, timed-out, rolled-back and unknown-outcome events. Each source produces at most one effective journal, and retries return the same durable result.

## 5. Delivery evidence and D+4 eligibility

### 5.1 Owner-approved scope and unresolved clock semantics

The owner approved a **D+4 eligibility direction**, not the definition of delivery, exact day-boundary, payout date, cadence, transfer, or hold release. Current code still uses D+7; no code change is part of this work.

Before implementing an eligibility timestamp, owner decisions are needed for:

- Authoritative event: carrier delivered scan, authenticated Shiprocket webhook, proof-of-delivery document, customer acknowledgement, manual Admin entry, or a combination. Current integration stores status/timestamps but does not establish a durable, signed, independently verified proof record.
- Time zone and counting: calendar days vs exact elapsed 96 hours; start of day; local jurisdiction/time-zone handling; business-day vs calendar-day; boundary and late/out-of-order scan behavior.
- Partial deliveries, split shipments, failed delivery, customer dispute, returns, delivery reversal, carrier correction and source outage.
- Whether a hold pauses or resets the four-day clock, and who can open/release/override a hold.
- Whether “eligible” means payable in a future batch only. It must not be interpreted as scheduled/approved/initiated/paid.

Until decided, dependent D+4 tests and payout eligibility must remain **POLICY PENDING**.

### 5.2 Proposed evidence and calculation

`DeliveryEvidence` should be append-only and capture `vendorOrderId`, shipment/package identity, source event ID, source type, carrier reference, delivery status, event occurrence and ingestion times, signature/authentication verification result, sanitized proof reference/digest, validator identity/version, and supersession/correction linkage. Unauthenticated manual state updates and a shared webhook token alone must not satisfy the final evidence standard without security review.

If policy establishes an authoritative verified delivered-at time `t0`, eligibility can be represented as a deterministic function of `t0` plus the approved four-day boundary, zone and hold policy. This is a placeholder for a decision, not an adopted formula. Store both evidence and computed `eligibleAt` plus policy version; do not overwrite evidence or derive from mutable `VendorOrder.status` alone.

Eligibility is a read-model/status derived from immutable payable and evidence facts. A hold or dispute blocks allocation according to approved conditions. Stale cache, delayed webhook, duplicate event, delivery state rollback, or suspended vendor must fail closed for payout preparation.

## 6. Financial holds

Proposed hold record includes subject type/ID, vendor scope, hold reason code, authority/source, actor, opened time, current effective state and reviewed/released/expired event history, evidence digest, reviewer and case reference. Avoid storing unnecessary customer PII.

Hold state is append-only event history; current state is a projection. Set/release/override permissions must be separate, reason-bound and audited. No vendor can release a marketplace hold on its own account. A hold is not a debit, forfeiture, liability transfer or deduction. Applicable hold types, durations, notices, appeals, statutory handling and release rules are **POLICY PENDING** and require finance/legal review.

## 7. Payout preparation, approval, execution and reconciliation

### 7.1 State-machine proposal

The state machine is a proposed control model; state names and failure/retry behavior require owner/finance/security approval. At minimum, distinguish:

`DRAFT -> SUBMITTED -> APPROVED -> EXECUTION_PENDING -> EXECUTED_UNRECONCILED -> RECONCILED`

with terminal or exception paths such as `REJECTED`, `CANCELLED`, `FAILED`, `UNKNOWN_OUTCOME`, `RECONCILIATION_EXCEPTION`. No transition is implemented by the existing two-state `VendorPayout`.

| Transition | Required actor/evidence | Invariant |
|---|---|---|
| Prepare draft | `MARKETPLACE_PAYOUT_PREPARE`; server-generated totals and ledger allocations | Only eligible, posted, unallocated payable; no client-supplied amount or vendor beneficiary; immutable draft version and idempotency key. |
| Submit | Preparer; immutable snapshot hash; audit/outbox evidence | Submit freezes allocations; any edit requires cancel/new version with full audit. |
| Approve/reject | `MARKETPLACE_PAYOUT_APPROVE`; different authenticated actor than preparer and any disallowed contributor | Recompute and compare totals, allocations, holds, beneficiary version, policy and hash; cannot approve own batch or bypass missing evidence. |
| Execute | Separate `MARKETPLACE_PAYOUT_EXECUTE` actor/service after approval; explicit payment/provider authorization | No live provider call in this design. Enforce idempotency; record request/response safely. Unknown result blocks retries until resolved. |
| Reconcile | Separate `MARKETPLACE_PAYOUT_RECONCILE`; authoritative statement/confirmation and matching reference | Match expected and actual amount/currency/beneficiary/reference exactly; mismatch or partial result enters exception, never `PAID` success. |
| Reject/cancel/failure | Authorized actor and reason; preserve attempted state and any provider uncertainty | Release reservation only when no transfer occurred or outcome is established; otherwise hold pending reconciliation. |

Maker-checker is database-enforced where feasible: distinct creator/approver IDs, immutable approval event and unique batch version. Checking only at UI or checking only that roles differ is insufficient. A shared account, alternate role, self-grant, or service impersonation must not bypass separation.

### 7.2 Batch/allocation integrity

- Batch is one explicit currency and approved payout scope; one vendor or a defined multi-vendor batch with separately auditable allocations, if owner approves.
- Persist a canonical immutable set of payable source IDs, hold deductions/adjustments, beneficiary reference version, total, currency and digest. An amount alone is not adequate approval evidence.
- Lock/claim allocations transactionally; a payable cannot appear in two open batches. Recompute before approval and execution; any mismatch voids approval and requires resubmission.
- Keep vendor payout destination encrypted/protected in the existing approved payment architecture; authorize changes separately and apply a cooling/verification policy only after owner/provider/legal approval. Never let a payout request select its own destination.
- Never store bank secrets, provider tokens, full account numbers or credentials in logs, audit JSON, error responses or browser payloads.
- Aggregate `VendorOrder.payoutId` and `VendorPayout.status` are legacy compatibility data only. Do not mark historical `PAID` records as verified/reconciled without independent evidence.

### 7.3 Legacy transition

Before migrating any prior `VendorPayout` or vendor aggregate:

1. Obtain separate database authorization and prove the target isolated; never connect on the strength of `.env` naming.
2. Read-only inventory counts and provenance; do not expose PII/secrets. Identify unmapped, duplicate, inconsistent, missing-reference and `PAID` rows.
3. Decide through owner/finance/legal review whether legacy records can be substantiated. Preserve source values and IDs; label unknown history as legacy/unverified, not as successful ledger postings.
4. Create opening balances only from reconciled source evidence under approved accounting. Record opening entries and linkage; never fabricate per-order history.
5. Dual-read/dual-write only with a reviewed reconciliation and kill switch; avoid two independent mutable authorities. Phase out aggregate reads only after exact parity and sign-off.
6. Roll back by forward repair/reconciliation. Never delete ledger or payout history to restore compatibility.

No database inventory, backfill, migration, seeding or record change was performed or is authorized here.

## 8. Proposed finance permissions and controls

Use the [security and authorization specification](./UVS-PRIME-PHASE-1-SECURITY-AND-AUTHORIZATION-SPEC.md) for role boundaries. Finance-specific rules:

- Vendor finance endpoint can read only the authenticated vendor's own reconciled statement/status and own eligible history; `vendorId` in query/body cannot widen scope.
- Marketplace finance read is an explicit grant; legacy `MARKETPLACE_FINANCE_ADMIN` is not automatically an approver or executor.
- Prepare, approve, execute, reconcile, hold administration, payout-destination management and audit-read are distinct grants. Any combining of duties needs a formally approved risk exception and compensating control; none is granted by this document.
- Existing Admin dashboard roles, customer roles and vendor OWNER roles have no automatic payout or global ledger permission.
- Every transition re-resolves active user/session, grant, vendor lifecycle, batch version, separation-of-duties rule and hold state.
- Permission/audit persistence failure blocks the financial action.
- UI buttons and route presence do not prove permission; API authorization and DB constraints are authoritative.

## 9. Finance tests and acceptance criteria

Tests below are not executed. Use synthetic orders, vendors A/B, local fake payment/provider behavior and a verified isolated database only. Do not send live payments or notifications.

| Test group | Required cases | Pass evidence |
|---|---|---|
| Snapshot | Category/vendor rule resolution, effective boundary, missing/overlap, discount/tax inputs, exact decimal precision, historical rule unchanged after edit. | Order-item snapshots match a separately approved policy oracle; no implicit default; immutable version and digest. Pending formula/tax policies block outcome assertions. |
| Ownership | Cross-vendor order/item/product/group links, platform-owned item, null/unmapped seller, altered vendor IDs. | Invalid chain fails at API and DB; no cross-tenant financial detail. |
| Ledger | Balanced journal, exact currency, zero/negative/precision errors, duplicate key, source replay, atomic failure, rollback, concurrent duplicate, out-of-order events. | At most one effective balanced journal/source; no partial business transition; runtime role cannot alter/delete posted history. |
| Correction | Full/partial reversal, repeated reversal, invalid cross-vendor reversal, refund/cancel/chargeback event. | New linked compensating journal only; policy-dependent allocation blocked; no original row mutation. |
| Eligibility/holds | D+4 boundary, time zone, out-of-order/duplicate delivery, disputed/partial delivery, suspensions, open/released hold, stale cache. | Approved event/time policy oracle; no hold bypass; unknown evidence not eligible. Until policy signed off, mark **POLICY PENDING**. |
| Payout maker-checker | Same actor, alternate role, self-grant, concurrent approval, changed batch hash, changed beneficiary, held/missing payable. | All self/invalid approvals denied; immutable batch digest/allocations match. |
| Execution and uncertainty | Idempotent request, timeout/unknown provider result, duplicate callback, partial payment, failure, retry and reconciliation mismatch. | No duplicate transfer/posting; unknown outcome blocks new attempt; status reflects evidence only. No live call. |
| Legacy migration | PENDING/PAID with/without references, duplicate payout IDs, missing vendor/ledger history. | No unverified legacy row silently becomes reconciled; counts and opening balance tie to approved source. Database tests require verified isolation. |
| Authorization | Customer, ordinary Admin, marketplace review, finance operator, approver, executor, auditor, vendor A/B. | Explicit grants enforced per API and tenant; Admin/customer never imply finance; vendor sees own records only. |
| Regression | Existing customer payment/order/refund/shipping/invoice and Admin route/UI suites. | No contract/permission regression; no real provider call. |

Acceptance means required test run and actual output evidence exists; design, mocks or route presence alone are not PASS. Database/RLS acceptance requires an independently verified isolated target and actual non-owner app role. No test or database command was run in this design task.

## 10. Policy and external gates

| Decision / dependency | Status |
|---|---|
| Hybrid commission direction and immutable per-order rule snapshot | Direction approved; complete formula/scope/precedence not approved. |
| Category/vendor rates, exceptions, effective times and default fallback | **POLICY PENDING**. Existing `10.00` default is not an approval. |
| Commission base, discount, shipping/COD, fee and refund/chargeback allocation | **POLICY PENDING**. |
| Commission GST/tax type, rate, jurisdiction, rounding, invoice and accounting treatment | **POLICY PENDING**; existing hardcoded 18% is not policy. Require qualified India tax/legal review. |
| D+4 eligibility direction | Approved direction only. Authoritative evidence, exact clock/timezone/day count, holds and partial-delivery treatment are **POLICY PENDING**. Existing source remains D+7. |
| Ledger accounts, recognition timing, principal/agent, customer-fund treatment and opening balances | **POLICY PENDING**; require qualified finance/tax/legal review. |
| Holds, reserves, appeals, release, offset and negative balances | **POLICY PENDING**. |
| Payout cadence, minimum/maximum, fees, payout rail, beneficiary verification, manual/automated process | **POLICY PENDING**; no real transfer authorized. |
| Maker-checker, combination exceptions, owner bootstrap and permission-grant administration | Design proposed; owner/security/finance approval required. |
| Provider activation, credentials, webhooks and external execution | No provider operations approved; separate explicit authorization and security review required. |
| Database/RLS/role state and legacy financial records | **BLOCKED** pending separate database authorization and independently verified isolated target. |

## 11. Related documents

- [Phase 1 foundation design](./UVS-PRIME-PHASE-1-DATABASE-AND-FOUNDATION-DESIGN.md)
- [Security and authorization specification](./UVS-PRIME-PHASE-1-SECURITY-AND-AUTHORIZATION-SPEC.md)
- [Migration and test plan](./UVS-PRIME-PHASE-1-MIGRATION-AND-TEST-PLAN.md)
- [Implementation readiness review](./UVS-PRIME-PHASE-1-IMPLEMENTATION-READINESS-REVIEW.md)
- [Policy alignment and Phase 1 readiness report](./UVS-PRIME-FINAL-POLICY-ALIGNMENT-AND-PHASE-1-READINESS-REPORT.md)
- [Marketplace security, ledger and payout verification](./UVS-PRIME-MULTI-VENDOR-SECURITY-LEDGER-PAYOUT-VERIFICATION.md)
