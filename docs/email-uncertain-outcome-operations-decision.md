# UVS Prime Email Uncertain-Outcome Operations Decision

**Status:** Decision-only review; no application, retry, schema, or provider behavior changed.  
**Finding:** F3 in [remaining-pre-staging-readiness-audit.md](./remaining-pre-staging-readiness-audit.md).  
**Safety:** No `.env` file was read. No email was sent. No provider, database, or running service was contacted.

## Findings

### Provider result classification

`server/email.js` reports a successful HTTP response as `delivered: true` and `confirmed_success`. It classifies:

- Provider HTTP 4xx rejection as `confirmed_unsuccessful` with `EMAIL_PROVIDER_REJECTED`.
- Provider HTTP 5xx as `unknown` with `EMAIL_PROVIDER_OUTCOME_UNKNOWN`.
- Network exceptions/timeouts as `unknown` with `EMAIL_PROVIDER_OUTCOME_UNKNOWN`.
- Production Resend selected but missing delivery configuration as `confirmed_unsuccessful` with `EMAIL_DELIVERY_NOT_CONFIGURED`.
- Mock/non-production preview as `preview: true`; no real message is sent.

Any HTTP-success response is treated as confirmed success by the current code. This audit did not contact Resend or verify provider-side delivery semantics.

`server/order-emails.js` normalizes provider results and returns a per-channel result. It releases the email deduplication claim for confirmed unsuccessful results, allowing the existing retry process to attempt delivery again; for unknown results it keeps the claim and returns an unknown outcome. `server/provider-outcomes.js` defaults unrecognized/ambiguous values and thrown errors to unknown.

### Outbox persistence and retry behavior

The shared `PaymentOutboxEvent` flow in `server/payment-outbox.js` currently behaves as follows:

| Result | Persisted outbox behavior | Automatic retry |
|---|---|---|
| Confirmed email success | Event is marked `processed`, with `processedAt` set and lease cleared. | No. |
| Confirmed unsuccessful email | Event returns to `pending`, stores `EMAIL_DELIVERY_FAILED`, clears lease, and receives exponential backoff capped at one hour. | Yes, under the existing at-least-once policy. |
| Thrown/other retryable follow-up failure | Event returns to `pending`, stores the provided error code or `SIDE_EFFECT_FAILED`, clears lease, and receives exponential backoff. | Yes. |
| Unknown email outcome | Event is persisted as `unknown`, `lastErrorCode=EMAIL_OUTCOME_UNKNOWN`, with no `processedAt` and no active lease. | No. The claim query selects only due `pending` events and expired `processing` leases, not `unknown`. |
| Mock email preview | Event is persisted as `preview`, `lastErrorCode=EMAIL_PREVIEW_ONLY`, with no `processedAt` and no active lease. | No. |

`attempts` is incremented when an event is claimed, including the attempt that discovers the unknown outcome. Failure of the quarantine database update retains the processing lease and retries persistence locally; it does not dispatch the email again in that loop. Tests in `server/payment-outbox.test.js` cover confirmed failure scheduling, unknown quarantine/no second notification on a subsequent process call, and retaining the lease until quarantine persistence succeeds. `server/email.test.js` covers HTTP rejection, HTTP 5xx, and a lost network response. These are offline tests; they were inspected, not rerun for this documentation task.

The notification event contains email, WhatsApp, and browser channels. Confirmed email failure returns the shared event to `pending`, so the overall at-least-once event can repeat other channels that already succeeded. The outbox does not persist per-channel delivery outcomes. Unknown email outcomes are parked after channel dispatch, but the outbox does not preserve a complete channel-by-channel record for operator use.

### Current operator capability

No email-outbox operator review capability was found:

- `server/admin-routes.js` exposes payment attempt/webhook reconciliation, but no `PaymentOutboxEvent` inspection endpoint.
- `src/AdminPayments.jsx` displays payment reconciliation information, not email delivery outcomes.
- The persisted outbox has identifiers, event type/state, attempt count, timestamps, and `lastErrorCode`, but no provider message ID or durable provider evidence.
- The existing `unknown` log line asks for reconciliation; it does not provide an operator workflow, evidence attachment, audit record, or safe resolution action.

Therefore, an operator currently cannot inspect or resolve an unknown email delivery safely through the application. Provider evidence access would be a separate authorized operational activity; this review did not use it.

## Decision recommendation

Implement a **read-only review queue first**, with no resend or delivery-state mutation. Keep unknown events parked until the evidence-based resolution policy and audit design are approved. Do not mark an event delivered merely because it was submitted, and do not resend merely because the event is unknown.

### Minimum read-only UI/API requirements

1. Add a dedicated, read-only admin endpoint that lists only unresolved email outcome records, with pagination and bounded retention/window filters. Do not reuse webhook reprocessing endpoints.
2. Gate access behind a specific least-privilege permission, separately auditable from ordinary admin access. Follow existing API authorization patterns without assuming every administrator should see delivery operations.
3. Return only necessary metadata: outbox event ID, related order number/ID, event type, current status, attempts, creation/update timestamps, `lastErrorCode`, and whether the record is preview/unknown. Do not return message HTML/text, reset tokens, provider credentials, raw provider payloads, or unrelated customer details.
4. Make the UI explicitly label unknown as “delivery may have occurred; do not resend without verified evidence.” Show `preview` separately as “not delivered; preview only” and never conflate it with provider-uncertain delivery. Provide a safe link/reference for the authorized operator to consult the approved provider evidence channel, without exposing credentials or creating a provider integration.
5. Capture review activity in an auditable record if/when write actions are approved. Record actor, timestamp, event, evidence reference, decision, and rationale; do not put message bodies or secrets in audit metadata.
6. Make no state-changing action available in the initial read-only phase. The existing outbox scheduler must continue excluding `unknown` rows.

### Requirements before any resolution or retry control

Any future state-changing workflow needs separate approval and design before implementation:

- A provider-confirmed delivered result may be recorded as resolved without sending again, but the state transition and audit semantics must be explicitly specified.
- Provider evidence that delivery was rejected/not accepted must not automatically replay the entire shared outbox: doing so may resend email and repeat successful WhatsApp/browser notifications. A safe resend design needs persisted per-channel outcomes or an email-only delivery operation, idempotency/deduplication behavior, explicit operator confirmation, and a durable audit record.
- If provider evidence is inconclusive, leave the event parked as unknown and escalate. Do not convert uncertainty into a retry.
- Preserve existing automatic retry behavior for confirmed unsuccessful outcomes unless separately reviewed; this decision does not change it.

## Approval boundary and implementation plan

Explicit approval is required before adding even the read-only admin route/UI because it adds a privileged operational surface. Separate explicit approval is required before any resolution, replay, or resend action because it changes side-effect behavior and can cause duplicate customer notifications.

After approval, implement in a bounded sequence:

1. Confirm the operator role/permission and read-only review fields.
2. Add focused endpoint authorization, redaction, pagination, and outbox-selection tests.
3. Add a UI that labels unknown/preview states and exposes metadata only.
4. Verify that reads never claim, mutate, or enqueue events and that unknown events remain excluded from automatic scheduling.
5. Do not implement resend or mutation as part of the read-only phase.
6. Design any later resolution/retry feature independently, including per-channel recording, audit evidence, and duplicate-side-effect tests.

No code changes or tests were run for this documentation-only decision. This recommendation does not claim production readiness or guarantee provider delivery.
