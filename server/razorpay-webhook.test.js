import assert from 'node:assert/strict'
import { createHash, createHmac } from 'node:crypto'
import test from 'node:test'
import express from 'express'
import {
  createRazorpayWebhookHandler,
  ingestRazorpayWebhookEvent,
  processRazorpayWebhookEvent,
  replayRazorpayWebhookEvent,
} from './razorpay-webhook.js'

test('webhook HTTP ingress verifies raw bytes, deduplicates and quarantines changed payloads', async (context) => {
  const keys = ['NODE_ENV', 'VERCEL_ENV', 'RAZORPAY_ENV', 'RAZORPAY_CAPTURE_MODE',
    'RAZORPAY_TEST_KEY_ID', 'RAZORPAY_TEST_KEY_SECRET', 'RAZORPAY_TEST_WEBHOOK_SECRET',
    'RAZORPAY_LIVE_KEY_ID', 'RAZORPAY_LIVE_KEY_SECRET', 'RAZORPAY_LIVE_WEBHOOK_SECRET',
    'RAZORPAY_KEY_ID', 'RAZORPAY_KEY_SECRET', 'RAZORPAY_WEBHOOK_SECRET']
  const originals = Object.fromEntries(keys.map((key) => [key, process.env[key]]))
  context.after(() => {
    for (const [key, value] of Object.entries(originals)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  })
  for (const key of keys) delete process.env[key]
  Object.assign(process.env, {
    NODE_ENV: 'test', RAZORPAY_ENV: 'test', RAZORPAY_CAPTURE_MODE: 'automatic',
    RAZORPAY_TEST_KEY_ID: 'rzp_test_synthetic', RAZORPAY_TEST_KEY_SECRET: 'synthetic-api-secret',
    RAZORPAY_TEST_WEBHOOK_SECRET: 'synthetic-webhook-secret',
  })
  const store = eventStore()
  store.client.paymentDataEnvironment = { findUnique: async () => ({ environment: 'test' }) }
  let processed = 0
  const app = express()
  app.post('/webhook', express.raw({ type: 'application/json' }), createRazorpayWebhookHandler({
    client: store.client,
    getPaymentMode: () => 'razorpay',
    ingest: (options) => ingestRazorpayWebhookEvent({
      ...options,
      deliverOutbox: false,
      processEventRecord: async () => {
        processed += 1
        await store.client.webhookEvent.update({ data: { processingStatus: 'processed' } })
        return 'processed'
      },
    }),
  }))
  const server = app.listen(0, '127.0.0.1')
  await new Promise((resolve) => server.once('listening', resolve))
  context.after(() => new Promise((resolve) => { server.close(resolve); server.closeAllConnections() }))
  const url = `http://127.0.0.1:${server.address().port}/webhook`
  const send = (body, signature = createHmac('sha256', process.env.RAZORPAY_TEST_WEBHOOK_SECRET).update(body).digest('hex')) => (
    fetch(url, { method: 'POST', headers: {
      'content-type': 'application/json', 'x-razorpay-signature': signature, 'x-razorpay-event-id': 'http-event-1',
    }, body })
  )
  const body = rawEvent()
  assert.equal((await send(body, '0'.repeat(64))).status, 401)
  assert.equal((await send(Buffer.from('{invalid'))).status, 400)
  assert.equal(processed, 0)
  const accepted = await send(body)
  assert.equal(accepted.status, 200)
  assert.equal((await accepted.json()).data.received, true)
  const duplicate = await send(body)
  assert.equal((await duplicate.json()).data.duplicate, true)
  const conflict = await send(rawEvent('pay_changed'))
  assert.equal((await conflict.json()).data.quarantined, true)
  assert.equal(processed, 1)
  assert.equal(store.event.processingStatus, 'conflict')
})

function rawEvent(paymentId = 'pay_test', orderId = 'order_test') {
  return Buffer.from(JSON.stringify({
    event: 'payment.captured',
    payload: {
      payment: {
        entity: {
          id: paymentId,
          order_id: orderId,
          amount: 12500,
          currency: 'INR',
          status: 'captured',
        },
      },
    },
  }))
}

test('Preview webhook replay requires the Test marker with production NODE_ENV', async (context) => {
  const keys = [
    'NODE_ENV',
    'VERCEL_ENV',
    'RAZORPAY_ENV',
    'RAZORPAY_CAPTURE_MODE',
    'RAZORPAY_TEST_KEY_ID',
    'RAZORPAY_TEST_KEY_SECRET',
    'RAZORPAY_TEST_WEBHOOK_SECRET',
    'RAZORPAY_LIVE_KEY_ID',
    'RAZORPAY_LIVE_KEY_SECRET',
    'RAZORPAY_LIVE_WEBHOOK_SECRET',
    'RAZORPAY_KEY_ID',
    'RAZORPAY_KEY_SECRET',
    'RAZORPAY_WEBHOOK_SECRET',
  ]
  const originals = Object.fromEntries(keys.map((key) => [key, process.env[key]]))
  context.after(() => {
    for (const [key, value] of Object.entries(originals)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  })
  for (const key of keys) delete process.env[key]
  process.env.NODE_ENV = 'production'
  process.env.VERCEL_ENV = 'preview'
  process.env.RAZORPAY_ENV = 'test'
  process.env.RAZORPAY_CAPTURE_MODE = 'automatic'
  process.env.RAZORPAY_TEST_KEY_ID = 'rzp_test_synthetic'
  process.env.RAZORPAY_TEST_KEY_SECRET = 'synthetic-test-secret'
  process.env.RAZORPAY_TEST_WEBHOOK_SECRET = 'synthetic-test-webhook-secret'

  const client = {
    paymentDataEnvironment: {
      findUnique: async () => ({ id: 'primary', environment: 'live' }),
    },
  }
  await assert.rejects(
    replayRazorpayWebhookEvent('event-preview', undefined, client),
    (error) => error.code === 'PAYMENT_DATA_ENVIRONMENT_MISMATCH',
  )
})

function eventStore(initial = null) {
  let event = initial
  const updates = []
  return {
    updates,
    client: {
      webhookEvent: {
        findUnique: async () => event,
        create: async ({ data }) => {
          event = { id: 'event-local', ...data }
          return event
        },
        update: async ({ data }) => {
          updates.push(data)
          event = { ...event, ...data }
          return event
        },
      },
    },
    get event() {
      return event
    },
  }
}

function paymentEvent(id, eventType, paymentStatus) {
  return {
    id,
    provider: 'razorpay',
    providerEnvironment: 'test',
    processingStatus: 'received',
    evidence: {
      eventType,
      paymentId: 'pay_test',
      providerOrderId: 'order_test',
      amount: 12500,
      currency: 'INR',
      paymentStatus,
    },
  }
}

function paymentStateStore({ failTransactions = 0 } = {}) {
  const attempt = {
    id: 'attempt-test',
    orderId: 'order-test',
    provider: 'razorpay',
    providerEnvironment: 'test',
    gatewayOrderId: 'order_test',
    gatewayPaymentId: null,
    amount: 12500,
    currency: 'INR',
    status: 'created',
    stockReservationId: null,
    verifiedAt: null,
  }
  const order = {
    id: 'order-test',
    orderNumber: 'UVS-TEST',
    total: 125,
    paymentMethod: 'online',
    paymentStatus: 'processing',
    status: 'pending',
    stockReserved: true,
    stockReservationId: 'reservation-test',
    couponCode: null,
    couponUsageCounted: false,
    razorpayOrderId: null,
    razorpayPaymentId: null,
    cancellationRequest: null,
    items: [],
  }
  const events = new Map()
  const outbox = new Map()
  let transactionCount = 0
  const transactionOptions = []
  const client = {
    $queryRaw: async () => [],
    $transaction: async (callback, options) => {
      transactionOptions.push(options)
      transactionCount += 1
      if (transactionCount <= failTransactions) {
        throw Object.assign(new Error('synthetic transaction failure'), { code: 'P2028' })
      }
      return callback(client)
    },
    webhookEvent: {
      findUnique: async ({ where }) => {
        const key = where.id || where.provider_providerEnvironment_eventId?.eventId
        return events.get(key) || null
      },
      create: async ({ data }) => {
        const event = { id: `event-${data.eventId}`, ...data }
        events.set(data.eventId, event)
        events.set(event.id, event)
        return event
      },
      update: async ({ where, data }) => {
        const event = events.get(where.id)
        Object.assign(event, data)
        return event
      },
    },
    paymentAttempt: {
      findFirst: async ({ where }) => (
        where.gatewayOrderId === attempt.gatewayOrderId
          && where.providerEnvironment === attempt.providerEnvironment
          ? attempt
          : null
      ),
      findUnique: async () => attempt,
      updateMany: async ({ where, data }) => {
        if (where.id !== attempt.id
          || !where.status.in.includes(attempt.status)
          || where.gatewayPaymentId !== attempt.gatewayPaymentId) return { count: 0 }
        Object.assign(attempt, data)
        return { count: 1 }
      },
      update: async ({ data }) => Object.assign(attempt, data),
      count: async () => 0,
    },
    order: {
      findUnique: async () => order,
      update: async ({ data }) => Object.assign(order, data),
    },
    paymentOutboxEvent: {
      upsert: async ({ where, create }) => {
        if (!outbox.has(where.eventKey)) outbox.set(where.eventKey, create)
        return outbox.get(where.eventKey)
      },
    },
    coupon: { updateMany: async () => ({ count: 0 }) },
  }
  return { client, attempt, order, events, outbox, transactionOptions }
}

test('identical processed webhook event is deduplicated without replay', async () => {
  const rawBody = rawEvent()
  const store = eventStore({
    id: 'event-local',
    bodyDigest: createHash('sha256').update(rawBody).digest('hex'),
    processingStatus: 'processed',
  })
  let processCount = 0

  const result = await ingestRazorpayWebhookEvent({
    rawBody,
    eventId: 'provider-event-1',
    environment: 'test',
    client: store.client,
    processEventRecord: async () => { processCount += 1 },
    deliverOutbox: false,
  })

  assert.deepEqual(result, { result: 'processed', duplicate: true })
  assert.equal(processCount, 0)
})

test('webhook transaction failures remain retryable without duplicate payment effects', async () => {
  const store = paymentStateStore({ failTransactions: 1 })
  const rawBody = rawEvent()
  const options = {
    rawBody,
    eventId: 'provider-event-transaction-retry',
    environment: 'test',
    client: store.client,
    deliverOutbox: false,
  }

  await assert.rejects(ingestRazorpayWebhookEvent(options), (error) => error.code === 'P2028')
  const event = store.events.get(options.eventId)
  assert.equal(event.processingStatus, 'received')
  assert.equal(store.attempt.status, 'created')
  assert.equal(store.order.paymentStatus, 'processing')

  const retried = await ingestRazorpayWebhookEvent(options)
  assert.equal(retried.result, 'processed')
  assert.equal(store.attempt.status, 'paid')
  assert.equal(store.order.paymentStatus, 'paid')
  assert.equal(store.order.razorpayPaymentId, 'pay_test')
  assert.equal([...store.outbox.values()].filter((item) => item.eventType === 'payment_success_shipment').length, 1)
  assert.deepEqual(store.transactionOptions, [
    { isolationLevel: 'Serializable', maxWait: 10000, timeout: 15000 },
    { isolationLevel: 'Serializable', maxWait: 10000, timeout: 15000 },
  ])
})

test('authorized webhook stays unpaid, unconfirmed, and creates no fulfillment events', async () => {
  const store = paymentStateStore()
  const event = paymentEvent('authorized-event', 'payment.authorized', 'authorized')
  store.events.set(event.id, event)

  assert.equal(await processRazorpayWebhookEvent(event, 'test', store.client), 'processed')
  assert.equal(store.attempt.status, 'authorized')
  assert.equal(store.attempt.gatewayPaymentId, 'pay_test')
  assert.equal(store.order.paymentStatus, 'processing')
  assert.equal(store.order.status, 'pending')
  assert.equal(store.outbox.size, 0)
})

test('captured webhook advances a matching authorized payment and queues existing fulfillment', async () => {
  const store = paymentStateStore()
  const authorized = paymentEvent('authorized-event', 'payment.authorized', 'authorized')
  const captured = paymentEvent('captured-event', 'payment.captured', 'captured')
  store.events.set(authorized.id, authorized)
  store.events.set(captured.id, captured)

  assert.equal(await processRazorpayWebhookEvent(authorized, 'test', store.client), 'processed')
  assert.equal(await processRazorpayWebhookEvent(captured, 'test', store.client), 'processed')
  assert.equal(store.attempt.status, 'paid')
  assert.equal(store.order.paymentStatus, 'paid')
  assert.equal(store.order.status, 'confirmed')
  assert.deepEqual([...store.outbox.values()].map(({ eventType }) => eventType).sort(), [
    'payment_success_notification',
    'payment_success_shipment',
  ])
})

test('late authorization and failure events cannot downgrade a matching captured payment', async () => {
  const store = paymentStateStore()
  const captured = paymentEvent('captured-event', 'payment.captured', 'captured')
  const authorized = paymentEvent('late-authorized-event', 'payment.authorized', 'authorized')
  const failed = paymentEvent('late-failed-event', 'payment.failed', 'failed')
  for (const event of [captured, authorized, failed]) store.events.set(event.id, event)

  assert.equal(await processRazorpayWebhookEvent(captured, 'test', store.client), 'processed')
  assert.equal(await processRazorpayWebhookEvent(authorized, 'test', store.client), 'processed')
  assert.equal(await processRazorpayWebhookEvent(failed, 'test', store.client), 'processed')
  assert.equal(store.attempt.status, 'paid')
  assert.equal(store.order.paymentStatus, 'paid')
  assert.equal(store.order.status, 'confirmed')
  assert.equal([...store.outbox.values()].some(({ eventType }) => eventType === 'payment_failure_notification'), false)
})

test('failed webhook transitions an authorized attempt without triggering success fulfillment', async () => {
  const store = paymentStateStore()
  store.order.stockReserved = false
  store.order.stockReservationId = null
  const authorized = paymentEvent('authorized-event', 'payment.authorized', 'authorized')
  const failed = paymentEvent('failed-event', 'payment.failed', 'failed')
  store.events.set(authorized.id, authorized)
  store.events.set(failed.id, failed)

  assert.equal(await processRazorpayWebhookEvent(authorized, 'test', store.client), 'processed')
  assert.equal(await processRazorpayWebhookEvent(failed, 'test', store.client), 'processed')
  assert.equal(store.attempt.status, 'failed')
  assert.equal(store.order.paymentStatus, 'failed')
  assert.equal(store.order.status, 'pending')
  assert.deepEqual([...store.outbox.values()].map(({ eventType }) => eventType), ['payment_failure_notification'])
})

test('later exact captured evidence advances a prior failed attempt', async () => {
  const store = paymentStateStore()
  store.order.stockReserved = false
  store.order.stockReservationId = null
  const failed = paymentEvent('failed-event', 'payment.failed', 'failed')
  const captured = paymentEvent('captured-event', 'payment.captured', 'captured')
  store.events.set(failed.id, failed)
  store.events.set(captured.id, captured)

  assert.equal(await processRazorpayWebhookEvent(failed, 'test', store.client), 'processed')
  assert.equal(store.attempt.status, 'failed')
  assert.equal(store.order.paymentStatus, 'failed')
  assert.equal(await processRazorpayWebhookEvent(captured, 'test', store.client), 'processed')
  assert.equal(store.attempt.status, 'paid')
  assert.equal(store.order.paymentStatus, 'paid')
  assert.equal(store.order.status, 'confirmed')
  assert.ok([...store.outbox.values()].some(({ eventType }) => eventType === 'payment_success_shipment'))
})

test('same event ID with a different raw body digest is quarantined', async () => {
  const store = eventStore({
    id: 'event-local',
    bodyDigest: 'a'.repeat(64),
    processingStatus: 'processed',
  })
  let processCount = 0

  const result = await ingestRazorpayWebhookEvent({
    rawBody: rawEvent('pay_other'),
    eventId: 'provider-event-1',
    environment: 'test',
    client: store.client,
    processEventRecord: async () => { processCount += 1 },
    deliverOutbox: false,
  })

  assert.deepEqual(result, { result: 'conflict', quarantined: true })
  assert.equal(store.event.processingStatus, 'conflict')
  assert.equal(store.event.conflictDigest.length, 64)
  assert.equal(processCount, 0)
})

test('unmatched event evidence can be safely reprocessed after an exact order appears', async () => {
  const rawBody = rawEvent()
  const store = eventStore()
  let processCount = 0
  const process = async () => {
    processCount += 1
    store.event.processingStatus = processCount === 1 ? 'unmatched' : 'processed'
    return store.event.processingStatus
  }
  const options = {
    rawBody,
    eventId: 'provider-event-2',
    environment: 'test',
    client: store.client,
    processEventRecord: process,
    deliverOutbox: false,
  }

  assert.equal((await ingestRazorpayWebhookEvent(options)).result, 'unmatched')
  assert.equal((await ingestRazorpayWebhookEvent(options)).result, 'processed')
  assert.equal(processCount, 2)
  assert.equal(store.event.evidence.providerOrderId, 'order_test')
  assert.equal(Object.hasOwn(store.event, 'rawBody'), false)
})

test('unknown provider order remains unmatched using exact environment-scoped matching', async () => {
  const record = {
    id: 'event-local',
    provider: 'razorpay',
    providerEnvironment: 'test',
    processingStatus: 'received',
    evidence: {
      eventType: 'payment.captured',
      paymentId: 'pay_test',
      providerOrderId: 'order_test',
      amount: 12500,
      currency: 'INR',
      paymentStatus: 'captured',
    },
  }
  const updates = []
  const client = {
    $queryRaw: async () => [],
    $transaction: async (callback) => callback(client),
    webhookEvent: {
      findUnique: async () => record,
      update: async ({ data }) => {
        updates.push(data)
        Object.assign(record, data)
        return record
      },
    },
    paymentAttempt: {
      findFirst: async ({ where }) => {
        assert.deepEqual(where, {
          provider: 'razorpay',
          providerEnvironment: 'test',
          gatewayOrderId: 'order_test',
        })
        return null
      },
    },
  }

  assert.equal(await processRazorpayWebhookEvent(record, 'test', client), 'unmatched')
  assert.equal(record.processingStatus, 'unmatched')
  assert.match(record.unmatchedReason, /exact provider order ID/)
  assert.equal(record.processedAt, null)
  assert.equal(updates.length, 1)
})

test('captured webhook with unavailable stock persists payment evidence for manual review', async () => {
  const record = {
    id: 'event-stock-shortage',
    provider: 'razorpay',
    providerEnvironment: 'test',
    processingStatus: 'received',
    evidence: {
      eventType: 'payment.captured',
      paymentId: 'pay_test',
      providerOrderId: 'order_test',
      amount: 12500,
      currency: 'INR',
      paymentStatus: 'captured',
    },
  }
  const attempt = {
    id: 'attempt-stock-shortage',
    orderId: 'order-stock-shortage',
    provider: 'razorpay',
    providerEnvironment: 'test',
    gatewayOrderId: 'order_test',
    gatewayPaymentId: null,
    amount: 12500,
    currency: 'INR',
    status: 'created',
    stockReservationId: null,
    verifiedAt: null,
  }
  const order = {
    id: attempt.orderId,
    orderNumber: 'UVS-STOCK-SHORTAGE',
    total: 125,
    paymentMethod: 'online',
    paymentStatus: 'processing',
    status: 'pending',
    stockReserved: false,
    stockReservationId: null,
    couponCode: null,
    couponUsageCounted: false,
    cancellationRequest: null,
    items: [{
      id: 'item-stock-shortage',
      orderId: attempt.orderId,
      productId: 'product-out-of-stock',
      variantId: null,
      quantity: 1,
      productName: 'Out of stock item',
    }],
  }
  const reviews = []
  const outbox = new Map()
  let reviewId = 0
  const client = {
    $queryRaw: async () => [],
    $transaction: async (callback) => callback(client),
    webhookEvent: {
      findUnique: async () => record,
      update: async ({ data }) => Object.assign(record, data),
    },
    paymentAttempt: {
      findFirst: async ({ where }) => {
        if (where.provider) {
          return attempt.provider === where.provider
            && attempt.providerEnvironment === where.providerEnvironment
            && attempt.gatewayOrderId === where.gatewayOrderId
              ? attempt
              : null
        }
        return attempt.orderId === where.orderId
          && attempt.gatewayPaymentId === where.gatewayPaymentId
          && attempt.status === where.status
            ? attempt
            : null
      },
      findUnique: async () => attempt,
      update: async ({ data }) => Object.assign(attempt, data),
    },
    order: {
      findUnique: async () => order,
      update: async ({ data }) => Object.assign(order, data),
    },
    stockMovement: { findUnique: async () => null },
    product: {
      findUnique: async () => ({ stock: 0 }),
      updateMany: async () => ({ count: 0 }),
    },
    coupon: { updateMany: async () => ({ count: 0 }) },
    refundReview: {
      findFirst: async ({ where }) => reviews.find((review) => (
        review.paymentAttemptId === where.paymentAttemptId
        && review.source === where.source
      )) || null,
      aggregate: async () => ({ _sum: { requestedAmount: 0 } }),
      create: async ({ data }) => {
        const review = { id: `review-${++reviewId}`, ...data }
        reviews.push(review)
        return review
      },
    },
    paymentOutboxEvent: {
      upsert: async ({ where, create }) => {
        if (!outbox.has(where.eventKey)) outbox.set(where.eventKey, create)
        return outbox.get(where.eventKey)
      },
    },
  }

  assert.equal(await processRazorpayWebhookEvent(record, 'test', client), 'processed')
  assert.equal(attempt.status, 'paid')
  assert.equal(attempt.gatewayPaymentId, 'pay_test')
  assert.equal(order.paymentStatus, 'paid')
  assert.equal(order.status, 'pending')
  assert.equal(order.stockReserved, false)
  assert.equal(record.processingStatus, 'processed')
  assert.equal(reviews.length, 1)
  assert.equal(reviews[0].status, 'manual_review')
  assert.equal([...outbox.values()].some((event) => event.eventType === 'payment_success_shipment'), false)
})
