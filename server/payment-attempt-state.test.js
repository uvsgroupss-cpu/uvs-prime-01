import assert from 'node:assert/strict'
import test from 'node:test'
import {
  isIdempotentPaidCallback,
  markPaymentAttemptAuthorized,
  markPaymentAttemptUnknown,
} from './payment-attempt-state.js'

function createStore({ order = {}, attempt = {}, updateCount = 1 } = {}) {
  const state = {
    order: {
      id: 'order-1',
      total: 125,
      paymentStatus: 'processing',
      status: 'pending',
      cancellationRequest: null,
      razorpayOrderId: null,
      razorpayPaymentId: null,
      ...order,
    },
    attempt: {
      id: 'attempt-1',
      orderId: 'order-1',
      provider: 'razorpay',
      providerEnvironment: 'test',
      gatewayOrderId: 'provider-order-1',
      gatewayPaymentId: null,
      amount: 12500,
      currency: 'INR',
      status: 'processing',
      ...attempt,
    },
    updates: [],
  }
  const client = {
    $queryRaw: async () => [],
    $transaction: async (callback) => callback(client),
    order: {
      findUnique: async () => state.order,
      update: async ({ data }) => Object.assign(state.order, data),
    },
    paymentAttempt: {
      findUnique: async () => state.attempt,
      updateMany: async (query) => {
        state.updates.push(query)
        if (updateCount === 1) Object.assign(state.attempt, query.data)
        return { count: updateCount }
      },
    },
  }
  return { client, state }
}

const evidence = {
  orderId: 'order-1',
  attemptId: 'attempt-1',
  paymentId: 'provider-payment-1',
  providerOrderId: 'provider-order-1',
  environment: 'test',
}

function paidCallbackState(overrides = {}) {
  return {
    order: {
      id: 'order-1',
      paymentStatus: 'paid',
      razorpayOrderId: evidence.providerOrderId,
      razorpayPaymentId: evidence.paymentId,
      ...overrides.order,
    },
    attempt: {
      id: 'attempt-1',
      orderId: 'order-1',
      provider: 'razorpay',
      providerEnvironment: 'test',
      status: 'paid',
      gatewayPaymentId: evidence.paymentId,
      gatewayOrderId: evidence.providerOrderId,
      ...overrides.attempt,
    },
  }
}

function isIdempotent(state, overrides = {}) {
  return isIdempotentPaidCallback({
    ...state,
    paymentId: evidence.paymentId,
    providerOrderId: evidence.providerOrderId,
    provider: 'razorpay',
    environment: 'test',
    ...overrides,
  })
}

test('fully matching paid callback remains idempotent', () => {
  assert.equal(isIdempotent(paidCallbackState()), true)
})

test('paid callback with a different submitted payment ID is not idempotent', () => {
  const state = paidCallbackState()
  assert.equal(isIdempotent(state, { paymentId: 'different-payment' }), false)
})

test('paid attempt is not idempotent when the order records another payment ID', () => {
  const state = paidCallbackState({ order: { razorpayPaymentId: 'different-payment' } })
  assert.equal(isIdempotent(state), false)
})

test('paid callback is not idempotent when the order records another provider order ID', () => {
  const state = paidCallbackState({ order: { razorpayOrderId: 'different-order' } })
  assert.equal(isIdempotent(state), false)
})

test('attempt payment ID match is not idempotent unless the attempt is paid', () => {
  const state = paidCallbackState({ attempt: { status: 'processing' } })
  assert.equal(isIdempotent(state), false)
})

test('provider order or environment mismatch is not idempotent', () => {
  const state = paidCallbackState()
  assert.equal(isIdempotent(state, { providerOrderId: 'different-order' }), false)
  assert.equal(isIdempotent(state, { environment: 'live' }), false)
  assert.equal(isIdempotent(state, { provider: 'mock' }), false)
})

test('attempt from another order is not idempotent', () => {
  const state = paidCallbackState({ attempt: { orderId: 'different-order' } })
  assert.equal(isIdempotent(state), false)
})

test('uncertain callback does not overwrite payment already captured by a webhook', async () => {
  const store = createStore({
    order: {
      paymentStatus: 'paid',
      razorpayOrderId: evidence.providerOrderId,
      razorpayPaymentId: evidence.paymentId,
    },
    attempt: {
      status: 'paid',
      gatewayPaymentId: evidence.paymentId,
    },
  })

  const result = await markPaymentAttemptUnknown({ client: store.client, ...evidence })

  assert.deepEqual(result, { result: 'already_paid' })
  assert.equal(store.state.attempt.status, 'paid')
  assert.equal(store.state.updates.length, 0)
})

test('uncertain callback marks only a matching unresolved payment attempt unknown', async () => {
  const store = createStore()

  const result = await markPaymentAttemptUnknown({ client: store.client, ...evidence })

  assert.deepEqual(result, { result: 'unknown' })
  assert.equal(store.state.attempt.status, 'unknown')
  assert.deepEqual(store.state.updates[0].where.status, {
    in: ['creating', 'created', 'processing', 'unknown'],
  })
  assert.equal(store.state.updates[0].where.gatewayOrderId, evidence.providerOrderId)
})

test('uncertain callback leaves a conflicting captured payment unchanged', async () => {
  const store = createStore({
    order: {
      paymentStatus: 'paid',
      razorpayPaymentId: 'another-payment',
    },
    attempt: {
      status: 'paid',
      gatewayPaymentId: 'another-payment',
    },
  })

  const result = await markPaymentAttemptUnknown({ client: store.client, ...evidence })

  assert.deepEqual(result, { result: 'conflict' })
  assert.equal(store.state.attempt.status, 'paid')
  assert.equal(store.state.attempt.gatewayPaymentId, 'another-payment')
  assert.equal(store.state.updates.length, 0)
})

test('verified authorization is recorded as pending and cannot mark an order paid', async () => {
  const store = createStore()

  const result = await markPaymentAttemptAuthorized({ client: store.client, ...evidence })

  assert.deepEqual(result, { result: 'authorized' })
  assert.equal(store.state.attempt.status, 'authorized')
  assert.equal(store.state.attempt.gatewayPaymentId, evidence.paymentId)
  assert.equal(store.state.order.paymentStatus, 'processing')
  assert.equal(store.state.order.status, 'pending')
  assert.equal(store.state.updates[0].where.status.in.includes('authorized'), true)
  assert.equal(store.state.updates[0].data.failureReason, 'Payment is authorized; awaiting confirmed capture.')
})

test('zero-row authorization persistence fails closed', async () => {
  const store = createStore({ updateCount: 0 })

  const result = await markPaymentAttemptAuthorized({ client: store.client, ...evidence })

  assert.deepEqual(result, { result: 'conflict' })
  assert.equal(store.state.order.paymentStatus, 'processing')
})

test('authorization cannot downgrade a matching captured payment', async () => {
  const store = createStore({
    order: {
      paymentStatus: 'paid',
      razorpayOrderId: evidence.providerOrderId,
      razorpayPaymentId: evidence.paymentId,
    },
    attempt: { status: 'paid', gatewayPaymentId: evidence.paymentId },
  })

  const result = await markPaymentAttemptAuthorized({ client: store.client, ...evidence })

  assert.deepEqual(result, { result: 'already_paid' })
  assert.equal(store.state.attempt.status, 'paid')
  assert.equal(store.state.updates.length, 0)
})

test('authorization cannot replace a different recorded payment or a failed attempt', async () => {
  const conflictingPayment = createStore({ attempt: { gatewayPaymentId: 'different-payment' } })
  const failedAttempt = createStore({
    attempt: { status: 'failed', gatewayPaymentId: evidence.paymentId },
  })

  assert.deepEqual(
    await markPaymentAttemptAuthorized({ client: conflictingPayment.client, ...evidence }),
    { result: 'conflict' },
  )
  assert.deepEqual(
    await markPaymentAttemptAuthorized({ client: failedAttempt.client, ...evidence }),
    { result: 'conflict' },
  )
  assert.equal(failedAttempt.state.attempt.status, 'failed')
})
