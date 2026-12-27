import { randomUUID } from 'node:crypto'
import { prisma } from './db.js'
import { dispatchOrderNotifications } from './order-notifications.js'
import { createOrderShipment } from './shipping.js'
import { normalizeProviderOutcome, PROVIDER_OUTCOMES } from './provider-outcomes.js'

const OUTBOX_EVENTS = new Set([
  'payment_success_notification',
  'payment_failure_notification',
  'payment_success_shipment',
])
const DEFAULT_LEASE_DURATION_MS = 5 * 60 * 1000
const DEFAULT_HEARTBEAT_INTERVAL_MS = 60 * 1000
const DEFAULT_MAX_RETRY_ATTEMPTS = 8
const DEFAULT_MAX_PARK_ATTEMPTS = 5
const DEFAULT_MAX_PARK_DURATION_MS = 60_000
const DEFAULT_PARK_RETRY_DELAY_MS = 1000
const DEFAULT_PARK_MAX_RETRY_DELAY_MS = 30_000

export async function enqueuePaymentOutbox(tx, { orderId, attemptId, eventType }) {
  if (!OUTBOX_EVENTS.has(eventType)) throw new Error('Unsupported payment outbox event.')
  const eventKey = `payment:${attemptId}:${eventType}`
  return tx.paymentOutboxEvent.upsert({
    where: { eventKey },
    create: { eventKey, orderId, attemptId, eventType },
    update: {},
  })
}

function retryDelay(attempts) {
  return Math.min(60 * 60 * 1000, 60 * 1000 * (2 ** Math.min(attempts, 6)))
}

function safeErrorCode(error) {
  return typeof error?.code === 'string' && /^[A-Z0-9_]{1,80}$/.test(error.code)
    ? error.code
    : undefined
}

async function heartbeatLease({
  client,
  eventId,
  lockToken,
  intervalMs,
  logger,
  state,
}) {
  while (!state.stop && !state.lost) {
    await new Promise((resolve) => {
      const timer = setTimeout(() => {
        state.clearTimer = undefined
        resolve()
      }, intervalMs)
      state.clearTimer = () => {
        clearTimeout(timer)
        state.clearTimer = undefined
        resolve()
      }
    })
    if (state.stop || state.lost) return

    try {
      const renewed = await client.$executeRaw`
        UPDATE "PaymentOutboxEvent"
        SET "lockedAt" = statement_timestamp()
        WHERE "id" = ${eventId}
          AND "status" = 'side_effect_started'
          AND "lockToken" = ${lockToken}
      `
      if (renewed !== 1) {
        state.lost = true
        state.uncertain = true
        state.revision += 1
        state.notifyWaiters()
        logger.error('Payment outbox lease ownership was lost.', { eventId })
      } else {
        state.uncertain = false
        state.revision += 1
        state.notifyWaiters()
      }
    } catch (error) {
      state.uncertain = true
      state.revision += 1
      state.notifyWaiters()
      logger.error('Payment outbox lease heartbeat failed.', {
        eventId,
        errorCode: safeErrorCode(error),
      })
    }
  }
}

function createLeaseState() {
  const waiters = new Set()
  return {
    stop: false,
    lost: false,
    uncertain: false,
    blockedSideEffect: false,
    revision: 0,
    notifyWaiters() {
      for (const resolve of waiters) resolve()
      waiters.clear()
    },
    waitForChange(revision, timeoutMs) {
      if (this.revision !== revision) return Promise.resolve()
      return new Promise((resolve) => {
        const finish = () => {
          clearTimeout(timer)
          waiters.delete(finish)
          resolve()
        }
        const timer = setTimeout(finish, timeoutMs)
        waiters.add(finish)
      })
    },
  }
}

async function confirmLeaseAfterUncertainty(state, intervalMs) {
  if (!state.uncertain) return !state.lost
  const revision = state.revision
  await state.waitForChange(revision, intervalMs * 2)
  return !state.uncertain && !state.lost
}

function stopLeaseHeartbeat(state) {
  state.stop = true
  state.clearTimer?.()
}

async function logLostLease(logger, eventId, operation) {
  logger.error('Payment outbox operation was not recorded because its lease is no longer owned.', {
    eventId,
    operation,
  })
}

async function parkOutboxOutcome({
  client,
  eventId,
  lockToken,
  leaseState,
  heartbeat,
  logger,
  status,
  lastErrorCode = status === 'preview' ? 'EMAIL_PREVIEW_ONLY' : 'EMAIL_OUTCOME_UNKNOWN',
  maxParkAttempts = DEFAULT_MAX_PARK_ATTEMPTS,
  maxParkDurationMs = DEFAULT_MAX_PARK_DURATION_MS,
  initialParkRetryDelayMs = DEFAULT_PARK_RETRY_DELAY_MS,
  maxParkRetryDelayMs = DEFAULT_PARK_MAX_RETRY_DELAY_MS,
}) {
  const startedAt = Date.now()
  let parkAttempts = 0
  let delayMs = initialParkRetryDelayMs
  let exhausted = false
  while (!leaseState.lost && parkAttempts < maxParkAttempts) {
    parkAttempts += 1
    let parked
    try {
      parked = await client.$executeRaw`
        UPDATE "PaymentOutboxEvent"
        SET "status" = ${status},
            "processedAt" = NULL,
            "lockedAt" = NULL,
            "lockToken" = NULL,
            "lastErrorCode" = ${lastErrorCode}
        WHERE "id" = ${eventId}
          AND "status" = 'side_effect_started'
          AND "lockToken" = ${lockToken}
      `
    } catch (error) {
      const remainingMs = maxParkDurationMs - (Date.now() - startedAt)
      if (parkAttempts >= maxParkAttempts || remainingMs <= 0) {
        exhausted = true
        logger.error('Payment outbox manual-review status retry limit exceeded; leaving event in side_effect_started for reconciliation.', {
          eventId,
          status,
          parkAttempts,
          errorCode: safeErrorCode(error),
        })
        break
      }
      logger.error('Payment outbox manual-review status could not be persisted; retaining the outbox lease.', {
        eventId,
        parkAttempts,
        errorCode: safeErrorCode(error),
      })
      await new Promise((resolve) => setTimeout(resolve, Math.min(delayMs, remainingMs)))
      delayMs = Math.min(delayMs * 2, maxParkRetryDelayMs)
      continue
    }

    stopLeaseHeartbeat(leaseState)
    await heartbeat
    if (parked !== 1 || leaseState.lost) {
      await logLostLease(logger, eventId, 'email outcome quarantine')
    } else if (status === 'unknown') {
      logger.error('Payment outbox side-effect outcome is unknown and requires reconciliation.', {
        eventId,
      })
    } else if (status === 'failed_permanent' || status === 'manual_review') {
      logger.error('Payment follow-up action exceeded max retry attempts and was parked for manual review.', {
        eventId,
        status,
        errorCode: lastErrorCode,
      })
    }
    return parked === 1 && !leaseState.lost
  }
  stopLeaseHeartbeat(leaseState)
  await heartbeat
  if (leaseState.lost) {
    await logLostLease(logger, eventId, 'email outcome quarantine')
  } else if (!exhausted) {
    logger.error('Payment outbox manual-review status retry limit exceeded; leaving event in side_effect_started for reconciliation.', {
      eventId,
      status,
      parkAttempts,
    })
  }
  return false
}

export async function processPaymentOutbox({
  client = prisma,
  notify = dispatchOrderNotifications,
  createShipment = createOrderShipment,
  logger = console,
  leaseDurationMs = DEFAULT_LEASE_DURATION_MS,
  heartbeatIntervalMs = DEFAULT_HEARTBEAT_INTERVAL_MS,
  maxRetryAttempts = DEFAULT_MAX_RETRY_ATTEMPTS,
  maxParkAttempts = DEFAULT_MAX_PARK_ATTEMPTS,
  maxParkDurationMs = DEFAULT_MAX_PARK_DURATION_MS,
  initialParkRetryDelayMs = DEFAULT_PARK_RETRY_DELAY_MS,
  maxParkRetryDelayMs = DEFAULT_PARK_MAX_RETRY_DELAY_MS,
  failOnError = false,
} = {}) {
  if (!client) return
  if (!Number.isSafeInteger(leaseDurationMs) || leaseDurationMs <= 0
    || !Number.isSafeInteger(heartbeatIntervalMs)
    || heartbeatIntervalMs <= 0
    || heartbeatIntervalMs >= leaseDurationMs) {
    throw new Error('Payment outbox lease and heartbeat intervals are invalid.')
  }
  if (!Number.isSafeInteger(maxRetryAttempts) || maxRetryAttempts <= 0
    || !Number.isSafeInteger(maxParkAttempts) || maxParkAttempts <= 0
    || !Number.isSafeInteger(maxParkDurationMs) || maxParkDurationMs <= 0
    || !Number.isSafeInteger(initialParkRetryDelayMs) || initialParkRetryDelayMs < 0
    || !Number.isSafeInteger(maxParkRetryDelayMs) || maxParkRetryDelayMs < initialParkRetryDelayMs) {
    throw new Error('Payment outbox retry and quarantine bounds are invalid.')
  }
  const parkOptions = {
    maxParkAttempts,
    maxParkDurationMs,
    initialParkRetryDelayMs,
    maxParkRetryDelayMs,
  }
  const events = await client.$queryRaw`
    SELECT "id", "orderId", "attemptId", "eventType", "attempts"
    FROM "PaymentOutboxEvent"
    WHERE (
      ("status" IN ('pending', 'retry_pending') AND "availableAt" <= statement_timestamp())
      OR (
        "status" = 'processing'
        AND "lockedAt" < statement_timestamp() - (${leaseDurationMs} * INTERVAL '1 millisecond')
      )
    )
    ORDER BY "createdAt" ASC
    LIMIT 25
  `

  let unresolved = 0
  for (const candidate of events) {
    const lockToken = randomUUID()
    const claimed = await client.$queryRaw`
      UPDATE "PaymentOutboxEvent"
      SET "status" = 'processing',
          "lockedAt" = statement_timestamp(),
          "lockToken" = ${lockToken},
          "attempts" = "attempts" + 1
      WHERE "id" = ${candidate.id}
        AND (
          ("status" IN ('pending', 'retry_pending') AND "availableAt" <= statement_timestamp())
          OR (
            "status" = 'processing'
            AND "lockedAt" < statement_timestamp() - (${leaseDurationMs} * INTERVAL '1 millisecond')
          )
        )
      RETURNING "id", "orderId", "attemptId", "eventType", "attempts" - 1 AS "attempts"
    `
    if (claimed.length !== 1) continue
    unresolved += 1
    const event = claimed[0]

    let marked
    try {
      marked = await client.$executeRaw`
        UPDATE "PaymentOutboxEvent"
        SET "status" = 'side_effect_started',
            "lastErrorCode" = NULL
        WHERE "id" = ${event.id}
          AND "status" = 'processing'
          AND "lockToken" = ${lockToken}
      `
    } catch (error) {
      logger.error('Payment outbox side-effect marker could not be confirmed; provider action was not started.', {
        eventId: event.id,
        errorCode: safeErrorCode(error),
      })
      continue
    }
    if (marked !== 1) {
      await logLostLease(logger, event.id, 'side-effect marker')
      continue
    }

    const leaseState = createLeaseState()
    const beforeSideEffect = async () => {
      if (leaseState.uncertain || leaseState.lost || leaseState.stop) {
        leaseState.blockedSideEffect = true
        throw Object.assign(new Error('Payment outbox lease ownership is uncertain.'), {
          code: 'OUTBOX_LEASE_UNCERTAIN',
        })
      }
    }
    const heartbeat = heartbeatLease({
      client,
      eventId: event.id,
      lockToken,
      intervalMs: heartbeatIntervalMs,
      logger,
      state: leaseState,
    })
    try {
      let notification
      let isNotificationEvent = false
      if (event.eventType === 'payment_success_notification') {
        notification = await notify(
          { orderId: event.orderId, event: 'payment_success', attemptId: event.attemptId },
          { beforeSideEffect },
        )
        isNotificationEvent = true
      } else if (event.eventType === 'payment_failure_notification') {
        notification = await notify(
          { orderId: event.orderId, event: 'payment_failure', attemptId: event.attemptId },
          { beforeSideEffect },
        )
        isNotificationEvent = true
      } else if (event.eventType === 'payment_success_shipment') {
        const shipment = await createShipment(event.orderId, { beforeProviderCall: beforeSideEffect })
        if (shipment?.outcome === PROVIDER_OUTCOMES.UNKNOWN) {
          await parkOutboxOutcome({
            client,
            eventId: event.id,
            lockToken,
            leaseState,
            heartbeat,
            logger,
            status: 'unknown',
            lastErrorCode: 'SHIPMENT_OUTCOME_UNKNOWN',
            ...parkOptions,
          })
          continue
        }
      }

      if (leaseState.uncertain && !leaseState.lost) {
        await confirmLeaseAfterUncertainty(leaseState, heartbeatIntervalMs)
      }
      if (leaseState.lost || leaseState.uncertain || leaseState.blockedSideEffect) {
        if (!leaseState.lost && !leaseState.uncertain && leaseState.blockedSideEffect) {
          await parkOutboxOutcome({
            client,
            eventId: event.id,
            lockToken,
            leaseState,
            heartbeat,
            logger,
            status: 'unknown',
            lastErrorCode: event.eventType === 'payment_success_shipment'
              ? 'SHIPMENT_OUTCOME_UNKNOWN'
              : 'SIDE_EFFECT_OUTCOME_UNKNOWN',
            ...parkOptions,
          })
          continue
        }
        stopLeaseHeartbeat(leaseState)
        await heartbeat
        logger.error('Payment outbox side-effect outcome requires manual reconciliation.', {
          eventId: event.id,
          eventType: event.eventType,
        })
        continue
      }

      if (isNotificationEvent) {
        const email = notification?.email
        const { outcome } = normalizeProviderOutcome(email)
        if (email?.preview === true || outcome === PROVIDER_OUTCOMES.UNKNOWN) {
          const status = email?.preview === true ? 'preview' : 'unknown'
          const parked = await parkOutboxOutcome({
            client,
            eventId: event.id,
            lockToken,
            leaseState,
            heartbeat,
            logger,
            status,
            ...parkOptions,
          })
          if (status === 'preview' && parked) unresolved -= 1
          continue
        }
        if (outcome === PROVIDER_OUTCOMES.CONFIRMED_UNSUCCESSFUL) {
          // The shared outbox is at-least-once; other successful channels may be repeated on retry.
          throw Object.assign(new Error('Customer email delivery was confirmed unsuccessful.'), {
            code: 'EMAIL_DELIVERY_FAILED',
            outcome: PROVIDER_OUTCOMES.CONFIRMED_UNSUCCESSFUL,
          })
        }
      }
      stopLeaseHeartbeat(leaseState)
      await heartbeat
      if (leaseState.lost || leaseState.uncertain) {
        await logLostLease(logger, event.id, 'completion')
        continue
      }
      const completed = await client.$executeRaw`
        UPDATE "PaymentOutboxEvent"
        SET "status" = 'processed',
            "processedAt" = statement_timestamp(),
            "lockedAt" = NULL,
            "lockToken" = NULL,
            "lastErrorCode" = NULL
        WHERE "id" = ${event.id}
          AND "status" = 'side_effect_started'
          AND "lockToken" = ${lockToken}
      `
      if (completed === 1) unresolved -= 1
      else await logLostLease(logger, event.id, 'completion')
    } catch (error) {
      if (leaseState.uncertain && !leaseState.lost) {
        await confirmLeaseAfterUncertainty(leaseState, heartbeatIntervalMs)
      }
      const { outcome } = normalizeProviderOutcome(
        error?.outcome ? { outcome: error.outcome } : error,
      )
      if (leaseState.lost || leaseState.uncertain || leaseState.blockedSideEffect) {
        if (!leaseState.lost && !leaseState.uncertain && leaseState.blockedSideEffect) {
          await parkOutboxOutcome({
            client,
            eventId: event.id,
            lockToken,
            leaseState,
            heartbeat,
            logger,
            status: 'unknown',
            lastErrorCode: event.eventType === 'payment_success_shipment'
              ? 'SHIPMENT_OUTCOME_UNKNOWN'
              : 'SIDE_EFFECT_OUTCOME_UNKNOWN',
            ...parkOptions,
          })
          continue
        }
        stopLeaseHeartbeat(leaseState)
        await heartbeat
        logger.error('Payment outbox side-effect outcome requires manual reconciliation.', {
          eventId: event.id,
          eventType: event.eventType,
        })
        continue
      }
      if (outcome === PROVIDER_OUTCOMES.UNKNOWN) {
        await parkOutboxOutcome({
          client,
          eventId: event.id,
          lockToken,
          leaseState,
          heartbeat,
          logger,
          status: 'unknown',
          lastErrorCode: event.eventType === 'payment_success_shipment'
            ? 'SHIPMENT_OUTCOME_UNKNOWN'
            : 'SIDE_EFFECT_OUTCOME_UNKNOWN',
          ...parkOptions,
        })
        continue
      }
      const attempts = event.attempts + 1
      if (attempts >= maxRetryAttempts) {
        await parkOutboxOutcome({
          client,
          eventId: event.id,
          lockToken,
          leaseState,
          heartbeat,
          logger,
          status: 'failed_permanent',
          lastErrorCode: safeErrorCode(error) || 'MAX_RETRIES_EXCEEDED',
          ...parkOptions,
        })
        continue
      }
      stopLeaseHeartbeat(leaseState)
      await heartbeat
      if (leaseState.lost || leaseState.uncertain) {
        await logLostLease(logger, event.id, 'retry scheduling')
        continue
      }
      const scheduled = await client.$executeRaw`
        UPDATE "PaymentOutboxEvent"
        SET "status" = 'retry_pending',
            "availableAt" = ${new Date(Date.now() + retryDelay(attempts))},
            "lockedAt" = NULL,
            "lockToken" = NULL,
            "lastErrorCode" = ${safeErrorCode(error) || 'SIDE_EFFECT_FAILED'}
        WHERE "id" = ${event.id}
          AND "status" = 'side_effect_started'
          AND "lockToken" = ${lockToken}
      `
      if (scheduled !== 1) {
        await logLostLease(logger, event.id, 'retry scheduling')
        continue
      }
      logger.error('Payment follow-up action failed and was scheduled for retry.', {
        eventId: event.id,
        eventType: event.eventType,
        errorCode: safeErrorCode(error),
      })
    }
  }
  if (failOnError && unresolved > 0) {
    throw Object.assign(new Error(`${unresolved} payment follow-up(s) need retry or review.`), {
      code: 'OUTBOX_INCOMPLETE',
    })
  }
}
