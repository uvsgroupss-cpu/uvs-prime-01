import assert from 'node:assert/strict'
import test from 'node:test'
import { createPaymentAttempt } from './routes.js'

const CONFIGURATION_KEYS = [
  'PAYMENT_MODE',
  'NODE_ENV',
  'RAZORPAY_ENV',
  'RAZORPAY_CAPTURE_MODE',
  'RAZORPAY_TEST_KEY_ID',
  'RAZORPAY_TEST_KEY_SECRET',
  'RAZORPAY_TEST_WEBHOOK_SECRET',
]

function configureRazorpayTest(context) {
  const original = Object.fromEntries(CONFIGURATION_KEYS.map((key) => [key, process.env[key]]))
  context.after(() => {
    for (const [key, value] of Object.entries(original)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  })
  process.env.PAYMENT_MODE = 'razorpay'
  process.env.NODE_ENV = 'test'
  process.env.RAZORPAY_ENV = 'test'
  process.env.RAZORPAY_CAPTURE_MODE = 'automatic'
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

function createPaymentClient({ failTransactionAt } = {}) {
  const state = {
    order: {
      id: 'order-local',
      orderNumber: 'UVS-TEST',
      total: 125,
      paymentExpiresAt: new Date(Date.now() + 30 * 60 * 1000),
      stockReservationId: 'reservation-1',
      status: 'pending',
      cancellationRequest: null,
    },
    attempts: [],
    nextId: 1,
    transactionOptions: [],
  }
  let transactionTail = Promise.resolve()
  let transactionCount = 0
  const client = {
    state,
    paymentDataEnvironment: {
      findUnique: async () => ({ id: 'primary', environment: 'test' }),
    },
    order: {
      findUnique: async () => state.order,
      update: async ({ data }) => Object.assign(state.order, data),
    },
    paymentAttempt: {
      findFirst: async ({ where }) => state.attempts
        .filter((attempt) => attempt.orderId === where.orderId && where.status.in.includes(attempt.status))
        .sort((left, right) => right.createdAt - left.createdAt)[0] || null,
      create: async ({ data }) => {
        const attempt = { id: `attempt-${state.nextId++}`, createdAt: new Date(), ...data }
        state.attempts.push(attempt)
        return attempt
      },
      findUnique: async ({ where }) => state.attempts.find((attempt) => attempt.id === where.id) || null,
      update: async ({ where, data }) => {
        const attempt = state.attempts.find((item) => item.id === where.id)
        Object.assign(attempt, data)
        return attempt
      },
      updateMany: async ({ where, data }) => {
        const attempt = state.attempts.find((item) => item.id === where.id
          && item.status === where.status
          && (where.gatewayOrderId === null ? item.gatewayOrderId == null : item.gatewayOrderId === where.gatewayOrderId))
        if (!attempt) return { count: 0 }
        Object.assign(attempt, data)
        return { count: 1 }
      },
    },
    $queryRaw: async () => [],
    $transaction: async (callback, options) => {
      transactionCount += 1
      state.transactionOptions.push(options)
      const previous = transactionTail
      let release
      transactionTail = new Promise((resolve) => { release = resolve })
      await previous
      try {
        if (transactionCount === failTransactionAt) {
          throw Object.assign(new Error('Interactive transaction expired.'), { code: 'P2028' })
        }
        return await callback(client)
      } finally {
        release()
      }
    },
  }
  return client
}

const order = {
  id: 'order-local',
  orderNumber: 'UVS-TEST',
  total: 125,
  paymentExpiresAt: new Date(Date.now() + 30 * 60 * 1000),
}

test('persists a Razorpay operation intent before making the provider request', async (context) => {
  configureRazorpayTest(context)
  const client = createPaymentClient()
  let providerCalls = 0
  const result = await createPaymentAttempt(order, {
    client,
    createProviderOrder: async ({ orderNumber, amount }) => {
      providerCalls += 1
      assert.equal(orderNumber, order.orderNumber)
      assert.equal(amount, 12500)
      const intent = client.state.attempts[0]
      assert.equal(intent.status, 'creating')
      assert.equal(intent.provider, 'razorpay')
      assert.equal(intent.providerEnvironment, 'test')
      assert.equal(intent.captureMode, 'automatic')
      assert.ok(intent.operationKey)
      assert.equal(intent.gatewayOrderId, undefined)
      return {
        gatewayOrder: { id: 'order_provider_1', amount: 12500, currency: 'INR' },
        keyId: 'rzp_test_synthetic',
      }
    },
  })

  assert.equal(providerCalls, 1)
  assert.equal(result.attempt.status, 'created')
  assert.equal(result.attempt.gatewayOrderId, 'order_provider_1')
  assert.equal(client.state.order.razorpayOrderId, 'order_provider_1')
  assert.deepEqual(client.state.transactionOptions[0], {
    maxWait: 5_000,
    timeout: 10_000,
    isolationLevel: 'Serializable',
  })
})

test('intent transaction failure occurs before any provider request', async (context) => {
  configureRazorpayTest(context)
  const client = createPaymentClient({ failTransactionAt: 1 })
  let providerCalls = 0

  await assert.rejects(
    createPaymentAttempt(order, {
      client,
      createProviderOrder: async () => {
        providerCalls += 1
        throw new Error('Provider must not be called.')
      },
    }),
    (error) => error.code === 'P2028',
  )

  assert.equal(providerCalls, 0)
  assert.equal(client.state.attempts.length, 0)
})

test('ambiguous provider timeout remains unresolved and blocks automatic retries', async (context) => {
  configureRazorpayTest(context)
  const client = createPaymentClient()
  let providerCalls = 0
  const createProviderOrder = async () => {
    providerCalls += 1
    throw Object.assign(new Error('uncertain'), { code: 'RAZORPAY_PROVIDER_OUTCOME_UNKNOWN' })
  }

  await assert.rejects(
    createPaymentAttempt(order, { client, createProviderOrder }),
    (error) => error.code === 'RAZORPAY_PROVIDER_OUTCOME_UNKNOWN',
  )
  assert.equal(client.state.attempts[0].status, 'unknown')
  assert.match(client.state.attempts[0].failureReason, /manual reconciliation/)

  await assert.rejects(
    createPaymentAttempt(order, { client, createProviderOrder }),
    (error) => error.status === 409,
  )
  assert.equal(providerCalls, 1)
  assert.equal(client.state.attempts.length, 1)
})

test('known pre-order rejection synchronizes failed payment status without retrying the provider', async (context) => {
  configureRazorpayTest(context)
  const client = createPaymentClient()
  let providerCalls = 0

  await assert.rejects(
    createPaymentAttempt(order, {
      client,
      createProviderOrder: async () => {
        providerCalls += 1
        throw Object.assign(new Error('synthetic configuration rejection'), { code: 'PAYMENT_CONFIGURATION_INVALID' })
      },
    }),
    (error) => error.code === 'PAYMENT_CONFIGURATION_INVALID',
  )

  assert.equal(providerCalls, 1)
  assert.equal(client.state.attempts[0].status, 'failed')
  assert.equal(client.state.order.paymentStatus, 'failed')
})

test('known Razorpay order ID is quarantined when its checkout transaction fails', async (context) => {
  configureRazorpayTest(context)
  const client = createPaymentClient({ failTransactionAt: 2 })
  const originalConsoleError = console.error
  const messages = []
  context.after(() => { console.error = originalConsoleError })
  console.error = (...args) => messages.push(args)
  let providerCalls = 0
  const createProviderOrder = async () => {
    providerCalls += 1
    return {
      gatewayOrder: { id: 'order_provider_persist_recovery', amount: 12500, currency: 'INR' },
      keyId: 'rzp_test_synthetic',
    }
  }

  await assert.rejects(
    createPaymentAttempt(order, {
      client,
      createProviderOrder,
      correlationId: '5bd7ca09-cd2e-40be-9930-090b32cce088',
    }),
    (error) => error.code === 'P2028'
      && error.status === 503
      && /requires reconciliation; do not retry/.test(error.message),
  )
  assert.equal(client.state.attempts[0].status, 'unknown')
  assert.equal(client.state.attempts[0].gatewayOrderId, 'order_provider_persist_recovery')
  assert.match(JSON.stringify(messages), /5bd7ca09-cd2e-40be-9930-090b32cce088/)
  assert.equal(JSON.stringify(messages).includes('order_provider_persist_recovery'), false)

  await assert.rejects(
    createPaymentAttempt(order, { client, createProviderOrder }),
    (error) => error.status === 409,
  )
  assert.equal(providerCalls, 1)
})

test('failed provider-order recovery stays blocked and logs only safe correlation metadata', async (context) => {
  configureRazorpayTest(context)
  const client = createPaymentClient({ failTransactionAt: 2 })
  const originalConsoleError = console.error
  const messages = []
  context.after(() => { console.error = originalConsoleError })
  console.error = (...args) => messages.push(args)
  client.paymentAttempt.findUnique = async () => null
  client.paymentAttempt.updateMany = async () => {
    throw Object.assign(new Error('synthetic private recovery detail'), { code: 'P2028' })
  }
  let providerCalls = 0
  const createProviderOrder = async () => {
    providerCalls += 1
    return {
      gatewayOrder: { id: 'order_provider_recovery_failure', amount: 12500, currency: 'INR' },
      keyId: 'rzp_test_synthetic',
    }
  }

  await assert.rejects(
    createPaymentAttempt(order, {
      client,
      createProviderOrder,
      correlationId: '95e46be8-2c88-4824-8b2f-92e55721ca31',
    }),
    (error) => error.code === 'P2028'
      && error.status === 503
      && /created, but checkout could not save it/.test(error.message),
  )
  assert.equal(client.state.attempts[0].status, 'creating')
  assert.equal(client.state.attempts[0].gatewayOrderId, undefined)
  assert.equal(providerCalls, 1)
  const loggedMessages = JSON.stringify(messages)
  assert.match(loggedMessages, /95e46be8-2c88-4824-8b2f-92e55721ca31/)
  assert.match(loggedMessages, /payment\.order\.persist/)
  assert.equal(loggedMessages.includes('synthetic private recovery detail'), false)
  assert.equal(loggedMessages.includes('order_provider_recovery_failure'), false)

  await assert.rejects(
    createPaymentAttempt(order, { client, createProviderOrder }),
    (error) => error.status === 409,
  )
  assert.equal(providerCalls, 1)
})

test('authorized payment attempt blocks a new provider operation', async (context) => {
  configureRazorpayTest(context)
  const client = createPaymentClient()
  client.state.attempts.push({
    id: 'attempt-authorized',
    orderId: 'order-local',
    status: 'authorized',
    createdAt: new Date(),
  })
  let providerCalls = 0

  await assert.rejects(
    createPaymentAttempt(order, {
      client,
      createProviderOrder: async () => {
        providerCalls += 1
        throw new Error('An authorized attempt must not start another provider order.')
      },
    }),
    (error) => error.status === 409,
  )

  assert.equal(providerCalls, 0)
  assert.equal(client.state.attempts.length, 1)
})

test('concurrent checkout requests create only one provider operation', async (context) => {
  configureRazorpayTest(context)
  const client = createPaymentClient()
  let providerCalls = 0
  const createProviderOrder = async () => {
    providerCalls += 1
    await new Promise((resolve) => setTimeout(resolve, 5))
    return {
      gatewayOrder: { id: 'order_provider_concurrent', amount: 12500, currency: 'INR' },
      keyId: 'rzp_test_synthetic',
    }
  }
  const results = await Promise.allSettled([
    createPaymentAttempt(order, { client, createProviderOrder }),
    createPaymentAttempt(order, { client, createProviderOrder }),
  ])

  assert.equal(providerCalls, 1)
  assert.equal(client.state.attempts.length, 1)
  const fulfilled = results.filter((result) => result.status === 'fulfilled')
  assert.ok(fulfilled.length >= 1)
  assert.ok(fulfilled.every((result) => result.value.attempt.gatewayOrderId === 'order_provider_concurrent'))
})

test('database environment marker mismatch blocks before provider order creation', async (context) => {
  configureRazorpayTest(context)
  const client = createPaymentClient()
  client.paymentDataEnvironment.findUnique = async () => ({ id: 'primary', environment: 'live' })
  let providerCalls = 0

  await assert.rejects(
    createPaymentAttempt(order, {
      client,
      createProviderOrder: async () => {
        providerCalls += 1
        throw new Error('Provider must not be called.')
      },
    }),
    (error) => error.code === 'PAYMENT_DATA_ENVIRONMENT_MISMATCH',
  )

  assert.equal(providerCalls, 0)
  assert.equal(client.state.attempts.length, 0)
})
