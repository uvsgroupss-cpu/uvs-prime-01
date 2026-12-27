import assert from 'node:assert/strict'
import test from 'node:test'
import { persistProviderConfirmedPaymentFailure } from './controllers/order-operations.controller.js'

function createClient({
  cancellationRequest = null,
  order: orderOverrides = {},
  attempt: attemptOverrides = {},
} = {}) {
  const state = {
    order: {
      id: 'order-local',
      total: 125,
      status: 'pending',
      paymentStatus: 'processing',
      paymentMethod: 'online',
      stockReserved: false,
      cancellationRequest,
      ...orderOverrides,
    },
    attempt: {
      id: 'attempt-local',
      orderId: 'order-local',
      provider: 'razorpay',
      providerEnvironment: 'test',
      gatewayOrderId: 'order-provider',
      amount: 12500,
      currency: 'INR',
      status: 'created',
      gatewayPaymentId: null,
      stockReservationId: null,
      ...attemptOverrides,
    },
    outbox: [],
  }
  const tx = {
    $queryRaw: async () => [],
    order: {
      findUnique: async () => state.order,
      update: async ({ data }) => Object.assign(state.order, data),
    },
    paymentAttempt: {
      findUnique: async () => state.attempt,
      update: async ({ data }) => Object.assign(state.attempt, data),
    },
    paymentOutboxEvent: {
      upsert: async ({ create }) => {
        state.outbox.push(create)
        return create
      },
    },
  }
  return {
    state,
    $transaction: async (callback) => callback(tx),
  }
}

const evidence = {
  orderId: 'order-local',
  attemptId: 'attempt-local',
  paymentId: 'payment-provider',
  providerOrderId: 'order-provider',
  amount: 12500,
  environment: 'test',
  actorId: 'user-local',
}

test('persists a provider-confirmed payment failure idempotently', async () => {
  const client = createClient()

  assert.deepEqual(await persistProviderConfirmedPaymentFailure({ client, ...evidence }), { result: 'failed' })
  assert.equal(client.state.attempt.status, 'failed')
  assert.equal(client.state.attempt.gatewayPaymentId, evidence.paymentId)
  assert.equal(client.state.order.paymentStatus, 'failed')
  assert.equal(client.state.outbox.length, 1)

  assert.deepEqual(await persistProviderConfirmedPaymentFailure({ client, ...evidence }), { result: 'failed' })
  assert.equal(client.state.outbox.length, 1)
})

test('does not apply failure evidence that mismatches the durable payment amount', async () => {
  const client = createClient()

  assert.deepEqual(
    await persistProviderConfirmedPaymentFailure({
      client,
      ...evidence,
      amount: evidence.amount + 1,
    }),
    { result: 'conflict' },
  )
  assert.equal(client.state.attempt.status, 'created')
  assert.equal(client.state.order.paymentStatus, 'processing')
  assert.equal(client.state.outbox.length, 0)
})

test('does not fail an order while cancellation is being reviewed', async () => {
  const client = createClient({
    cancellationRequest: { status: 'requested' },
  })

  assert.deepEqual(await persistProviderConfirmedPaymentFailure({ client, ...evidence }), { result: 'conflict' })
  assert.equal(client.state.attempt.status, 'created')
  assert.equal(client.state.order.paymentStatus, 'processing')
  assert.equal(client.state.outbox.length, 0)
})

test('only treats matching paid evidence as an idempotent duplicate', async () => {
  const matchingClient = createClient({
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
  const conflictingClient = createClient({
    order: {
      paymentStatus: 'paid',
      razorpayOrderId: 'another-order',
      razorpayPaymentId: 'another-payment',
    },
    attempt: {
      status: 'paid',
      gatewayPaymentId: 'another-payment',
    },
  })

  assert.deepEqual(
    await persistProviderConfirmedPaymentFailure({ client: matchingClient, ...evidence }),
    { result: 'already_paid' },
  )
  assert.deepEqual(
    await persistProviderConfirmedPaymentFailure({ client: conflictingClient, ...evidence }),
    { result: 'conflict' },
  )
  assert.equal(conflictingClient.state.attempt.status, 'paid')
  assert.equal(conflictingClient.state.outbox.length, 0)
})
