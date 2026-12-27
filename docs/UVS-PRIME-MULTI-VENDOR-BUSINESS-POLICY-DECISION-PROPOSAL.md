# UVS Prime Multi-Vendor Business Policy Decision Proposal

**Prepared:** 2026-11-16  
**Purpose:** Business-owner policy review and recommendation only  
**Implementation status:** Not authorized by this proposal

> **Decision summary for the owner:** The previously approved directions **#1, #2, #3, and #14 remain unchanged and policy-only**. The owner has also confirmed two limited terms: within **#7**, commission policy may use centrally controlled category-based rules and must preserve each order's original commission snapshot; within **#13**, eligibility begins four days after a verified delivery timestamp, subject to return, refund, dispute, chargeback, COD-remittance, and other applicable financial holds. The hybrid model's exact components, category scope, precedence, rates, and calculation remain pending. Eligibility is not a payment promise; payout cadence, any post-eligibility wait, and execution remain pending and configurable by the Marketplace Owner. No source, schema, database, provider, hosting, payment, payout, or release work is authorized.
>
> The five highest-priority remaining decisions are **#9 seller-of-record/invoice model, #7 commission basis, #8 discount/fee allocation, #11 cancellation/refund/chargeback treatment, and the still-pending portions of #13 settlement operations**. Obtain qualified Indian CA/tax, legal, privacy, and/or provider advice as applicable. Keep marketplace selling and settlement gated until the required policies, ledger design, and reconciliation controls are approved.

## 1. Executive summary

UVS Prime is intended to remain the platform owner and a first-party seller while supporting third-party vendors on a shared marketplace. The repository has an existing customer storefront, checkout, Admin Dashboard, payment collection, order lifecycle, invoice PDF, shipping integration, vendor application and membership records, category commission calculation, and vendor-order aggregates. The existence of those features does not establish that their rules are commercially approved or legally sufficient.

The current implementation contains several concrete defaults: a 10% Category commission default; 18% GST applied to commission; commission calculated after a proportional order-discount allocation; a seven-day post-delivery payout-eligibility delay; a 48-hour return window; legacy shipping thresholds and fees; and an application form that checks only GSTIN shape. These are **observable code behavior, not legal conclusions or general approved policy**. The owner has now approved D+4 payout eligibility as a limited business-policy term, but the inspected code still uses D+7. That is a confirmed policy/code mismatch; no implementation change is authorized by this document.

The safest practical direction is a controlled, India/INR pilot after professional review, with a single reviewed onboarding path, independent vendor and product approval, server-side membership enforcement, separate parent-order and seller-fulfillment records, a versioned commission contract, immutable ledger evidence, and manual payout processing only after maker-checker and reconciliation controls are authorized and proven. Do not enable multi-vendor financial settlement, automatic transfers, or marketplace tax documents on the strength of the current code.

### Decision counts

| Measure | Count | Meaning |
|---|---:|---|
| Decisions reviewed | 20 | The authoritative Architecture Plan register, #1–#20. |
| Previously approved directions | 4 | #1, #2, #3, #14; policy direction only, unchanged. |
| Newly owner-confirmed limited terms | 2 | Owner instruction dated 2026-11-16 (“UVS PRIME — FINAL POLICY ALIGNMENT AND IMPLEMENTATION READINESS PREPARATION”): part of #7 (hybrid-model direction; centrally controlled category rules may be part; original commission-rule snapshot per order) and part of #13 (D+4 eligibility subject to stated holds and constraints). Neither authorizes implementation. |
| Decision areas not fully resolved | 16 | Four previously approved directions remain policy-only; #7 and #13 have limited approved directions with pending details; the other 14 decisions remain pending. |
| Pending decisions requiring qualified CA/legal/privacy or external provider confirmation | 14 | #4–#13, #15–#17, and #19; #7 and #13 are only partially confirmed. The applicable reviewer is identified by decision. |
| Additional technical gate | 1 | #18 needs separately authorized database/security/operations verification. |
| Additional authorization gate | 1 | #20 requires explicit phase-specific implementation and launch authorization. |

This count means at least one identified professional or provider confirmation is required for the decision; it does not mean every item has one common statutory requirement. The exact need and applicable rule must be confirmed by the relevant qualified professional.

## 2. Scope, evidence, and status language

Reviewed the Architecture Plan and its Decision Register, Implementation Roadmap, Phase 0 assessment, Phase 1 foundation design, complete audit, remediation report, security/ledger/payout verification report, and relevant repository source including:

- `prisma/schema.prisma`
- `server/controllers/vendor.controller.js`, `server/controllers/vendor-product.controller.js`, `server/controllers/order.controller.js`, `server/controllers/finance.controller.js`, and `server/controllers/admin-category.controller.js`
- `server/vendor-order-routing.js`, `server/order-lifecycle.js`, `server/gst.js`, `server/invoice.js`, `server/shipping.js`, `server/middleware/vendor.js`, `server/middleware/marketplace.js`, `server/routes.js`, and `server/email.js`
- Official legal/regulatory source indexes and publications listed in [UVS-PRIME-INDIA-MARKETPLACE-COMPLIANCE-MATRIX.md](./UVS-PRIME-INDIA-MARKETPLACE-COMPLIANCE-MATRIX.md); several regulator pages were inaccessible to the research fetcher, and their exact current consolidated position is explicitly left for professional/Gazette verification.

No database was connected to or queried; no `.env` values were read. Provider capabilities, deployment configuration, and actual production behavior are **unverified**. Source observations below describe repository behavior only.

This proposal incorporates later owner instructions for the limited portions of #7 and #13 described above. The architecture plan, roadmap, Phase 0 assessment, and Phase 1 design still show their earlier #7/#13 statuses; they were not edited under the documentation scope. This proposal does not supersede their technical design or authorize implementation. Reconcile those supporting documents in a separately authorized documentation pass.

Statuses in each decision card refer first to the business-policy register. The implementation status is stated separately so that implemented code is not confused with an approved policy.

- **Approved — policy only:** approved direction must remain unchanged; implementation is not authorized.
- **Pending:** the owner has not made the decision; the proposal is only a recommendation.
- **Not implemented:** the proposed capability is absent from the inspected code.
- **Unverified:** external, deployed, legal, tax, or database facts have not been independently confirmed.

## 3. Existing business model and implemented behavior

### Intended model

- One Primary Marketplace Owner governs marketplace-wide powers separately from existing Admin permissions.
- UVS Prime remains platform owner and first-party seller; independent third-party vendors use separately approved and revocable Vendor Membership.
- Customer role alone grants no vendor authority. The intended database approach is one shared PostgreSQL database with backend-enforced tenant isolation; actual runtime role and RLS behavior are not verified.
- One customer-facing parent Order may contain multiple seller groups. Current `Product.vendorId = null` paths are treated as platform-owned by the routing code, but a designated first-party Vendor record and production ownership mapping have not been proven.
- A seller subdomain, public vendor stores, and associated hosting/session capabilities remain proposals, not verified deployment facts.

### What current code does

- Vendor applications require an authenticated user and collect store name, a 15-character GSTIN-format string, contact name/email/phone. The code checks format, not government or provider verification. On approval, it creates an ACTIVE vendor and ACTIVE OWNER membership. There is no invitation workflow, KYC provider, or complete suspension/reactivation and appeal workflow.
- Vendor product creation assigns an active category and creates a draft/inactive listing. Updates are vendor-scoped but do not establish an edit re-review policy. The vendor authorization middleware checks active OWNER membership and active vendor status on each protected request; only OWNER membership is currently supported by this middleware.
- Marketplace review and finance grants are separate from the ordinary Admin role. Finance writes are deliberately disabled: recording a payout returns HTTP 503. There is no complete prepare/approve/execute/reconcile payout flow.
- Checkout creates one parent Order and seller VendorOrder groups transactionally. The current commission helper uses a Category rate and stores aggregate commission, GST-on-commission, and net payable values on VendorOrder. It does not create per-item commission-rule snapshots or an append-only marketplace ledger.
- The customer invoice PDF is branded “UVS Prime · Order invoice” and maps product GST snapshots, but sets `taxType` to `undetermined`. The document does not establish legal seller of record, statutory invoice issuer, or tax compliance.
- The shipment adapter creates a shipment for the parent order and its full item list. Parent Order holds one shipment/AWB/tracking set. Multi-vendor, multi-origin, separate package, and COD reconciliation capabilities are not verified.
- Cancellation/return/refund handling is parent-order oriented. Return item quantities can be recorded, but there is one ReturnRequest per parent order. Refund review records approval/rejection; that review is not an executed provider refund.
- The current customer-facing shipping configuration has configurable values and code defaults. These defaults are not automatically a marketplace shipping or vendor-settlement policy.

## 4. Decision register: recommendations for all 20 decisions

### Decision #1 — Marketplace ownership and authority

- **Business policy:** Identify one Primary Marketplace Owner and define accountable delegation.
- **Existing behavior:** Marketplace permission grants are modeled; review and finance grants are checked separately. Owner bootstrap, verified account binding, recovery, and a complete grant/revoke administration workflow are not established.
- **Current status:** **Approved — policy only** (single Primary Marketplace Owner; no implementation authorization).
- **Recommended policy:** Preserve the approved single-owner model. Bind the authority to a specifically verified account using a separately approved, audited bootstrap and recovery process. Delegate named, least-privilege duties only; do not infer authority from email, signup order, or Admin role.
- **Alternatives:** Multiple equal owners or automatic legacy-admin inheritance; both expand ambiguity and privilege risk.
- **Business impact:** A single accountable decision-maker simplifies governance but requires a documented continuity/recovery plan.
- **Security impact:** Owner account takeover or loss has high impact; require strong authentication, recovery controls, alerts, and audit evidence.
- **Technical impact:** Owner grants, delegation, expiry/revocation, actor history, and recovery need explicit design.
- **External dependency:** Independent security review of account binding and recovery.
- **Required approval:** No reapproval is requested for the approved direction. Owner must separately authorize any bootstrap, grant workflow, or code change.

### Decision #2 — Existing Admin versus Marketplace Owner

- **Business policy:** Keep legacy Admin powers separate from marketplace governance and finance.
- **Existing behavior:** The `/admin` router retains existing Admin middleware; marketplace review/finance authorization uses explicit marketplace grants.
- **Current status:** **Approved — policy only** (preserve existing Admin boundary).
- **Recommended policy:** Preserve existing Admin routes, UI, permissions, and behavior. Existing Admin status grants no marketplace authority; marketplace grants grant no legacy Admin access.
- **Alternatives:** Make existing admins marketplace owners or merge all powers in one role; neither is recommended.
- **Business impact:** Separate responsibilities improve accountability but require a deliberate operator-access process.
- **Security impact:** Prevents privilege inheritance and limits compromise blast radius.
- **Technical impact:** Maintain separate middleware, permission matrix, route tests, and Admin regression tests.
- **External dependency:** Security review of the proposed role matrix; no hosting fact is assumed.
- **Required approval:** Existing preservation direction is approved. Any future Admin changes need separate explicit authorization.

### Decision #3 — User identity and Vendor Membership

- **Business policy:** Reuse a user identity only where compatible; vendor access requires distinct membership.
- **Existing behavior:** Vendor middleware derives the vendor scope from active OWNER membership and active vendor state. Customer role alone is insufficient. A complete membership grant/revoke and team-role workflow is absent.
- **Current status:** **Approved — policy only** (membership is separate, revocable, and audited).
- **Recommended policy:** Keep membership as the sole vendor-authorization source. Re-check it server-side for every protected operation; revoke promptly; initially support only an explicitly approved minimal role set. Do not assume subdomain session sharing.
- **Alternatives:** Separate vendor identity store (more operational complexity) or customer/Admin role inheritance (unsafe).
- **Business impact:** One identity may reduce account friction; vendor access administration adds support and revocation work.
- **Security impact:** Tenant scope must be server-derived and fail closed; browser-supplied vendor IDs are not authority.
- **Technical impact:** Define membership lifecycle, role scope, account recovery, and tests for revocation and multi-vendor users.
- **External dependency:** Security review for any portal-session or cross-origin design.
- **Required approval:** Preserve the approved policy. Separately approve implementation details, roles, and authentication changes.

### Decision #4 — Vendor onboarding: public applications or invitations

- **Business policy:** Choose who may apply, how invitations work, and the common review path.
- **Existing behavior:** Authenticated public submission and reviewer decision routes exist; no invitation flow. Approval creates an ACTIVE vendor and OWNER membership. There is no anonymous application intake.
- **Current status:** **Pending.** Application code exists; onboarding channels and controls are not approved.
- **Recommended policy:** Use one reviewed application process. For an initial pilot, accept a controlled cohort; invitations may be a source of applications but must not bypass verification, owner/reviewer authority, or product moderation. Defer broad public promotion until privacy and evidence handling are ready.
- **Alternatives:** Invitation-only (simpler but limits supply); open public applications (broader supply but higher review/fraud load); instant activation (not recommended).
- **Business impact:** Controls support workload and supply growth; a documented review SLA reduces applicant uncertainty.
- **Security impact:** Submission must grant no selling or data access; prohibit self-approval and duplicate auto-merging.
- **Technical impact:** Application state history, resubmission, withdrawal, evidence channel, reviewer scope, and appeals require design.
- **External dependency:** Indian legal/privacy review for eligibility, notices, seller terms, and applicant data use.
- **Required approval:** Decide access channel, seller types/regions, application fields, reviewer roles, review SLA, rejection/reapplication, duplicate handling, and appeal process.

### Decision #5 — Vendor eligibility, identity verification, and KYC

- **Business policy:** Define eligible seller forms and evidence required before selling or payout.
- **Existing behavior:** GSTIN is required and regex-checked for 15 alphanumeric characters; no authoritative verification or KYC provider is integrated. Syntax is not verification.
- **Current status:** **Pending.** Business eligibility and verification are not implemented as verified checks.
- **Recommended policy:** Use risk-based verification tiers and request only evidence justified by the seller type, tax model, and payout needs. Keep raw documents private, access-logged, and short-lived under an approved retention schedule. Pending verification must not sell or request settlement.
- **Alternatives:** Fixed document bundle for every seller (over-collection risk); self-attestation only (weak assurance); external KYC provider (cost/data-sharing dependencies).
- **Business impact:** Tiering balances onboarding speed against fraud and compliance risk.
- **Security impact:** Identity theft and document exposure are high-impact risks; do not put full documents in logs, tickets, public media, or vendor APIs.
- **Technical impact:** Verification outcomes, reviewer, expiry, references, private storage, re-verification triggers, and appeals need a policy-backed model.
- **External dependency:** Qualified Indian lawyer/privacy professional and CA/tax advisor must define which checks/data are needed; provider choice remains unverified.
- **Required approval:** Approve seller types, tiers, permitted evidence, reviewer authority, expiry/re-verification, appeal, and whether a provider may later be evaluated.

### Decision #6 — Vendor approval, product moderation, suspension, reactivation

- **Business policy:** Separate application, seller activation, product publication, membership access, and payout state.
- **Existing behavior:** New vendor products are draft/inactive; product edits do not force re-review. Approval creates an active vendor/membership. No full suspension/reactivation, product appeal, or existing-order handling workflow was found.
- **Current status:** **Pending.** Source behavior exists but governance is incomplete.
- **Recommended policy:** Require separate decisions for vendor approval, verified selling eligibility, product approval, membership grant, suspension, and reactivation. For a pilot, moderate every new listing and re-review safety, identity, tax, and material representation changes; routine inventory updates need not require the same review. Suspension blocks new listings/orders while preserving fulfillment, refunds, and support for existing customer commitments. Do not confiscate or silently hold funds without approved contractual/legal basis.
- **Alternatives:** One combined status (simpler but overbroad); self-publishing after account approval (faster but higher quality/fraud risk).
- **Business impact:** Moderation costs reviewer time but reduces customer risk; suspension policy must account for open orders.
- **Security impact:** Need-to-know investigation access, reason-coded changes, prompt membership revocation, independent appeal/review.
- **Technical impact:** Distinct state machines, audit events, cache/query enforcement, order continuation, holds, and reactivation tests.
- **External dependency:** Indian legal review for seller terms, appeals, customer obligations, and any financial hold; CA review for reserve/payable treatment.
- **Required approval:** Define reviewer/delegate authority, product fields requiring re-review, suspension triggers, emergency authority, appeal, active-order treatment, reactivation gates, and permissible fund restrictions.

### Decision #7 — Commission calculation

- **Business policy:** The owner has approved the direction of a hybrid commission model. Centrally controlled category-based rules may be part of the model, and the original commission-rule snapshot must be retained for each order. The exact components of the hybrid model are not defined here. Rates and calculation rules remain subject to further approval.
- **Existing behavior:** Category rates default to 10.00; Admin validation allows 0–100% with two decimal places. Checkout uses item/variant price × quantity less allocated order discount, aggregates by category, applies the category rate, and hardcodes 18% GST on commission. Shipping, COD, and payment-provider fees are excluded. Historical rate/basis snapshots are absent; only VendorOrder aggregate totals are stored.
- **Current status:** **APPROVED DIRECTION** only for the hybrid-model direction, centrally controlled category rules as a possible component, and preserving the original commission-rule snapshot per order. The exact hybrid components, category scope, any rates, formula/base, precedence, tax treatment, discount/fee treatment, adjustment policy, effective-date mechanics, and implementation are **PENDING OWNER APPROVAL**; exact tax/accounting treatment is **CA REVIEW REQUIRED**. No vendor-specific rate or exception is approved. Any future vendor-specific exception requires a separately approved explicit workflow. Source: owner instruction dated 2026-11-16. The inspected source applies category rates but has no immutable complete rule snapshot.
- **Recommended policy:** Define the hybrid structure and precedence only after explicit owner approval. Do not assume a rate, category schedule, or vendor-specific exception. Have a qualified CA/tax advisor and lawyer review tax, invoice, service, and disclosure treatment before setting a rate or formula. Freeze the applicable effective rule, base, discount allocation, currency, rounding, result, and version for each order; never retroactively alter amounts earned or settled.
- **Alternatives:** Fixed fee (less proportional); category rates (more flexible but complex); hybrid (requires more disclosure and accounting).
- **Business impact:** Rate/base determine platform revenue, seller margin, category economics, and customer pricing pressure.
- **Security impact:** Unauthorized changes could shift revenue or seller balances; require restricted proposal/approval and change audit.
- **Technical impact:** Effective-dated rules, immutable per-line snapshots, deterministic rounding, reversals, and compatibility for first-party items.
- **External dependency:** Qualified Indian CA/tax advisor for tax/accounting and commission invoice treatment; lawyer for seller disclosure/contract terms.
- **Required approval:** Decide hybrid components, category scope, any rate precedence, eligible base, discount funding, tax, shipping/COD/provider-fee treatment, rounding, refund/chargeback adjustments, negative balances, effective-date rules, and whether a separately approved vendor-specific exception workflow is desired.

### Decision #8 — Discounts, shipping allocation, COD fees, rounding

- **Business policy:** Identify who funds each discount and how parent-level amounts distribute among sellers and packages.
- **Existing behavior:** Current order discount is allocated proportionally across item values with deterministic paise remainder allocation. Current shipping defaults are configurable: free-shipping threshold INR 1,499, standard fee INR 99, express INR 199, and COD fee INR 0 unless configured. Checkout applies the existing free-shipping test at parent-subtotal level. No marketplace seller funding or package allocation is defined.
- **Current status:** **Pending.** Legacy calculations exist; multi-vendor allocation is not approved.
- **Recommended policy:** Tag promotions as platform-funded, vendor-funded, or explicitly shared; allocate only to eligible lines using a published deterministic method. Allocate shipping per actual seller package or another approved rule; do not assume one parent threshold applies to all vendors. Reconcile child allocations exactly to the parent amount in minor units; preserve original allocation on cancellation/refund.
- **Alternatives:** Platform absorbs all costs (simple but affects margin); vendors absorb them (can surprise sellers); equal split (often not proportional).
- **Business impact:** Funding rules change margins, promotion participation, shipping conversion, and seller trust.
- **Security impact:** Prevent client totals/funding flags from determining seller deductions.
- **Technical impact:** Item/group/parent allocation snapshots, deterministic rounding, coupon ownership, refund reversals, shipping/COD reconciliation.
- **External dependency:** CA/tax review for discount/tax and ledger effects; carrier/payment provider confirmation for fees and remittance.
- **Required approval:** Decide coupon eligibility/funding, threshold basis, shipping and free-shipping rules, COD fee payer, tax/fee allocation, rounding/tie-break, and reversals.

### Decision #9 — GST and invoice responsibilities

- **Business policy:** Define legal seller for each line and the issuer/type of each customer document.
- **Existing behavior:** Product GST rate is optional and limited in calculator code to the supported list `[0, 5, 12, 18, 28]`; checkout stores inclusive taxable/GST snapshots when the rate is accepted. The customer PDF is UVS Prime-branded; its tax type is explicitly “undetermined.” The application stores GSTIN as submitted after format validation only. None of this establishes seller of record or statutory invoice treatment.
- **Current status:** **Pending and professionally unverified.**
- **Recommended policy:** Maintain separate transaction classes for UVS Prime first-party sales, third-party vendor sales, and marketplace/commission services. Determine, with a qualified Indian CA and lawyer, who issues each tax invoice/credit note and what the platform may show. Keep an order summary distinct from a statutory invoice unless verified.
- **Alternatives:** Platform principal/reseller; each vendor as seller with separately documented platform service; hybrid by line. No model is assumed.
- **Business impact:** Issuer and tax responsibility affect seller onboarding, customer support, invoice operations, reporting, and platform liability.
- **Security impact:** Restrict customer invoices and seller tax identifiers to their proper parties; avoid cross-vendor invoice access.
- **Technical impact:** Seller identity snapshots, tax profile versioning, invoice numbering, credit notes, line/group document access, and historic-document preservation.
- **External dependency:** Qualified Indian CA/tax professional and lawyer must confirm entity, registration, place-of-supply, issuer, tax, reporting, and documentation requirements.
- **Required approval:** Confirm seller-of-record model, tax calculation/collection responsibility, customer document types, seller invoice obligations, commission-service documentation, and reporting owner after professional advice.

### Decision #10 — Shipping and COD

- **Business policy:** Assign fulfillment, packages, shipping charges, delivery evidence, COD collection/remittance, and loss/return responsibility.
- **Existing behavior:** Parent Order stores a single shipment/AWB/tracking record. The adapter sends all parent-order lines in one shipment request and uses one configured pickup. COD is enabled by default unless disabled; Shiprocket COD shipment behavior is separately configurable. No multi-vendor package or COD-to-vendor reconciliation capability was verified.
- **Current status:** **Pending; external carrier capabilities unverified.**
- **Recommended policy:** Preserve existing first-party customer shipping behavior. For a marketplace order, maintain one customer parent order with seller-specific fulfillment groups and packages only after provider capability is confirmed. Do not offer third-party COD unless collection, remittance, fees, and reconciliation can be proven; a seller shipment must not change sibling seller or parent payment state.
- **Alternatives:** Marketplace-wide fulfillment hub (more control, more cost); each seller ships independently (more flexible, more support complexity); restrict third-party shipping/COD for pilot (simplest safe launch).
- **Business impact:** Determines customer delivery promises, shipping margin, returns cost, seller workload, and COD adoption.
- **Security impact:** Vendors receive only their assigned package and minimum delivery PII; callbacks require authenticity and idempotency.
- **Technical impact:** Multiple package/tracking records, parent status aggregation, carrier callbacks, split returns, COD evidence and support.
- **External dependency:** Written provider confirmation for multiple sellers/origins/packages, partial fulfillment/returns, COD reports, callback correlation, and limits; CA/legal review for settlement and responsibility.
- **Required approval:** Choose fulfillment owner, allowed carriers/origins, package model, shipping/free-shipping allocation, COD eligibility/remittance, notifications, returns freight, damage/loss, and customer escalation.

### Decision #11 — Cancellation, returns, refunds, chargebacks

- **Business policy:** Define customer/vendor rights, request windows, partial quantities, review authority, actual money movement, and post-settlement corrections.
- **Existing behavior:** Cancellation and return requests are parent-order scoped; a return can list item quantities but only one ReturnRequest exists per order. A 48-hour post-delivery return window is hardcoded. Refund review is manual and records `moneyTransferred: false`; no refund provider execution is performed by that review. Return/cancel/refund states affect payout projections.
- **Current status:** **Pending.** Existing UI/review does not establish a complete marketplace refund policy or provider capability.
- **Recommended policy:** Define line-level seller decisions and cumulative quantity/amount caps for partial cancellations/returns; preserve parent order and sibling sellers. Separate request approval from refund execution. Record verified provider/COD evidence and correct prior financial entries only with compensating, idempotent events. Do not promise a refund window, fee, restocking deduction, or chargeback allocation until approved.
- **Alternatives:** Whole-order-only handling (simpler but harms unrelated sellers); automatic refund on approval (not recommended); support manual review and external execution with separate evidence.
- **Business impact:** Impacts customer trust, seller recovery, support volume, inventory, and loss allocation.
- **Security impact:** Prevent duplicate/over-cap refunds, vendor self-approval, and cross-vendor item changes.
- **Technical impact:** Repeatable line-level requests, concurrency control, payment-provider outcomes, stock handling, credit notes, ledger reversals, disputes and audit.
- **External dependency:** Indian lawyer and CA/tax advisor; payment-provider confirmation for refund/dispute mechanics. Provider refund execution requires separate authorization.
- **Required approval:** Set cancellation/return windows, seller response rights, partial/full rules, return condition/freight, refund authority and timing, COD refund process, chargeback reserves, and post-payout recovery.

### Decision #12 — Currency and launch region

- **Business policy:** Choose seller/customer regions, currency, and whether international transactions are supported.
- **Existing behavior:** Payment attempts and refund reviews default to INR; shipping payload uses India; no multi-currency settlement model was verified.
- **Current status:** **Pending.**
- **Recommended policy:** Consider a domestic India/INR-only initial pilot to match current code and limit FX complexity. Treat this as a proposal requiring owner approval, not a compliance conclusion. Do not silently accept foreign sellers, addresses, or currency conversion.
- **Alternatives:** Multi-currency from launch (higher FX, tax, provider and reconciliation complexity); international browsing with domestic checkout only (requires explicit controls).
- **Business impact:** Determines addressable market, support, conversion, pricing, and foreign-exchange exposure.
- **Security impact:** Regional scope affects fraud screening, identity verification, data transfers, and eligibility.
- **Technical impact:** Currency precision, explicit currency on every financial snapshot, provider support, conversion evidence, shipping zones.
- **External dependency:** Indian CA/tax/legal review and payment/shipping provider availability confirmation before expansion.
- **Required approval:** Approve launch regions, currency, eligible address/seller locations, and whether expansion is a later separately authorized phase.

### Decision #13 — Payout timing, minimums, methods, eligibility

- **Business policy:** Define when a vendor has an available payable, settlement cadence/minimum, holds, destination verification, failure handling, and statements.
- **Existing behavior:** `server/vendor-order-routing.js` still adds seven days after delivery before eligibility for orders marked paid/remitted and without non-rejected cancellation/return/refund reviews. Finance summaries aggregate mutable VendorOrder net amounts and exclude non-positive amounts. This is coded behavior, not ledger evidence.
- **Current status:** **APPROVED DIRECTION** only for D+4 eligibility after a verified delivery timestamp, subject to return, refund, dispute, chargeback, COD-remittance, and other applicable financial holds. Eligibility is not payment. Frequency and any post-eligibility wait are configurable by the Marketplace Owner; no fixed cadence or automatic transfer is approved. Schedule changes must be effective-dated, audited, prospective, and not retroactive. Delivery authority, hold lifecycle, method, reserves/minimums, beneficiary controls, execution, reconciliation, and implementation are **PENDING OWNER APPROVAL** and **PROFESSIONAL REVIEW REQUIRED** as applicable. Source: owner instruction dated 2026-11-16. The implementation remains D+7; no code/database/provider action is authorized.
- **Recommended policy:** Preserve the D+4 eligibility direction exactly and keep it separate from payout execution or provider settlement timing. Before implementation, define the authoritative verified delivery event, time zone/clock source, hold transitions, reopening rules, effective dating, and immutable history. Derive payable/available/reserved/paid from an approved ledger. Keep payout preparation, independent approval, execution, and reconciliation separate; no automatic transfer is authorized. Obtain written provider confirmation that the proposed settlement arrangement is permitted and operationally supported.
- **Alternatives:** Instant settlement (higher fraud/reversal risk); fixed periodic settlements (predictable but requires mature reconciliation); controlled manual settlements (safer initial operations, slower).
- **Business impact:** Affects seller cash flow, platform working capital, support expectations, and finance workload.
- **Security impact:** Beneficiary takeover, duplicate payment, over-reservation, and unauthorized holds are high risks.
- **Technical impact:** Ledger-based eligibility, reservations, beneficiary versions, idempotency, external evidence, exception queues, and vendor statements.
- **External dependency:** CA/accounting/legal review of payable/hold terms; bank/provider capability and beneficiary verification confirmation.
- **Required approval:** Confirm the verified-delivery source and hold lifecycle; decide minimum/maximum, reserves, negative balance, beneficiary checks, method, configurable frequency and post-eligibility wait, failure/ambiguous outcomes, and statement contents. Do not replace D+4 with a fixed cadence or imply payment.

### Decision #14 — Payout separation of duties

- **Business policy:** Separate payout preparation, approval, execution, and reconciliation; no self-approval; payout remains pending without an independent approver; no automatic transfer is authorized.
- **Existing behavior:** Finance authorization rejects a user who also holds the review grant, and payout recording returns HTTP 503. The model only has PENDING/PAID and lacks the full batch/approval/execution evidence lifecycle.
- **Current status:** **Approved — policy only** (preserve approved maker-checker direction; no implementation authorization).
- **Recommended policy:** Preserve exactly the approved separation. Define roles, transaction limits, independent reconciliation, and exception evidence only as separate future policy choices. Never treat approval as execution or mark paid without verified transfer evidence.
- **Alternatives:** One-person end-to-end operation (not acceptable); external two-person manual control (possible interim approach only after separate authorization and documented evidence).
- **Business impact:** Adds staffing and settlement delay but reduces payment error and fraud exposure.
- **Security impact:** Prevents self-approval and requires independent beneficiary/amount review.
- **Technical impact:** Separate persisted actors/transitions, reservations, unique references, audit, no-approver state, and reconciliation.
- **External dependency:** Finance/security review; bank/provider evidence format if later used.
- **Required approval:** The core separation is already approved. Thresholds, staffing, assignments, implementation, and any external execution still need separate approval.

### Decision #15 — Privacy, personal data, retention, deletion

- **Business policy:** Define purpose, minimum collection, vendor/customer field access, retention triggers, deletion/anonymization, and legal holds.
- **Existing behavior:** Application data includes contact and GSTIN-format fields. Vendor order detail exposes fulfillment data with phone minimization; email is not selected in current vendor detail. Commission notifications can target active membership/application emails. No full retention schedule, private KYC workflow, or durable vendor notification outbox is established.
- **Current status:** **Pending.**
- **Recommended policy:** Maintain a data inventory and purpose/access matrix. Expose a vendor only the customer fields needed for its assigned fulfillment. Keep raw verification documents out of public media and logs; restrict and audit access; define retention triggers with legal holds and deletion/anonymization reviews. Do not invent statutory retention periods.
- **Alternatives:** Indefinite retention (unnecessary risk); immediate deletion of all history on account closure (may destroy legitimate evidence); one blanket term (poorly matched to purpose).
- **Business impact:** Requires support, access review, deletion operations, incident handling, and seller/customer notices.
- **Security impact:** Reduces impact of customer address, identity, bank, and order-data exposure.
- **Technical impact:** Data inventory, private storage, field-level DTOs, access logs, retention jobs, legal holds, and deletion-safe financial records.
- **External dependency:** Qualified Indian privacy lawyer, CA/tax professional, and legal review of retention, rights, notices, and financial records.
- **Required approval:** Confirm purposes/fields, vendor visibility, raw evidence access, retention triggers/owners, deletion/hold process, support access, and notification scope.

### Decision #16 — Authentication and subdomain session security

- **Business policy:** Choose seller portal authentication/session model, MFA/step-up, revocation, recovery, and origin boundaries.
- **Existing behavior:** Repository uses bearer/session authentication, with the current frontend storing bearer tokens in localStorage. The seller portal is a path in the current SPA; cross-subdomain session behavior is unverified.
- **Current status:** **Pending; deployed host/session facts unverified.**
- **Recommended policy:** Preserve customer and existing Admin authentication unchanged. Before a separate seller host, select a dedicated seller-session design through threat modeling; avoid broad wildcard subdomain cookies and long-lived seller secrets in browser storage. Require strong MFA/step-up for owner and finance-sensitive actions as a proposed security standard.
- **Alternatives:** Reuse current bearer flow (lower work but token-exposure risk); broad shared-domain cookie (larger compromise scope); host-only BFF/cookie (more work, clearer boundary).
- **Business impact:** Authentication friction affects conversion and support; stronger sensitive-role controls reduce account takeover risk.
- **Security impact:** Seller sessions can expose customer addresses, vendor records, and future financial workflows.
- **Technical impact:** API origin, CORS, CSRF, cookie scope, login/recovery, revocation, MFA, and cross-origin tests.
- **External dependency:** Security architect review and qualified privacy/legal confirmation where data processing/notice applies.
- **Required approval:** Approve seller login/session architecture, MFA/step-up, session lifetime/revocation, account recovery, and whether vendor login is on a separate host.

### Decision #17 — Hosting, domains, deployment

- **Business policy:** Choose deployment topology, seller host, staging origins, callbacks, rollback, and operational owners.
- **Existing behavior:** Repository shows one Vite/API configuration and path-based routes; no verified seller subdomain, DNS, SSL, hosting capability, callback origin, or persistent worker deployment.
- **Current status:** **Pending; hosting/provider facts unverified.**
- **Recommended policy:** Preserve current customer/Admin deployment. Defer public seller-domain changes until host, session, API origin, callback, monitoring, and rollback capabilities are confirmed. A seller frontend may be planned independently but not routed or published under this proposal.
- **Alternatives:** One combined deployment (less infrastructure but coupled releases); separate seller frontend (clearer surface but extra host/session operations); separate all sites (greater migration risk).
- **Business impact:** Affects seller branding, release cadence, support, and outage blast radius.
- **Security impact:** Incorrect rewrites/origins can break auth or expose private API data.
- **Technical impact:** DNS/TLS, SPA deep links, API proxy, CORS/cookies, security headers, webhooks, uploads, worker scheduling, and rollback.
- **External dependency:** Hosting/DNS owner and payment/shipping provider callback confirmation.
- **Required approval:** Choose provider/project topology, seller host/API origin, staging hosts, callback ownership, rollback authority, and operational support.

### Decision #18 — Database security, RLS, operations

- **Business policy:** Approve shared database tenancy approach, whether RLS is required, and who owns worker/reconciliation/backup operations.
- **Existing behavior:** Shared PostgreSQL/Prisma is the design intent. Inspected migrations enable RLS only on auth-related tables; no marketplace RLS policies or runtime-role behavior are verified. No database was accessed.
- **Current status:** **Pending; actual database target/role/policies unverified.**
- **Recommended policy:** Keep server-side membership and resource ownership checks mandatory. Consider RLS only as defense-in-depth after verifying runtime role, `BYPASSRLS`, table ownership, policies, transaction-local context, and pooled connection behavior in a separately authorized isolated environment. Define worker, retry, reconciliation, monitoring, backups, and incident ownership before financial launch.
- **Alternatives:** Application scoping only (simpler, fewer database backstops); shared database plus verified RLS (additional control, more operations); separate database per seller (not recommended for initial complexity).
- **Business impact:** Determines operations complexity, incident response, and assurance cost.
- **Security impact:** Unscoped application queries or bypass roles can defeat tenant isolation; RLS claims without role evidence create false assurance.
- **Technical impact:** Query scoping, grants, policies, transaction context, pool reset, background jobs, backup/restore, monitoring.
- **External dependency:** Database/security architect and operations review; isolated target and access require separate authorization.
- **Required approval:** Approve target tenancy and whether RLS is required; assign worker, reconciliation, alert, backup, recovery, and incident owners. Any database access remains separately gated.

### Decision #19 — Public vendor stores and SEO

- **Business policy:** Decide whether sellers receive public profiles/storefronts, which fields/products appear, and how suspension affects visibility.
- **Existing behavior:** `Vendor.publicSlug` exists, but no public seller-store route or seller profile serializer was found. Order snapshots may derive a seller slug; that is not a public store. Public product visibility checks vendor/category state.
- **Current status:** **Pending; no public storefront capability implemented.**
- **Recommended policy:** Defer public storefronts for the initial controlled pilot. If approved later, publish only a small allowlist of business/display fields and approved active products on canonical customer-marketplace URLs. Private seller/admin surfaces remain authenticated; `noindex` is not access control.
- **Alternatives:** No public profiles (simpler, less discovery); profiles on marketplace domain (recommended future option); separate seller subdomains (greater routing/SEO complexity).
- **Business impact:** Seller attribution can build trust and discovery but adds moderation and support obligations.
- **Security impact:** Prevent personal contact, application/KYC, payout, and other-vendor data exposure; suspension and cache rules must be immediate.
- **Technical impact:** Public DTO, slug/redirect policy, canonical metadata, sitemap, moderation, cache invalidation, host routing, and privacy.
- **External dependency:** Qualified privacy/legal review of public business/person fields and host/SEO capability confirmation.
- **Required approval:** Decide launch of profiles, fields, slug/path, seller content rules, contact display, suspended-store behavior, indexing, and canonical host.

### Decision #20 — Implementation and launch authorization

- **Business policy:** Architecture/recommendation approval is not implementation or release authorization.
- **Existing behavior:** Prior audit/remediation reports maintain a NOT READY verdict. This task authorizes a documentation-only proposal, not code or integration work.
- **Current status:** **Pending.**
- **Recommended policy:** Approve each phase separately with exact files/systems, environment, allowed data/providers, acceptance evidence, reviewers, rollback owner, and limits. Keep database, payments/refunds/payouts, notifications, providers, staging, deployment, DNS, and production as distinct gates.
- **Alternatives:** One blanket development approval (not recommended); small scoped work packages with acceptance and rollback (recommended).
- **Business impact:** Adds review steps but keeps risk and accountability visible.
- **Security impact:** Prevents policy approval from being misread as authority for financial or production actions.
- **Technical impact:** Each phase needs a scope, test evidence, migration plan if applicable, and release gate.
- **External dependency:** Relevant CA/legal/security/provider/hosting approvals depend on the phase.
- **Required approval:** The owner must explicitly approve or reject each implementation phase; no recommendation here grants that approval.

## 5. Financial examples (illustrative only)

The following is an arithmetic illustration of the current discount-allocation behavior, not an approved coupon, commission, tax, or shipping policy.

Assume two seller lines: Seller A has INR 1,000 and Seller B has INR 500 before a hypothetical INR 100 order discount. Proportional allocation yields INR 66.67 to A and INR 33.33 to B. The resulting merchandise bases are INR 933.33 and INR 466.67, totaling INR 1,400. The exact allocation is illustrative and depends on the current deterministic paise allocation.

The owner still must decide who funds the INR 100 discount, whether it reduces commission base, how tax and shipping are treated, and how a later partial cancellation reverses the original allocation. A platform-funded coupon and vendor-funded coupon can have identical customer totals but different seller liabilities. No commission or tax amount is calculated in this example.

## 6. GST, tax, legal, and professional review requirements

This document is not legal, accounting, or tax advice and does not claim GST or other compliance. Before enabling marketplace tax documents or settlement, obtain qualified Indian CA/tax and legal review for:

1. UVS Prime's legal role for first-party goods, third-party marketplace sales, and platform/commission services.
2. Seller registrations and evidence required by seller type; whether and how GSTIN must be checked.
3. Tax-inclusive/exclusive price treatment, product tax classification/rates, place-of-supply, shipping/discount/COD tax allocation, and any marketplace reporting obligations.
4. Customer invoice and credit-note issuer, numbering, correction, return/refund, and cancellation documents by transaction type.
5. Commission service invoicing and tax treatment; do not infer that the hardcoded 18% code calculation is correct or applicable.
6. Accounting entries for captured customer funds, vendor liability, reserves/holds, COD remittance, refunds, chargebacks, payout, and negative balances.
7. Record-retention, privacy notices, data access, deletion/legal holds, seller contracts, payout terms, and any withholding/set-off authority.

Provider confirmation is separately required for Razorpay payment/refund/dispute behavior, the legal and operational seller/merchant flow, bank beneficiary verification and payout evidence, and Shiprocket/carrier multi-package, COD, return, and callback support. No provider capability is assumed. The compliance mapping and evidence limits are in [UVS-PRIME-INDIA-MARKETPLACE-COMPLIANCE-MATRIX.md](./UVS-PRIME-INDIA-MARKETPLACE-COMPLIANCE-MATRIX.md).

## 7. Vendor and customer responsibility matrix

**This is a proposed operating allocation for owner review, not a legal assignment.** It must be reconciled with seller contracts and CA/legal advice.

| Activity | Proposed responsibility for review | Required confirmation |
|---|---|---|
| Seller application and verification | UVS manages intake, evidence policy, review, decision, and access grant; applicant supplies only approved evidence. | Eligibility, KYC, notices, evidence, privacy, retention. |
| Product content, price, stock | Vendor maintains truthful listing/stock within approved catalog policy; UVS moderates and can restrict listing. | Product categories, prohibited claims/goods, material edit review, seller terms. |
| Customer checkout/payment | Customer submits order and payment to the currently supported customer flow; server recalculates totals. | Who is seller/merchant for each line and the platform payment/settlement role. |
| Packing, shipping, delivery evidence | Vendor or UVS performs according to an approved fulfillment model; customer sees one parent order with seller/package status. | Who packs/pays, provider package capability, delivery/loss/damage, COD reconciliation. |
| Cancellation, return, refund | UVS provides one support path; vendor supplies product/fulfillment evidence; authorized staff decide under approved rules; provider transfer is separate. | Eligibility, decision rights, refund execution, return freight, chargeback and tax reversal. |
| Tax invoice and credit note | Issuer is determined per legal seller/transaction type; UVS provides the platform service document if advised. | Qualified Indian CA and lawyer must confirm before documents are represented as statutory. |
| Vendor payable and payout | Finance reconciles ledger-backed amounts; separate maker/checker, executor, and reconciler as approved. | Terms, beneficiary verification, bank/provider evidence, holds, settlement and accounting. |
| Customer support and disputes | Proposed single UVS customer-facing support entry; route seller-specific cases to authorized vendor staff with minimum data. | SLA, escalation, privacy, evidence, consumer and seller contractual obligations. |

## 8. Commission and payout dependency map

```text
#4–#6 onboarding, eligibility, moderation, suspension, membership
                 │
                 ├─────────────> safe marketplace product publication
                 │
#7 commission ───┼── #8 discount/shipping/COD allocation
                 │                    │
                 ├─────────────> #9 GST/invoice and seller-of-record model
                 │                    │
                 └─────────────> #11 cancellation/returns/refunds/chargebacks
                                      │
#12 region/currency ─────────────────┤
                                      ▼
             immutable checkout snapshots + append-only ledger design
                                      │
                    #10 carrier/COD evidence and fulfillment
                                      │
                    #13 payout terms + #14 maker-checker
                                      │
                 #15 retention + #18 DB/worker/reconciliation
                                      ▼
         separately approved preparation → independent approval
             → separate execution evidence → reconciliation
```

- Checkout snapshots and ledger semantics cannot be finalized until #7–#12 and professional review define the bases and events.
- Payout eligibility must not rely on the existing seven-day code delay or mutable VendorOrder aggregate.
- Decision #14's approval does not settle payout timing, limits, method, bank verification, holds, or real transfers.
- Maker, checker, executor, and reconciler must be represented distinctly where feasible; no same-person prepare/approve.
- If an independent approver is unavailable, the approved rule is pending—not bypassed. No automatic vendor transfer is authorized.

## 9. Recommended initial launch policy (subject to approval)

1. **Controlled seller cohort:** allow a small owner-selected set of sellers through one reviewed application/invitation flow; no auto-activation or invitation bypass.
2. **Eligibility gate:** do not activate selling until the approved seller-type and evidence policy is met and independently reviewed; format checks alone are not verification.
3. **Product gate:** new third-party listings remain non-public until approved. Keep seller profiles and SEO deferred; use only approved seller identity fields on customer-facing listings.
4. **Market scope:** consider India/INR-only for an initial pilot because current code is INR-oriented; owner, CA/legal, payment, and logistics providers must confirm before this is a policy.
5. **Customer protection:** preserve the existing first-party customer checkout and Admin workflows. Do not apply a parent-cart free-shipping threshold to vendor packages without an allocation decision.
6. **COD and shipping:** for third-party goods, consider disabling COD or multi-vendor shipping until package-level carrier support and COD remittance can be reconciled; do not change existing first-party behavior without separate approval.
7. **Finance:** do not display aggregate VendorOrder figures as reconciled vendor payables. Keep payout writes disabled until ledger and maker-checker controls, independent approval, and reconciliation are implemented and separately authorized.
8. **Support and privacy:** retain one customer support entry point and provide vendors only their assigned fulfillment fields. Define access and retention before collecting additional identity documents.
9. **Operations:** start with human review and documented exceptions; defer automation until evidence, idempotency, monitoring, backup/restore, and operational ownership are proven.

Every item above is a recommendation. It does not change current policy or authorize implementation.

## 10. Features that can be deferred safely

Subject to owner confirmation, these are candidates to defer from an initial controlled pilot:

- Public vendor storefront pages, SEO indexing, custom seller profiles, and separate seller-domain deployment (#17, #19).
- International sellers/customers, multi-currency pricing, and foreign-exchange settlement (#12).
- Automated KYC-provider integration; use no document collection until minimum evidence, private storage, retention, and professional requirements are agreed (#5, #15).
- Vendor team roles beyond the minimum approved membership model (#3, #4).
- Automatic transfers, Razorpay Route or other payout automation, instant settlement, and payout scheduling (#13, #14).
- Vendor-facing financial statements until a ledger-backed, reconciled statement is available (#7–#9, #13).
- Third-party COD and multi-origin/multi-package carrier workflows until provider capabilities and accounting reconcile (#8, #10).
- Vendor exports, uploads, reports, and notifications beyond necessary operational communications until scope, privacy, access, and retention are approved (#15, #18).

Do not defer the minimum seller identity/eligibility review, membership revocation, publication authorization, customer-data minimization, settlement policy, or necessary customer support controls if third-party selling is enabled.

## 11. Five decisions to make first

1. **#9 — Seller of record and customer invoice model.** Ask the CA/lawyer to distinguish first-party sales, vendor sales, and platform services before changing invoices or tax reporting.
2. **#7 — Commission details, not the approved direction.** Preserve the approved hybrid-model direction, possible centrally controlled category rules, and original per-order rule snapshot. Decide the remaining components, category scope, eligible base, precedence, tax/fee treatment, rounding, adjustments, effective dating, and whether a separately approved explicit vendor-specific exception workflow is desired. Do not approve 10% merely because it is a code default.
3. **#8 — Discounts, shipping, COD, and rounding allocation.** Decide who funds discounts and fees, and how every parent amount reconciles to seller groups and packages.
4. **#11 — Cancellation, returns, refunds, chargebacks.** Decide line-level rights, windows, responsibilities, provider execution, and financial reversals with legal/CA input.
5. **#13 — Remaining payout settlement operations.** The owner-confirmed D+4 eligibility term does not approve cadence, reserves, beneficiary controls, payout execution, or mutable finance projections. Preserve #14 maker-checker exactly as approved; the code remains D+7 pending separate implementation authorization.

In parallel, resolve **#4–#6 and #15** before public onboarding or collecting sensitive evidence. Resolve #16–#18 before exposing a seller portal or relying on database/hosting controls.

## 12. Decision checklist for owner response

The status column is copied from the authoritative Phase 0/Architecture Plan register. Recommendations above do not alter it.

| ID | Owner action |
|---|---|
| #1 | **Already approved — preserve.** Single Primary Marketplace Owner; policy only. |
| #2 | **Already approved — preserve.** Existing Admin boundary unchanged; policy only. |
| #3 | **Already approved — preserve.** Separate, revocable Vendor Membership; policy only. |
| #4 | [ ] Approve/revise/reject onboarding channel and review/appeal gates. |
| #5 | [ ] Approve/revise/reject seller eligibility and risk-based verification; obtain professional advice before collecting documents. |
| #6 | [ ] Approve/revise/reject vendor/product states, moderation, suspension, active-order handling, appeal, and reactivation. |
| #7 | **Partially approved — policy only:** commission policy may use centrally controlled category-based rules; preserve each order's original commission snapshot. [ ] Still define the hybrid components, category scope, rates, base/formula, precedence/effective dates, tax, discounts/fees, rounding, and adjustments after CA/legal review. No implementation authorized. |
| #8 | [ ] Approve/revise/reject discount funding, shipping/COD allocation, thresholds, and rounding. |
| #9 | [ ] Approve/revise/reject seller-of-record, tax, invoice, credit-note, and reporting model after CA/legal review. |
| #10 | [ ] Approve/revise/reject fulfillment, carrier, package, COD, loss/damage, and return-freight rules after provider confirmation. |
| #11 | [ ] Approve/revise/reject cancel/return/refund/chargeback and post-payout treatment after CA/legal/provider review. |
| #12 | [ ] Approve/revise/reject launch region/currency and expansion gate. |
| #13 | **Partially approved — policy only:** eligibility starts four days after verified delivery, subject to return/refund/dispute/chargeback/COD-remittance and other applicable holds; eligibility is not payment. Frequency and any post-eligibility wait are configurable by the Marketplace Owner; no weekly/monthly/fixed cadence is approved. Changes require effective dates/audit history and apply prospectively only; do not retroactively alter amounts earned/settled. [ ] Still decide limits, reserves, beneficiary verification, payout method, execution/reconciliation evidence, and exceptions after provider/CA/legal review. Implementation is not authorized. |
| #14 | **Already approved — preserve.** Maker-checker; separate execution/reconciliation; pending if no independent approver; no automatic transfer. Policy only. |
| #15 | [ ] Approve/revise/reject privacy, field access, retention triggers, deletion, and legal-hold policy after professional review. |
| #16 | [ ] Approve/revise/reject seller authentication, MFA, session, recovery, and origin model after security review. |
| #17 | [ ] Approve/revise/reject hosting/domain/staging/callback/rollback topology after provider verification. |
| #18 | [ ] Approve/revise/reject shared DB/RLS direction and operations owners; actual verification requires separate DB/security authorization. |
| #19 | [ ] Approve/revise/reject public seller profiles, fields, URLs, indexing, and suspended-store behavior. |
| #20 | [ ] Separately authorize or defer each implementation/release phase, including exact scope, environment, data, providers, tests, and rollback owner. |

## 13. Recommended implementation sequence after approval

This sequence is advisory only and is not authorized by accepting this proposal:

1. Record the remaining owner decisions #4–#6, #8–#12, and #15–#19, plus unresolved terms within #7 and #13, or explicitly defer a feature with a safe launch restriction. Preserve #1/#2/#3/#14 unchanged and preserve the owner-confirmed limited terms in #7 and #13.
2. Obtain applicable CA/tax, legal/privacy, security, and provider confirmations; record which claims are verified and which remain out of scope.
3. Produce a versioned business rule/data contract for product status, commission, discounts, tax/invoices, packages, cancellations/refunds, settlement, retention, and responsibility.
4. Separately verify an isolated development database, runtime role, backup/restore, and test harness before any database-dependent work. Never use production as a test target.
5. Obtain separate technical implementation authorization with exact files, systems, environment, test criteria, security reviewers, and rollback owner.
6. Implement in additive phases: membership/lifecycle and moderation; checkout/order snapshots; ledger/reversals/reconciliation; shipping/COD evidence; payout preparation/independent approval/execution/reconciliation.
7. Keep customer payment collection separate from vendor settlement. Use mocks/sandbox only under separate authorization; no live payment, refund, payout, notification, or provider activation is implied.
8. Require cross-vendor isolation, suspended/revoked access, transaction rollback, ledger idempotency/immutability, maker-checker, financial reconciliation, customer/Admin regression, and independent security/finance review before a separate release decision.

## 14. India compliance review — implications for policy decisions

The companion [India Marketplace Compliance Matrix](./UVS-PRIME-INDIA-MARKETPLACE-COMPLIANCE-MATRIX.md) maps relevant GST, income-tax, consumer, privacy, cybersecurity, payments, product-category, corporate, and Tamil Nadu requirements to repository evidence, risk, and professional-review questions. It is a research baseline, not a legal or tax opinion.

Key implications for the owner's policy decisions:

- **GST and transaction documents (#7–#9):** Confirm UVS's role and the legal seller for each line before deciding commission tax, GST collection/reporting, invoice/credit-note issuer, or seller statements. The current invoice says tax treatment is undetermined, GSTIN validation is not registration verification, and the 18% commission-tax calculation is not legal validation.
- **Income tax:** Obtain CA advice on e-commerce operator withholding/reporting and verify the Income-tax Act, 2025 commencement and transition date (the prior proposal cited 1 April 2026, but the official Act/notification was inaccessible in this review). Preserve period-specific records; do not infer a rate or duty from the code.
- **Consumer protection (#10–#11, #19):** Review seller identity, pricing/fees, product claims, grievance details, delivery/return/refund wording, and seller obligations against current Consumer Protection and E-Commerce Rules. The coded 48-hour post-delivery return window is not proof of legal sufficiency.
- **Privacy and security (#15–#18):** Build a data-flow and field-access map, confirm DPDP Act/Rules commencement dates from Gazette notifications, and verify CERT-In incident/log duties and operational evidence. No retention period or privacy obligation is declared satisfied here.
- **Payments and payouts (#8, #10, #13–#14):** Payments counsel and the contracted provider must classify the real funds flow under current RBI rules. The owner-approved D+4 eligibility is separate from the provider's settlement timeline and actual transfer. Ledger, independent approval, execution, and reconciliation evidence remain blockers.
- **Product-category controls (#5–#6, #19):** Approve a category allowlist and evidence requirements for Legal Metrology, food/FSSAI, BIS/QCO, drugs/medical devices, EPR, and other regulated goods before exposing affected listings.
- **Entity and local operation (#4, #12, #17):** Confirm the contracting legal entity, seller agreements, Tamil Nadu establishment/employment requirements, and applicable municipal permissions with qualified local professionals.

Official-source retrieval was incomplete: RBI's PA/PG circular page and the Consumer Affairs Act index were accessible; MeitY and Income Tax Department documents returned access errors; CERT-In's PDF endpoint returned raw PDF content; the Tamil Nadu portal returned a server-busy response. Exact current consolidated law, Gazette commencement, and local applicability remain for professional verification. The matrix records these as blocked/untested rather than PASS.

## 15. Final policy status

**20 decisions reviewed; 4 previously approved directions remain unchanged; two limited terms in #7 and #13 are owner-confirmed; 16 decision areas remain pending, with #7 and #13 partially resolved.** Fourteen remaining professional/provider review topics cover #4–#13, #15–#17, and #19; #7 and #13 are only partially confirmed. Decision #18 has a separate technical database/security verification gate; #20 requires separate implementation authorization.

The current 10% category commission default, hardcoded 18% GST-on-commission calculation, post-discount commission base, seven-day payout wait, 48-hour return window, shipping defaults, and GSTIN format-only application gate are **existing implementation behavior, not general approved or legally validated rules**. The seven-day wait conflicts with the newly owner-confirmed D+4 eligibility term. All remain unchanged in source by this documentation task.

The companion compliance matrix is a research baseline, not a legal opinion or a certification of compliance. It records source accessibility and commencement uncertainty rather than treating unknowns as satisfied.

**No source code, schema, migration, database, payment, financial workflow, provider setting, hosting, DNS, deployment, or live service has been changed. The D+4 policy term is recorded from the owner's instruction; no implementation is authorized. No legal, tax, banking, or provider capability is certified.**
