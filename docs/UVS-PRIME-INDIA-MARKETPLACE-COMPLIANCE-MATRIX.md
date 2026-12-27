# UVS Prime India Marketplace Compliance Matrix

**Audit date:** 2026-11-16  
**Project:** UVS Prime, India-focused multi-vendor marketplace  
**Purpose:** Research and operational gap-mapping for owner, CA, legal, privacy, security, and provider review  
**Status:** Preliminary; not a legal opinion, tax opinion, audit, regulator confirmation, or compliance certification

## 1. Executive conclusion

This matrix maps potentially relevant Indian legal and regulatory requirements to the marketplace operating model and repository evidence available for this review. Applicability depends on UVS Prime's legal entity, actual seller/merchant-of-record arrangements, who receives or controls customer funds, seller and customer locations, product category, transaction date, and current notifications/amendments. A qualified Indian lawyer and CA/tax advisor must confirm the duties and current consolidated law before launch.

**Readiness conclusion: NOT READY for third-party marketplace launch or vendor settlement.** This is not a verdict on the existing first-party website. No source code, schema, database, migration, provider configuration, or live system was changed for this review. No database or external provider was accessed.

Important findings from the inspected repository and owner instructions:

- The owner has approved only the **direction of a hybrid commission model**. Centrally controlled category rules may be part of it; the original commission-rule snapshot must be retained for each order. Exact components, category scope, any rate, base/formula, tax, allocations, adjustments and effective dates remain unapproved. No vendor-specific rate or exception is approved; a future exception requires a separately approved explicit workflow. Source: owner instruction dated 2026-11-16. The code has category rates, a 10% default and an 18% commission-tax calculation, but no complete immutable commission-rule snapshot. These code values are not legal or tax advice.
- The owner has approved **D+4 payout eligibility** after verified delivery, subject to return, refund, dispute, chargeback, COD-remittance, and other applicable financial holds. Eligibility is not payment; frequency and any post-eligibility wait remain configurable by the Marketplace Owner, with no fixed cadence or automatic transfer approved. Schedule changes must be effective-dated, audited, prospective, and not retroactive. Source: owner instruction dated 2026-11-16. The inspected `server/vendor-order-routing.js` still uses a seven-day delay. The finance controller uses mutable VendorOrder aggregates and disables payout recording; the complete ledger-backed prepare/independent-approve/execute/reconcile workflow is absent. This is a material implementation gap, not an instruction to change the code.
- The invoice code labels tax type as undetermined. GSTIN validation in vendor application code is format-oriented and does not establish registration status. Neither proves that tax documents, seller disclosures, or tax reporting meet applicable requirements.
- A hardcoded 48-hour post-delivery return window and shipping/COD defaults are code behavior, not an owner-approved customer/vendor policy or legal determination.
- Payment-provider and RBI treatment cannot be inferred merely from using a payment SDK. The actual flow of funds, seller onboarding, settlements, refunds, and UVS's role must be documented and reviewed.
- DPDP Act/Rules commencement is phased. Exact provision-by-provision commencement and transitional obligations must be verified against the relevant Gazette notifications; this review does not assume every provision is already in force or not yet in force.

## 2. Scope, evidence, and limitations

### Scope performed

- Read the existing business-policy proposal and prior multi-vendor architecture, roadmap, readiness, audit, and remediation materials.
- Inspected relevant repository behavior in vendor onboarding, checkout/order routing, commission, finance/payout, tax/invoice, lifecycle, shipping, and authorization code.
- Researched official-source portals and publications listed below.
- Compared current repository behavior with the newly owner-confirmed limited commission and payout terms.

### Not performed

- No legal opinion, tax return review, entity/GST registration search, seller-file inspection, contract review, production/staging access, database connection, transaction sampling, provider account review, payment, notification, or launch approval.
- No verification of actual deployed storefront disclosures, Privacy Notice, terms, grievance officer details, host configuration, payment-provider contract, financial statements, or operational controls. Where not directly inspected, status is **NOT TESTED**, not PASS.
- No reliance on non-official legal summaries as proof of current legal requirements.

### Source-access limitations

Official-source retrieval was incomplete. CBIC Acts/Rules pages returned disclaimers but not the relevant legal text; the queried GST GSTR-8 tutorial URL returned 404. The Consumer Affairs index was retrievable and listed the 2020 E-Commerce Rules, a corrigendum, and a 2021 amendment, but the rule PDFs were not text-reviewed. The RBI PA/PG circular page was retrievable and identifies its 17 November 2020 update; later/current amendments were not independently checked. The BIS compulsory-certification page was accessible and showed “Last Updated on September 24, 2026”; this does not verify any product-specific QCO. The FSSAI endpoint returned a JavaScript shell rather than the regulations. CERT-In's PDF endpoint returned raw PDF content, not readable text. MeitY and Income Tax Department documents returned 403 errors. India Code returned 403. The e-Gazette homepage loaded, but no relevant notification was located or verified. The Tamil Nadu Labour portal returned general history, not the current statute or local licensing text. Accordingly, current consolidated amendments, exact commencement schedules, notification dates, and local applicability remain **NOT VERIFIED**.

Use the source links as primary-source starting points, not proof that the linked text is the latest consolidated law:

1. [CBIC — GST Acts](https://cbic-gst.gov.in/gst-acts.html) and [GST Rules](https://cbic-gst.gov.in/gst-rules.html)
2. [GST Portal](https://www.gst.gov.in/)
3. [Income Tax Department — official portal](https://www.incometax.gov.in/iec/foportal/), [Income-tax Act 2025 document](https://www.incometaxindia.gov.in/documents/d/guest/income_tax_act_2025_as_amended_by_fa_act_2026-pdf), and [Department publications index](https://www.incometaxindia.gov.in/)
4. [Department of Consumer Affairs — Consumer Protection Act and rules index](https://consumeraffairs.gov.in/pages/consumer-protection-acts), [E-Commerce Rules, 2020](https://consumeraffairs.gov.in/public/upload/files/E%20commerce%20rules_1732703966.pdf), and [2021 amendment](https://consumeraffairs.gov.in/public/upload/files/Consumer%20Protection%20%28E-Commerce%29%20%28Amendment%29%20Rules%2C%202021_1732704241.pdf)
5. [India Code — central legislation search](https://www.indiacode.nic.in/) and [e-Gazette of India](https://egazette.gov.in/)
6. [MeitY — official website and DPDP publications](https://www.meity.gov.in/)
7. [CERT-In Directions under section 70B](https://www.cert-in.org.in/PDF/CERT-In_Directions_70B_28.04.2022.pdf)
8. [RBI — Guidelines on Regulation of Payment Aggregators and Payment Gateways, RBI/DPSS/2019-20/174, page updated 17 November 2020](https://www.rbi.org.in/Scripts/NotificationUser.aspx?Id=11822&Mode=0)
9. [FSSAI — Food Safety and Standards Regulations](https://fssai.gov.in/cms/food-safety-and-standards-regulations.php)
10. [BIS — Products under compulsory certification](https://www.bis.gov.in/product-certification/products-under-compulsory-certification/)
11. [Ministry of Environment, Forest and Climate Change](https://moef.gov.in/) and [CPCB](https://cpcb.nic.in/)
12. [IP India](https://ipindia.gov.in/)
13. [Ministry of Corporate Affairs](https://www.mca.gov.in/)
14. [Tamil Nadu Labour Department](https://labour.tn.gov.in/) and [Tamil Nadu Government](https://www.tn.gov.in/)

## 3. Status and risk conventions

**Legal-source status** uses only the categories requested. It describes evidence and applicability review—not UVS compliance:

- **VERIFIED REQUIREMENT:** the relevant official legal text and provision were reviewed; this does not mean UVS applicability or compliance is verified.
- **APPLICABILITY REVIEW REQUIRED:** a source/provision is verified or identified, but applicability depends on UVS's actual role, product, geography, transaction, or other facts.
- **NOT VERIFIED:** the current legal text, amendment, commencement, provision, or factual applicability could not be independently confirmed.
- **NOT VERIFIED — PROFESSIONAL CONFIRMATION REQUIRED:** official source text or essential factual inputs could not be independently confirmed and a qualified professional must verify them before relying on the row. This is not a compliance determination.
- **NOT APPLICABLE WITH REASON:** use only when the facts and legal basis for exclusion are documented and confirmed by qualified counsel.

Implementation evidence and gaps are stated separately in each row. No row below certifies UVS compliance.

Risk levels are preliminary prioritization, not statutory penalty assessments.

## 4. Compliance matrix

Each record includes the legal source, provision, commencement/applicability, UVS and vendor responsibilities, repository evidence, gap, risk, reviewer, and current status.

### TAX AND TRANSACTION DOCUMENTS

#### GST-01 — Registration, seller roles, and marketplace classification

- **Law/regulation:** Central Goods and Services Tax Act, 2017 (CGST Act), together with applicable State/IGST provisions, amendments, rules, and notifications.
- **Official source:** [CBIC GST Acts](https://cbic-gst.gov.in/gst-acts.html), [CBIC GST Rules](https://cbic-gst.gov.in/gst-rules.html), [GST Portal](https://www.gst.gov.in/).
- **Relevant provision:** Registration rules including CGST Act sections 22 and 24; electronic-commerce-operator/supplier provisions and applicable exemptions/notifications must be assessed against the actual marketplace and seller model.
- **Latest amendment/notification:** NOT VERIFIED. CBIC Acts/Rules pages did not expose the current consolidated text in this review.
- **Effective date:** GST regime commenced 1 July 2017; registration thresholds, exemptions, and procedural duties have been amended and notified over time. Confirm the rules applicable on each transaction date.
- **Applicability:** Depends on seller turnover/type, goods/services, states of supply, marketplace role, and current exemption/registration notifications. A marketplace must not infer the result from a GSTIN field or a vendor label.
- **UVS Prime responsibility:** Obtain a written role map for UVS as seller, marketplace operator, service supplier, or any other relevant capacity; define registration verification, state-wise tax treatment, and controls for seller status.
- **Vendor responsibility:** Provide accurate legal name, address, tax registration status and required tax data; maintain valid registration where required; issue seller documents where legally responsible.
- **Repository evidence:** `server/controllers/vendor.controller.js` performs format-oriented GSTIN validation. `server/invoice.js` labels tax type as undetermined. No independent registration-status check or legal seller-role mapping was verified.
- **Gap:** GSTIN shape validation is not registration verification; legal supply roles and state/transaction applicability have not been established.
- **Risk:** HIGH — incorrect registration or seller classification can affect collection, invoicing, reporting, and customer remedies.
- **Professional reviewer:** Indian CA/GST practitioner and marketplace lawyer.
- **Status:** APPLICABILITY REVIEW REQUIRED.

#### GST-02 — Section 52 tax collected at source and return/reconciliation

- **Law/regulation:** CGST Act and corresponding SGST/IGST provisions, GST Rules, and current notifications.
- **Official source:** [CBIC GST Acts](https://cbic-gst.gov.in/gst-acts.html), [CBIC GST Rules](https://cbic-gst.gov.in/gst-rules.html), [GST Portal](https://www.gst.gov.in/).
- **Relevant provision:** CGST Act section 52 and related rules/return requirements, including electronic-commerce-operator statements and reconciliation, where UVS is an operator to whom the provisions apply.
- **Latest amendment/notification:** NOT VERIFIED; current section 52 rate, scope, forms, and any exemptions require current CBIC/Gazette review.
- **Effective date:** Section 52 implementation began with GST; rates, scope, reporting forms, exemptions, and deadlines can change. Confirm the applicable period-specific position.
- **Applicability:** Requires professional classification of UVS's operator role and the relevant supplies, including whether the platform collects consideration and whether a statutory exception applies.
- **UVS Prime responsibility:** If applicable, register/collect/report/remit at the legally required rate and cadence, reconcile operator statements to order, refund, seller, and settlement data, and maintain auditable evidence.
- **Vendor responsibility:** Maintain matching outward-supply data, review operator statements/credits, report discrepancies, and meet their own return obligations.
- **Repository evidence:** No complete section 52 calculation/reporting/reconciliation flow was established by the code reviewed for this proposal.
- **Gap:** No verified applicability opinion, rate configuration, filing evidence, reconciliation, or accounting integration.
- **Risk:** HIGH — potential tax under/over-collection and seller-account mismatches.
- **Professional reviewer:** Indian CA/GST practitioner.
- **Status:** APPLICABILITY REVIEW REQUIRED.

#### GST-03 — Customer tax invoice, credit note, and e-invoicing treatment

- **Law/regulation:** CGST Act, GST invoice/credit-note rules, applicable e-invoicing notifications, and consumer disclosure rules.
- **Official source:** [CBIC GST Acts](https://cbic-gst.gov.in/gst-acts.html) and [CBIC GST Rules](https://cbic-gst.gov.in/gst-rules.html).
- **Relevant provision:** CGST Act sections 31 and 34 and applicable invoice, credit/debit note, record-keeping, and e-invoice rules/notifications.
- **Latest amendment/notification:** NOT VERIFIED; e-invoicing applicability and current notifications require period-specific review.
- **Effective date:** Core invoice provisions commenced under GST from 1 July 2017; e-invoicing thresholds and scope have taken effect on different notified dates. Confirm current seller- and period-specific requirements.
- **Applicability:** The issuer and document type depend on who made each supply, registration, transaction type, and applicable e-invoice conditions.
- **UVS Prime responsibility:** Keep first-party goods, vendor goods, and marketplace services distinct; issue or display only the document appropriate to UVS's verified legal role; retain tax-compliant data and correction history.
- **Vendor responsibility:** Issue valid tax invoices/credit notes for supplies for which the vendor is legally responsible and provide accurate tax data.
- **Repository evidence:** `server/invoice.js` produces a UVS Prime-branded PDF with `taxType` set to `undetermined`. Checkout GST snapshots exist, but the code does not establish seller-of-record status or a statutory invoice model.
- **Gap:** Current output must not be represented as a legally validated tax invoice until issuer, tax treatment, and e-invoice obligations are confirmed.
- **Risk:** HIGH — tax-document and customer-record errors.
- **Professional reviewer:** Indian CA/GST practitioner and lawyer.
- **Status:** APPLICABILITY REVIEW REQUIRED.

#### GST-04 — Marketplace commission/service tax

- **Law/regulation:** CGST Act, applicable classification/rate notifications, invoice rules, and seller/platform contracts.
- **Official source:** [CBIC GST Acts and Rules](https://cbic-gst.gov.in/gst-acts.html).
- **Relevant provision:** Classification, place/time/value of supply, service invoicing, input tax credit, and rate provisions as applicable to the platform service.
- **Latest amendment/notification:** NOT VERIFIED; current classification/rate notifications and effective dates were not retrieved.
- **Effective date:** GST service rules apply from 1 July 2017, with rate/classification changes by notification; determine the correct date-specific treatment.
- **Applicability:** Depends on the actual service UVS provides, contractual relationship, place of supply, registration, and invoice issuer.
- **UVS Prime responsibility:** Version and disclose the centrally controlled category commission policy once its scope and terms are approved; issue any platform-service document under CA-approved classification; separate commission from tax and seller proceeds.
- **Vendor responsibility:** Review contracted commercial terms, record platform charges and eligible credits where legally permitted, and reconcile statements.
- **Repository evidence:** `server/vendor-order-routing.js` uses Category commission rates, a 10% default, and a hardcoded 18% commission-tax calculation. The inspected checkout path has no immutable complete rule snapshot.
- **Gap:** Neither the code's percentages nor the formula have been validated as legally correct. Centrally controlled category-based rules are a limited owner policy direction; model components, rates, and calculation remain pending.
- **Risk:** HIGH — incorrect tax or commission can distort vendor payables and reporting.
- **Professional reviewer:** CA/GST practitioner and lawyer.
- **Status:** APPLICABILITY REVIEW REQUIRED.

### INCOME TAX AND SELLER REPORTING

#### IT-01 — E-commerce operator tax deduction and seller reporting

- **Law/regulation:** Income-tax Act, 2025 and applicable rules, forms, notifications, and transitional provisions; prior-period obligations may remain governed by the earlier law.
- **Official source:** [Income Tax Department portal](https://www.incometax.gov.in/iec/foportal/), [Income-tax Act 2025 document](https://www.incometaxindia.gov.in/documents/d/guest/income_tax_act_2025_as_amended_by_fa_act_2026-pdf), and [Department publications](https://www.incometaxindia.gov.in/).
- **Relevant provision:** The current Act provision/table entry for e-commerce operator withholding and the applicable rules are **NOT VERIFIED**; the Act PDF endpoint returned 403. No section number, rate, or threshold is asserted here.
- **Latest amendment/notification:** NOT VERIFIED. The linked Act document could not be retrieved or inspected.
- **Effective date:** The prior proposal cited 1 April 2026 as the Act transition date, but the official Act/commencement instrument was inaccessible in this review. Treat the commencement date, transitional rules, and date-specific obligations as **NOT VERIFIED** pending Gazette/CA confirmation.
- **Applicability:** Depends on whether UVS meets the statutory operator definition, consideration flow, vendor status, transaction type, and applicable exemptions/thresholds.
- **UVS Prime responsibility:** Determine and document the operator role; if liable, deduct/collect, deposit, report, correct statements, issue certificates, and reconcile by vendor and tax period.
- **Vendor responsibility:** Supply required tax identifiers and status, reconcile credits/statements, report income, and resolve exceptions.
- **Repository evidence:** No complete, verified e-commerce income-tax deduction, deposit, return, or certificate flow was established in the inspected code.
- **Gap:** Applicable 2026-era section/rules and existing filings cannot be confirmed from repository evidence.
- **Risk:** HIGH — statutory withholding/reporting exposure if applicable.
- **Professional reviewer:** Indian CA/tax practitioner.
- **Status:** NOT VERIFIED — PROFESSIONAL CONFIRMATION REQUIRED.

#### IT-02 — Seller PAN, withholding data, books, and period transition

- **Law/regulation:** Income-tax Act, 2025 and rules; prior Income-tax Act, 1961 for relevant earlier tax periods; applicable accounting and record requirements.
- **Official source:** [Income Tax Department portal](https://www.incometax.gov.in/iec/foportal/), [Department publications](https://www.incometaxindia.gov.in/).
- **Relevant provision:** Seller identification, withholding records, statements, certificates, and books; exact sections and retention periods require period-specific CA confirmation.
- **Latest amendment/notification:** NOT VERIFIED; Act/rules and period-specific amendments were inaccessible.
- **Effective date:** Current law and transitional rules vary by tax period. Any 1 April 2026 commencement assertion and its transition must be verified before use; do not migrate historical reporting assumptions.
- **Applicability:** UVS's role, vendor constitution, payment flow, and transaction year determine requirements.
- **UVS Prime responsibility:** Maintain reliable vendor tax identity, transaction-to-statement reconciliation, correction logs, access control, and any required records.
- **Vendor responsibility:** Provide accurate identifier and legal name, notify changes, and reconcile tax statements and amounts.
- **Repository evidence:** Vendor onboarding stores application data and validates a GSTIN-shaped value; no complete PAN/TDS statement workflow was verified.
- **Gap:** PAN and withholding data requirements, correction workflow, storage purpose, access, and retention are unverified.
- **Risk:** MEDIUM/HIGH depending on role and transaction volume.
- **Professional reviewer:** CA/tax practitioner and privacy counsel.
- **Status:** NOT VERIFIED — PROFESSIONAL CONFIRMATION REQUIRED.

### CONSUMER PROTECTION AND MARKETPLACE DISCLOSURES

#### CP-01 — E-commerce entity and seller disclosures

- **Law/regulation:** Consumer Protection Act, 2019 and Consumer Protection (E-Commerce) Rules, 2020, as amended.
- **Official source:** [Department of Consumer Affairs — Consumer Protection Act and rules index](https://consumeraffairs.gov.in/pages/consumer-protection-acts), [E-Commerce Rules, 2020](https://consumeraffairs.gov.in/public/upload/files/E%20commerce%20rules_1732703966.pdf), [2021 amendment](https://consumeraffairs.gov.in/public/upload/files/Consumer%20Protection%20%28E-Commerce%29%20%28Amendment%29%20Rules%2C%202021_1732704241.pdf), and [India Code](https://www.indiacode.nic.in/).
- **Relevant provision:** Consumer Protection (E-Commerce) Rules, 2020 contain duties for e-commerce entities, marketplace entities, and sellers. The precise rule/sub-rule citations and obligations were not verified from the official PDF text in this review.
- **Latest amendment/notification:** The official index lists the Rules, a corrigendum, and a 2021 amendment; exact notification dates and later/current amendments are NOT VERIFIED.
- **Effective date:** The Rules are listed as 2020. Exact Gazette notification and commencement date were not verified here.
- **Applicability:** Marketplace/ inventory e-commerce entity classification and each seller's status must be determined.
- **UVS Prime responsibility:** Clearly disclose UVS identity and contact details, marketplace role, seller identity and contact details where required, total price and charges, delivery/payment/return/refund terms, grievance channel, and product-specific disclosures.
- **Vendor responsibility:** Provide truthful identity, product, price, safety, warranty, country-of-origin, and return/refund information; honor applicable commitments and respond to grievance cases.
- **Repository evidence:** Product, checkout, order, and support workflows exist. This review did not perform a full deployed-site inspection of every mandated disclosure or capture current seller-facing terms.
- **Gap:** End-to-end disclosure coverage and real-world availability are NOT TESTED; policy and seller contract are not fully approved.
- **Risk:** HIGH — consumer harm, complaints, and enforcement exposure.
- **Professional reviewer:** Indian consumer/e-commerce lawyer.
- **Status:** NOT VERIFIED — PROFESSIONAL CONFIRMATION REQUIRED.

#### CP-02 — Grievance redressal, cancellation, refund, and unfair practices

- **Law/regulation:** Consumer Protection Act, 2019, E-Commerce Rules, 2020, and applicable Consumer Protection (Direct Selling) or other rules only if the business model brings them into scope.
- **Official source:** [Department of Consumer Affairs — Act and rules index](https://consumeraffairs.gov.in/pages/consumer-protection-acts), [E-Commerce Rules, 2020](https://consumeraffairs.gov.in/public/upload/files/E%20commerce%20rules_1732703966.pdf), and [2021 amendment](https://consumeraffairs.gov.in/public/upload/files/Consumer%20Protection%20%28E-Commerce%29%20%28Amendment%29%20Rules%2C%202021_1732704241.pdf).
- **Relevant provision:** The E-Commerce Rules include grievance/redressal provisions, but the exact rule number, statutory timelines, and currently operative wording are **NOT VERIFIED** from the official legal text in this review. The Act addresses consumer protection and redress; details require current text review.
- **Latest amendment/notification:** The official index lists a corrigendum and 2021 amendment; exact Gazette dates and later amendments are NOT VERIFIED.
- **Effective date:** Exact notification/commencement dates NOT VERIFIED in this audit.
- **Applicability:** Depends on entity classification, transaction, customer issue, and current law.
- **UVS Prime responsibility:** Maintain accessible grievance channels, grievance officer details, case ownership, response SLA, escalation, decision records, refund status, and non-misleading cancellation/return promises.
- **Vendor responsibility:** Supply evidence and response within contractually and legally appropriate timelines; do not use deceptive listing, pricing, review, or fulfillment practices.
- **Repository evidence:** `server/order-lifecycle.js` implements a 48-hour post-delivery return window, while cancellation/return/refund reviews are separate from actual refund transfers. This does not establish the legally required grievance process or the approved customer policy.
- **Gap:** Return eligibility, statutory rights, grievance officer/public details, response logging, refund execution, and seller response obligations need legal and operational review.
- **Risk:** HIGH.
- **Professional reviewer:** Consumer/e-commerce lawyer; CA for financial/tax reversals.
- **Status:** NOT VERIFIED — PROFESSIONAL CONFIRMATION REQUIRED.

### PRIVACY, CYBERSECURITY, AND INCIDENT RESPONSE

#### DP-01 — Digital personal data processing and phased DPDP commencement

- **Law/regulation:** Digital Personal Data Protection Act, 2023 and Digital Personal Data Protection Rules, 2025, including commencement notifications and subsequent amendments.
- **Official source:** [MeitY](https://www.meity.gov.in/), [India Code](https://www.indiacode.nic.in/), and [e-Gazette of India](https://egazette.gov.in/).
- **Relevant provision:** Act duties concerning notice, consent or other lawful grounds, data-principal rights, security safeguards, breach notification, retention/deletion, processors, and significant data fiduciaries as applicable; Rules specify operational detail.
- **Latest amendment/notification:** NOT VERIFIED. MeitY Act/Rules links returned 403; relevant commencement notifications were not located in the accessible Gazette pages.
- **Effective date:** The Act and Rules' exact provision-by-provision commencement and transition schedule are NOT VERIFIED in this audit. Do not assume every duty is already effective or not yet effective.
- **Applicability:** Depends on processing of digital personal data, UVS's role as data fiduciary/processor, data-principal locations, exceptions, and the staged provisions in force on the relevant date.
- **UVS Prime responsibility:** Inventory data and purposes; provide accurate notices; minimize customer/vendor data; implement lawful processing, processor controls, rights handling, security, incident response, and deletion/retention rules when applicable.
- **Vendor responsibility:** Use customer data only for authorized fulfillment/support, protect it, report incidents, and delete or return it as required by law and contract.
- **Repository evidence:** Vendor order APIs minimize some fields, but a full data inventory, processor contract, privacy notice validation, rights workflow, retention schedule, and breach workflow were not verified.
- **Gap:** Current notices, data flows, processor arrangements, role allocation, and phased compliance dates are unverified.
- **Risk:** HIGH — personal data and customer address/contact data are handled.
- **Professional reviewer:** Indian privacy counsel and security/privacy lead.
- **Status:** NOT VERIFIED — PROFESSIONAL CONFIRMATION REQUIRED.

#### SEC-01 — CERT-In incident reporting, logs, and time synchronization

- **Law/regulation:** Information Technology Act, 2000, section 70B and CERT-In Directions dated 28 April 2022.
- **Official source:** [CERT-In Directions PDF](https://www.cert-in.org.in/PDF/CERT-In_Directions_70B_28.04.2022.pdf) and [CERT-In](https://www.cert-in.org.in/).
- **Relevant provision:** Directions include incident reporting timelines, designated point of contact, system clock synchronization, and retention of ICT logs within India for a stated period; applicability and exact current language must be reviewed from the official PDF and amendments.
- **Latest amendment/notification:** The 28 April 2022 Directions were located; later amendments and current consolidated wording are NOT VERIFIED. The PDF endpoint returned raw PDF content that was not text-readable in this review.
- **Effective date:** NOT VERIFIED from readable official text in this audit. Confirm the commencement clause and any later changes from the Gazette/official text.
- **Applicability:** Depends on covered entity/service, incident type, infrastructure and current directions.
- **UVS Prime responsibility:** Establish incident classification/escalation, required reporting contact, evidence preservation, time synchronization, log residency/retention where required, and tested response ownership.
- **Vendor responsibility:** Promptly notify UVS of relevant incidents and preserve evidence under approved contracts; independent statutory duties may also apply.
- **Repository evidence:** Application security controls and activity logging exist in parts of the vendor system; no end-to-end CERT-In incident-response, reporting, log-retention, residency, and clock-synchronization evidence was tested.
- **Gap:** Operational controls and cloud/log location evidence are NOT TESTED.
- **Risk:** HIGH.
- **Professional reviewer:** Indian cyber counsel and incident-response/security lead.
- **Status:** NOT VERIFIED — PROFESSIONAL CONFIRMATION REQUIRED.

### PAYMENTS AND FINANCIAL OPERATIONS

#### PAY-01 — Payment aggregator/payment gateway role and merchant settlement

- **Law/regulation:** Payment and Settlement Systems Act, 2007; RBI Guidelines on Regulation of Payment Aggregators and Payment Gateways and subsequent applicable RBI directions.
- **Official source:** [RBI circular RBI/DPSS/2019-20/174](https://www.rbi.org.in/Scripts/NotificationUser.aspx?Id=11822&Mode=0).
- **Relevant provision:** RBI's circular defines a payment aggregator by its role in receiving, pooling, and transferring customer funds to merchants; distinguishes a payment gateway that routes technology without handling funds; sets PA authorization and operational requirements. The page identifies the 17 November 2020 update. Later amendments/current consolidated requirements need review.
- **Latest amendment/notification:** RBI page identifies the 17 November 2020 update to the 17 March 2020 circular. This review did not verify later/current amendments or a consolidated 2026 position.
- **Effective date:** The 2020 circular states general effective date of 1 April 2020, with specific timelines; present applicability depends on the later circulars and current provider/merchant arrangements.
- **Applicability:** Depends on actual handling/control of funds, contractual roles, marketplace architecture, and whether UVS is itself a PA or uses an authorized PA with direct merchant settlement.
- **UVS Prime responsibility:** Document the end-to-end money flow, merchant onboarding, refunds/disputes, settlement, escrow/settlement accounts if applicable, reconciliation, and provider contracts. Do not pool/hold funds or characterize a technical integration as a compliance safe harbor without counsel/provider confirmation.
- **Vendor responsibility:** Complete provider-required merchant onboarding, supply accurate banking/tax data through approved secure channels, reconcile settlements, and report discrepancies.
- **Repository evidence:** Customer Razorpay payment flow exists; no evidence in this review establishes UVS's regulated role, authorization status, marketplace settlement contract, or the real account/beneficiary flow. Payout writes are disabled in the inspected finance controller.
- **Gap:** Current RBI amendments, UVS's legal role, provider account structure, and direct/indirect settlement controls are unknown.
- **Risk:** CRITICAL if UVS performs regulated fund aggregation without required authorization; otherwise HIGH until role is verified.
- **Professional reviewer:** Payments regulatory lawyer, RBI-experienced CA, and written Razorpay/provider compliance confirmation.
- **Status:** APPLICABILITY REVIEW REQUIRED.

#### PAY-02 — Payout eligibility, holds, maker-checker, and reconciliation

- **Law/regulation:** RBI PA requirements where applicable; contract, consumer, tax, accounting, and general fraud-control requirements; approved owner policy.
- **Official source:** [RBI PA/PG circular](https://www.rbi.org.in/Scripts/NotificationUser.aspx?Id=11822&Mode=0); confirm current amendments and provider contract directly.
- **Relevant provision:** PA settlement and grievance/reconciliation obligations where UVS/provider roles bring them into scope; owner-approved internal policy provides D+4 eligibility and separation-of-duties requirements.
- **Latest amendment/notification:** Current applicable RBI directions and provider-contract dates are NOT VERIFIED beyond the 2020 PA/PG circular page noted in PAY-01.
- **Effective date:** The owner-confirmed D+4 policy is internal policy only; its recorded effective date still needs an owner-approved, audited policy record. Regulatory timing depends on role and current RBI rules.
- **Applicability:** All marketplace payouts; any regulated settlement duties depend on PAY-01 role determination.
- **UVS Prime responsibility:** Owner-approved internal policy (not a statute; owner instruction dated 2026-11-16): if separately authorized, implement D+4 eligibility after a verified delivery timestamp, subject to return/refund/dispute/chargeback/COD-remittance and other applicable holds. Eligibility is not a payment promise; frequency and any post-eligibility wait are configurable by the Marketplace Owner, with no fixed cadence or automatic transfer approved. Apply schedule changes prospectively with effective dates and audit records; do not retroactively alter earned/settled amounts. Enforce independent preparation, approval, execution, and reconciliation.
- **Vendor responsibility:** Verify beneficiary details through approved controls, review statements, raise disputes, and protect account access.
- **Repository evidence:** `server/vendor-order-routing.js` currently uses a seven-day delay and calculates eligibility from `Order.deliveredAt`. The Admin shipment update route can set this value to application-server time; the Shiprocket webhook sets it from a parsed provider timestamp or tracking event and authenticates a configured shared token. This source review did not establish deployed webhook configuration, event provenance/clock correctness, or an owner-approved definition of “verified delivery.” `server/controllers/finance.controller.js` derives balances from mutable VendorOrder values and fails closed for payout recording.
- **Gap:** D+4 is not implemented; D+7 remains in code. The delivery timestamp's authority is not proven. The complete ledger, payout batch lifecycle, separate actors, transfer evidence, idempotency, and reconciliation are not implemented. Financial payout readiness and safe execution are NOT established. No implementation was made in this review.
- **Risk:** CRITICAL/HIGH — incorrect or duplicate seller payment and financial-record integrity risk.
- **Professional reviewer:** Owner/finance controller, CA, payment-provider compliance, security reviewer, and payments counsel.
- **Status:** APPLICABILITY REVIEW REQUIRED.

#### PAY-03 — Accounting records, append-only financial history, and corrections

- **Law/regulation:** Applicable GST, income-tax, corporate/accounting, and financial-sector rules; owner-approved immutable-history principles.
- **Official source:** [CBIC GST Acts/Rules](https://cbic-gst.gov.in/), [Income Tax Department](https://www.incometax.gov.in/iec/foportal/), [MCA](https://www.mca.gov.in/); exact record periods and accounting standards require CA advice.
- **Relevant provision:** Transaction books, invoices, tax records, and audit evidence under the applicable laws and rules; no universal retention period is asserted here.
- **Latest amendment/notification:** Current accounting, tax record, and statutory retention provisions are NOT VERIFIED; obtain period-specific professional advice.
- **Effective date:** Varies by statutory record and tax period; confirm exact current retention requirements with CA/legal review.
- **Applicability:** Depends on UVS entity, supply role, tax registrations, and transaction year.
- **UVS Prime responsibility:** Preserve immutable source events and financial entries; use compensating entries rather than rewriting settled history; prevent duplicate posting with deterministic idempotency; reconcile checkout, refunds, tax, seller payable, payouts, and bank/provider evidence.
- **Vendor responsibility:** Retain seller-side records and reconcile statements and tax documents.
- **Repository evidence:** Finance summaries are mutable VendorOrder aggregates. The audit history and payout models reviewed do not constitute a complete append-only ledger with posting idempotency and reconciled external evidence.
- **Gap:** Append-only ledger and complete event/reversal/reconciliation controls are not proven or implemented.
- **Risk:** CRITICAL/HIGH — disputes, duplicate entries, altered history, and untraceable settlement.
- **Professional reviewer:** CA/accountant, finance controls owner, and database/security reviewer.
- **Status:** APPLICABILITY REVIEW REQUIRED.

### PRODUCT-SPECIFIC REGULATION

#### PROD-01 — Legal Metrology and packaged commodity listings

- **Law/regulation:** Legal Metrology Act, 2009; Legal Metrology (Packaged Commodities) Rules, 2011, as amended.
- **Official source:** [Department of Consumer Affairs](https://consumeraffairs.gov.in/) and [India Code](https://www.indiacode.nic.in/).
- **Relevant provision:** The Packaged Commodities Rules contain package-declaration and e-commerce disclosure requirements. Rule 6(10) is a candidate reference only; the rule text, current amendments, exact exceptions, and application to UVS were NOT VERIFIED in this audit.
- **Latest amendment/notification:** NOT VERIFIED; current consolidated rule text and relevant amendment/Gazette dates were not retrieved.
- **Effective date:** NOT VERIFIED for each applicable e-commerce disclosure provision. Do not rely on a date or sub-rule until the current official text is reviewed.
- **Applicability:** Relevant to covered pre-packaged commodities and the entity/seller roles specified in the rules.
- **UVS Prime responsibility:** Create category-specific listing fields and validation for declarations that must be displayed; prevent publication when required data is absent or misleading.
- **Vendor responsibility:** Supply accurate manufacturer/packer/importer identity, MRP, net quantity, consumer-care details, and other required package declarations as applicable.
- **Repository evidence:** Generic catalog/product moderation exists; complete Legal Metrology listing-field enforcement and package-photo validation were not established in this review.
- **Gap:** Product-category mapping and mandatory field validation are unverified.
- **Risk:** HIGH for covered packaged goods.
- **Professional reviewer:** Legal Metrology counsel/compliance professional and product-category specialist.
- **Status:** NOT VERIFIED — PROFESSIONAL CONFIRMATION REQUIRED.

#### PROD-02 — Food products and FSSAI

- **Law/regulation:** Food Safety and Standards Act, 2006; FSSAI regulations, licensing rules, and e-commerce directions applicable to the parties.
- **Official source:** [FSSAI regulations index](https://fssai.gov.in/cms/food-safety-and-standards-regulations.php) and [FSSAI](https://fssai.gov.in/).
- **Relevant provision:** Food business licensing/registration, food labeling, seller/FBO obligations, e-commerce-specific duties, and product category requirements.
- **Latest amendment/notification:** NOT VERIFIED. The FSSAI endpoint returned a JavaScript shell rather than the regulations.
- **Effective date:** Act and regulations have multiple commencement and amendment dates; check current product-specific rules and the role of each actor.
- **Applicability:** Only if UVS or vendors list/handle food; exact license level depends on the business activity and scale.
- **UVS Prime responsibility:** Restrict food-category publication to verified FBO/license evidence and required listing/label information where applicable; establish recalls, complaints, traceability, and delisting.
- **Vendor responsibility:** Maintain required license/registration, safe products, accurate labels and claims, lot/expiry details where applicable, recall cooperation, and records.
- **Repository evidence:** No complete FSSAI license verification, food safety listing schema, recall, or batch/expiry workflow was verified.
- **Gap:** Category activation must be blocked until scope and license requirements are assessed.
- **Risk:** HIGH.
- **Professional reviewer:** Food safety counsel/FSSAI compliance professional and food safety expert.
- **Status:** APPLICABILITY REVIEW REQUIRED.

#### PROD-03 — BIS standards and Quality Control Orders

- **Law/regulation:** Bureau of Indian Standards Act, 2016, applicable BIS regulations, product-specific Quality Control Orders (QCOs), and compulsory registration/certification orders.
- **Official source:** [BIS products under compulsory certification](https://www.bis.gov.in/product-certification/products-under-compulsory-certification/).
- **Relevant provision:** Product-specific requirement to hold/use the relevant BIS licence, Standard Mark, registration, or other conformity evidence where a QCO applies.
- **Latest amendment/notification:** BIS's compulsory-certification page showed “Last Updated on September 24, 2026”; no specific product QCO amendment/effective date was verified.
- **Effective date:** Varies by product-specific order and amendments. BIS's current list must be checked at onboarding and before each category's publication.
- **Applicability:** Only for specified product classes and supply circumstances.
- **UVS Prime responsibility:** Maintain a current restricted/regulated category list and reject or hold listings until required certification and mark evidence are verified.
- **Vendor responsibility:** Provide valid product- and manufacturer-specific certification and avoid false BIS claims.
- **Repository evidence:** Generic product approval exists; no QCO-aware certification verification workflow was established.
- **Gap:** Product-specific controls and order-change monitoring are unverified.
- **Risk:** HIGH for regulated products.
- **Professional reviewer:** Product compliance specialist and Indian product-regulatory counsel.
- **Status:** APPLICABILITY REVIEW REQUIRED.

#### PROD-04 — Drugs, medical devices, cosmetics, and other restricted goods

- **Law/regulation:** Drugs and Cosmetics Act, 1940, Rules, medical-device regulations, applicable state licensing rules, and current court/central notifications; additional laws may apply by product.
- **Official source:** [India Code](https://www.indiacode.nic.in/) and the relevant CDSCO/MoHFW official publications.
- **Relevant provision:** Product authorization, sale, licensing, prescription, labeling, and online sale restrictions as applicable.
- **Latest amendment/notification:** NOT VERIFIED; current central/state rules and SKU-level notifications were not retrieved.
- **Effective date:** Multiple Acts, rules, and notifications; there is no single effective date for all categories. Current state and product status must be confirmed.
- **Applicability:** Depends on exact SKU, claims, seller, storage/dispensing model, and state. No assumption is made that any pharmacy/e-pharmacy model is permitted.
- **UVS Prime responsibility:** Maintain a prohibited/blocked category baseline; require specialist approval before enabling a regulated category; block unsupported listings.
- **Vendor responsibility:** Hold required licences, supply authentic approved products, and observe prescription, storage, labeling, and recall duties.
- **Repository evidence:** Generic product/category workflows are not proof of regulatory eligibility; a complete controlled-substance/restricted-product control was not verified.
- **Gap:** Category-level allowlist, legal review, and licence checks are unverified.
- **Risk:** CRITICAL/HIGH depending on the product.
- **Professional reviewer:** Drugs/medical-device regulatory lawyer and relevant licensed professional.
- **Status:** APPLICABILITY REVIEW REQUIRED.

#### PROD-05 — Environmental extended producer responsibility (EPR)

- **Law/regulation:** Environment (Protection) Act, 1986 and applicable Plastic Waste Management, E-Waste Management, Battery Waste Management, and other rules, as amended.
- **Official source:** [MoEFCC](https://moef.gov.in/) and [CPCB](https://cpcb.nic.in/).
- **Relevant provision:** Producer/importer/brand-owner and other defined-entity registration, EPR targets, labeling, reporting, and collection obligations where applicable.
- **Latest amendment/notification:** NOT VERIFIED; waste-stream rules and amendments vary, and no product/material-specific notification was reviewed.
- **Effective date:** Rule-specific; major waste regimes have distinct notified dates and amendments. Determine whether UVS, vendor, importer, or brand owner is a covered entity for each product.
- **Applicability:** Depends on product/material, importer/manufacturer/brand-owner role, packaging, and current definitions.
- **UVS Prime responsibility:** Classify covered products and parties; collect only necessary proof; prevent unsupported environmental claims; establish category controls and complaint/recall escalation.
- **Vendor responsibility:** Identify manufacturer/importer/brand owner role, maintain applicable registration and EPR evidence, and provide compliant labels/information.
- **Repository evidence:** No complete EPR role classification, evidence validation, or reporting control was verified.
- **Gap:** Product and seller EPR applicability is unknown.
- **Risk:** HIGH where regulated goods are sold.
- **Professional reviewer:** Environmental compliance counsel and product-specific EPR consultant.
- **Status:** APPLICABILITY REVIEW REQUIRED.

#### PROD-06 — Counterfeit, trademarks, and intellectual property

- **Law/regulation:** Trade Marks Act, 1999, Copyright Act, 1957, Consumer Protection Act, 2019, and applicable product-specific rules.
- **Official source:** [IP India](https://ipindia.gov.in/), [India Code](https://www.indiacode.nic.in/), and [Department of Consumer Affairs](https://consumeraffairs.gov.in/).
- **Relevant provision:** Trademark, copyright, passing-off, counterfeit, and misleading representation rules; precise liability depends on notice, role, knowledge, and facts.
- **Latest amendment/notification:** NOT VERIFIED; no current consolidated amendment or relevant case-specific interpretation was reviewed.
- **Effective date:** Statutes have separate commencement and amendment histories; legal review should use current text.
- **Applicability:** All product listings and marketing content; risk depends on category and seller evidence.
- **UVS Prime responsibility:** Provide a rights-holder notice channel, evidence-based takedown/review, seller repeat-infringer controls, and audit trail without pre-judging legal claims.
- **Vendor responsibility:** List authentic goods, use authorized images/brands, retain sourcing evidence, and respond to complaints.
- **Repository evidence:** Moderation and audit features exist in parts of the vendor system; a complete IP notice, counter-notice, repeat-infringer, and evidence-retention procedure was not verified.
- **Gap:** Operational process and vendor contract terms require review.
- **Risk:** MEDIUM/HIGH.
- **Professional reviewer:** IP and marketplace counsel.
- **Status:** APPLICABILITY REVIEW REQUIRED.

### CORPORATE, STATE, AND CONTRACTUAL CONTROLS

#### CORP-01 — Legal entity, seller/marketplace contracts, and authority

- **Law/regulation:** Companies Act, 2013, LLP Act, 2008, Partnership Act, 1932, applicable foreign-investment rules, and contract law as relevant to the chosen entity.
- **Official source:** [Ministry of Corporate Affairs](https://www.mca.gov.in/) and [India Code](https://www.indiacode.nic.in/).
- **Relevant provision:** Entity formation, authorized activities, filings, directors/partners, and contract authority; obligations depend on the actual entity and ownership.
- **Latest amendment/notification:** NOT VERIFIED; the entity form and current filing requirements are unknown.
- **Effective date:** Entity statutes and rules have different commencement and amendment dates.
- **Applicability:** Requires UVS entity identity, constitution, ownership, and transaction model. No assumption is made that a particular company form is mandatory.
- **UVS Prime responsibility:** Identify the contracting entity; confirm authority to operate the marketplace, collect platform fees, use brands/domains, and enter provider/seller contracts.
- **Vendor responsibility:** Contract using correct legal identity, authorized signatory, and tax/banking profile.
- **Repository evidence:** Application and marketplace records do not themselves prove legal entity formation, authority, or executed seller contracts.
- **Gap:** Corporate and contract documents were not reviewed.
- **Risk:** HIGH as a launch prerequisite.
- **Professional reviewer:** Indian corporate lawyer/company secretary and CA.
- **Status:** APPLICABILITY REVIEW REQUIRED.

#### TN-01 — Tamil Nadu establishment, employment, and local permissions

- **Law/regulation:** Tamil Nadu Shops and Establishments Act and Rules, applicable municipal/local trade rules, labour statutes, and state-specific tax/professional tax requirements where applicable.
- **Official source:** [Tamil Nadu Labour Department](https://labour.tn.gov.in/), [Tamil Nadu Government](https://www.tn.gov.in/), and [India Code](https://www.indiacode.nic.in/).
- **Relevant provision:** Registration, employment, working conditions, establishment, and local licence duties depend on physical premises, workforce, entity and municipality.
- **Latest amendment/notification:** NOT VERIFIED; the current Act/Rules, amendments, and local requirements were not retrieved.
- **Effective date:** State/local provisions and amendments differ; exact applicability and current text require local review.
- **Applicability:** Depends on UVS's operating premises, employees/contractors, and seller locations; an online store alone does not establish exemption.
- **UVS Prime responsibility:** Review head-office/warehouse/support locations, registrations, professional tax, labour, and municipal permissions.
- **Vendor responsibility:** Maintain applicable registrations at its own premises and provide required documentation when contractually/statutorily relevant.
- **Repository evidence:** No premises, payroll, local licence, or labour compliance evidence was reviewed.
- **Gap:** Operational locations and employee/contractor model were not provided or verified.
- **Risk:** MEDIUM/HIGH.
- **Professional reviewer:** Tamil Nadu labour and local licensing counsel; CA/company secretary.
- **Status:** NOT VERIFIED — PROFESSIONAL CONFIRMATION REQUIRED.

## 5. Business-policy approvals versus legal requirements

These are owner policy directions, not statutory conclusions:

| Policy topic | Owner-confirmed direction | Still pending / implementation gap |
|---|---|---|
| Marketplace commission | **APPROVED DIRECTION:** hybrid model; centrally controlled category rules may be part; preserve the original commission-rule snapshot per order. | **PENDING OWNER APPROVAL:** hybrid components/categories, rates, formula/base, precedence, tax treatment, discounts/fees, rounding, effective dates, adjustment/refund rules. No vendor-specific rate or exception is approved; any future exception requires an explicit separately approved workflow. Code implementation is **IMPLEMENTATION NOT AUTHORIZED**. |
| Vendor payout eligibility | **APPROVED DIRECTION:** eligibility begins D+4 after verified delivery, subject to return/refund/dispute/chargeback/COD-remittance and other applicable holds; eligibility is not payment; frequency and any extra wait configurable; no fixed cadence or automatic transfer; schedule changes are effective-dated, audited, and prospective only. | **PENDING OWNER APPROVAL:** verified delivery source and hold lifecycle, method, reserves/minimums, beneficiaries, execution and reconciliation. D+4 remains unimplemented; code still uses D+7. |
| Payout schedule changes | Frequency and any post-eligibility wait are configurable by the Marketplace Owner; no fixed cadence is approved. Changes are effective-dated, audited, prospective, and never retroactively change amounts earned/settled. | Exact method, reserves/minimums, beneficiaries, execution, reconciliation, and implementation remain pending. |
| Maker-checker | Separate preparation and approval; no self-approval; execution/reconciliation remain separate; no automatic transfer is authorized. | Complete persisted workflow and real evidence are not implemented. |
| Earlier approvals | Preserve decisions #1, #2, #3, and #14 as previously approved policy-only directions. | Do not reinterpret them as technical, database, provider, or release authorization. |

### Financial terms must remain distinct

The following are control/reporting concepts, not final accounting definitions or approved tax treatment. A CA must define the applicable recognition and reporting basis:

| Term | Required distinction |
|---|---|
| Customer payment collection | Payment authorization/capture or COD collection event; not evidence that a vendor has been paid. |
| Marketplace gross order value | Customer-facing order amounts before the separately approved vendor funding/fee/tax allocation; do not treat as UVS revenue or vendor payable without a defined basis. |
| Seller gross sales | Amount attributable to a seller only after seller-of-record, tax, discount, shipping, and return rules are established. |
| Discount/promotion funding | Identify platform-funded, vendor-funded, or shared amounts explicitly; do not infer funding from checkout discount allocation. |
| Marketplace commission | Contractual platform-service charge under a versioned, centrally controlled policy; exact base and rate remain pending. |
| GST on commission/services and seller GST | Separate tax line/treatment from commission and seller sales; the code's 18% computation is not validated tax advice. |
| GST TCS and income-tax withholding | Separate statutory withholding/remittance/credit records when applicable; neither is commission nor proof of net settlement. |
| Shipping, COD, carrier and payment-provider charges | Separate collection, provider charge, seller allocation, and remittance evidence; existing configuration values are not an approved multi-vendor rule. |
| Refunds, returns, disputes and chargebacks | Preserve original entries and record authorized, idempotent compensating/reversal entries after policy and provider evidence. |
| Vendor payable | A ledger-derived liability after approved postings and holds; current `VendorOrder` aggregate projections are not an accounting ledger. |
| Eligible / reserved / prepared / approved / executed / reconciled | Distinct payout states. D+4 changes eligibility only; approval is not execution, and an order status/reference is not bank settlement evidence. |

No evidence reviewed proves that the application currently reconciles these categories end-to-end.

No business policy replaces a statutory requirement, provider contract, or professional determination. In particular, D+4 eligibility must not be confused with a legally permitted provider settlement timeline or with actual bank transfer execution.

## 6. Repository conflict and launch-blocking remediation sequence

1. **Obtain a written legal/tax role map.** Confirm UVS entity, seller-of-record per order line, marketplace/agent status, customer payment receiver, settlement path, GST section 52 applicability, income-tax e-commerce withholding, invoice/credit-note issuer, and state/place-of-supply treatment.
2. **Resolve product scope.** Create an allowed/blocked/regulated category register and evidence requirements for Legal Metrology, FSSAI, BIS/QCO, drugs/medical devices, EPR, and other applicable categories.
3. **Approve customer and vendor terms.** Review seller disclosures, price/fee presentation, grievances, returns/refunds, cancellation, warranty, delivery, COD, commission, data roles, and seller responsibilities with Indian counsel and CA.
4. **Map privacy and security duties.** Obtain the DPDP provision-by-provision Gazette commencement schedule; map data flows, notices, vendor access, processors, retention, rights and breach response; separately verify CERT-In operational duties.
5. **Confirm payment regulatory model.** Obtain written provider confirmation and payments-counsel review of merchant onboarding, settlement, refund, dispute, COD, escrow/settlement, beneficiary, and evidence model. Do not enable a live vendor payout path.
6. **Approve commission details.** Retain the owner's hybrid structure and immutable per-order snapshot direction; decide formula, rates, seller disclosure, tax, discounts, fees, rounding, refunds, and effective dating with professional review.
7. **Build financial controls only after approval.** Add append-only ledger postings and compensating entries, deterministic idempotency, order/payout reconciliation, hold history, payout preparation/independent approval/separate execution/reconciliation, and audit evidence. Preserve current D+4 direction and correct the D+7 mismatch only after separate implementation authorization.
8. **Run safe validation.** Use mock provider responses and verified isolated test fixtures; test tenant isolation, suspended/revoked access, product restrictions, tax and financial invariants, maker-checker, idempotency, rollback, and existing customer/Admin regressions. Do not test against production or perform real settlement.
9. **Obtain independent sign-off.** CA/tax, marketplace/legal, privacy/security, product compliance, payment provider, finance operations, and business owner sign-offs must be recorded before a separate release decision.

## 7. Reviewers and explicit questions

### Indian CA/GST and income-tax practitioner

- What is the legal entity and role of UVS for first-party sales, third-party vendor sales, platform commission, promotions, and refunds?
- Does section 52 apply to UVS's actual money flow and transactions? Which current rates, return statements, exemptions, and reconciliation controls apply?
- Which party issues invoices/credit notes, and what is required for GST, e-invoicing, and income-tax reporting for each transaction class?
- What exact Income-tax Act, 2025 provisions and transition rules apply from 1 April 2026 to operator withholding/reporting, and how are prior periods handled?
- How should TCS/TDS, GST, discount funding, shipping, COD, commission, refunds, chargebacks, and seller payable be reconciled in books?
- Which statutory records and retention periods apply? Do not use a generic retention period.

### Indian marketplace, consumer, privacy, payments, and product counsel

- Which current E-Commerce Rules duties apply to UVS's marketplace classification, and are all seller disclosures and grievance contacts present on each customer path?
- Confirm the current Consumer Protection and Legal Metrology amendments and the requirements for listing declarations, seller identity, country of origin, total-price display, cancellation/refund, and grievance handling.
- Map DPDP Act and Rules commencement provision-by-provision from Gazette publications; confirm notices, consent/other lawful grounds, processor roles, rights, security and breach duties.
- Confirm current RBI PA/PG rules and amendments against the actual funds flow and provider contracts; determine whether UVS may perform any settlement function itself.
- Confirm product-category obligations and prohibited categories before vendor listing.
- Review the 48-hour coded return window against statutory consumer rights and the proposed customer contract; do not treat it as legally sufficient by default.

### Payment/shipping providers and internal owners

- Obtain written confirmation of seller/merchant onboarding, split settlement, refund/dispute, COD, payout, beneficiary verification, statement/export, event authenticity, idempotency, and reconciliation features available on the contracted account.
- Identify owner of the verified delivery timestamp, return/refund/dispute hold transitions, commission rule effective dates, immutable financial corrections, incident response, customer grievance, vendor appeals, and reconciliation sign-off.
- Keep marketplace-owner permissions separate from ordinary Admin roles; verify test evidence before exposing any finance operation.

## 8. Final status

**Verdict: NOT READY for third-party marketplace launch, product-category expansion, or vendor settlement.**

No claim is made that every requirement above applies to UVS Prime. Many applicability questions are **BLOCKED** pending the legal entity, real payment flow, seller model, product catalog, locations, and source/Gazette review. No evidence in this matrix certifies full legal compliance.

The existing customer storefront and Admin Dashboard were not changed. Their legal disclosures and operational behavior were not comprehensively re-tested in this documentation-only review. Do not represent that as a fresh PASS.

This review produced documentation only. No code, Prisma schema, migration, database, credentials, provider, payment, payout, notification, deployment, DNS, hosting, or live system was changed or accessed. The earlier conversation history contains a record that a credential appeared in a prior tool output; it is not reproduced here. Treat it as a previously disclosed incident and ensure the credential has been rotated and the exposure handled through the appropriate owner process.
