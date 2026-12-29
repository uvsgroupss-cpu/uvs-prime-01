# UVS Prime Worker Lease-Uncertainty Decision

**Status:** Approved durable-marker and manual-review policy implemented.  
**Finding:** F7 in [remaining-pre-staging-readiness-audit.md](./remaining-pre-staging-readiness-audit.md).  
**Schema:** Uses the existing `PaymentOutboxEvent.status` string; no Prisma schema or migration change.

## Implemented policy

After an eligible event is claimed, the worker conditionally changes its status from `processing` to `side_effect_started` using the current lock token. It invokes no notification or shipment action unless that update affects exactly one row. If the marker write fails or cannot be confirmed, no provider action starts.

Only `pending`, `retry_pending`, and stale `processing` rows are claimable. `side_effect_started` rows are never automatically reclaimed, including after a worker restart. Confirmed retryable failures use the distinct `retry_pending` status, not ordinary `pending`; this preserves the existing retry delay while preventing a marked event from being mistaken for unstarted work. Unknown results transition to `unknown` when the owner-token update succeeds.

Heartbeat exceptions immediately set local ownership uncertainty. A later heartbeat clears uncertainty only when the database confirms the same lock token still owns the marked event. Zero updated rows means ownership is lost. Notification channel senders, Shiprocket requests, and shipment-triggered notifications check the lease guard before starting. A call already in flight is not cancelled. If uncertainty persists or the owner is lost, the event remains marked and no completion or retry is written. A confirmed provider success received after ownership loss emits an error-level, sanitized reconciliation log.

The existing `/admin/email-outcome-review` contract is retained. The Admin Payments screen now uses the additive read-only `/admin/outbox-manual-review` endpoint. It uses the same reconciliation permission, 90-day window, pagination limits, and stable ordering, and returns only event ID, event category/type, creation time, an allowlisted safe error code, and the fixed `Manual review required` label. It includes unknown notification/shipment outcomes and stale `side_effect_started` notification/shipment events. No mutation controls or endpoint were added.

## Compatibility and operational behavior

- Events failing before the durable marker can still be reclaimed as stale `processing`; no provider side effect begins before the marker is confirmed.
- Confirmed retryable provider failures continue with the existing delay under `retry_pending`; an unknown/ambiguous result is parked and excluded from claims.
- Deploy the API and Worker from the same version so a Worker understands `retry_pending`; older Worker code only claims ordinary `pending` work.
- A crash after writing `side_effect_started` but before calling the provider parks work that may never have run. This conservative false-positive requires manual review.
- A database timeout during the marker write can leave the row either `processing` or marked, but no provider call is started. Only the former can later be reclaimed.
- The marker and lock token do not cancel or fence a provider request already in flight. If a provider accepts an action but its response is lost, the system cannot determine the external outcome without verified provider idempotency or a reliable provider-side status lookup. The event stays parked; do not replay it without independent evidence.
- The design preserves at-least-once delivery for confirmed retryable failures; it does not promise exactly-once provider effects.

## Focused offline verification

`node --test server/payment-outbox.test.js server/notifications.test.js server/order-emails.test.js server/whatsapp.test.js server/shipping.test.js server/admin-email-outcomes.test.js` passed **51/51 tests**. The focused Admin Payments Playwright test passed **1/1 using installed Edge**; the initial Chromium launch could not run because Playwright Chromium was not installed. Oxlint passed on every changed JavaScript/JSX file. These fake-client and mocked-provider checks cover marker success/failure/zero rows, transient and repeated heartbeat errors, blocked follow-on actions, stale marker behavior after restart, confirmed retry, unknown outcomes, stale-owner completion/retry protection, notification fan-out, Shiprocket call gating, and the authorized safe review queue. They do not prove live database lease timing or provider behavior.

Staging-only verification requires an isolated, approved test environment to confirm lease behavior, inspect the review queue, and validate redacted logs/alerts. Do not send customer notifications or create real shipments. No database or provider was contacted as part of this implementation.
