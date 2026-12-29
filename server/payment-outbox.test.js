import assert from 'node:assert/strict'
import test, { afterEach, beforeEach } from 'node:test'
import { enqueuePaymentOutbox, processPaymentOutbox } from './payment-outbox.js'
import { PROVIDER_OUTCOMES } from './provider-outcomes.js'

let originalNodeEnv
let originalBackgroundJobsEnabled
let originalProcessRole

beforeEach(() => {
  originalNodeEnv = process.env.NODE_ENV
  originalBackgroundJobsEnabled = process.env.BACKGROUND_JOBS_ENABLED
  originalProcessRole = process.env.UVS_PROCESS_ROLE
  process.env.NODE_ENV = 'development'
  process.env.UVS_PROCESS_ROLE = 'api'
  process.env.BACKGROUND_JOBS_ENABLED = 'false'
})

afterEach(() => {
  if (originalNodeEnv === undefined) delete process.env.NODE_ENV
  else process.env.NODE_ENV = originalNodeEnv
  if (originalBackgroundJobsEnabled === undefined) delete process.env.BACKGROUND_JOBS_ENABLED
  else process.env.BACKGROUND_JOBS_ENABLED = originalBackgroundJobsEnabled
  if (originalProcessRole === undefined) delete process.env.UVS_PROCESS_ROLE
  else process.env.UVS_PROCESS_ROLE = originalProcessRole
})

function createOutboxEvent(overrides = {}) {
  return {
    id: 'outbox-1',
    orderId: 'order-1',
    attemptId: 'attempt-1',
    eventType: 'payment_success_notification',
    attempts: 0,
    status: 'pending',
    availableAt: new Date(Date.now() - 1000),
    lockedAt: null,
    lockToken: null,
    ...overrides,
  }
}

function deliveredNotification() {
  return { email: { delivered: true } }
}

function createRawOutboxClient(event, {
  claimCount = 1,
  failHeartbeatCount = 0,
  failQuarantineCount = 0,
  markerResult = 1,
  failMarker = false,
} = {}) {
  const statements = []
  const client = {
    async $queryRaw(strings, ...values) {
      const sql = strings.join('?')
      statements.push({ kind: 'query', sql, values })
      if (sql.includes('ORDER BY "createdAt" ASC')) {
        return event && ['pending', 'retry_pending', 'processing'].includes(event.status) ? [{ ...event }] : []
      }
      if (!sql.includes('RETURNING')) throw new Error('Unexpected raw query in test mock.')
      if (!event || claimCount !== 1 || event.id !== values[1]
        || !['pending', 'retry_pending', 'processing'].includes(event.status)) return []
      event.status = 'processing'
      event.lockedAt = 'database-statement-time'
      event.lockToken = values[0]
      event.attempts += 1
      return [{ ...event, attempts: event.attempts - 1 }]
    },
    async $executeRaw(strings, ...values) {
      const sql = strings.join('?')
      statements.push({ kind: 'execute', sql, values })
      if (!event) return 0

      if (sql.includes('SET "status" = \'side_effect_started\'')) {
        const [eventId, lockToken] = values
        if (event.id !== eventId || event.status !== 'processing' || event.lockToken !== lockToken) return 0
        if (failMarker) throw Object.assign(new Error('database temporarily unavailable'), { code: 'DB_UNAVAILABLE' })
        if (markerResult !== 1) return markerResult
        event.status = 'side_effect_started'
        return 1
      }

      if (sql.includes('SET "lockedAt" = statement_timestamp()')) {
        const [eventId, lockToken] = values
        if (event.id !== eventId || event.status !== 'side_effect_started' || event.lockToken !== lockToken) return 0
        if (failHeartbeatCount > 0) {
          failHeartbeatCount -= 1
          throw Object.assign(new Error('database temporarily unavailable'), { code: 'DB_UNAVAILABLE' })
        }
        event.lockedAt = 'database-heartbeat-time'
        return 1
      }

      if (sql.includes('SET "status" = \'processed\'')) {
        const [eventId, lockToken] = values
        if (event.id !== eventId || event.status !== 'side_effect_started' || event.lockToken !== lockToken) return 0
        event.status = 'processed'
        event.processedAt = 'database-completion-time'
        event.lockedAt = null
        event.lockToken = null
        event.lastErrorCode = null
        return 1
      }

      if (sql.includes('SET "status" = ?')) {
        const [status, lastErrorCode, eventId, lockToken] = values
        if (event.id !== eventId || event.status !== 'side_effect_started' || event.lockToken !== lockToken) return 0
        if (failQuarantineCount > 0) {
          failQuarantineCount -= 1
          throw Object.assign(new Error('database temporarily unavailable'), { code: 'DB_UNAVAILABLE' })
        }
        event.status = status
        event.processedAt = null
        event.lockedAt = null
        event.lockToken = null
        event.lastErrorCode = lastErrorCode
        return 1
      }

      if (sql.includes('SET "status" = \'retry_pending\'')) {
        const [availableAt, lastErrorCode, eventId, lockToken] = values
        if (event.id !== eventId || event.status !== 'side_effect_started' || event.lockToken !== lockToken) return 0
        event.status = 'retry_pending'
        event.availableAt = availableAt
        event.lockedAt = null
        event.lockToken = null
        event.lastErrorCode = lastErrorCode
        return 1
      }

      throw new Error('Unexpected raw execution in test mock.')
    },
    paymentOutboxEvent: {
      async upsert({ where, create }) {
        return { id: 'outbox-1', eventKey: where.eventKey, ...create }
      },
    },
  }
  return { client, statements }
}

test('API role keeps request-triggered outbox processing functional when periodic scheduling is disabled', async () => {
  let callbacks = 0
  const { client } = createRawOutboxClient(null)

  await processPaymentOutbox({
    client,
    notify: async () => { callbacks += 1 },
    createShipment: async () => { callbacks += 1 },
  })

  assert.equal(callbacks, 0)
})

test('payment follow-up outbox uses a stable per-attempt idempotency key', async () => {
  const rows = new Map()
  const tx = {
    paymentOutboxEvent: {
      async upsert({ where, create }) {
        if (!rows.has(where.eventKey)) rows.set(where.eventKey, { id: 'outbox-1', ...create })
        return rows.get(where.eventKey)
      },
    },
  }

  const first = await enqueuePaymentOutbox(tx, {
    orderId: 'order-1',
    attemptId: 'attempt-1',
    eventType: 'payment_success_notification',
  })
  const duplicate = await enqueuePaymentOutbox(tx, {
    orderId: 'order-1',
    attemptId: 'attempt-1',
    eventType: 'payment_success_notification',
  })

  assert.equal(first.eventKey, 'payment:attempt-1:payment_success_notification')
  assert.equal(duplicate.id, first.id)
  assert.equal(rows.size, 1)
  await assert.rejects(enqueuePaymentOutbox(tx, {
    orderId: 'order-1',
    attemptId: 'attempt-1',
    eventType: 'unknown',
  }), /Unsupported payment outbox event/)
})

test('claim and stale-lease selection use database statement time rather than host timestamps', async () => {
  const event = createOutboxEvent({
    status: 'processing',
    lockedAt: new Date(Date.now() - 10_000),
    lockToken: 'stale-owner-token',
  })
  const { client, statements } = createRawOutboxClient(event)

  await processPaymentOutbox({
    client,
    notify: async () => deliveredNotification(),
    leaseDurationMs: 100,
    heartbeatIntervalMs: 20,
    logger: { error: assert.fail },
  })

  const selection = statements.find(({ kind, sql }) => kind === 'query' && sql.includes('ORDER BY'))
  const claim = statements.find(({ kind, sql }) => kind === 'query' && sql.includes('RETURNING'))
  assert.match(selection.sql, /"availableAt" <= statement_timestamp\(\)/)
  assert.match(selection.sql, /"lockedAt" < statement_timestamp\(\) - \(\? \* INTERVAL '1 millisecond'\)/)
  assert.match(claim.sql, /"lockedAt" = statement_timestamp\(\)/)
  assert.match(claim.sql, /"availableAt" <= statement_timestamp\(\)/)
  assert.match(claim.sql, /"lockedAt" < statement_timestamp\(\) - \(\? \* INTERVAL '1 millisecond'\)/)
  assert.deepEqual(selection.values, [100])
  assert.equal(selection.values.some((value) => value instanceof Date), false)
  assert.equal(claim.values.some((value) => value instanceof Date), false)
  assert.equal(event.status, 'processed')
})

test('durable side-effect marker is committed before the provider callback starts', async () => {
  const event = createOutboxEvent()
  const { client, statements } = createRawOutboxClient(event)
  let markerBeforeProvider = false

  await processPaymentOutbox({
    client,
    notify: async () => {
      markerBeforeProvider = event.status === 'side_effect_started'
        && statements.some(({ sql }) => sql.includes('SET "status" = \'side_effect_started\''))
      return deliveredNotification()
    },
    leaseDurationMs: 100,
    heartbeatIntervalMs: 20,
    logger: { error: assert.fail },
  })

  assert.equal(markerBeforeProvider, true)
  assert.equal(event.status, 'processed')
})

test('zero-row or failed side-effect marker prevents provider invocation', async (t) => {
  for (const options of [{ markerResult: 0 }, { failMarker: true }]) {
    await t.test(JSON.stringify(options), async () => {
      const event = createOutboxEvent()
      const { client } = createRawOutboxClient(event, options)
      let providerCalls = 0
      const logs = []

      await processPaymentOutbox({
        client,
        notify: async () => { providerCalls += 1; return deliveredNotification() },
        leaseDurationMs: 100,
        heartbeatIntervalMs: 20,
        logger: { error: (...args) => logs.push(args) },
      })

      assert.equal(providerCalls, 0)
      assert.ok(logs.length > 0)
      assert.notEqual(event.status, 'processed')
    })
  }
})

test('a marked stale event is not reclaimed or repeated by a restarted worker', async () => {
  const event = createOutboxEvent({
    status: 'side_effect_started',
    lockedAt: new Date(Date.now() - 10_000),
    lockToken: 'previous-side-effect-owner',
  })
  const { client, statements } = createRawOutboxClient(event)
  let providerCalls = 0

  await processPaymentOutbox({
    client,
    notify: async () => { providerCalls += 1; return deliveredNotification() },
    leaseDurationMs: 100,
    heartbeatIntervalMs: 20,
    logger: { error: assert.fail },
  })

  assert.equal(providerCalls, 0)
  assert.equal(event.status, 'side_effect_started')
  assert.ok(statements[0].sql.includes('"status" = \'processing\''))
  assert.equal(statements.some(({ sql }) => sql.includes('RETURNING')), false)
})

test('heartbeat and completion use database timestamps and retain owner-token checks', async () => {
  const event = createOutboxEvent()
  const { client, statements } = createRawOutboxClient(event)

  await processPaymentOutbox({
    client,
    notify: async () => {
      await new Promise((resolve) => setTimeout(resolve, 25))
      return deliveredNotification()
    },
    leaseDurationMs: 100,
    heartbeatIntervalMs: 5,
    logger: { error: assert.fail },
  })

  const heartbeat = statements.find(({ kind, sql }) => kind === 'execute' && sql.includes('SET "lockedAt" = statement_timestamp()'))
  const completion = statements.find(({ kind, sql }) => kind === 'execute' && sql.includes('SET "status" = \'processed\''))
  assert.ok(heartbeat)
  assert.match(heartbeat.sql, /"lockToken" = \?/)
  assert.match(completion.sql, /"processedAt" = statement_timestamp\(\)/)
  assert.match(completion.sql, /"lockToken" = \?/)
  assert.equal(event.status, 'processed')
  assert.equal(event.lockedAt, null)
  assert.equal(event.lockToken, null)
})

test('one transient heartbeat error is recovered by a confirmed owner-token renewal', async () => {
  const event = createOutboxEvent()
  const { client } = createRawOutboxClient(event, { failHeartbeatCount: 1 })
  const logs = []
  let resolveHeartbeatFailure
  const heartbeatFailure = new Promise((resolve) => { resolveHeartbeatFailure = resolve })

  await processPaymentOutbox({
    client,
    notify: async () => {
      await heartbeatFailure
      return deliveredNotification()
    },
    leaseDurationMs: 100,
    heartbeatIntervalMs: 5,
    logger: {
      error: (...args) => {
        logs.push(args)
        if (args[0] === 'Payment outbox lease heartbeat failed.') resolveHeartbeatFailure()
      },
    },
  })

  assert.equal(event.status, 'processed')
  assert.ok(logs.filter(([message]) => message === 'Payment outbox lease heartbeat failed.').length === 1)
  assert.ok(logs.some(([message, metadata]) =>
    message === 'Payment outbox lease heartbeat failed.' && metadata.errorCode === 'DB_UNAVAILABLE'))
})

test('repeated heartbeat uncertainty blocks a follow-on action while the first provider call is in flight', async () => {
  const event = createOutboxEvent()
  const { client } = createRawOutboxClient(event, { failHeartbeatCount: 2 })
  const logs = []
  let providerCalls = 0
  let resolveRepeatedFailures
  const repeatedFailures = new Promise((resolve) => { resolveRepeatedFailures = resolve })
  let heartbeatFailures = 0

  await processPaymentOutbox({
    client,
    notify: async (_event, { beforeSideEffect }) => {
      await beforeSideEffect()
      providerCalls += 1
      await repeatedFailures
      await beforeSideEffect()
      providerCalls += 1
      return deliveredNotification()
    },
    leaseDurationMs: 100,
    heartbeatIntervalMs: 5,
    logger: {
      error: (...args) => {
        logs.push(args)
        if (args[0] === 'Payment outbox lease heartbeat failed.') {
          heartbeatFailures += 1
          if (heartbeatFailures === 2) resolveRepeatedFailures()
        }
      },
    },
  })

  assert.equal(heartbeatFailures, 2)
  assert.equal(providerCalls, 1)
  assert.equal(event.status, 'unknown')
  assert.equal(event.lastErrorCode, 'SIDE_EFFECT_OUTCOME_UNKNOWN')
  assert.equal(event.lockToken, null)
  assert.equal(logs.some(([message]) => message.includes('manual reconciliation')), false)
})

test('confirmed failed follow-up retains retry scheduling without reverting the marker to pending', async () => {
  const event = createOutboxEvent()
  const logs = []
  const { client, statements } = createRawOutboxClient(event)

  await processPaymentOutbox({
    client,
    notify: async () => {
      throw Object.assign(new Error('private data'), {
        code: 'MAIL_UNAVAILABLE',
        outcome: PROVIDER_OUTCOMES.CONFIRMED_UNSUCCESSFUL,
      })
    },
    logger: { error: (...args) => logs.push(args) },
  })

  const retry = statements.find(({ kind, sql }) => kind === 'execute' && sql.includes('SET "status" = \'retry_pending\''))
  const claim = statements.find(({ kind, sql }) => kind === 'query' && sql.includes('RETURNING'))
  assert.ok(retry)
  assert.match(claim.sql, /"status" IN \('pending', 'retry_pending'\)/)
  assert.match(retry.sql, /"lockToken" = \?/)
  assert.match(retry.sql, /"status" = 'side_effect_started'/)
  assert.ok(retry.values[0] instanceof Date)
  assert.equal(event.status, 'retry_pending')
  assert.equal(event.attempts, 1)
  assert.equal(event.lastErrorCode, 'MAIL_UNAVAILABLE')
  assert.ok(event.availableAt > new Date())
  assert.equal(event.lockToken, null)
})

test('confirmed email failure schedules the existing at-least-once outbox retry without changing other channel outcomes', async () => {
  const event = createOutboxEvent()
  const { client } = createRawOutboxClient(event)
  const notification = {
    email: { sent: false, outcome: PROVIDER_OUTCOMES.CONFIRMED_UNSUCCESSFUL },
    whatsapp: { sent: true, status: 'simulated' },
    browser: { created: true },
  }
  const logs = []

  await processPaymentOutbox({
    client,
    notify: async () => notification,
    logger: { error: (...args) => logs.push(args) },
  })

  assert.equal(event.status, 'retry_pending')
  assert.equal(event.lastErrorCode, 'EMAIL_DELIVERY_FAILED')
  assert.deepEqual(notification.whatsapp, { sent: true, status: 'simulated' })
  assert.deepEqual(notification.browser, { created: true })
  assert.equal(logs.length, 1)
  assert.equal(logs[0][1].errorCode, 'EMAIL_DELIVERY_FAILED')
})

test('scheduled runs surface failed follow-ups after saving their retry or review state', async () => {
  for (const [outcome, expected] of [
    [PROVIDER_OUTCOMES.CONFIRMED_UNSUCCESSFUL, 'retry_pending'],
    [PROVIDER_OUTCOMES.UNKNOWN, 'unknown'],
  ]) {
    const event = createOutboxEvent()
    const { client } = createRawOutboxClient(event)
    await assert.rejects(processPaymentOutbox({
      client, failOnError: true,
      notify: async () => ({ email: { sent: false, outcome } }),
      logger: { error() {} },
    }), { code: 'OUTBOX_INCOMPLETE' })
    assert.equal(event.status, expected)
    assert.equal(event.lockToken, null)
  }
})

test('unknown email outcome is quarantined and is not automatically retried', async () => {
  const event = createOutboxEvent()
  const { client } = createRawOutboxClient(event)
  let notifyCalls = 0
  const logs = []
  const options = {
    client,
    notify: async () => {
      notifyCalls += 1
      return { email: { sent: false, outcome: PROVIDER_OUTCOMES.UNKNOWN } }
    },
    logger: { error: (...args) => logs.push(args) },
  }

  await processPaymentOutbox(options)
  await processPaymentOutbox(options)

  assert.equal(event.status, 'unknown')
  assert.equal(event.processedAt, null)
  assert.equal(event.lastErrorCode, 'EMAIL_OUTCOME_UNKNOWN')
  assert.equal(event.lockToken, null)
  assert.equal(notifyCalls, 1)
  assert.ok(logs.some(([message]) => message.includes('requires reconciliation')))
})

test('thrown provider errors with unknown outcomes remain parked without automatic retry', async () => {
  const event = createOutboxEvent()
  const { client } = createRawOutboxClient(event)
  let notifyCalls = 0

  await processPaymentOutbox({
    client,
    notify: async () => {
      notifyCalls += 1
      throw Object.assign(new Error('private provider details'), { code: 'PROVIDER_TIMEOUT' })
    },
    logger: { error: () => {} },
  })

  assert.equal(event.status, 'unknown')
  assert.equal(event.lastErrorCode, 'SIDE_EFFECT_OUTCOME_UNKNOWN')
  assert.equal(event.lockToken, null)
  assert.equal(notifyCalls, 1)
})

test('unknown outcome keeps its lease until quarantine persistence succeeds', async () => {
  const event = createOutboxEvent()
  const { client } = createRawOutboxClient(event, { failQuarantineCount: 1 })
  let notifyCalls = 0
  const logs = []

  await processPaymentOutbox({
    client,
    notify: async () => {
      notifyCalls += 1
      return { email: { outcome: PROVIDER_OUTCOMES.UNKNOWN } }
    },
    logger: { error: (...args) => logs.push(args) },
  })

  assert.equal(event.status, 'unknown')
  assert.equal(event.lastErrorCode, 'EMAIL_OUTCOME_UNKNOWN')
  assert.equal(notifyCalls, 1)
  assert.ok(logs.some(([message]) => message.includes('retaining the outbox lease')))
})

test('mock email preview is recorded as not delivered and is not retried', async () => {
  const event = createOutboxEvent()
  const { client } = createRawOutboxClient(event)
  let notifyCalls = 0
  const options = {
    client,
    notify: async () => {
      notifyCalls += 1
      return { email: { sent: false, preview: true, outcome: PROVIDER_OUTCOMES.CONFIRMED_UNSUCCESSFUL } }
    },
    logger: { error: assert.fail },
  }

  await processPaymentOutbox(options)
  await processPaymentOutbox(options)

  assert.equal(event.status, 'preview')
  assert.equal(event.processedAt, null)
  assert.equal(event.lastErrorCode, 'EMAIL_PREVIEW_ONLY')
  assert.equal(notifyCalls, 1)
})

test('stale outbox owner cannot complete an event after another owner claims it', async () => {
  const event = createOutboxEvent()
  const logs = []
  const { client } = createRawOutboxClient(event)

  await processPaymentOutbox({
    client,
    notify: async () => {
      event.lockToken = 'new-owner-token'
      event.status = 'processing'
    },
    leaseDurationMs: 2000,
    heartbeatIntervalMs: 1000,
    logger: { error: (...args) => logs.push(args) },
  })

  assert.equal(event.status, 'processing')
  assert.equal(event.lockToken, 'new-owner-token')
  assert.ok(logs.some(([message]) => message.includes('no longer owned')))
})

test('confirmed provider success after heartbeat ownership loss is neither completed nor retried', async () => {
  const event = createOutboxEvent()
  const { client, statements } = createRawOutboxClient(event)
  const logs = []
  let resolveOwnershipLoss
  const ownershipLoss = new Promise((resolve) => { resolveOwnershipLoss = resolve })

  await processPaymentOutbox({
    client,
    notify: async () => {
      event.lockToken = 'new-owner-token'
      await ownershipLoss
      return deliveredNotification()
    },
    leaseDurationMs: 100,
    heartbeatIntervalMs: 5,
    logger: {
      error: (...args) => {
        logs.push(args)
        if (args[0] === 'Payment outbox lease ownership was lost.') resolveOwnershipLoss()
      },
    },
  })

  assert.equal(event.status, 'side_effect_started')
  assert.equal(event.lockToken, 'new-owner-token')
  assert.equal(statements.some(({ sql }) => sql.includes('SET "status" = \'processed\'')), false)
  assert.equal(statements.some(({ sql }) => sql.includes('SET "status" = \'retry_pending\'')), false)
  assert.ok(logs.some(([message]) => message.includes('side-effect outcome requires manual reconciliation')))
})

test('stale outbox owner cannot schedule a retry after another owner claims the event', async () => {
  const event = createOutboxEvent()
  const logs = []
  const { client } = createRawOutboxClient(event)

  await processPaymentOutbox({
    client,
    notify: async () => {
      event.lockToken = 'new-owner-token'
      event.status = 'processing'
      throw Object.assign(new Error('provider failure'), {
        code: 'PROVIDER_FAILED',
        outcome: PROVIDER_OUTCOMES.CONFIRMED_UNSUCCESSFUL,
      })
    },
    leaseDurationMs: 2000,
    heartbeatIntervalMs: 1000,
    logger: { error: (...args) => logs.push(args) },
  })

  assert.equal(event.status, 'processing')
  assert.equal(event.lockToken, 'new-owner-token')
  assert.ok(logs.some(([message]) => message.includes('no longer owned')))
})

test('worker reclaims a persisted stale lease after restart and completes the event', async () => {
  const event = createOutboxEvent({
    status: 'processing',
    lockedAt: new Date(Date.now() - 10_000),
    lockToken: 'stale-owner-token',
  })
  const { client } = createRawOutboxClient(event)

  await processPaymentOutbox({
    client,
    notify: async () => deliveredNotification(),
    leaseDurationMs: 100,
    heartbeatIntervalMs: 20,
    logger: { error: assert.fail },
  })

  assert.equal(event.status, 'processed')
  assert.equal(event.lockToken, null)
  assert.equal(event.attempts, 1)
})


test('parkOutboxOutcome stops after maxParkAttempts on sustained DB outage instead of looping forever', async () => {
  const event = createOutboxEvent()
  const { client } = createRawOutboxClient(event, { failQuarantineCount: 20 })
  const logs = []

  await processPaymentOutbox({
    client,
    notify: async () => ({ email: { sent: false, outcome: PROVIDER_OUTCOMES.UNKNOWN } }),
    leaseDurationMs: 1000,
    heartbeatIntervalMs: 500,
    maxParkAttempts: 3,
    maxParkDurationMs: 5000,
    initialParkRetryDelayMs: 5,
    maxParkRetryDelayMs: 10,
    logger: { error: (...args) => logs.push(args) },
  })

  assert.equal(event.status, 'side_effect_started')
  const exhaustedLog = logs.find(([message]) => message.includes('retry limit exceeded'))
  assert.ok(exhaustedLog)
  assert.equal(exhaustedLog[1].parkAttempts, 3)
  assert.equal(exhaustedLog[1].errorCode, 'DB_UNAVAILABLE')
})

test('retry_pending caps at maxRetryAttempts and parks exhausted events as terminal failed_permanent', async () => {
  const event = createOutboxEvent({ attempts: 2 })
  const { client } = createRawOutboxClient(event)
  const logs = []
  let notifyCalls = 0
  const options = {
    client,
    notify: async () => {
      notifyCalls += 1
      return { email: { sent: false, outcome: PROVIDER_OUTCOMES.CONFIRMED_UNSUCCESSFUL } }
    },
    maxRetryAttempts: 3,
    logger: { error: (...args) => logs.push(args) },
  }

  await processPaymentOutbox(options)
  await processPaymentOutbox(options)

  assert.equal(event.status, 'failed_permanent')
  assert.equal(event.lastErrorCode, 'EMAIL_DELIVERY_FAILED')
  assert.equal(event.lockToken, null)
  assert.equal(notifyCalls, 1)
  assert.ok(logs.some(([message]) => message.includes('exceeded max retry attempts')))
})
