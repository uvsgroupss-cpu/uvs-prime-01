# Notification Delivery Architecture

## 1. Purpose and scope

This document describes a proposed target architecture for reliable, idempotent, independently retryable notification delivery. It is an architecture proposal only; none of the model, worker, or migration details below are implemented by this document.

Version 1 covers order lifecycle notifications through four independent channels:

- Email
- WhatsApp
- Browser inbox
- Browser push

Payment success and failure messages are included as order notifications. Payment processing itself is not part of this design. Account-level and general system notifications are deferred.

The design aims to prevent duplicate sends where the system has evidence to do so, retry only confirmed transient non-acceptance, and quarantine ambiguous external outcomes for reconciliation. Exactly-once delivery to an external provider or customer is not claimed.

## 2. Current architecture and confirmed weaknesses

The current system includes `PaymentOutboxEvent`, `WebhookEvent`, and `BrowserNotification`, along with email, WhatsApp, and browser notification dispatchers. Payment outbox events coordinate payment-related follow-up work. Other lifecycle sources can dispatch notifications directly.

The confirmed weaknesses that motivate this proposal are:

- Outbox processing can treat a resolved callback as success without classifying channel outcomes.
- Email, WhatsApp, browser inbox, and browser push outcomes are not independently persisted as durable delivery records.
- Channel results cannot reliably be retried independently without risking resending channels that already succeeded.
- Existing deduplication claims do not consistently distinguish a completed delivery from an ambiguous or failed attempt.
- Inbox persistence and browser push delivery represent different outcomes but are not independently tracked.
- A provider may accept a request while the application loses the response; blindly retrying such an outcome can duplicate a notification.

These are architectural motivations, not a statement that all provider behavior or runtime conditions have been verified.

## 3. Approved owner decisions

The following decisions are approved:

1. **Scope:** Version 1 covers order lifecycle notifications through email, WhatsApp, browser inbox, and browser push. Payment success/failure notifications are order notifications, not payment-processing work. Account and general system notifications are deferred.
2. **Order deletion:** Notification delivery history must survive order deletion. The proposed delivery model uses nullable `orderId` with `onDelete: SetNull` and preserves immutable `orderReference`.
3. **Retention:** Retain delivery history for 12 months. Do not implement automatic cleanup now. A separate future cleanup task requires approval.
4. **Retry:** Allow at most five conservative durable call-start slots per delivery. Worker claims and attempt reservations do not consume slots; writing a durable call-start marker consumes one slot, even if a crash occurs before the provider is invoked. Never exceed five slots. Retry only confirmed transient failures for which the provider confirms non-acceptance and a slot remains. Five confirmed unsuccessful retryable invocations lead to `retry_exhausted`. If uncertain invocation slots exhaust the budget, retain the delivery as `unknown` and require manual reconciliation.
5. **Ambiguous outcome:** Never automatically retry `unknown` without verified provider idempotency or confirmed non-delivery; require manual reconciliation while the outcome remains uncertain.
6. **Channel identity:** Store one durable delivery record per logical notification and channel. Use `(environmentKey, logicalEventKey, channel)` as the proposed unique identity.
7. **Payment attempt reference:** Store optional `attemptReference` as a scalar; do not add a `PaymentAttempt` foreign key initially.
8. **Browser inbox:** Prefer an optional unique `deliveryId` relation on `BrowserNotification`. Create the inbox row and mark its delivery delivered in the same transaction. Browser push remains a separate channel.
9. **Existing responsibilities:** `PaymentOutboxEvent` remains an event trigger/coordinator during migration; `WebhookEvent` remains inbound event deduplication; `BrowserNotification` remains the user-facing inbox record.
10. **Cutover:** Do not blindly replay legacy claims and do not allow old and new dispatchers to send the same logical event/channel concurrently.
11. **Shipment exclusion:** Shipment creation and shipment retry behavior are outside this architecture.

## 4. Proposed target data model

All model and field definitions in this section are **proposals**, not implemented facts. The schema requires technical review and a migration plan before implementation.

### Proposed enums

```prisma
enum NotificationDeliveryChannel {
  email
  whatsapp
  browser_inbox
  browser_push
}

enum NotificationDeliveryStatus {
  pending
  processing
  delivered
  retryable_failed
  permanently_failed
  retry_exhausted
  unknown
  suppressed
}

enum NotificationDeliveryAttemptOutcome {
  pending
  delivered
  retryable_failed
  permanently_failed
  unknown
}

enum NotificationInvocationState {
  reserved
  invocation_confirmed
  invocation_uncertain
}
```

### Proposed `NotificationDelivery`

```prisma
model NotificationDelivery {
  id                    String                      @id @default(cuid())
  environmentKey        String                      @db.VarChar(40)
  logicalEventKey       String                      @db.VarChar(240)
  channel               NotificationDeliveryChannel
  eventType             String                      @db.VarChar(80)
  orderId               String?
  orderReference        String                      @db.VarChar(80)
  attemptReference      String?                     @db.VarChar(80)
  status                NotificationDeliveryStatus  @default(pending)
  invocationSlotsUsed   Int                         @default(0)
  availableAt           DateTime                    @default(now())
  lockedAt              DateTime?
  leaseToken            String?                     @db.Uuid
  deliveredAt           DateTime?
  lastErrorCode         String?                     @db.VarChar(80)
  resolutionCode        String?                     @db.VarChar(80)
  reconciledAt          DateTime?
  createdAt             DateTime                    @default(now())
  updatedAt             DateTime                    @updatedAt

  order                 Order?                      @relation(fields: [orderId], references: [id], onDelete: SetNull)
  attemptsHistory       NotificationDeliveryAttempt[]
  browserNotification  BrowserNotification?

  @@unique([environmentKey, logicalEventKey, channel])
  @@index([status, availableAt])
  @@index([orderReference, createdAt])
}
```

`orderReference` is the immutable historical identifier retained when `orderId` is set to null after order deletion. It should contain an internal, non-PII reference, not an order recipient or message detail.

`attemptReference` is an optional historical scalar and intentionally has no direct `PaymentAttempt` foreign key.

### Proposed `NotificationDeliveryAttempt`

```prisma
model NotificationDeliveryAttempt {
  id                    String                              @id @default(cuid())
  deliveryId            String
  attemptNumber          Int
  invocationState        NotificationInvocationState        @default(reserved)
  outcome                NotificationDeliveryAttemptOutcome @default(pending)
  reservedAt             DateTime                            @default(now())
  providerCallStartedAt  DateTime?
  invocationConfirmedAt  DateTime?
  finishedAt             DateTime?
  errorCode              String?                             @db.VarChar(80)
  providerMessageId      String?                             @db.VarChar(200)
  delivery               NotificationDelivery                @relation(fields: [deliveryId], references: [id], onDelete: Cascade)

  @@unique([deliveryId, attemptNumber])
  @@index([deliveryId, reservedAt])
}
```

An attempt-history row begins as a **reservation** (`invocationState = reserved`). Reservations and worker claims do not count as provider invocations. Immediately before calling the provider, durably set `providerCallStartedAt`, change the invocation state to `invocation_uncertain` (meaning the call may occur or may have occurred), and increment `invocationSlotsUsed` atomically. Commit that short transaction, then invoke the provider. When the worker can durably establish that it entered the provider call, record `invocation_confirmed` and `invocationConfirmedAt`; record the confirmed provider outcome separately in `outcome`.

The database cannot prove that the external call happened merely because the marker was committed. A crash between committing the marker and actually invoking the provider leaves an `invocation_uncertain` attempt. Treat its delivery as `unknown` and do not automatically retry without verified provider idempotency or confirmed non-delivery. This conservative accounting may consume one of the five allowed invocation slots even if the external call never happened.

The owner-approved limit is at most five conservative durable call-start slots per delivery. Since a process crash can prevent exact invocation counting, `invocationSlotsUsed` is an upper-bound budget: each provider invocation must have a prior durable slot, and no more than five slots may be opened. Therefore actual calls cannot exceed five, but the system may stop with fewer than five actual calls if uncertain slots consumed the budget. Do not describe this counter as an exact count of provider invocations.

### Proposed browser relation

Add these optional fields to `BrowserNotification`:

```prisma
deliveryId String?               @unique
delivery   NotificationDelivery? @relation(fields: [deliveryId], references: [id], onDelete: SetNull)
```

The inverse `Order.notificationDeliveries` relation and any required Prisma relation annotations must be added during schema implementation review. This proposal is not a complete replacement for the existing models.

### Field ownership

- The parent delivery holds the current state, retry eligibility time, current lease, bounded last error code, and final/reconciliation metadata.
- Attempt history holds each invocation’s start marker, outcome, sanitized error code, and provider message identifier if available.
- The parent `invocationSlotsUsed` value is a denormalized conservative budget counter for enforcing the five-call-start-slot maximum; it is not an exact count of calls. Attempt records provide the auditable history and distinguish confirmed from uncertain invocation.
- The owner-approved limit is five conservative call-start slots per delivery. The implementation mechanism remains unresolved: snapshot `maxAttempts` on each delivery or use centrally configured worker policy. This is an owner decision required before implementation.
- A provider message identifier is optional and may be stored only if the provider returns a safe, useful identifier. Availability is unverified.

## 5. Delivery states and transitions

| State | Meaning | Automatic behavior |
|---|---|---|
| `pending` | Delivery is queued and eligible at `availableAt`. | Claim when due. |
| `processing` | A worker holds a current lease. | No other worker may process it while the lease is valid. |
| `delivered` | The channel’s explicit success condition was durably recorded. | Terminal; do not resend. |
| `retryable_failed` | Provider confirmed non-acceptance and the failure is transient. | Retry after backoff if fewer than five invocations have occurred. |
| `permanently_failed` | A confirmed permanent rejection or non-retryable configuration/policy condition. | Terminal for automatic processing; retain for review. |
| `retry_exhausted` | Five unsuccessful provider invocations have occurred. | Terminal for automatic retry; retain for manual review. |
| `unknown` | Acceptance or non-acceptance cannot be established. | No automatic retry absent verified idempotency or confirmed non-delivery. |
| `suppressed` | The delivery was intentionally not sent, such as a preview/mock no-send outcome. | Terminal; not a delivery success. |

Expected transitions:

- `pending` → `processing`
- `retryable_failed` → `processing` when due and below the invocation limit
- `processing` → `delivered`, `retryable_failed`, `permanently_failed`, `retry_exhausted`, `unknown`, or `suppressed`
- `retryable_failed` → `retry_exhausted` when the fifth invocation fails
- `unknown` → an explicitly reconciled result only through an authorized, audited resolution path

`delivered`, `permanently_failed`, `retry_exhausted`, and `suppressed` are terminal for automatic processing. `unknown` is not automatically retried and requires reconciliation. Application-level transition guards and, if approved, database constraints must enforce consistency between status and timestamps.

## 6. Retry and idempotency rules

1. The owner-approved maximum is five conservative durable call-start slots per delivery. Claims and reservations do not consume slots. A durable call-start marker consumes one slot, even if a crash occurs before the external call is actually made. Never exceed five slots.
2. Retry a confirmed transient failure only when the provider confirms non-acceptance and a call-start slot remains.
3. Use bounded exponential backoff with jitter. The exact base delay, cap, and jitter range require worker-policy specification before implementation.
4. Five confirmed unsuccessful retryable provider invocations result in `retry_exhausted`; retain the delivery and its attempt history for manual review. If uncertain invocation slots consume the remaining budget, keep the delivery `unknown`, not `retry_exhausted`.
5. Do not automatically invoke the provider again while the outcome remains `unknown`; manual reconciliation is required. Resolve `unknown` only with verified provider idempotency for the same stable key or confirmed non-delivery.
6. Never resend a `delivered` channel because another channel failed.
7. Enqueue with the same stable identity on duplicate source events; the unique constraint must return the existing delivery rather than create another.
8. A mock or preview result is not external delivery. Classify intentional no-send outcomes as `suppressed`, not `delivered`.
9. Do not claim exactly-once delivery. Local uniqueness prevents duplicate delivery records; provider behavior may still be ambiguous.

## 7. Worker concurrency and lease handling

- Claim due deliveries in a short database transaction using either `SELECT ... FOR UPDATE SKIP LOCKED` for a batch or a conditional atomic update for individual rows.
- A successful claim sets `processing`, `lockedAt`, and a fresh random `leaseToken`. Only the worker that acquired the row may proceed.
- Reserve an attempt-history row before sending; reservation and worker claim do not consume an invocation slot. Immediately before calling the provider, durably write the call-start marker, mark the invocation uncertain, and increment `invocationSlotsUsed` in a short transaction. Commit before the call. After the worker can establish it entered the provider call, persist `invocation_confirmed` separately from the provider outcome.
- Never hold a database transaction open during an external provider call.
- Every result update must be conditional on the delivery ID, expected state, and matching lease token. A stale worker cannot overwrite a newer worker’s result.
- If a lease expires while only a reservation exists and no provider-call-start marker exists, the reservation can be abandoned and work may return to eligibility; it does not consume an invocation slot.
- If the marker exists but invocation was not durably confirmed, classify the invocation as uncertain and the delivery as `unknown`; the marker-to-call crash gap may consume a slot even if no external call occurred.
- A durably confirmed invocation with no confirmed provider outcome also becomes `unknown` after lease expiry. Do not infer non-acceptance from a worker timeout or process crash.
- A late response from a stale worker must not overwrite current state. Preserve it for an explicit reconciliation process if useful.
- Lease expiration is not proof that the original worker or provider request stopped.

## 8. Provider limitations and reconciliation

Provider capabilities below are deliberately not assumed:

- **Resend email:** Existing idempotency-key and reconciliation/status-lookup capabilities are unverified. Verify official documentation and authorized account behavior before using them to authorize automatic retry of ambiguous requests.
- **WhatsApp:** The current implementation is mock-only. Future live provider acceptance semantics, idempotency, status callbacks, and lookup capabilities are unverified.
- **Browser push:** The current implementation is mock-only. Future live provider acceptance semantics, idempotency, status callbacks, and lookup capabilities are unverified.

An HTTP or provider acceptance response is not proof that a customer read or received the notification. If a provider may have accepted a message but the application did not durably record the result, set `unknown` and require reconciliation rather than blind resend.

Manual reconciliation must use an authorized role, record an auditable resolution code and time, and avoid storing raw provider responses or customer data. Which roles may resolve unknown deliveries and the applicable service level are unresolved owner decisions.

## 9. Transactional enqueueing and migration strategy

### Target behavior

Direct lifecycle sources should eventually enqueue the relevant channel delivery records in the same transaction as the lifecycle state changes that create the notification intent. This avoids losing notification intent if a process crashes after committing the business state but before enqueueing the delivery.

`PaymentOutboxEvent` remains an event trigger/coordinator during migration. It should ensure channel delivery records exist idempotently; it must not independently send the same channel while the new worker also sends it.

`WebhookEvent` remains responsible for inbound event deduplication. It is not a delivery ledger.

`BrowserNotification` remains the user-facing inbox record. Its creation and the `browser_inbox` delivery’s transition to `delivered` should be one transaction. `browser_push` is separately tracked and must not be inferred from inbox success.

### Cutover

1. Add the proposed schema only after schema review and migration approval.
2. Implement idempotent enqueueing and delivery workers using fakes and database-free tests before enabling sends.
3. Migrate one event source/channel at a time.
4. For each cutover, disable the old direct send before enabling the delivery worker for that same event/channel; never run both send paths concurrently.
5. Preserve existing inbound webhook deduplication behavior.
6. Do not replay legacy claims blindly. Existing claims may represent successful delivery, failed delivery, or ambiguous processing. Classify only with reliable evidence; otherwise leave for review or represent as `unknown`.
7. Retire old dispatch paths only after confirming each source/channel has a single active sender.

Shipment creation and shipment retry behavior must remain entirely outside this migration.

## 10. Privacy, audit, and retention

- Store only internal event identifiers, channel/state metadata, timestamps, bounded allow-listed error codes, and provider message IDs where safe and available.
- Do not store secrets, tokens, authorization headers, raw provider payloads, complete message bodies, or unnecessary customer PII in delivery or attempt rows.
- Use `orderReference` as an immutable, non-PII historical identifier. On order deletion, set `orderId` to null and preserve that reference.
- Manual resolution requires role-based access control and an audit record of actor, time, and bounded resolution category. The implementation and approved resolver roles remain undecided.
- Retain notification delivery history for 12 months.
- Do not implement automatic deletion or cleanup as part of this architecture work. Automatic cleanup and any associated anonymization must be a separate future task requiring approval.
- Retention handling for linked attempt history and browser inbox rows must be specified consistently before implementing cleanup. The present policy does not itself authorize deletion.

## 11. Risks and failure scenarios

| Scenario | Required handling |
|---|---|
| Provider confirms transient rejection | Record the attempt; schedule bounded retry if fewer than five invocations have occurred. |
| Provider permanently rejects or configuration is invalid | Mark `permanently_failed`; do not retry automatically. |
| Intentional preview/mock no-send | Mark `suppressed`; do not claim delivery. |
| Provider accepts but response is lost | Mark `unknown`; do not automatically resend without verified idempotency or confirmed non-delivery. |
| Worker crashes before claim | Leave `pending`. |
| Worker crashes after claim but before invocation marker | After lease expiry, safely make eligible again; claims do not consume invocation attempts. |
| Worker crashes after invocation may have started | Mark `unknown`; do not assume non-acceptance. |
| Success response received, then worker crashes before persisting | Treat expired work as `unknown`; reconcile before any retry. |
| Stale worker returns after lease expiry | Reject its state update unless its lease token remains current; route any late evidence to reconciliation. |
| Email succeeds but WhatsApp fails | Keep email `delivered`; retry or reconcile only the WhatsApp delivery according to its own outcome. |
| Duplicate lifecycle source event arrives | Reuse the same `(environmentKey, logicalEventKey, channel)` rows; delivered rows are not resent. |
| Order is deleted | Set nullable `orderId` to null, preserve `orderReference`, and retain delivery history for the approved period. |
| Two workers target the same delivery | Row-lock/conditional claim allows one lease owner; token fencing prevents stale writes. |

The design reduces duplicates but cannot guarantee exactly-once external delivery without verified provider support.

## 12. Remaining owner decisions

These items remain unresolved and must not be inferred:

1. Whether environments use separate databases or share a database.
2. Whether tenant scope is required. No tenant scope is invented by this proposal.
3. Which roles may resolve `unknown` deliveries manually.
4. Manual reconciliation SLA and escalation policy.
5. Verified provider idempotency and status-lookup capabilities for Resend and any future live WhatsApp or browser-push provider.
6. Exact bounded-backoff base, cap, and jitter parameters.
7. The detailed implementation of 12-month retention, cleanup, and anonymization. Cleanup is a future task requiring separate approval.

The owner-approved maximum is five conservative call-start slots per delivery. The implementation mechanism remains unresolved: either snapshot `maxAttempts` on each delivery or use centrally configured worker policy. This is an explicit owner decision required before implementation.

Shared database/tenant assumptions remain unresolved. `environmentKey` is included in the proposed unique identity so the implementation can enforce an approved environment scope; its canonical values and operational source must be decided before implementation.

## 13. Implementation phases

1. Resolve the remaining owner decisions, including environment/tenant scope and manual reconciliation authority.
2. Verify provider capabilities using official documentation and authorized account access; do not enable ambiguous automatic retries without verified support.
3. Review the proposed enums, constraints, relation deletion behavior, indexes, and retention implications.
4. Obtain approval for a schema migration; define transactional enqueue paths and avoid a dual-dispatch period.
5. Implement delivery persistence, idempotent enqueueing, worker leases, attempt recording, bounded retry, and unknown-state reconciliation.
6. Add tests for duplicate enqueueing, independent channel outcomes, five actual invocations, backoff, concurrency fencing, crash recovery, browser inbox transactionality, and no retry of ambiguous sends.
7. Migrate source/channel pairs in a controlled cutover and monitor failures, exhausted deliveries, unknown outcomes, and duplicate indicators.
8. Treat automatic retention cleanup as a separate approved task after operational and privacy requirements are defined.

## 14. Explicit out-of-scope items

- Shipment creation, shipment delivery, shipment retry behavior, and shipment idempotency.
- Changes to payment processing, authentication, checkout, or order business logic.
- Schema or application implementation as part of this document.
- Automatic cleanup or deletion of delivery history.
- Account-level and general system notifications in version 1.
- Assumptions that any provider supports idempotency, message lookup, or customer receipt confirmation.
