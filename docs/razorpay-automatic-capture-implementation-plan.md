# UVS Prime F5 — Provider-Side Automatic Capture Implementation Plan

**Status:** Approved policy, implementation plan only. No application code, database, Razorpay account, or deployment configuration was changed or accessed for this plan.

## Decision and safety invariant

Use Razorpay account-side automatic capture. UVS Prime does not call a payment-capture API and does not retry capture. The application marks an online order paid/confirmed and starts success notification or shipment follow-up only after receiving verified captured evidence matching the durable attempt exactly.

An authorized payment is not a successful payment. It remains unpaid, unconfirmed, unfulfilled, and visible to authorized reconciliation operators until captured or failed evidence is verified. An unknown provider result stays unresolved and must not be automatically replayed or inferred to be either success or failure.

Razorpay Test API configuration is already established per the request; this plan does not repeat credential setup or verify it. Test account-side automatic-capture behavior remains to be demonstrated in isolated staging. Live Dashboard settings and Live activation are outside scope.

## Current implementation evidence

### Order creation and account capture settings

[`server/payment.js`](../server/payment.js) creates provider orders with `POST /orders` and sends `amount`, `currency`, and `receipt`; local expiry is tracked separately and is not sent to Razorpay. It sends no capture-mode, auto-capture, or manual-capture parameter. No payment capture endpoint is called anywhere in the inspected application flow. Therefore the request does not override account/Dashboard capture settings in the code currently present.

`RAZORPAY_CAPTURE_MODE` is required by configuration, captured on each [`PaymentAttempt`](../prisma/schema.prisma#L486), and compared with current runtime configuration. It is not a capture command or evidence that the account is configured to auto-capture.

### Verification and order confirmation

`verifyRazorpayPayment` validates the signed callback, reads `GET /payments/:id`, and checks the payment ID, provider order ID, integer amount, and INR currency. It returns success only when status is `captured`, returns false for `failed`, and raises `RAZORPAY_CAPTURE_PENDING` for `authorized`.

The callback route confirms the order and enqueues success notification and shipment only after captured evidence passes those checks and the current order/attempt are rechecked under transaction locks. Captured evidence that cannot safely fulfil the order is persisted for manual review instead of normal fulfilment.

### Current gaps and safeguards

- The verify route does not currently handle `RAZORPAY_CAPTURE_PENDING` as an explicit authorization state. A valid authorization may leave the attempt `created` and the order `processing`.
- The existing Admin payment reconciliation endpoint selects `creating`, `unknown`, and legacy unclassified attempts, not `created` authorized attempts. It has no authorization status or safe payment status refresh workflow.
- The signed webhook processor currently handles `payment.captured`, `order.paid`, and `payment.failed`. Other event types, including `payment.authorized`, are marked processed without a payment-state update.
- Webhook event IDs are deduplicated per environment; reused IDs with conflicting payload digests are quarantined. Captured payment handling matches exact provider order, environment, amount, and currency. These protections should be retained.
- Payment-attempt status is a string in Prisma, so `authorized` can be represented without an enum migration. `failureReason` can store a fixed, non-sensitive state explanation. Whether that is sufficient must be confirmed against all active-attempt queries and transitions during implementation.

## Required Test Mode account configuration

The staging owner should confirm in the Razorpay **Test Mode** account that automatic capture is enabled for the relevant payment methods and that the setting is effective for newly created Test orders. Use the current Dashboard controls and account documentation at execution time; this plan does not assume a particular Dashboard menu path or account capability.

Record owner-approved evidence showing:

1. The account/environment is Razorpay Test, not Live.
2. Automatic capture is enabled for the payment methods exercised.
3. A controlled Test authorization transitions to captured as expected without an application capture request.
4. The captured status and payment identifiers can be independently checked in Test Dashboard/provider records.

The application `RAZORPAY_CAPTURE_MODE=automatic` setting should be treated as an expected account policy for the attempt, not a request option or substitute for this evidence. Stop and seek a separate decision if account-side automatic capture cannot be demonstrated. Do not solve that failure by adding an application capture call under Option A.

## Target state behavior

All state changes must be guarded by exact attempt identity and transactional re-reads. Verify the provider/environment, provider order ID, payment ID, exact integer amount, INR currency, attempt/order relationship, and applicable callback/webhook evidence before mutating durable payment state.

| Provider evidence | Attempt/order behavior | Customer/fulfilment behavior |
|---|---|---|
| **Captured** | Persist the matched payment ID and paid attempt/order state atomically. If capture is confirmed but normal fulfilment is unsafe, use the existing manual-review recovery path. | Only a valid, safely fulfillable capture confirms the order and enqueues payment-success notification/shipment. Recovery-required cases must not create shipment work. |
| **Authorized** | Persist `authorized` (or an equally explicit existing-field state), fixed safe reason/code, provider payment ID, and verified identity only after exact evidence validation. Keep order payment status `processing`. Do not overwrite a paid attempt/order. | No paid/confirmed state, success notification, shipment, or customer-facing claim of payment success. Show in authorized Admin reconciliation view. |
| **Failed** | Record failed only for matching exact evidence and only if a captured/paid state has not already won. Preserve existing stock/coupon release rules and attempt-cycle checks. | No success notification or shipment. Existing failure notification semantics remain subject to the existing outbox behavior. |
| **Unknown / timeout / malformed response** | Keep the attempt unresolved (`unknown` where appropriate) using existing guards. Do not infer authorization, failure, or capture; do not retry a capture. Preserve signed webhook evidence for later exact reconciliation. | No paid/confirmed state, success notification, or shipment. Operator review required. |
| **Conflict / mismatch** | Quarantine or preserve conflict evidence without replacing an already recorded payment. Do not attach payment evidence by amount, customer, or timing alone. | No fulfillment or new success side effect. Require authorized reconciliation. |

### Webhook ordering and stale snapshots

- Process each signed webhook under the existing event-id/digest and transactional row-lock safeguards. Record supported authorization evidence explicitly; do not treat it as captured.
- A later captured event may advance an exact `authorized` or otherwise unresolved attempt to paid, provided all exact identity and amount checks pass and the order remains safely fulfillable.
- An authorization event arriving after a matching captured/paid event is stale for state-transition purposes. It must not downgrade the attempt/order, clear captured identifiers, reverse fulfilment, or enqueue failure work. Mark the event as handled/duplicate or retain a safe stale-evidence classification without changing paid state.
- A failed event arriving after a matching capture must likewise not downgrade paid state. A different payment ID or conflicting provider evidence is a conflict, not a last-write-wins update.
- A provider GET status response is a snapshot, not an ordering guarantee. After the network read, lock and re-read the current order and attempt before applying it. If the database already contains a matching captured state, a stale `authorized` response cannot overwrite it. If the states disagree in a way that cannot be ordered safely, retain conflict/unknown for review.
- Do not infer event ordering from arrival order alone. If reliable provider event timestamps are required to distinguish competing states, inspect and validate the signed timestamp field before relying on it; otherwise use monotonic state rules (captured is never downgraded) and preserve ambiguity for manual reconciliation.
- Duplicate webhook delivery must remain idempotent. Concurrent captured and authorized processing must serialize on the same order/attempt and yield a captured state if the valid capture is processed, regardless of which transaction reaches the lock first.

### Safe Admin visibility and recovery

Extend the existing payment reconciliation surface, gated by `paymentReconciliationEnabled`, to include `authorized` attempts and any unresolved attempts that need status review. Show safe order reference, attempt/status, environment, amount/currency, and timestamps; do not expose credentials or raw provider payloads.

Option A should not add an Admin capture, retry-capture, or force-paid control. Recovery is read-only status verification and exact signed webhook reprocessing where currently supported. A future status refresh should be an explicitly bounded GET for the exact recorded payment ID, followed by transactionally rechecking current state and exact order/attempt/amount/currency/environment before applying allowed monotonic transitions. A timeout or stale result must leave the attempt unresolved. If a verified capture conflicts with order state, use the existing captured-payment manual-review process; never force confirmation or shipment from the Admin UI.

## Schema and migration assessment

**No schema change is proposed.** `PaymentAttempt.status`, `failureReason`, `gatewayPaymentId`, `providerEnvironment`, `gatewayOrderId`, `amount`, and `currency` are existing fields and can represent the intended authorized state and exact evidence. The event evidence JSON already stores minimized webhook payment evidence.

Before implementation, audit every query that treats `creating`, `created`, `processing`, `unknown`, `failed`, and `paid` as active or terminal. Add `authorized` wherever it must block a new payment attempt or be visible to reconciliation; avoid broad status replacements that alter unrelated payment behavior. If a concrete invariant cannot be represented safely with the current string status and evidence fields, stop for a separate schema decision rather than creating a migration as part of this plan.

## Proposed implementation files

Application files, only after implementation approval:

- [`server/payment.js`](../server/payment.js) — Keep order creation without capture parameters and maintain captured-only verification; normalize authorized status evidence if needed. Do not add a capture API.
- [`server/payment-attempt-state.js`](../server/payment-attempt-state.js) — Add guarded authorization persistence/state helpers and ensure paid state cannot be downgraded by stale evidence.
- [`server/routes.js`](../server/routes.js) — Handle `RAZORPAY_CAPTURE_PENDING` explicitly; avoid changing the existing paid-success path; expose only safe authorization status behavior and ensure an authorized attempt blocks duplicate checkout attempts.
- [`server/razorpay-webhook.js`](../server/razorpay-webhook.js) — Process `payment.authorized` evidence and enforce monotonic captured-over-authorized state, stale-event handling, and conflict quarantine.
- [`server/admin-routes.js`](../server/admin-routes.js) — Include authorized attempts and provide only safe, permission-gated read/status refresh behavior if approved.
- [`src/AdminPayments.jsx`](../src/AdminPayments.jsx) — Display authorized/pending attempts and read-only recovery state; no capture/retry controls.
- [`server/payment.test.js`](../server/payment.test.js)
- [`server/payment-attempt-state.test.js`](../server/payment-attempt-state.test.js)
- [`server/payment-operations.test.js`](../server/payment-operations.test.js)
- [`server/razorpay-webhook.test.js`](../server/razorpay-webhook.test.js)
- [`server/payment-capture-recovery.test.js`](../server/payment-capture-recovery.test.js)
- Relevant payment route/Admin API tests and Admin UI tests, identified from existing test coverage before implementation.

Documentation to align after approved code changes:

- [`README.md`](../README.md) — Clarify provider-side auto-capture policy and that the app never calls capture.
- [`docs/production-configuration-checklist.md`](./production-configuration-checklist.md) — State Test/Live account capture settings must be independently verified and that `RAZORPAY_CAPTURE_MODE` does not set them.
- [`docs/production-security-readiness.md`](./production-security-readiness.md) — Update the F5 blocker only after evidence exists.
- [`docs/remaining-pre-staging-readiness-audit.md`](./remaining-pre-staging-readiness-audit.md) — Record implementation and staging evidence without claiming untested behavior.

No Prisma model or migration file is proposed.

## Minimum implementation sequence

1. **Freeze the invariant:** document and test that only matching captured evidence can produce paid/confirmed state or success side effects. Keep Option A free of capture POSTs and capture retries.
2. **Audit status semantics:** enumerate status filters/transitions across checkout, retry, failure, reconciliation, webhook, expiry/cleanup, and Admin. Confirm the existing string status supports `authorized` without schema work.
3. **Implement guarded state helpers:** persist exact authorized evidence without downgrading paid; include `authorized` in active-attempt blocking; keep unknown/conflict non-retryable.
4. **Implement webhook transitions:** support authorization evidence and monotonic stale-event behavior while preserving event-id/digest deduplication, row locks, exact matching, and existing captured recovery.
5. **Implement callback behavior:** explicitly represent authorized verification results. Keep the existing captured-only success transaction. Ensure a late authorized status read cannot regress a captured webhook update.
6. **Expose safe Admin review:** show authorized/unresolved state under existing permission; add only read/status recovery if approved. No capture, retry, force-paid, or shipment controls.
7. **Add offline regressions and lint:** run focused payment, webhook, route, recovery, and Admin tests with fake DB/provider clients; lint all changed JavaScript/JSX.
8. **Run isolated Test Mode staging verification:** only after database identity, marker, migrations, webhook URL, and account-side Test auto-capture setting have been independently confirmed.
9. **Update readiness evidence:** close only the code portion after tests pass. Leave provider-account, staging, and Live requirements open until verified.

## Focused offline/mock test plan

All provider calls in automated tests must be mocked; no Razorpay network access.

1. Order creation POST body contains only the current order fields and does not contain capture/auto-capture overrides.
2. Captured status with exact payment/order/amount/INR/environment confirms once and enqueues the expected success follow-ups.
3. Authorized status records/returns authorized state, keeps order unpaid/processing, blocks a new attempt, and creates no success or shipment event.
4. Failed status records only after matching exact evidence and does not overwrite paid state.
5. Unknown network timeout, provider 5xx, malformed payload, or read conflict remains unresolved and does not trigger a capture call or automatic retry.
6. Duplicate authorized/captured/failed webhook event IDs are idempotent; same event ID with a different digest remains quarantined.
7. `payment.authorized` before `payment.captured` advances monotonically; a stale authorization after capture cannot downgrade payment.
8. A stale authorized GET response racing a captured webhook cannot change the paid order/attempt after transactional re-read.
9. Concurrent authorization and capture webhook processing serializes correctly and never produces a final state other than verified captured when the capture evidence is valid.
10. Different payment ID, provider order ID, amount, currency, environment, or attempt/order relationship becomes conflict and cannot confirm or fulfil.
11. Captured evidence on an unsafe/cancelled/unfulfillable order uses existing manual-review recovery, does not create shipment work, and remains idempotent under duplicate/concurrent delivery.
12. Admin reconciliation requires authentication and `paymentReconciliationEnabled`, includes authorized attempts with safe fields, and offers no capture/retry/force-paid mutation.
13. Existing mock payment behavior, failure handling, unknown-outcome protections, and payment-environment checks remain unchanged.

Candidate suites are listed above; add route/Admin test files only where the current suites do not cover the new contract.

## Isolated Razorpay Test Mode staging checklist

Preconditions:

- Use the already-configured Razorpay Test credentials only; do not repeat setup or print secrets.
- Independently verify the isolated staging database identity, required migrations, and `PaymentDataEnvironment=test` marker before payment calls.
- Confirm the staging webhook endpoint, signature secret pairing, and event subscriptions through the approved owner workflow.
- Have the staging owner confirm Test Mode account-side automatic capture is enabled for the payment methods being tested.
- Use synthetic customer/order records and ensure staging cannot contact Live endpoints or trigger real fulfilment.

Verification:

1. Create a synthetic online order and confirm the provider order request has no capture setting override (test evidence should come from mocked contract tests, not captured credentials).
2. Complete a Test payment and independently verify in provider Test records that the payment reaches captured under account-side automatic capture.
3. Confirm UVS Prime records paid/confirmed only after matching captured evidence and creates exactly the intended outbox follow-ups.
4. Deliver the matching signed captured webhook before and after the browser verification callback; confirm one paid state and no duplicate fulfilment.
5. Exercise authorization-only evidence in a controlled Test scenario if available. Confirm it remains unpaid/processing and visible to the authorized Admin reviewer; verify no success notification or shipment.
6. Exercise an authorized webhook arriving after captured evidence and verify it cannot downgrade paid state.
7. Exercise verified failed status; verify no paid state or success shipment and confirm existing failure/stock behavior.
8. With a controlled test harness or approved network fault, simulate a lost status-read response. Verify unknown remains unresolved, no capture/retry occurs, and a later exact webhook/status observation can be reconciled safely.
9. Verify duplicate webhook delivery, conflicting event evidence, wrong amount/currency, and wrong environment do not alter the valid recorded payment.
10. Verify Admin permissions, safe displayed fields, and absence of capture/retry/force-paid controls.

Evidence:

- Staging build/version and test window approval.
- Confirmation of Test Mode and account-side automatic capture setting, with credentials and sensitive identifiers redacted.
- Synthetic order/attempt reference and redacted provider status evidence tying payment ID to provider order ID, amount, INR, and captured state.
- Redacted webhook delivery/duplicate results and final application state.
- Admin permission and safe-field review results.
- Focused test/lint output and any explicitly Not tested cases.

Do not include API keys, webhook secrets, full customer data, raw payloads, or unredacted payment identifiers in evidence. Stop if the Test account does not auto-capture or behavior is ambiguous; do not compensate with application capture or Live testing.

## Assumptions and unresolved decisions

- The approved Option A decision selects account-side automatic capture and excludes application capture calls/retries. This plan assumes that policy remains in effect.
- Razorpay Test Mode can be configured to auto-capture for the payment methods UVS Prime intends to test. This is not established by code inspection and must be confirmed by the account owner.
- The exact webhook event payload and timing for `payment.authorized` are not verified here. Implementation must validate signed event evidence and must not rely on arrival order alone.
- The repository has an `authorized`-handling gap; how long to retain an authorized attempt and whether to provide an Admin-triggered read-only status refresh requires a bounded operational decision. It must not become an automatic capture/retry.
- Existing state fields appear adequate, but every active-attempt query, cleanup path, and Admin summary must be audited before finalizing no-schema scope.
- Provider GET status can be stale and provider acceptance can be observed after a local timeout. The application cannot guarantee exactly-once capture or infer settlement from authorization. Option A mitigates duplicate capture by not issuing capture requests; it does not guarantee account-side provider behavior.
- No Live Dashboard change, Live credential validation, Live payment, deployment, database access, or Razorpay request is authorized by this plan.
