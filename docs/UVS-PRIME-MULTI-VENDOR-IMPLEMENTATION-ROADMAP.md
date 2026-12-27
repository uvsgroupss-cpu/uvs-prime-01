# UVS Prime Multi-Vendor Implementation Roadmap and Dependency Plan

**Status:** Planning only; no implementation authorized  
**Prepared:** 2026-11-16  
**Source of truth:** [UVS-PRIME-MULTI-VENDOR-ARCHITECTURE-PLAN.md](./UVS-PRIME-MULTI-VENDOR-ARCHITECTURE-PLAN.md)  
**Scope:** Phasing, dependencies, approval gates, risks and acceptance criteria. This roadmap is not evidence that any proposed marketplace capability or external service is available.

## 1. Executive summary

UVS Prime's current customer storefront, checkout, parent orders, Razorpay collection, Shiprocket adapter, existing Admin Dashboard, PostgreSQL/Prisma application and background worker are the compatibility baseline. The reviewed architecture documents no vendor ownership, Vendor Membership, seller-order groups, marketplace ledger or payout implementation.

The safe sequence is to resolve policy and technical prerequisites, design an additive data/permission model, then introduce vendor governance and portal capabilities, followed by checkout, ledger, fulfillment and payout flows. Security, regression, accounting and operational controls are release gates throughout, not a final cleanup phase.

This plan does not authorize implementation. Even after this roadmap is reviewed, each source/schema/database/provider/hosting/staging/production activity needs its own explicit scope and authorization. Decisions #1, #2, #3, and #14 retain previously recorded policy-only approval. The owner instruction dated 2026-11-16 confirms limited directions within #7 (hybrid-model direction, category rules may be part, original order rule snapshot) and #13 (D+4 eligibility and stated constraints). The other 14 decisions remain pending, and #7/#13 retain pending details. See the alignment note in Section 18. A planning approval is not an implementation approval.

## 2. Current architecture baseline

| Area | Repository evidence in the architecture plan | Roadmap consequence |
|---|---|---|
| Application | One React/Vite SPA, Express API, PostgreSQL through Prisma. | Keep one authoritative commerce backend/database unless separately approved; do not assume production state matches source. |
| Customer storefront | Existing catalog, product URLs, account/cart, checkout and parent `Order`/`OrderItem` model. | Preserve route, payload and order identity compatibility; add optional seller information rather than replace existing contracts. |
| Admin | Existing `/admin` pages/navigation and `/api/admin/**` authorization; `UserRole.admin` is not a marketplace permission. | Preserve routes, APIs, middleware, navigation, permissions and workflows. Add separately authorized marketplace management; no automatic role inheritance. |
| Identity | Existing customer/admin bearer sessions backed by `AuthSession`; current frontend stores the bearer token in `localStorage`. | Decision #3 approves reuse only where safe, with independently approved/revocable/audited Vendor Membership. Cross-subdomain session behavior is unverified. |
| Orders and fulfillment | One parent customer order and payment attempt; shipment fields are parent-order scoped. Existing cancellation/return flows are not repeatable vendor/line-level workflows. | Design seller groups, shipment packages and partial lifecycle without rewriting historical parent records. |
| Payments and refunds | Razorpay order/payment verification and webhook evidence exist. The architecture plan reports no application capture request; automatic-capture behavior is unverified. Refund review approval is not a provider refund. | Preserve customer collection. No Route, automatic transfer, live refund or altered capture behavior without separate approval and provider verification. |
| Shipping | Shiprocket adapter/status callbacks exist; live account and multi-package/COD capabilities are unverified. | Do not assume one parent shipment record or existing adapter supports seller packages, multiple tracking numbers or COD reconciliation. |
| Finance | Commission rules, immutable order-item commission snapshots, marketplace ledger and vendor payout APIs are not implemented. | Do not treat mutable balances or collected customer funds as vendor payables or completed payouts. |
| RLS and operations | Inspected migrations enable RLS only on auth-token tables; no vendor policies were found. A separate worker exists, but its production hosting/liveness is unverified. | Application authorization is mandatory. RLS and worker readiness require separately verified roles, policies, transaction behavior and operations. |
| Hosting and external systems | Repository configuration describes one Vite/API deployment; DNS, SSL, domains, callbacks, private storage policy, provider capabilities and deployed DB role are unverified. | External verification is a gate, not an assumption. Do not access or modify live systems under this plan. |

This baseline is repository evidence as summarized in the architecture plan, not live database, provider, deployment, security or production verification.

## 3. Business decision status

| Decision(s) | Status | Approved scope / remaining boundary |
|---|---|---|
| #1 Marketplace ownership | **OWNER APPROVED — Phase 1 business decision only; no implementation authorization** | Original business owner is Primary Marketplace Owner; delegation is explicit, limited and auditable. Account binding/bootstrap and implementation are not approved. |
| #2 Existing Admin boundary | **OWNER APPROVED — Phase 1 business decision only; no implementation authorization** | Preserve existing Admin behavior and permissions; marketplace authority is separate. No existing Admin automatically receives marketplace permissions. |
| #3 Identity and Vendor Membership | **OWNER APPROVED — Phase 1 business decision only; no implementation authorization** | Reuse existing identity only where safely compatible; vendor authority requires independent, approved, revocable and audited membership. No cross-subdomain session assumption. |
| #14 Payout separation of duties | **OWNER APPROVED — Phase 1 business decision only; no implementation authorization** | Maker-checker; preparer cannot approve the same batch; execution and reconciliation are separately recorded; absent independent approver means pending; no automatic vendor transfer is approved. |
| #4, #5, #6, #15 | **RECOMMENDATION PENDING OWNER APPROVAL** | Onboarding, eligibility/KYC, moderation/suspension and privacy/retention recommendations only. |
| #7 Commission | **APPROVED DIRECTION** (limited); remaining terms **PENDING OWNER APPROVAL** | Hybrid direction only; centrally controlled category rules may be part; preserve original commission-rule snapshot per order. No rate, formula/base, tax, allocations, or vendor-specific exception is approved. |
| #13 Payout eligibility | **APPROVED DIRECTION** (limited); remaining terms **PENDING OWNER APPROVAL** | D+4 after verified delivery, specified holds, eligibility is not payment, configurable frequency/post-eligibility wait, no fixed cadence/automatic transfer, prospective audited schedule changes. |
| #4–#6, #8–#12, #15–#20 | **PENDING OWNER APPROVAL** | Onboarding, eligibility/KYC, moderation, allocation, tax/invoices, shipping/COD, refunds, region/currency, payout details, sessions, hosting, DB/RLS/operations, public stores and implementation/launch authorization remain pending. |

Section 27 of the architecture plan remains authoritative. Nothing in this roadmap changes, extends or approves a decision.

## 4. Planning rules and phase conventions

1. **No work authorization:** every phase below is a proposed sequence, not approval to edit source, schema, APIs, authentication, payment behavior, database, hosting or deployment.
2. **Document first:** while business decisions are pending, only non-invasive planning and synthetic-data prototypes can be considered, and only under separate scope approval. A prototype must not become a production API, schema, provider call or live seller flow.
3. **No financial guesswork:** temporary values may be used only in isolated, synthetic, non-production test fixtures to test plumbing. Do not encode assumptions into migrations, checkout, invoice, ledger, payable or seller contracts.
4. **Gate the sell path:** seller access, public listing, multi-vendor checkout, ledger posting and payout must each remain disabled until their policies, authorization, test evidence and required professional/provider reviews are accepted.
5. **Application authorization before RLS:** every API must enforce identity, active membership, permission and resource ownership. Database RLS is a separate optional defense-in-depth layer and does not replace those checks.
6. **Expand and contract:** add backward-compatible structures, backfill in verified batches, validate invariants, then tighten constraints only under approved migration procedures. No destructive rewrite or deletion of historical customer/order/payment data.
7. **Approval scope is explicit:** decision approval, architecture approval, implementation approval, database approval, external-provider approval, staging approval and production release approval are separate.

## 5. Phased implementation roadmap

### Phase 0 — Planning baseline and technical readiness

- **Objective:** Establish an agreed, non-executable baseline, unresolved-decision list, protection invariants and separately gated work packages.
- **Scope:** Read-only repository mapping and documentation; dependency, risk, security and regression planning. No live database/provider/hosting access.
- **Prerequisites:** The reviewed architecture plan and current decision register. Phase #20 remains pending; this roadmap itself grants no implementation permission.
- **Tasks:** Reconcile repository evidence with architecture sections 2–25; map existing routes/workflows; list approved versus pending decisions; draft test inventory; identify legal/CA/privacy/security reviews; define evidence needed for external verification; propose a source/change boundary and rollback owner for each later work package.
- **Dependencies:** None for documentation. Any external verification depends on separate authorization from the relevant owner.
- **Required approvals:** Owner confirms this roadmap as planning only; no implementation approval is implied.
- **Acceptance criteria:** One baseline, one authoritative decision-status table, explicit non-goals, compatibility invariants, dependency owners and approval gates are documented; unknown external facts are labeled unverified.
- **Tests/evidence:** Document review only. No tests, builds, database queries, provider calls or environment inspection are part of this phase.
- **Risks:** Treating repository configuration as deployed fact; converting recommendations into assumed policies; expanding scope into implementation.
- **Exit criteria:** Owner accepts the planning baseline and separately identifies which design/verification work, if any, may proceed.

### Phase 1 — Foundation and marketplace data architecture

- **Objective:** Specify the additive tenant and order data model without changing the existing schema or APIs.
- **Scope:** Vendor, VendorMembership, application/review, permission grants, product ownership, VendorOrder, OrderItem seller snapshots, lifecycle entities, audit/outbox concepts, constraints, indexes and expand/contract migration design.
- **Prerequisites:** Phase 0; approved decisions #1–#3 as stated; decisions #4–#6, #15, #16 and #18 resolved enough to specify lifecycle, privacy, authorization and data isolation. Decisions #7–#12 must be resolved to freeze financial/order snapshot contracts before checkout implementation.
- **Tasks:** Define the platform-owned first-party seller; map existing products/orders without assuming production data; specify one parent Order with seller groups; define ownership FKs and cross-entity invariants; document nullable expand/backfill/validate/contract steps; design migration idempotency, backup/restore and rollback; define audit retention and safe actor references.
- **Dependencies:** Phase 0; business/legal requirements for seller identity and retention; separate schema/migration authorization before any Prisma or SQL change.
- **Required approvals:** Owner approval of model and migration scope; security/database review; qualified Indian CA/lawyer/privacy review for relevant seller/tax/retention fields. No database access until separately approved.
- **Acceptance criteria:** Model preserves current IDs and parent-order semantics; seller ownership is mandatory for new writes and verifiable for backfills; membership cannot be inferred from customer role; relationships prevent cross-vendor attachment; rollback is non-destructive.
- **Tests:** Planned schema diff review; migration idempotency, referential integrity, orphan detection, legacy fixtures, precision/constraint tests and restore rehearsal in a disposable approved environment.
- **Risks:** Incorrect ownership backfill, locks/downtime, orphaned line items, privacy over-collection, permanent incompatibility with old records.
- **Exit criteria:** Approved schema/data dictionary, threat model, backfill/rollback runbook, migration test plan, and explicit authorization to implement the schema phase.

### Phase 2 — Vendor onboarding and governance

- **Objective:** Add a controlled application/review and membership lifecycle only after policies and data boundaries are approved.
- **Scope:** Invitations and public applications through one review process; verification status; approval/rejection/appeal; product moderation policy; suspension/reactivation; team membership; audit events; privacy controls.
- **Prerequisites:** Phase 1 model design; decisions #4, #5, #6 and #15 approved; decision #3 remains the identity boundary; decision #1 owner/delegation scope implemented only under separate authorization.
- **Tasks:** Specify application state transitions and duplicates; prevent invite bypass and self-approval; collect minimal purpose-defined evidence; isolate private KYC storage; define reviewer roles and audit trail; separate application approval, vendor activation, product approval, suspension and membership revocation; define handling of existing customer orders and appeals.
- **Dependencies:** Phase 1 schema; qualified Indian legal/privacy/CA guidance for eligibility, evidence, data use, retention, seller terms and any financial hold.
- **Required approvals:** Owner approves application eligibility, verification tiers, approval authority, product moderation, suspension/appeal rules and retention; security/privacy review of evidence access.
- **Acceptance criteria:** Submission/invitation grants no selling access; independent review required; no self-approval; every state transition is reasoned and auditable; pending/rejected/suspended users cannot sell or access unauthorized records; documents are private and access-logged.
- **Tests:** Application state-machine, duplicate handling, reviewer authorization, self-approval denial, membership revoke/restore, private-document access, retention/legal-hold and suspension-with-existing-order tests.
- **Risks:** Fraudulent sellers, excessive KYC collection, unauthorized document exposure, inconsistent review or improper restriction of vendor funds.
- **Exit criteria:** Policy-versioned lifecycle, reviewer/appeal workflow and privacy controls accepted; no vendor is active until required evidence and approvals are complete.

### Phase 3 — Vendor Portal

- **Objective:** Provide a separately permission-controlled seller workspace while protecting all other vendors and the legacy Admin.
- **Scope:** Seller authentication/session design, dashboard shell, own profile/team, product submission and inventory, own VendorOrders/fulfillment, sales/commission statements and payable visibility only when ledger-backed.
- **Prerequisites:** Phase 2 lifecycle; decision #3 approved as policy; decisions #15–#18 and #19 where public profile functionality is in scope; verified host/API origins; server-side authorization foundation.
- **Tasks:** Resolve active VendorMembership server-side per request; design minimal DTOs; add own-vendor product/inventory operations; surface only assigned order lines and fulfillment PII; defer financial numbers until a reconciled source exists; keep marketplace management outside the vendor role.
- **Dependencies:** Phases 1–2; commission/ledger data from Phase 5 before money metrics; hosting/session decisions; product and privacy policies.
- **Required approvals:** Separate portal implementation approval; owner-approved roles and field visibility; security review of session, CSRF/CORS, membership revocation and object ownership.
- **Acceptance criteria:** Vendor A cannot access vendor B by changing IDs, filters, route, host, export, nested resource or upload path; customer account alone cannot enter seller workspace; revocation blocks subsequent API access; existing Admin stays unchanged.
- **Tests:** API role matrix, cross-vendor IDOR/mass-assignment, session revocation, DTO/PII, upload ownership, product moderation, navigation and responsive/accessibility tests.
- **Risks:** Cross-tenant data leakage, long-lived session privilege, overexposed fulfillment data, unsupported subdomain routing.
- **Exit criteria:** Security and compatibility gates pass in an approved test environment; financial screens remain hidden or explicitly unavailable until backed by reconciled ledger data.

### Phase 4 — Multi-vendor checkout and order management

- **Objective:** Add seller grouping and line-level lifecycle while preserving one customer-facing parent Order and payment.
- **Scope:** Cart eligibility and server price reload; VendorOrder groups; immutable seller snapshots; deterministic discounts/tax/shipping allocations; atomic stock/order creation; parent status aggregation; partial cancellation/return/refund workflow.
- **Prerequisites:** Phases 1–3; decisions #7–#12 and #18 approved for applicable checkout rules; #9 CA/legal review; #10 provider/policy facts; #11 lifecycle and refund rules; #12 region/currency. Do not expose seller checkout while any required policy is pending.
- **Tasks:** Recalculate price/status/stock server-side; group by approved vendor; create parent/group/items/snapshots in one transaction using existing idempotency principles; define totals and rounding; preserve customer order IDs/URLs; make seller and parent states distinct; design cumulative partial quantity/amount controls; do not execute external refunds without separate approval.
- **Dependencies:** Phase 1 relationships; active vendor/catalog from Phases 2–3; decisions #7–#11; payment compatibility review.
- **Required approvals:** Owner approves commercial allocation and lifecycle policies; CA/legal approves tax/invoice and refund implications; separate implementation and payment-change approval for any provider behavior changes.
- **Acceptance criteria:** One parent payment remains the customer contract; parent total equals item/seller/platform allocations exactly; failed group creation rolls back all writes/reservations; existing single-vendor checkout remains compatible; partial seller actions do not cancel unrelated lines.
- **Tests:** Single/multi-vendor carts; exact minor-unit totals; coupons/tax/shipping boundaries; stock contention; idempotent retry; rollback; customer order history; partial returns/refund caps; legacy order fixtures; existing checkout regressions.
- **Risks:** Financial mismatch, duplicate stock reservation, parent/child divergence, unapproved tax/fee treatment, customer-facing regression.
- **Exit criteria:** Invariants and compatibility tests pass using synthetic data; marketplace sell flag stays off until Phase 5 ledger and Phase 6 fulfillment gates pass.

### Phase 5 — Commission, ledger and financial accounting

- **Objective:** Establish an auditable source of truth for commissions, vendor liabilities, adjustments and reconciliation.
- **Scope:** Effective-dated commission policy, immutable item snapshots, double-entry append-only ledger, refunds/reversals, suspense/exception workflow, financial audit and reconciliation.
- **Prerequisites:** Decisions #7–#9, #11–#13 and #15 approved as applicable; Phase 4 allocation contract; qualified Indian CA/accounting/legal review; Phase 1 schema authorization.
- **Tasks:** Define accounts and event-to-posting map; version rules with effective dates; snapshot commission per line at order time; post balanced idempotent journals; correct only through compensating entries; distinguish collected, earned, payable, held, reserved and paid states; reconcile payment/COD/refund/chargeback evidence.
- **Dependencies:** Phases 1 and 4; #7 commission basis, #8 allocations, #9 tax/invoice, #11 refund/chargeback, #12 currency, #13 payout eligibility, #15 retention, #18 worker/DB controls.
- **Required approvals:** Owner approves commercial rule/adjustment authority; qualified CA/tax advisor approves account mapping, tax treatment and reconciliation evidence; separate financial implementation approval.
- **Acceptance criteria:** Every posting balances per currency/entity; duplicate source events cannot post twice; historical snapshots never change after rule edits; payable projections rebuild from ledger; a financial exception cannot be silently marked reconciled.
- **Tests:** Property/boundary tests for rates, rounding and effective dates; double-entry invariants; duplicate/out-of-order events; concurrency; refund/chargeback reversals; reconciliation fixtures; audit immutability and projection rebuild.
- **Risks:** Incorrect seller liability, tax reporting errors, duplicate commissions, unbalanced journals, unresolved provider ambiguity.
- **Exit criteria:** Reproducible accounting evidence and independent reconciliation pass; no payouts until Phase 7 approval and controls are ready.

### Phase 6 — Shipping and fulfillment

- **Objective:** Support seller-specific packages and fulfillment without assuming the existing parent shipment fields or Shiprocket adapter handle marketplace logistics.
- **Scope:** VendorOrder shipment/package records, multiple tracking numbers, partial fulfillment, shipment failure/retry handling, parent aggregate status, fee/return-freight allocation and COD evidence.
- **Prerequisites:** Decisions #8–#11 approved; Phase 4 seller groups; provider capability/API behavior verification; Phase 5-compatible shipping/COD ledger events; security and PII rules.
- **Tasks:** Verify carrier support for multiple origins/packages, labels, tracking, partial delivery, cancellation, returns and COD reports; define seller vs platform fulfillment responsibility; record seller-level state transitions; map callbacks idempotently; reconcile COD collection/remittance separately from delivery status.
- **Dependencies:** Phase 4; decisions #8 allocation, #9 invoice/tax if applicable, #10 shipping/COD, #11 returns, #13 payout eligibility and #17 hosting/callback origin.
- **Required approvals:** Owner approves shipping, COD, fee and return freight policies; provider capability proof under separate authorization; CA/legal review of settlement and seller/customer terms.
- **Acceptance criteria:** A parent order can have multiple seller packages/tracking IDs; one package failure does not corrupt sibling state; parent status is deterministic; COD is not payable before verified remittance; fees reconcile to approved rules.
- **Tests:** Multi-package/multi-origin synthetic cases; partial fulfillment; failed/cancelled labels; duplicate/out-of-order callbacks; COD mismatch/late remittance; return freight; parent status aggregation; customer/Admin shipment regressions.
- **Risks:** Unsupported API capability, duplicate labels, stranded inventory, inaccurate delivery status, seller overpayment or customer commitment failure.
- **Exit criteria:** Written provider capability evidence, seller-level lifecycle tests, reconciliation tests and rollback plan accepted. If capability is absent, scope is redesigned and re-approved; do not simulate it as a confirmed integration.

### Phase 7 — Vendor payout management

- **Objective:** Implement controlled settlement only after ledger-backed eligibility and maker-checker enforcement are verified.
- **Scope:** Payable verification, request/batch preparation, atomic reservation, independent approval, separately recorded execution, reconciliation, failure/ambiguous handling and audit.
- **Prerequisites:** Phase 5 ledger; Phase 6 COD evidence where relevant; decision #13 payout terms approved; decision #14 maker-checker policy remains approved only as business policy; separate payout implementation and any provider authorization.
- **Tasks:** Define eligibility/holds/threshold/cadence; verify beneficiary safely; reserve ledger lots idempotently; prevent preparer self-approval; record execution reference separately from approval; reconcile independently; release confirmed failed reservations by compensating entry; leave uncertain outcomes in exception state.
- **Dependencies:** #7–#13, #14, #15 and #18; legal/CA advice on payout and withholding terms; provider/bank confirmation if a transfer service is proposed.
- **Required approvals:** Owner approves payout terms and role assignment; separate independent checker and reconciler roles; no automatic transfer or Razorpay Route unless later explicitly authorized.
- **Acceptance criteria:** No over-reservation or duplicate settlement; preparer cannot approve own batch; no independent checker means pending; approval never displays “paid”; execution and reconciliation evidence are distinct; unresolved outcomes cannot auto-retry.
- **Tests:** Maker-checker matrix; self-approval denial; concurrent reservation; idempotent retries; ambiguous/failed/successful synthetic references; reconciliation mismatch; beneficiary-change hold; audit trace.
- **Risks:** Duplicate/unauthorized payment, destination diversion, unreconciled COD, treating approval as settlement.
- **Exit criteria:** Independent finance/security review and reconciliation evidence accepted. A manual process may remain external to the application if that is the separately approved operating model.

### Phase 8 — Marketplace Owner management

- **Objective:** Deliver marketplace-wide management without expanding or replacing the existing Admin Dashboard.
- **Scope:** Vendor overview, application decisions, suspension/reactivation, product moderation, marketplace-wide sales/reconciled reports, commission visibility, payable and payout views, audit history and explicitly granted financial actions.
- **Prerequisites:** Decisions #1 and #2 approved in business scope; Phases 1–7 data/permissions as relevant; explicit delegated scopes; exact UI/API route design; separate implementation authorization.
- **Tasks:** Add isolated marketplace workspace/API; resolve grants server-side; distinguish `marketplace_owner`, reviewer, finance-read, payout-preparer, payout-approver, executor and reconciler permissions; audit access and actions; keep legacy Admin navigation/routes/APIs/middleware unchanged.
- **Dependencies:** Phase 1 permission design; Phase 2 vendor lifecycle; Phases 5–7 for financial views/actions; decisions #16–#18 and #20.
- **Required approvals:** Owner approves delegation/scope and UI entry point; separate security review and implementation approval; Finance roles require explicit grants.
- **Acceptance criteria:** Existing Admin users gain no marketplace access by default; marketplace grants do not grant legacy Admin access; route hiding is not authorization; maker-checker remains enforced; cross-vendor access is audited and purpose-limited.
- **Tests:** Marketplace permission matrix, ordinary-admin denial, owner without legacy Admin, legacy Admin without marketplace grant, delegated-scope tests, payout role separation, audit/export restrictions, all existing Admin regression tests.
- **Risks:** Privilege escalation, permission collision, Admin regression, inappropriate access to customer or KYC data.
- **Exit criteria:** Permission-boundary review and Admin regression pass; any new navigation is additive and separately approved.

### Phase 9 — Security, RLS and infrastructure

- **Objective:** Verify and harden tenant, session, storage, worker and operational boundaries without assuming deployment capabilities.
- **Scope:** Application authorization review; database role/RLS design; connection-pool context; session/CORS/CSRF; rate limiting; audit integrity; backups; workers; DNS/subdomains; hosting and monitoring.
- **Prerequisites:** Decisions #15–#18 approved or explicitly deferred with dependent capabilities blocked; vendor route/data model stabilized; separate security/DB/hosting access authorization.
- **Tasks:** Threat model; test under real non-owner role in a disposable approved environment; evaluate `FORCE ROW LEVEL SECURITY` and transaction-local context; verify session architecture across planned origins; confirm CSP/static headers, exact origins, CSRF, trusted callbacks, private storage, worker schedules, restore, monitoring and incident ownership.
- **Dependencies:** Phases 1–8 security designs; hosting and provider evidence; privacy/legal retention review.
- **Required approvals:** Security architect, database operator, operations/hosting owner, privacy counsel as applicable; separate approval before accessing any actual database or provider account.
- **Acceptance criteria:** Application-level authorization remains primary; RLS policies are fail-closed and tested under the intended role; no tenant context leaks across pooled connections; revocation is effective; secrets stay server-side; restore/runbooks and alerts are demonstrated in an authorized non-production environment.
- **Tests:** Cross-tenant isolation matrix; RLS integration under non-owner role; connection reuse; CSRF/CORS/session revocation; rate-limit behavior; audit tamper controls; worker retry/dead-letter; backup restore; incident/rollback tabletop.
- **Risks:** RLS bypass/default-deny, session compromise, storage exposure, worker loss, unavailable host features, untested recovery.
- **Exit criteria:** Security findings remediated/accepted, external capabilities documented, operational owners and recovery objectives signed off. Unverified items remain blockers for dependent release scope.

### Phase 10 — Testing, staging and launch readiness

- **Objective:** Prove compatibility and end-to-end readiness in a separately authorized isolated environment; production go-live remains a separate decision.
- **Scope:** Unit, API, tenant-isolation, financial, UI, regression, migration, security, staging, backup/rollback and operational acceptance.
- **Prerequisites:** All previous phase exits; decision #20 owner approval for the specific test/staging/release scope; disposable or isolated data; provider sandbox capability confirmed before use.
- **Tasks:** Execute required automated and manual suites; verify migration/restore/rollback; run synthetic multi-vendor journeys; reconcile accounting outputs; validate existing storefront/Admin workflows; verify monitoring, support and incident response; produce a go/no-go evidence pack.
- **Dependencies:** All phases and their pending business decisions; external verification for hosting, DB role/RLS, payments, shipping/COD, storage and worker.
- **Required approvals:** Separate staging authorization; provider sandbox authorization if relevant; separate production release authorization. No live payment, refund, payout, notification or production database operation is authorized by this roadmap.
- **Acceptance criteria:** Existing customer/Admin behavior remains within agreed baseline; no high/critical tenant or finance defects remain; ledger and totals reconcile; no payout can bypass maker-checker; rollback/restore has evidence; monitoring/support ownership is assigned; all unverified dependencies are resolved or explicitly block scope.
- **Tests:** See Section 11. Test outcome reports must name exact scope, environment, counts, failures and evidence; this roadmap does not claim any were executed.
- **Risks:** False confidence from mocks, staging drift, incomplete provider behavior, data leakage, inadequate rollback or unowned exceptions.
- **Exit criteria:** Signed evidence and explicit go/no-go decision. A PASS for this roadmap document is not production readiness.

## 6. Feature-level decision dependency register

For each pending decision, “temporary assumption” is permitted only in isolated synthetic documentation/prototype/test fixtures after separate scope approval. It must not be persisted in an application schema, used for real checkout, exposed to sellers, or relied on for accounting or legal behavior. “Blocked” identifies functionality that must not be built/enabled until the decision and required professional review are complete.

| Decision / status | Dependent phases | Temporary non-production assumption | Must remain blocked until approval | Premature-start risk | Evidence / professional review |
|---|---|---|---|---|---|
| #4 Onboarding — **RECOMMENDATION PENDING OWNER APPROVAL** | 1–3, 8, 10 | Synthetic applications and illustrative states only. | Public/invite activation, reviewer roles, membership grants. | Invite bypass, inconsistent access, self-approval. | Owner-approved lifecycle, eligibility, reviewer/SLA, appeals and audit requirements. |
| #5 Eligibility/KYC — **RECOMMENDATION PENDING OWNER APPROVAL** | 1–3, 7–10 | Synthetic verification results; no real documents/provider. | Collecting documents, enabling vendor sale/payout, third-party KYC. | Unnecessary sensitive data, fraud, unlawful or unsupported evidence requirements. | Owner policy plus qualified Indian legal/privacy and CA review of purposes, evidence, retention and tax needs. |
| #6 Approval/moderation/suspension — **RECOMMENDATION PENDING OWNER APPROVAL** | 1–4, 6–8, 10 | Mock state transitions only. | Real approval, listing publication, suspension, fund hold or reactivation. | Unauthorized selling, unfair decisions, customer-order abandonment or improper fund restriction. | Owner authority matrix; legal review of seller terms, appeals, customer commitments and any hold/set-off; audit evidence. |
| #7 Commission — **APPROVED DIRECTION** (limited); details **PENDING OWNER APPROVAL** | 1, 4–5, 7–8, 10 | Fixture-only synthetic rate/base. | Real commission calculations/snapshots, invoices, seller statements or payable calculation. | Incorrect revenue/liability and historical recalculation. | Owner-approved hybrid direction, possible centrally controlled category rules, and original order rule snapshot; base/rates/precedence/effective dates, explicit vendor-exception workflow, CA/tax and legal seller-disclosure review. |
| #8 Allocations — **RECOMMENDATION PENDING OWNER APPROVAL** | 1, 4–7, 10 | Deterministic synthetic cart examples. | Live coupon/fee/tax/shipping/COD allocation and refund allocation. | Totals do not reconcile; seller under/overpayment or tax mismatch. | Owner-approved funding and rounding rules; CA/tax review; carrier fee evidence. |
| #9 GST/invoices — **RECOMMENDATION PENDING OWNER APPROVAL** | 1, 4–7, 10 | Internal mock summaries clearly labeled non-statutory. | Tax calculation, statutory seller documents, invoice issuer or tax reporting changes. | Incorrect issuer, tax treatment, credit notes or regulatory statements. | Qualified Indian CA and lawyer validate entities, GST registrations, responsibility, numbering and reporting. |
| #10 Shipping/COD — **RECOMMENDATION PENDING OWNER APPROVAL** | 1, 4, 6–7, 10 | Mock carrier packages/events; no live bookings. | Carrier integration, COD payable availability, shipping/return charges. | Unsupported multi-package flows, duplicate labels, stranded orders or unreconciled COD. | Owner fulfillment/fee rules; written carrier API/package/COD proof; CA/legal settlement and seller terms review. |
| #11 Cancellation/returns/refunds/chargebacks — **RECOMMENDATION PENDING OWNER APPROVAL** | 1, 4–7, 10 | Synthetic line-level events and fake provider references. | Real partial refund execution, chargeback allocation, post-payout recovery or return policy. | Duplicate/over-refunds, incorrect tax/ledger, customer-rights violations. | Owner lifecycle rules; Indian legal and CA/tax review; provider refund/dispute limits confirmed separately. |
| #12 Currency/region — **RECOMMENDATION PENDING OWNER APPROVAL** | 1, 4–7, 10 | INR-only in synthetic test data may test arithmetic, not launch eligibility. | Region/currency restrictions, FX, foreign seller/customer onboarding. | Mispriced orders, tax/provider/settlement mismatch and unsupported international obligations. | Owner region/currency choice; CA/legal review; written provider/shipper coverage. |
| #13 Payout timing/method — **APPROVED DIRECTION** (D+4 eligibility only); other terms **PENDING OWNER APPROVAL** | 1, 5–7, 8, 10 | Fake payout records and external references only. | Real beneficiary collection, payout schedule, holds, transfers or marking funds paid. D+4 remains unimplemented. | Duplicate/diverted settlement, unlawful withholding or false payable status. | Verified delivery authority and hold lifecycle; schedule/method/limits; CA/legal/bank/provider confirmation; preserve approved #14 maker-checker. |
| #15 Privacy/retention — **RECOMMENDATION PENDING OWNER APPROVAL** | 1–3, 7–10 | Synthetic identifiers with documented test retention only. | Collecting real KYC/customer data for new marketplace purposes; production deletion schedules. | Breach exposure, unlawful retention/deletion, destroyed financial evidence. | Owner data inventory and purposes; qualified Indian privacy/legal/CA advice on notices, rights, retention and legal holds. |
| #16 Authentication/subdomain sessions — **RECOMMENDATION PENDING OWNER APPROVAL** | 1–3, 8–10 | Local synthetic-origin threat-model/mock flow only. | New production session/cookie/BFF, cross-subdomain sharing or auth changes. | Session theft, CSRF, privilege escalation or breaking customer/Admin login. | Owner session/MFA/revocation choice; security review; verified origins and staged browser tests. |
| #17 Hosting/domains/deployment — **RECOMMENDATION PENDING OWNER APPROVAL** | 1, 3, 6, 8–10 | Diagram/prototype hostnames only. | DNS, SSL, aliases, rewrites, CORS, callbacks or deployment changes. | Route exposure, checkout/Admin outage, callback failure or unrollbackable release. | Hosting/DNS owner confirms projects, paths, TLS, origins, callbacks, limits and rollback; provider confirms callbacks. |
| #18 DB security/RLS/operations — **RECOMMENDATION PENDING OWNER APPROVAL** | 1–10, especially 3–10 | Disposable local design fixtures only, if separately authorized. | Production DB inspection, role changes, RLS policy/migration, persistent worker changes. | RLS bypass/default-deny, leaked tenant context, missing jobs or lost financial events. | Database/security/operations review; verify actual role/pool/worker/backup only under separately authorized non-production process. |
| #19 Public stores/SEO — **RECOMMENDATION PENDING OWNER APPROVAL** | 2–4, 8–10 | Non-indexed mock pages with synthetic products. | Public profile/product publication, sitemap/indexing or public seller data. | Exposure of KYC/private data, stale or inaccurate listings, customer disputes. | Owner chooses fields/publication/suspension behavior; privacy/legal and hosting/cache/SEO behavior review. |
| #20 Implementation/launch authorization — **RECOMMENDATION PENDING OWNER APPROVAL** | Every implementation phase; staging/production separately | Planning artifacts only. | Any implementation, schema/database, provider, staging or production work without separate authorization. | Ambiguous scope, unintended live effects or mistaken inference that document approval permits work. | Written owner authorization per work package/environment, accountable reviewer, acceptance evidence and rollback plan. |

## 7. Dependency matrix

| Major feature | Required prerequisite / dependent feature | Business decision(s) | Technical approval | External verification | Blocking risk | Earliest safe implementation phase |
|---|---|---|---|---|---|---|
| Data model and migration | Baseline inventory design; vendor/product/order relationships; compatibility and rollback | #3 approved; #4–#6, #15, #18; #7–#12 for frozen snapshots | Owner-approved schema scope, DB/security review, migration/backfill/restore review | DB role, deployed migration state and backup only under separate authorization | Data loss, unowned products, broken old orders | Phase 1, after Phase 0 and separate schema authorization |
| Vendor onboarding | Membership and permission model; private evidence/audit | #1–#6, #15, #16 | Owner/reviewer roles, security/privacy design | Storage capability and any KYC provider only if separately approved | Self-approval, document leak, unauthorized activation | Phase 2 |
| Vendor Portal | Approved vendor lifecycle and active membership; scoped APIs | #3 approved; #4–#6, #15–#18; #19 for public store pages | API/UI permission review, session threat model | API origins, domain/path, TLS, storage and worker | IDOR, session exposure, public/private route mix-up | Phase 3 |
| Multi-vendor checkout | Product ownership; price/stock validation; seller groups; lifecycle | #7–#12, #18; #4–#6 seller eligibility | Transaction/locking/idempotency and backward-compatibility review | Payment behavior only if changed; shipping/COD capabilities | Incorrect totals, tax, inventory or order state | Phase 4; production selling blocked until ledger/fulfillment gates |
| Commission and ledger | Frozen allocation and tax/invoice model; item-level lifecycle; currency | #7–#9, #11–#13, #15 | Finance/accounting, DB immutability/idempotency review | Payment/COD evidence and worker | Incorrect seller liability or duplicate postings | Phase 5 |
| Shipping/fulfillment | Vendor groups; package/partial lifecycle; allocation model | #8–#11, #13, #17 | API/callback, PII and lifecycle review | Written Shiprocket/carrier package/COD/return and callback proof | Unsupported parcel split, delivery or COD | Phase 6 |
| Vendor payout | Ledger-backed available payables; beneficiary controls; reconciled payment/COD | #7–#9, #11–#15; #14 approved control | Separate finance roles, maker-checker, idempotency, audit | Bank/provider capabilities only for separately approved method | Duplicate/diverted or unsupported transfer | Phase 7 |
| Marketplace management | Marketplace permission boundary; vendor workflow and finance data | #1/#2 approved; #4–#6, #7–#15, #19 as applicable | Separate API/router and Admin regression review | Hosting/path routing and session origins | Existing Admin privilege or workflow regression | Design boundary Phase 1; management UI Phase 8 |
| Security/RLS/operations | Stable API scopes, identity/session model, worker, data model | #15–#18 | Threat model; DB role/policy/pool; incident/recovery controls | DNS/TLS, worker host, storage, monitoring, restore proof | Cross-tenant access or operational data loss | Security design begins Phase 0; hardening Phase 9 |
| Staging/launch | All preceding exit gates and evidence | #4–#20 resolved or explicitly deferred with dependent scope blocked; #20 authorization | Release, migration, rollback and security review | Hosting, DB role, payment/shipping/storage/worker/provider confirmation | Production impact without evidence | Phase 10, with separate staged and production approvals |

## 8. Critical path and parallel work

### Critical path

1. **Phase 0:** freeze the evidence baseline and authorization boundaries.
2. **Business policies:** resolve #4–#6 and #15 before collecting real vendor data or activating vendors; resolve #7–#12 before live multi-vendor checkout; resolve #13 before payout implementation. Decisions #16–#18 gate portals, database isolation and operations; #17 gates deployment; #20 gates all implementation/staging/release.
3. **Foundation:** approve the additive data/permission model, legacy-record mapping and rollback before schema work.
4. **Governance and server authorization:** establish application/reviewer workflows and active VendorMembership checks before exposing vendor UI.
5. **Order/financial contract:** define parent/child totals and lifecycle before enabling multi-vendor checkout; complete ledger/reconciliation before displaying authoritative payable balances.
6. **Fulfillment and settlement:** prove seller package/COD behavior before live fulfillment; enforce approved #14 maker-checker on every payout path.
7. **Security and regression:** prove tenant isolation, Admin/customer compatibility, operational recovery and external capabilities before staging; production requires separate go/no-go approval.

### Work that can run in parallel after separate scope approval

- No implementation is authorized under the current planning task. After separate phase-specific authorization, only tasks with approved interfaces, decisions and data boundaries may proceed independently; none of the recommendations below is a standalone implementation grant.
- Legal/CA/privacy review of pending policies can proceed alongside repository-only architecture and test planning.
- Hosting/DNS/provider capability owners can independently prepare evidence without changing production configuration.
- UX wireframes, threat modeling, data dictionary, synthetic test design and runbook drafts can proceed in parallel when they do not hard-code pending values or expose real data.
- Existing Admin/customer regression inventory and vendor authorization test design can be developed in parallel; actual test execution is a later separately scoped phase.
- After core data contracts are approved, isolated seller UI shell and server API work may proceed in parallel only if authorization, API contract and compatibility gates are already fixed.

### Work that must be sequential

- Vendor onboarding approval and active membership precede vendor write access.
- Product ownership and server authorization precede vendor catalog/inventory mutation.
- Approved order grouping and financial allocation precede multi-vendor checkout.
- Ledger postings and reconciliation precede payable balances and payout eligibility.
- Provider capability verification precedes shipping/COD integration or live booking.
- Independent payout approval precedes execution; reconciliation follows execution and cannot be self-attested by the preparer.
- Migration approval, backup/restore evidence and schema compatibility precede production data migration.
- Staging evidence and rollback readiness precede production release approval.

## 9. Existing system protection matrix

Each row states what must remain compatible, the eventual additive work, principal risk, required regression evidence and rollback approach.

| Existing system | Preserve current behavior | Eventual additive change | Compatibility risk and regression tests | Rollback consideration |
|---|---|---|---|---|
| Customer registration/login | Existing customer identity, session, password recovery and account flows. | Reuse identity only with approved VendorMembership; no automatic vendor authority. | Login/session regression; customer cannot reach seller APIs without active membership. | Disable seller access/feature flag; do not revoke or rewrite customer accounts. |
| Existing Admin login | Separate existing Admin login/provisioning and session behavior. | Separate marketplace permission assignment under approved owner process. | Admin login/logout/password/session regression; owner marketplace grant must not implicitly satisfy Admin gate. | Remove/disable additive marketplace entry point; retain Admin credentials and sessions as before. |
| Admin permissions | `UserRole.admin`, middleware and narrow payment-reconciliation permission unchanged. | Add separate marketplace and finance permissions. | Matrix tests: ordinary Admin denied marketplace endpoints; marketplace owner not automatically granted legacy Admin. | Disable new routes/grants, leaving existing middleware untouched. |
| Product catalog | Existing product CRUD, search/filter, taxonomy, status, stock and payloads. | Vendor ownership, moderation and approved seller details. | Old product fixtures/IDs/slugs and catalog Admin workflows; mixed vendor queries must scope correctly. | Feature-flag seller listings off; keep additive fields/tables and old product reads. |
| Product detail pages | Existing URLs, data, reviews, variants, price and SEO behavior. | Optional approved vendor/store identity and seller availability. | Existing URLs and fields; correct publication/price; no unpublished seller leakage. | Hide optional seller data and restore old response behavior; do not delete products. |
| Cart | Existing customer cart identity and item semantics. | Group eligible lines by seller server-side. | Single-vendor cart unchanged; stale, suspended or cross-seller item handling; race/idempotency tests. | Disable mixed-vendor eligibility while preserving cart contents and existing checkout. |
| Checkout | Existing single parent order, one customer payment flow, stock/coupon transaction behavior. | Parent plus VendorOrder groups and immutable allocations/snapshots. | Existing checkout suites; exact sums, rollback, coupon/stock concurrency, idempotency. | Stop new marketplace orders; never delete already-created customer orders/payment attempts; reconcile forward. |
| Razorpay | Existing payment order/attempt verification, webhooks and customer collection. | Only separately approved allocation/refund/payout integrations. | Fake-provider tests, webhook duplicate/unknown-outcome handling; no real provider calls in ordinary tests. | Disable new provider path; preserve payment evidence; do not retry ambiguous live calls blindly. |
| Customer orders | Existing parent order ID, history, account access and status. | Optional seller groups and seller fulfillment status. | Old-order fixtures; ownership/privacy; parent state stable for one-seller orders. | Hide additive group display; retain parent order and child records for reconciliation. |
| Order details | Existing customer-facing order route and fields. | Display seller package/partial statuses without exposing sibling/vendor internals. | Deep-link, payload contract, totals, addresses, pending/unavailable states. | Return baseline fields and preserve immutable snapshots; no destructive rollback. |
| Cancellation and returns | Existing parent-level requests and manual review behavior. | Repeatable line/vendor-level requests with cumulative quantity/amount controls. | Legacy requests continue; partial actions do not cancel unrelated sellers; refund approval != execution. | Disable new partial actions; keep pending/existing records and process through approved support procedure. |
| Inventory | Existing conditional stock updates, StockMovement history and idempotency. | Vendor-scoped stock authorization and seller-linked inventory history. | Stock race, backorder, duplicate idempotency and Admin inventory workflow tests. | Disable seller stock writes; retain stock movements and repair through audited compensating entries. |
| GST and invoices | Existing UVS Prime invoice/report behavior and documented limitations. | Seller legal/tax snapshots and documents after #9/CA/legal approval. | Existing report/invoice outputs unchanged; verify seller-specific visibility and non-statutory labels. | Do not issue new statutory seller docs; preserve issued records and correct with approved credit/correction process. |
| Shiprocket/shipping | Existing parent-order shipment and callback/admin update paths. | VendorOrder packages, multiple tracking IDs, COD and partial fulfillment. | Fake callback tests and existing admin shipping regressions; live multi-package capability remains unverified. | Stop new parcel bookings and handle in-flight shipments manually; never erase tracking/evidence. |
| Notifications | Existing customer email/in-app event behavior. | Privacy-minimized vendor lifecycle notices through an approved outbox path. | Prevent duplicate sends, cross-vendor data, customer notification regressions; use fakes only. | Disable additive seller notification dispatch; preserve event/audit history and avoid false “sent” status. |
| Background jobs | Existing cleanup/payment outbox worker semantics. | Separate or deliberately generalized marketplace outbox, lease/retry/dead-letter/monitoring. | Existing event allowlist and worker jobs unchanged; duplicate/lost event/recovery tests. | Disable new job type and drain/reconcile queued events; do not cancel existing worker. |
| Existing APIs | Current routes, responses, auth middleware and error behavior. | New vendor and separately authorized marketplace API namespaces; optional additive response fields. | Contract, unauthorized role, old-client and route tests; no route collision or weakened middleware. | Unmount/feature-flag only new routes; maintain legacy route registration. |
| Existing database records | Preserve IDs, order numbers, amounts, tax snapshots, timestamps and existing payment/order history. | Carefully map verified records to platform seller and create legacy groups only if approved. | Counts/orphan checks, immutable totals and backup/restore comparisons in authorized disposable/staging DB. | No destructive down migration; forward-fix/reconcile and restore from verified backup if separately approved. |

## 10. Migration and rollback strategy

No schema, migration or database action is authorized by this roadmap. Any later migration requires separate owner scope approval, target confirmation, backup/PITR evidence, migration ledger review, disposable restore rehearsal and a documented rollback owner.

### Expand-and-contract sequence

1. **Inventory design:** define read-only counts and ownership mapping for products, variants, stock movements, order items and legacy lifecycle/payment records. Actual database access remains blocked until separately authorized.
2. **Expand schema:** after approval, add vendor/application/membership/audit/finance structures additively. Add nullable product ownership and line/group relations first. Do not drop, rename or reinterpret existing fields.
3. **Platform seller:** create exactly one explicit UVS Prime first-party seller using an idempotent stable key. Do not infer identity from email or public domain.
4. **Compatibility release:** ensure all new product writes have trusted first-party/vendor ownership while old records remain readable. Mixed-version deployments must not create unowned records; use an approved compatibility mechanism.
5. **Bounded backfill:** map verified current products/variants/stock to the platform seller. Map historical items only after confirming ownership. Preserve IDs and snapshots; do not create retroactive third-party commission liabilities.
6. **Legacy order groups:** if needed, create first-party groups from existing item data without changing parent order numbers, totals, payment, status or shipment records. Mark them as legacy and exclude from commissions unless separately approved.
7. **Validate then constrain:** compare counts, orphans, references and totals; validate FKs/indexes before tightening nullability. Review lock and deployment behavior.
8. **Feature-gate:** keep vendor onboarding, listings and checkout disabled until authorization and regression evidence pass. Use only synthetic/disposable data for initial testing.
9. **Ledger rollout:** after approved accounting design, test shadow postings/reconciliation on synthetic or authorized non-production data. Do not create real payables until evidence and owner authorization.

### Rollback boundaries

- Roll back application behavior by disabling the additive feature flag/routes; preserve marketplace data and financial evidence.
- Additive fields/tables may remain dormant; do not drop vendor/order/ledger records as a rollback shortcut.
- If real seller orders or money records exist, stop new marketplace transactions and reconcile/forward-fix. A destructive down migration is not acceptable.
- Restore from backup only under separate approval and a tested recovery plan; record data loss windows and reconcile external payment/shipping evidence.
- Never rewrite or delete historical customer orders, payment attempts, issued invoices, ledger postings or audit records to make a rollback appear clean.

## 11. Security and tenant-isolation plan

1. **Application authorization:** authenticate the current session; resolve active VendorMembership and permission server-side; scope every query, nested relation, write, count, search, export, upload and background job. Client `vendorId` is never proof.
2. **Role separation:** customer, vendor membership, existing Admin, Marketplace Owner, reviewer, finance viewer, payout maker, payout approver, executor and reconciler are distinct authorization concepts. Deny by default. Keep `/api/admin/**` middleware unchanged.
3. **RLS as separate defense-in-depth:** verify the actual runtime role is subject to RLS; define explicit fail-closed policies; evaluate `FORCE ROW LEVEL SECURITY`; bind actor/vendor context transaction-locally in the same Prisma transaction as protected work; test pooled connection reuse. Table owners/superusers/`BYPASSRLS` may bypass policies. No deployed RLS or runtime role is verified.
4. **Session and browser security:** preserve customer/Admin auth; approve a seller session approach only after threat modeling origins, CSRF, CORS, `Secure`/`HttpOnly`/`SameSite`, revocation, recovery, MFA/step-up and session lifetime. Do not assume shared subdomain cookies or localStorage safety.
5. **KYC/privacy:** private storage, minimum necessary information, role-restricted access, encryption where supported, download/access logs, expiry/deletion and legal holds. Never expose KYC through public URLs or ordinary product media.
6. **Financial controls:** immutable commission snapshots; append-only balanced ledger; idempotent posting; compensating entries; unique references; maker-checker; separate execution/reconciliation; destination-change controls and exception queues.
7. **Operational controls:** generic marketplace outbox; idempotent workers/retries/dead letters; monitoring and alerting; backup/restore; incident, support and reconciliation runbooks; rate limiting at verified proxy boundary.
8. **Verification:** cross-tenant threat model, route/role matrix, abuse cases, storage access, session/CSRF, audit integrity, RLS under correct DB role and recovery testing before staging.

## 12. Testing strategy

These are required future tests, not tests run for this documentation task. Use deterministic synthetic identities, products, orders and fake providers. Never point automated tests at production or a shared database.

| Test layer | Required coverage / acceptance |
|---|---|
| Unit/domain | Application and vendor state transitions; commission effective dates; exact arithmetic/rounding; parent-to-seller allocation equality; parent status aggregation; ledger debits=credits; cumulative partial quantities and refund caps. |
| API authorization | Pending/rejected/suspended/revoked members denied; customer and ordinary Admin denied marketplace routes; marketplace owner without legacy Admin denied legacy Admin APIs; explicit grants only; no self-approval or self-checking. |
| Tenant isolation | At least two vendors; forged IDs across detail/list/count/search/pagination/nested rows/exports/uploads/background jobs; no cross-vendor existence inference or data leakage. |
| Checkout/order | Single-vendor behavior unchanged; mixed-vendor cart creates one parent with correct groups; server price/stock revalidation; transaction atomicity; idempotent retries; coupon/tax/shipping allocation; legacy order history. |
| Commission/ledger | Snapshot immutability after rate changes; event idempotency; concurrency; balanced posting; compensating cancellation/refund/chargeback entries; rebuildable statements and suspense exceptions. |
| Payout | Ledger-backed eligibility/reservation; concurrent overdraw denial; maker cannot approve own batch; no independent checker remains pending; duplicate/ambiguous/failure/success handling; execution separate from approval; independent reconciliation. Fake references only. |
| Returns/refunds | Partial line/group quantity caps; parent captured amount cap; retry/duplicate event; return condition/restock; refund-review approval does not mark provider execution; seller-group action does not cancel sibling group. |
| Shipping/COD | Multiple synthetic packages/tracking numbers; partial delivery; failed shipment; duplicate/out-of-order callbacks; parent aggregation; return freight; COD remittance separate from delivered status. No live carrier call. |
| Existing regression | Run the existing Playwright/backend suites unchanged and require them to pass at applicable gates; routes, navigation, storefront, checkout, order details, payments, shipping, inventory, reports and Admin workflows retain baseline behavior. No test result is asserted here. |
| UI/accessibility | Responsive seller/marketplace management layouts; keyboard/focus/labels; error/loading/empty states; no sensitive details in browser logs or unauthorized pages. |
| Migration/DB | Disposable DB only: migration repeatability, constraints, backfill counts/orphans, role-specific RLS, `FORCE RLS` behavior if chosen, transaction-local context and pool reuse. |
| Staging/operations | Approved sandbox/fake-provider workflow, monitoring, alerting, dead-letter recovery, backup restore, rollback and incident runbook exercise. Staging approval is separate. |

## 13. Prioritized risk register

Likelihood is a planning estimate, not measured production data. Any High/Critical risk is a blocker for the dependent capability until the named mitigation and evidence are accepted.

| Risk | Severity / likelihood | Mitigation | Verification method | Blocking status |
|---|---|---|---|---|
| Existing Admin regression | High / Medium | Separate UI/API and permissions; preserve route/nav/middleware contracts. | Full existing route/workflow regression and non-admin denial. | Blocks marketplace release. |
| Cross-vendor data leakage | Critical / Medium | Server-derived membership scope on every query and job; composite integrity; optional RLS only after role proof. | Multi-tenant API/security tests, exports/uploads and RLS role tests. | Blocks any seller data access. |
| Unauthorized vendor access | Critical / Medium | Approved onboarding gates, revocable membership and denial by default. | Pending/rejected/suspended/revoked access matrix. | Blocks activation. |
| Incorrect commission | Critical / Medium | Owner/CA-approved base, versioned rules, immutable snapshots and balanced posting. | Boundary, rounding, rate change, refund and ledger reconciliation tests. | Blocks real sales settlement. |
| Incorrect GST/invoice treatment | Critical / Medium | Decide legal issuer and tax model with qualified Indian CA/lawyer. | Professional sign-off; invoice/credit-note reconciliation. | Blocks statutory docs/tax calculation. |
| Incorrect shipping allocation | High / Medium | Approve funding, thresholds, return freight and rounding; reconcile parent/child. | Mixed-vendor totals and refund/shipping cases. | Blocks multi-vendor checkout. |
| Duplicate/unauthorized payout | Critical / Medium | Idempotent reservations, unique refs, maker-checker, independent execution/reconciliation. | Concurrency, self-approval denial, duplicate/ambiguous outcome tests. | Blocks payout. |
| Incorrect payable balances | Critical / Medium | Append-only double-entry ledger; never use mutable balance as source; reconcile external evidence. | Balanced postings, rebuild and independent reconciliation. | Blocks payable display/settlement. |
| Partial refund/cancellation error | High / Medium | Line/group lifecycle, cumulative caps, compensating entries and provider separation. | Partial/duplicate/concurrent lifecycle tests. | Blocks partial lifecycle/live refund. |
| Parent and seller order inconsistency | High / Medium | Atomic parent/group writes and defined status aggregation. | Rollback, concurrency and state transition tests. | Blocks multi-vendor checkout. |
| RLS misconfiguration | Critical / Medium | Application checks remain primary; verify role, policies, bypass, transaction context and pool behavior. | Disposable DB under intended non-owner role with reused connections. | Blocks RLS reliance and tenant data release until proven. |
| Cross-subdomain authentication flaw | High / Medium | Security-reviewed per-portal session, CSRF/CORS and revocation design. | Authorized origin/browser session tests and threat review. | Blocks seller production login. |
| Worker unavailable/lost events | High / Medium | Durable outbox, leases, retries, dead-letter queue, monitoring and replay controls. | Outage, duplicate, lease-loss and recovery simulation. | Blocks asynchronous financial processing. |
| Hosting/domain limitation | High / Medium | Verify routes, aliases, TLS, API origin, limits and rollback before configuration. | Hosting-owner evidence and approved staging smoke checks. | Blocks affected deployment/domain. |
| Vendor suspension harms existing customer commitments | High / Medium | Separate vendor state from orders; defined fulfillment/customer support and appeal path. | Suspension during open orders/refunds scenario tests. | Blocks suspension rules and onboarding launch. |
| Privacy/KYC exposure or over-retention | Critical / Medium | Minimize data, private storage, scoped access, logs, retention and legal holds. | Access audit, deletion/hold tests and qualified review. | Blocks evidence collection. |
| SEO/public store exposes restricted content | High / Medium | Publish allowlisted approved fields only; server-side visibility, cache invalidation and sitemap controls. | Crawl/API/cache checks with unpublished/suspended fixtures. | Blocks public vendor stores/indexing. |
| Unsupported Shiprocket multi-package/COD behavior | High / Unknown | Obtain written capability/API proof; design fallback/manual operations. | Provider documentation/account verification under separate authorization; synthetic callback tests. | Blocks live multi-vendor shipping/COD. |
| Documentation approval mistaken for implementation authorization | Critical / Medium | Separate approval per work package/environment; explicit #20 gate and checklist. | Approval record review before each change/action. | Blocks every implementation or external activity. |

## 14. External verification requirements

All items below are **UNVERIFIED — REQUIRES SEPARATE APPROVAL OR VERIFICATION**. No live account, database or provider was contacted for this roadmap.

| Dependency | Evidence required | Gate |
|---|---|---|
| Production/staging database and migrations | Target identity, migration ledger, runtime role/privileges, `BYPASSRLS`, backup/PITR and restore evidence. | Separate DB access/verification authorization; no production query or migration under this plan. |
| RLS/runtime role | Policies, owner/bypass behavior, `FORCE RLS`, Prisma transaction-local context and pooled connection reuse under intended application role. | Before RLS is relied upon; app-level checks remain required regardless. |
| DNS, domains, SSL and hosting | Domain ownership, Vercel project aliases/rewrites, TLS, Hostinger website/API capability, SPA refresh, API routing, origins, limits and rollback. | Hosting/DNS owner verification before staging or configuration. |
| Razorpay | Capture semantics, refund/dispute limitations, webhook/callback origins, idempotency/reference behavior, and whether any later transfer capability exists. | Provider owner confirmation and separate payment approval; no live call or credential use here. |
| Shiprocket/carriers | Multi-origin, multi-package, labels, multiple tracking IDs, partial fulfilment, failure/cancellation, return flow, COD collection/remittance reports and callback semantics. | Written provider capability/API confirmation before shipping integration; no live booking. |
| Storage/KYC | Private bucket access, signed download policy, encryption, retention/deletion, upload limits, staff access and any KYC-provider data flow. | Security/privacy/legal review and separate storage/provider approval. |
| Worker/notifications | Persistent host/scheduler, liveness/lease behavior, retries, dead-letter handling, alerting, SMTP delivery; WhatsApp/push availability. | Operations/provider evidence before financial jobs or new notifications; no real notification in this task. |
| Rate limiting/monitoring/recovery | Actual reverse proxy, distributed rate-limit store, alert destinations, restore objectives, incident owner and tested recovery. | Security/operations sign-off before staging or launch. |

## 15. Approval gates

1. **Planning baseline:** owner accepts documentation as planning only.
2. **Policy gate:** record explicit decisions and qualified professional findings for dependent functionality; pending choices stay blocked.
3. **Design gate:** approve data model, permission matrix, threat model, API contracts and migration/rollback plan.
4. **Implementation gate:** separate written scope, files/systems, environment, data, reviewers, tests, acceptance criteria and rollback owner.
5. **Schema/database gate:** separate target/backup/restore approval; no schema or database activity until authorized.
6. **Provider/hosting gate:** separate approval and evidence for sandbox/live provider, DNS, storage, hosting and callback actions.
7. **Security/finance gate:** tenant authorization, ledger reconciliation, payout maker-checker, privacy and operational controls signed off.
8. **Staging gate:** isolated environment/data, explicitly authorized provider sandbox, evidence package, monitoring and rollback validation.
9. **Production gate:** separate written go/no-go approval; verified external facts, support/incident ownership and rollback rehearsal. No section of this roadmap constitutes this approval.

## 16. Implementation authorization checklist

Before any phase starts, confirm and record:

- [ ] Exact phase, feature scope, files/systems and authorized actors.
- [ ] Owner approval status for every required decision; no decision inferred from a recommendation.
- [ ] Explicit implementation authorization separate from roadmap approval.
- [ ] Environment, data type, database target, providers and permitted external side effects.
- [ ] Qualified Indian CA/lawyer/privacy review completed where required.
- [ ] Security threat model, permission matrix, tenant isolation and secret-handling review.
- [ ] Existing storefront/Admin compatibility requirements and regression selectors.
- [ ] Migration, backup/restore, rollback/forward-fix and incident owner.
- [ ] Tests and measurable acceptance criteria; fake/sandbox providers only unless separately approved.
- [ ] Provider/hosting/database facts independently verified and evidence retained.
- [ ] No live payment, refund, payout, notification, DNS, deployment or production-data activity outside its explicit authorization.
- [ ] Phase exit evidence reviewed before the next dependent phase starts.

## 17. Recommended next action

The next safe step is owner review of the aligned decision register and resolution of pending decisions beginning with vendor eligibility/onboarding (#4–#6), privacy/retention (#15), and the remaining commercial/tax/allocation terms (#7–#12). The limited #7/#13 directions are recorded from the owner's instruction dated 2026-11-16; their implementation remains unauthorized. In parallel, obtain only the professional advice and external capability evidence separately authorized by the owner. Then approve a bounded design/specification work package before authorizing any implementation. Do not begin staging database, provider or live integration work on the strength of this roadmap.

## 18. Final status

This document is a planning artifact. It does not assert that marketplace features, hosting, DNS, RLS, payment transfers, Shiprocket multi-package fulfillment, KYC services or production operations are available. It does not declare implementation or production readiness. Decisions #1, #2, #3, and #14 retain policy-only approval. #7/#13 have only the limited directions stated in the current decision register; all other details remain pending. The other 14 decisions remain pending owner approval. Implementation and each external action require separate explicit authorization.

### Dated policy-alignment note — 2026-11-16

The owner’s “UVS PRIME — FINAL POLICY ALIGNMENT AND IMPLEMENTATION READINESS PREPARATION” instruction confirms only:

- **#7 — APPROVED DIRECTION:** hybrid commission-model direction; centrally controlled category rules may be part; preserve the original commission-rule snapshot per order. Rates, categories, base/formula, tax, allocations, effective dates, and any vendor-specific rate/exception workflow remain **PENDING OWNER APPROVAL**; exact tax/accounting treatment is **PROFESSIONAL REVIEW REQUIRED**. No vendor-specific rate or exception is approved.
- **#13 — APPROVED DIRECTION:** D+4 eligibility after verified delivery subject to return/refund/dispute/chargeback/COD-remittance and other applicable holds; eligibility is not payment; cadence and any extra wait configurable; no fixed cadence or automatic transfer; schedule changes are effective-dated, audited, and prospective only. Delivery authority, hold lifecycle, method, reserves, execution, reconciliation, and policy effective date remain **PENDING OWNER APPROVAL** / **PROFESSIONAL REVIEW REQUIRED** as applicable.

Both directions are **IMPLEMENTATION NOT AUTHORIZED**. Source code still uses D+7. This note does not alter historical test results or approve any other decision.
