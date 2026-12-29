import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import test from 'node:test'
import { verifyRazorpayPayment } from './payment.js'
import { persistCapturedPaymentForManualReview } from './payment-capture-recovery.js'
import { isIdempotentPaidCallback } from './payment-attempt-state.js'

const CONFIGURATION_KEYS = [
  'NODE_ENV',
  'RAZORPAY_ENV',
  'RAZORPAY_CAPTURE_MODE',
  'RAZORPAY_TEST_KEY_ID',
  'RAZORPAY_TEST_KEY_SECRET',
  'RAZORPAY_TEST_WEBHOOK_SECRET',
]

function configureRazorpayTest(context) {
  const original = Object.fromEntries(CONFIGURATION_KEYS.map((key) => [key, process.env[key]]))
  const originalFetch = globalThis.fetch
  context.after(() => {
    for (const [key, value] of Object.entries(original)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
    globalThis.fetch = originalFetch
  })
  process.env.NODE_ENV = 'test'
  process.env.RAZORPAY_ENV = 'test'
  process.env.RAZORPAY_CAPTURE_MODE = 'manual'
  process.env.RAZORPAY_TEST_KEY_ID = 'rzp_test_synthetic'
  process.env.RAZORPAY_TEST_KEY_SECRET = 'synthetic-private-key'
  process.env.RAZORPAY_TEST_WEBHOOK_SECRET = 'synthetic-webhook-secret'
  for (const key of [
    'RAZORPAY_LIVE_KEY_ID',
    'RAZORPAY_LIVE_KEY_SECRET',
    'RAZORPAY_LIVE_WEBHOOK_SECRET',
    'RAZORPAY_KEY_ID',
    'RAZORPAY_KEY_SECRET',
    'RAZORPAY_WEBHOOK_SECRET',
  ]) delete process.env[key]
}

function createRecoveryStore({ attempt = {}, order = {}, event = null } = {}) {
  const state = {
    order: {
      id: 'order-local',
      orderNumber: 'UVS-TEST',
      total: 125,
      paymentMethod: 'online',
      paymentStatus: 'processing',
      status: 'pending',
      stockReserved: false,
      stockReservationId: null,
      couponCode: null,
      couponUsageCounted: false,
      razorpayOrderId: null,
      razorpayPaymentId: null,
      cancellationRequest: null,
      items: [],
      ...order,
    },
    attempt: {
      id: 'attempt-local',
      orderId: 'order-local',
      provider: 'razorpay',
      providerEnvironment: 'test',
      gatewayOrderId: 'provider-order-1',
      gatewayPaymentId: null,
      amount: 12500,
      currency: 'INR',
      status: 'created',
      verifiedAt: null,
      ...attempt,
    },
    event: event && {
      id: 'event-local',
      provider: 'razorpay',
      providerEnvironment: 'test',
      processingStatus: 'received',
      evidence: {
        eventType: 'payment.captured',
        paymentId: 'provider-payment-1',
        providerOrderId: 'provider-order-1',
        amount: 12500,
        currency: 'INR',
        paymentStatus: 'captured',
      },
      ...event,
    },
    reviews: [],
    lifecycleEvents: [],
    outbox: new Map(),
    nextReviewId: 1,
  }
  let transactionTail = Promise.resolve()
  const client = {
    state,
    $queryRaw: async () => [],
    $transaction: async (callback) => {
      const previous = transactionTail
      let release
      transactionTail = new Promise((resolve) => { release = resolve })
      await previous
      try {
        return await callback(client)
      } finally {
        release()
      }
    },
    order: {
      findUnique: async () => state.order,
      update: async ({ data }) => Object.assign(state.order, data),
    },
    paymentAttempt: {
      findFirst: async ({ where }) => (
        state.attempt.orderId === where.orderId
        && state.attempt.gatewayPaymentId === where.gatewayPaymentId
        && state.attempt.status === where.status
          ? state.attempt
          : null
      ),
      findUnique: async () => state.attempt,
      update: async ({ data }) => Object.assign(state.attempt, data),
    },
    webhookEvent: {
      findUnique: async () => state.event,
      update: async ({ data }) => Object.assign(state.event, data),
    },
    refundReview: {
      findFirst: async ({ where }) => state.reviews.find((review) => (
        review.paymentAttemptId === where.paymentAttemptId
        && review.source === where.source
      )) || null,
      aggregate: async () => ({ _sum: { requestedAmount: 0 } }),
      create: async ({ data }) => {
        const review = { id: `review-${state.nextReviewId++}`, ...data }
        state.reviews.push(review)
        return review
      },
    },
    paymentOutboxEvent: {
      upsert: async ({ where, create }) => {
        if (!state.outbox.has(where.eventKey)) {
          state.outbox.set(where.eventKey, { id: 'outbox-1', ...create })
        }
        return state.outbox.get(where.eventKey)
      },
    },
    orderLifecycleEvent: {
      findFirst: async ({ where }) => state.lifecycleEvents.find((event) => (
        event.orderId === where.orderId
        && event.eventType === where.eventType
        && JSON.stringify(event.details) === JSON.stringify(where.details.equals)
      )) || null,
      create: async ({ data }) => {
        const event = { id: `lifecycle-${state.lifecycleEvents.length + 1}`, ...data }
        state.lifecycleEvents.push(event)
        return event
      },
    },
  }
  return client
}

async function verifySyntheticCapture(context) {
  configureRazorpayTest(context)
  const orderId = 'provider-order-1'
  const paymentId = 'provider-payment-1'
  const signature = createHmac('sha256', process.env.RAZORPAY_TEST_KEY_SECRET)
    .update(`${orderId}|${paymentId}`)
    .digest('hex')
  globalThis.fetch = async () => new Response(JSON.stringify({
    id: paymentId,
    order_id: orderId,
    amount: 12500,
    currency: 'INR',
    status: 'captured',
  }), { status: 200, headers: { 'Content-Type': 'application/json' } })
  assert.equal(await verifyRazorpayPayment({
    gatewayOrderId: orderId,
    paymentId,
    signature,
    expectedAmount: 12500,
  }), true)
  return { orderId, paymentId }
}

test('verified capture is durably recorded for manual review when stock reservation failed', async (context) => {
  const evidence = await verifySyntheticCapture(context)
  const client = createRecoveryStore()

  const result = await persistCapturedPaymentForManualReview({
    client,
    orderId: 'order-local',
    attemptId: 'attempt-local',
    paymentId: evidence.paymentId,
    providerOrderId: evidence.orderId,
    amount: 12500,
    currency: 'INR',
    environment: 'test',
  })

  assert.deepEqual(result, { result: 'recorded' })
  assert.equal(client.state.attempt.status, 'paid')
  assert.equal(client.state.attempt.gatewayPaymentId, evidence.paymentId)
  assert.equal(client.state.order.paymentStatus, 'paid')
  assert.equal(client.state.order.razorpayOrderId, evidence.orderId)
  assert.equal(client.state.order.razorpayPaymentId, evidence.paymentId)
  assert.equal(client.state.order.status, 'pending')
  assert.equal(client.state.order.stockReserved, false)
  assert.equal(client.state.reviews.length, 1)
  assert.equal(client.state.reviews[0].status, 'manual_review')
  assert.equal(client.state.reviews[0].source, 'manual_verification')
  assert.equal([...client.state.outbox.values()].some((event) => event.eventType === 'payment_success_shipment'), false)
})

test('captured evidence on shipped or cancelled orders is reviewed without changing fulfilment state', async (context) => {
  const evidence = await verifySyntheticCapture(context)

  for (const status of ['shipped', 'cancelled']) {
    const client = createRecoveryStore({
      order: { status },
    })
    const result = await persistCapturedPaymentForManualReview({
      client,
      orderId: 'order-local',
      attemptId: 'attempt-local',
      paymentId: evidence.paymentId,
      providerOrderId: evidence.orderId,
      amount: 12500,
      currency: 'INR',
      environment: 'test',
    })

    assert.deepEqual(result, { result: 'recorded' })
    assert.equal(client.state.order.status, status)
    assert.equal(client.state.order.paymentStatus, 'paid')
    assert.equal(client.state.order.stockReserved, false)
    assert.equal(client.state.reviews.length, 1)
    assert.equal([...client.state.outbox.values()].some((event) => event.eventType === 'payment_success_shipment'), false)
  }
})

test('repeated captured callbacks are idempotent and do not duplicate reconciliation', async (context) => {
  const evidence = await verifySyntheticCapture(context)
  const client = createRecoveryStore()
  const input = {
    client,
    orderId: 'order-local',
    attemptId: 'attempt-local',
    paymentId: evidence.paymentId,
    providerOrderId: evidence.orderId,
    amount: 12500,
    currency: 'INR',
    environment: 'test',
  }

  assert.deepEqual(await persistCapturedPaymentForManualReview(input), { result: 'recorded' })
  assert.deepEqual(await persistCapturedPaymentForManualReview(input), { result: 'duplicate' })
  assert.equal(client.state.reviews.length, 1)
  assert.equal(client.state.outbox.size, 1)
})

test('concurrent captured callback recovery creates one manual review', async (context) => {
  const evidence = await verifySyntheticCapture(context)
  const client = createRecoveryStore()
  const input = {
    client,
    orderId: 'order-local',
    attemptId: 'attempt-local',
    paymentId: evidence.paymentId,
    providerOrderId: evidence.orderId,
    amount: 12500,
    currency: 'INR',
    environment: 'test',
  }

  const results = await Promise.all([
    persistCapturedPaymentForManualReview(input),
    persistCapturedPaymentForManualReview(input),
  ])
  assert.deepEqual(results.map(({ result }) => result).sort(), ['duplicate', 'recorded'])
  assert.equal(client.state.reviews.length, 1)
  assert.equal(client.state.outbox.size, 1)
})

test('conflicting captured payment evidence is rejected without replacing the recorded payment', async (context) => {
  await verifySyntheticCapture(context)
  const client = createRecoveryStore({
    attempt: { gatewayPaymentId: 'different-payment', status: 'paid' },
    order: {
      paymentStatus: 'paid',
      status: 'confirmed',
      stockReserved: true,
      razorpayOrderId: 'provider-order-1',
      razorpayPaymentId: 'different-payment',
    },
  })
  assert.equal(isIdempotentPaidCallback({
    order: client.state.order,
    attempt: client.state.attempt,
    paymentId: 'provider-payment-1',
    providerOrderId: 'provider-order-1',
    provider: 'razorpay',
    environment: 'test',
  }), false)

  const result = await persistCapturedPaymentForManualReview({
    client,
    orderId: 'order-local',
    attemptId: 'attempt-local',
    paymentId: 'provider-payment-1',
    providerOrderId: 'provider-order-1',
    amount: 12500,
    currency: 'INR',
    environment: 'test',
  })
  await persistCapturedPaymentForManualReview({
    client,
    orderId: 'order-local',
    attemptId: 'attempt-local',
    paymentId: 'provider-payment-1',
    providerOrderId: 'provider-order-1',
    amount: 12500,
    currency: 'INR',
    environment: 'test',
  })

  assert.deepEqual(result, { result: 'conflict' })
  assert.equal(client.state.attempt.gatewayPaymentId, 'different-payment')
  assert.equal(client.state.order.razorpayPaymentId, 'different-payment')
  assert.equal(client.state.reviews.length, 0)
  assert.equal(client.state.lifecycleEvents.length, 1)
  assert.equal(client.state.lifecycleEvents[0].details.paymentId, 'provider-payment-1')
  assert.equal(client.state.order.stockReserved, true)
  assert.equal(client.state.outbox.size, 0)
})

test('fully consistent paid callback evidence remains an idempotent recovery duplicate', async (context) => {
  const evidence = await verifySyntheticCapture(context)
  const client = createRecoveryStore({
    attempt: { gatewayPaymentId: evidence.paymentId, status: 'paid' },
    order: {
      paymentStatus: 'paid',
      status: 'confirmed',
      stockReserved: true,
      razorpayOrderId: evidence.orderId,
      razorpayPaymentId: evidence.paymentId,
    },
  })
  const input = {
    client,
    orderId: 'order-local',
    attemptId: 'attempt-local',
    paymentId: evidence.paymentId,
    providerOrderId: evidence.orderId,
    amount: 12500,
    currency: 'INR',
    environment: 'test',
  }

  assert.equal(isIdempotentPaidCallback({
    order: client.state.order,
    attempt: client.state.attempt,
    paymentId: input.paymentId,
    providerOrderId: input.providerOrderId,
    provider: 'razorpay',
    environment: input.environment,
  }), true)
  assert.deepEqual(await persistCapturedPaymentForManualReview(input), { result: 'duplicate' })
  assert.equal(client.state.reviews.length, 0)
  assert.equal(client.state.lifecycleEvents.length, 0)
  assert.equal(client.state.outbox.size, 0)
})

test('inconsistent attempt on an already-paid order is quarantined without side effects', async (context) => {
  const evidence = await verifySyntheticCapture(context)
  const client = createRecoveryStore({
    attempt: { gatewayPaymentId: evidence.paymentId, status: 'processing' },
    order: {
      paymentStatus: 'paid',
      status: 'confirmed',
      stockReserved: true,
      razorpayOrderId: evidence.orderId,
      razorpayPaymentId: evidence.paymentId,
    },
  })
  const input = {
    client,
    orderId: 'order-local',
    attemptId: 'attempt-local',
    paymentId: evidence.paymentId,
    providerOrderId: evidence.orderId,
    amount: 12500,
    currency: 'INR',
    environment: 'test',
  }
  const originalOrderStatus = client.state.order.status
  const originalAttemptStatus = client.state.attempt.status

  assert.equal(isIdempotentPaidCallback({
    order: client.state.order,
    attempt: client.state.attempt,
    paymentId: input.paymentId,
    providerOrderId: input.providerOrderId,
    provider: 'razorpay',
    environment: input.environment,
  }), false)
  assert.deepEqual(await persistCapturedPaymentForManualReview(input), { result: 'conflict' })
  assert.equal(client.state.order.status, originalOrderStatus)
  assert.equal(client.state.attempt.status, originalAttemptStatus)
  assert.equal(client.state.order.razorpayPaymentId, evidence.paymentId)
  assert.equal(client.state.attempt.gatewayPaymentId, evidence.paymentId)
  assert.equal(client.state.reviews.length, 0)
  assert.equal(client.state.lifecycleEvents.length, 1)
  assert.equal(client.state.lifecycleEvents[0].details.paymentId, evidence.paymentId)
  assert.equal(client.state.outbox.size, 0)
})

test('webhook recovery quarantines evidence that conflicts with a concurrently recorded payment', async () => {
  const client = createRecoveryStore({ event: {} })
  client.state.attempt.gatewayPaymentId = 'concurrent-payment'
  client.state.attempt.status = 'paid'
  client.state.order.paymentStatus = 'paid'
  client.state.order.status = 'confirmed'
  client.state.order.stockReserved = true
  client.state.order.razorpayOrderId = 'provider-order-1'
  client.state.order.razorpayPaymentId = 'concurrent-payment'

  const result = await persistCapturedPaymentForManualReview({
    client,
    attemptId: 'attempt-local',
    paymentId: 'provider-payment-1',
    providerOrderId: 'provider-order-1',
    amount: 12500,
    currency: 'INR',
    environment: 'test',
    eventId: 'event-local',
  })

  assert.deepEqual(result, { result: 'conflict' })
  assert.equal(client.state.event.processingStatus, 'conflict')
  assert.equal(client.state.attempt.gatewayPaymentId, 'concurrent-payment')
  assert.equal(client.state.order.razorpayPaymentId, 'concurrent-payment')
  assert.equal(client.state.reviews.length, 0)
})
