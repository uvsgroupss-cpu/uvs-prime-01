import assert from 'node:assert/strict'
import test from 'node:test'
import { createAdminRemainingController } from './controllers/admin-remaining.controller.js'
import { razorpayEnvironment } from './payment.js'

const CONFIGURATION_KEYS = [
  'NODE_ENV',
  'VERCEL_ENV',
  'PAYMENT_MODE',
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
  'DATABASE_URL',
  'DIRECT_URL',
]
const PROVIDER_ORDER_ID = 'order_Provider123'
const STAGING_DATABASE_URL = 'postgresql://postgres.pivuggvhevmyyutifagx:synthetic@aws-0-us-east-1.pooler.supabase.com:6543/postgres'
const STAGING_DIRECT_URL = 'postgresql://postgres:synthetic@db.pivuggvhevmyyutifagx.supabase.co:5432/postgres'

function configureRazorpayTest(context, { nodeEnv, vercelEnv } = {}) {
  const original = Object.fromEntries(CONFIGURATION_KEYS.map((key) => [key, process.env[key]]))
  context.after(() => {
    for (const [key, value] of Object.entries(original)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  })
  process.env.NODE_ENV = nodeEnv || (vercelEnv === 'preview' ? 'production' : 'test')
  process.env.PAYMENT_MODE = 'razorpay'
  if (vercelEnv) process.env.VERCEL_ENV = vercelEnv
  else delete process.env.VERCEL_ENV
  process.env.RAZORPAY_ENV = 'test'
  process.env.RAZORPAY_CAPTURE_MODE = 'automatic'
  process.env.RAZORPAY_TEST_KEY_ID = 'rzp_test_synthetic'
  process.env.RAZORPAY_TEST_KEY_SECRET = 'synthetic-private-key'
  process.env.RAZORPAY_TEST_WEBHOOK_SECRET = 'synthetic-webhook-secret'
  process.env.DATABASE_URL = STAGING_DATABASE_URL
  process.env.DIRECT_URL = STAGING_DIRECT_URL
  for (const key of CONFIGURATION_KEYS) {
    if (!['NODE_ENV', 'VERCEL_ENV', 'PAYMENT_MODE', 'RAZORPAY_ENV', 'RAZORPAY_CAPTURE_MODE', 'RAZORPAY_TEST_KEY_ID',
      'RAZORPAY_TEST_KEY_SECRET', 'RAZORPAY_TEST_WEBHOOK_SECRET', 'DATABASE_URL', 'DIRECT_URL'].includes(key)) {
      delete process.env[key]
    }
  }
}

function createStore({
  user = { id: 'reconciliation-admin', role: 'admin', paymentReconciliationEnabled: true },
  attempt = {},
  order = {},
  otherAttempts = [],
  otherOrders = [],
  failTransaction = false,
  orderUpdateCount = 1,
  databaseEnvironment = 'test',
} = {}) {
  let state = {
    attempt: {
      id: 'attempt-local',
      orderId: 'order-local',
      provider: 'razorpay',
      providerEnvironment: 'test',
      status: 'creating',
      gatewayOrderId: null,
      amount: 12500,
      currency: 'INR',
      creationStartedAt: new Date(Date.now() - 10 * 60 * 1000),
      createdAt: new Date(),
      ...attempt,
    },
    order: {
      id: 'order-local',
      orderNumber: 'UVS-RECONCILE-001',
      total: 125,
      paymentMethod: 'online',
      paymentStatus: 'processing',
      status: 'pending',
      stockReserved: true,
      razorpayOrderId: null,
      ...order,
    },
    otherAttempts: structuredClone(otherAttempts),
    otherOrders: structuredClone(otherOrders),
    audits: [],
  }
  let transactionTail = Promise.resolve()
  const calls = { access: [], candidateQueries: [], environmentReads: 0, transactionCount: 0 }

  function makeTransactionClient(working) {
    const orders = [working.order, ...working.otherOrders]
    const attempts = [working.attempt, ...working.otherAttempts]
    return {
      $queryRaw: async () => [],
      paymentAttempt: {
        findUnique: async ({ where }) => {
          const found = where.id
            ? attempts.find((row) => row.id === where.id)
            : attempts.find((row) => row.gatewayOrderId === where.gatewayOrderId)
          return found ? { ...found, order: orders.find((row) => row.id === found.orderId) || null } : null
        },
        updateMany: async ({ where, data }) => {
          const found = attempts.find((row) => row.id === where.id
            && row.orderId === where.orderId
            && row.provider === where.provider
            && row.providerEnvironment === where.providerEnvironment
            && row.status === where.status
            && row.gatewayOrderId === where.gatewayOrderId)
          if (!found) return { count: 0 }
          Object.assign(found, data)
          return { count: 1 }
        },
      },
      order: {
        findUnique: async ({ where }) => {
          const found = where.id
            ? orders.find((row) => row.id === where.id)
            : orders.find((row) => row.razorpayOrderId === where.razorpayOrderId)
          return found || null
        },
        updateMany: async ({ where, data }) => {
          const found = orders.find((row) => row.id === where.id
            && where.OR.some((condition) => condition.razorpayOrderId === row.razorpayOrderId))
          if (!found || orderUpdateCount !== 1) return { count: 0 }
          Object.assign(found, data)
          return { count: 1 }
        },
      },
      marketplaceAuditLog: {
        create: async ({ data }) => {
          working.audits.push(data)
          return data
        },
      },
    }
  }

  const prisma = {
    paymentDataEnvironment: {
      findUnique: async () => {
        calls.environmentReads += 1
        return databaseEnvironment ? { id: 'primary', environment: databaseEnvironment } : null
      },
    },
    user: {
      findFirst: async (options) => {
        calls.access.push(options)
        return user.id === options.where.id
          && user.role === options.where.role
          && user.paymentReconciliationEnabled === options.where.paymentReconciliationEnabled
          ? { id: user.id }
          : null
      },
    },
    paymentAttempt: {
      findFirst: async ({ where }) => {
        if (where.orderId) {
          return state.attempt.orderId === where.orderId ? { id: state.attempt.id } : null
        }
        const attempt = state.attempt
        const statusMatches = !where.status || where.status.in.includes(attempt.status)
        const createdAtMatches = !where.createdAt
          || attempt.createdAt >= where.createdAt.gte
        if (where.id !== attempt.id
          || attempt.provider !== where.provider
          || attempt.providerEnvironment !== where.providerEnvironment
          || !statusMatches
          || !attempt.gatewayOrderId
          || !createdAtMatches
          || state.order.paymentMethod !== 'online') return null
        return { ...attempt, order: state.order }
      },
      findMany: async (options) => {
        calls.candidateQueries.push(options)
        if (options.where.status === 'creating') {
          const attempt = state.attempt
          return attempt.status === 'creating'
            ? [{
                id: attempt.id,
                providerEnvironment: attempt.providerEnvironment,
                amount: attempt.amount,
                currency: attempt.currency,
                creationStartedAt: attempt.creationStartedAt,
                order: { orderNumber: state.order.orderNumber },
              }]
            : []
        }
        return [{
          id: state.attempt.id,
          provider: state.attempt.provider,
          providerEnvironment: state.attempt.providerEnvironment,
          captureMode: 'automatic',
          status: state.attempt.status,
          amount: state.attempt.amount,
          currency: state.attempt.currency,
          createdAt: state.attempt.creationStartedAt,
          updatedAt: state.attempt.creationStartedAt,
          order: { orderNumber: state.order.orderNumber },
        }]
      },
    },
    webhookEvent: { findMany: async () => [] },
    orderLifecycleEvent: { findMany: async () => [] },
    $transaction: async (callback) => {
      calls.transactionCount += 1
      const previous = transactionTail
      let release
      transactionTail = new Promise((resolve) => { release = resolve })
      await previous
      try {
        if (failTransaction) throw Object.assign(new Error('synthetic transaction failure'), { code: 'P2028' })
        const working = structuredClone(state)
        const result = await callback(makeTransactionClient(working))
        state = working
        return result
      } finally {
        release()
      }
    },
  }

  return {
    prisma,
    calls,
    get state() { return state },
    handlers: createAdminRemainingController({ prisma }),
  }
}

function responseStub() {
  return {
    statusCode: 200,
    headers: {},
    status(code) {
      this.statusCode = code
      return this
    },
    set(name, value) {
      this.headers[name.toLowerCase()] = value
      return this
    },
    json(payload) {
      this.payload = payload
      return this
    },
  }
}

async function invoke(store, handlerKey, {
  user = { id: 'reconciliation-admin', role: 'admin' },
  params = { id: 'attempt-local' },
  query = {},
  body = { providerOrderId: PROVIDER_ORDER_ID, operatorConfirmed: true },
} = {}) {
  const response = responseStub()
  let nextError
  await store.handlers[handlerKey](
    { user, params, query, body, correlationId: 'a7f69a19-8f02-4f89-9f7a-74f9b9d1db9e' },
    response,
    (error) => { nextError = error },
  )
  return { response, nextError }
}

test('Preview Admin diagnostic reads a recent matching Test order without caching', async (context) => {
  configureRazorpayTest(context, { nodeEnv: 'production', vercelEnv: 'preview' })
  const store = createStore({
    attempt: {
      status: 'created',
      gatewayOrderId: PROVIDER_ORDER_ID,
      amount: 100,
      createdAt: new Date(),
    },
    order: { total: 1, razorpayOrderId: PROVIDER_ORDER_ID },
  })
  const originalFetch = globalThis.fetch
  const requests = []
  context.after(() => { globalThis.fetch = originalFetch })
  globalThis.fetch = async (url, options) => {
    requests.push({ url: String(url), options })
    const payload = String(url).endsWith('/payments')
      ? { items: [] }
      : {
          id: PROVIDER_ORDER_ID,
          amount: 100,
          currency: 'INR',
          status: 'created',
          amount_paid: 0,
          amount_due: 100,
          attempts: 0,
        }
    return new Response(JSON.stringify(payload), { status: 200 })
  }

  const { response, nextError } = await invoke(store, 'GET /payment-reconciliation/attempts/:id/test-order', {
    params: { id: 'attempt-local' },
    body: undefined,
  })

  assert.equal(nextError, undefined)
  assert.equal(response.statusCode, 200)
  assert.equal(response.headers['cache-control'], 'no-store')
  assert.deepEqual(response.payload.data.localOrder, {
    orderNumber: 'UVS-RECONCILE-001',
    amountInr: 1,
    paymentStatus: 'processing',
    status: 'pending',
    attemptStatus: 'created',
  })
  assert.deepEqual(response.payload.data.provider.order, {
    id: PROVIDER_ORDER_ID,
    amountInr: 1,
    currency: 'INR',
    status: 'created',
    amountPaidInr: 0,
    amountDueInr: 1,
    attempts: 0,
  })
  assert.deepEqual(response.payload.data.provider.paymentAttempts, [])
  assert.equal(response.payload.data.eligibleForOneRupeeCheckout, true)
  assert.deepEqual(response.payload.data.eligibilityReasons, [])
  assert.equal(requests.length, 2)
  assert.deepEqual(requests.map(({ options }) => options.method || 'GET'), ['GET', 'GET'])
  assert.equal(requests.every(({ url }) => url.startsWith('https://api.razorpay.com/v1/orders/')), true)
  assert.equal(store.calls.environmentReads, 1)
  assert.equal(store.calls.transactionCount, 0)
})

test('Test order diagnostic rejects non-Preview, unauthorized, stale, malformed, and mismarked requests before provider access', async (context) => {
  configureRazorpayTest(context)
  const originalFetch = globalThis.fetch
  let providerCalls = 0
  context.after(() => { globalThis.fetch = originalFetch })
  globalThis.fetch = async () => {
    providerCalls += 1
    throw new Error('Invalid diagnostic request contacted Razorpay.')
  }

  const nonPreview = createStore()
  const handlerKey = 'GET /payment-reconciliation/attempts/:id/test-order'
  const unavailable = await invoke(nonPreview, handlerKey, {
    params: { id: 'attempt-local' },
    body: undefined,
  })
  assert.equal(unavailable.response.statusCode, 404)

  process.env.VERCEL_ENV = 'preview'
  process.env.NODE_ENV = 'production'
  const unauthorized = createStore({
    user: { id: 'restricted-admin', role: 'admin', paymentReconciliationEnabled: false },
  })
  const forbidden = await invoke(unauthorized, handlerKey, {
    user: { id: 'restricted-admin', role: 'admin' },
    params: { id: 'attempt-local' },
    body: undefined,
  })
  assert.equal(forbidden.response.statusCode, 403)

  const malformed = await invoke(createStore(), handlerKey, {
    params: { id: '' },
    body: undefined,
  })
  assert.equal(malformed.nextError?.name, 'ZodError')

  const stale = await invoke(createStore({
    attempt: { status: 'created', gatewayOrderId: PROVIDER_ORDER_ID, createdAt: new Date(Date.now() - 8 * 24 * 60 * 60 * 1000) },
  }), handlerKey, {
    params: { id: 'attempt-local' },
    body: undefined,
  })
  assert.equal(stale.response.statusCode, 404)

  const mismatch = await invoke(createStore({ databaseEnvironment: 'live' }), handlerKey, {
    params: { id: 'attempt-local' },
    body: undefined,
  })
  assert.equal(mismatch.nextError?.code, 'PAYMENT_DATA_ENVIRONMENT_MISMATCH')
  assert.equal(providerCalls, 0)
})

test('Test order diagnostic rejects non-Staging database URLs before database or provider access', async (context) => {
  configureRazorpayTest(context, { nodeEnv: 'production', vercelEnv: 'preview' })
  const originalFetch = globalThis.fetch
  let providerCalls = 0
  context.after(() => { globalThis.fetch = originalFetch })
  globalThis.fetch = async () => {
    providerCalls += 1
    throw new Error('Invalid diagnostic request contacted Razorpay.')
  }

  const handlerKey = 'GET /payment-reconciliation/attempts/:id/test-order'
  for (const variableName of ['DATABASE_URL', 'DIRECT_URL']) {
    process.env[variableName] = `postgresql://postgres:synthetic@db.awsmydslvxuujzetlptc.supabase.co:5432/postgres`
    const store = createStore()
    const result = await invoke(store, handlerKey, {
      params: { id: 'attempt-local' },
      body: undefined,
    })

    assert.equal(result.response.statusCode, 503)
    assert.match(result.response.payload.error.message, /approved Staging database configuration/)
    assert.equal(store.calls.access.length, 0)
    assert.equal(store.calls.environmentReads, 0)
    assert.equal(store.calls.candidateQueries.length, 0)
  }
  assert.equal(providerCalls, 0)
})

test('lists only stale creating Razorpay attempts with no provider order ID', async (context) => {
  configureRazorpayTest(context)
  assert.equal(razorpayEnvironment(), 'test')
  const store = createStore()
  const { response, nextError } = await invoke(store, 'GET /payment-reconciliation', {
    params: {},
    body: undefined,
  })

  assert.equal(nextError, undefined)
  assert.equal(response.statusCode, 200)
  assert.equal(store.calls.candidateQueries.length, 2)
  assert.equal(response.payload.data.staleCreatingAttempts.length, 1)
  assert.equal(response.payload.data.staleCreatingAttempts[0].order.orderNumber, 'UVS-RECONCILE-001')
  assert.equal(response.payload.data.staleCreatingAttempts[0].amount, 125)
  assert.equal(Object.hasOwn(response.payload.data.staleCreatingAttempts[0], 'gatewayOrderId'), false)
  const query = store.calls.candidateQueries[1]
  assert.equal(query.where.provider, 'razorpay')
  assert.equal(query.where.providerEnvironment, 'test')
  assert.equal(query.where.status, 'creating')
  assert.equal(query.where.gatewayOrderId, null)
  assert.equal(query.where.order.is.paymentMethod, 'online')
  assert.ok(Math.abs((Date.now() - query.where.creationStartedAt.lte.getTime()) - 5 * 60 * 1000) < 1000)
  assert.equal(query.take, 100)
})

test('Preview reconciliation selects Test Mode despite production NODE_ENV', async (context) => {
  configureRazorpayTest(context, { nodeEnv: 'production', vercelEnv: 'preview' })
  assert.equal(razorpayEnvironment(), 'test')
  const store = createStore()
  const { response, nextError } = await invoke(store, 'GET /payment-reconciliation', {
    params: {},
    body: undefined,
  })

  assert.equal(nextError, undefined)
  assert.equal(response.statusCode, 200)
  assert.equal(response.payload.data.environment, 'test')
  assert.equal(store.calls.environmentReads, 1)
  assert.equal(store.calls.candidateQueries[1].where.providerEnvironment, 'test')
})

test('fails closed when the database environment marker disagrees with Razorpay runtime', async (context) => {
  configureRazorpayTest(context)
  const store = createStore({ databaseEnvironment: 'live' })

  const listResult = await invoke(store, 'GET /payment-reconciliation', {
    params: {},
    body: undefined,
  })
  const attachResult = await invoke(store, 'POST /payment-reconciliation/attempts/:id/attach-provider-order')

  assert.equal(listResult.nextError?.code, 'PAYMENT_DATA_ENVIRONMENT_MISMATCH')
  assert.equal(attachResult.nextError?.code, 'PAYMENT_DATA_ENVIRONMENT_MISMATCH')
  assert.equal(store.calls.environmentReads, 2)
  assert.equal(store.calls.candidateQueries.length, 0)
  assert.equal(store.calls.transactionCount, 0)
  assert.equal(store.state.attempt.gatewayOrderId, null)
  assert.equal(store.state.audits.length, 0)
})

test('valid reconciliation attaches the ID, audits the operator, and leaves payment unresolved', async (context) => {
  configureRazorpayTest(context)
  const store = createStore()
  const originalFetch = globalThis.fetch
  let providerCalls = 0
  globalThis.fetch = async () => {
    providerCalls += 1
    throw new Error('Reconciliation must not contact a provider.')
  }
  context.after(() => { globalThis.fetch = originalFetch })

  const { response, nextError } = await invoke(store, 'POST /payment-reconciliation/attempts/:id/attach-provider-order')

  assert.equal(nextError, undefined)
  assert.equal(response.statusCode, 200)
  assert.deepEqual(response.payload.data, {
    attemptId: 'attempt-local',
    status: 'unknown',
    reconciled: true,
    duplicate: false,
  })
  assert.equal(store.state.attempt.gatewayOrderId, PROVIDER_ORDER_ID)
  assert.equal(store.state.attempt.status, 'unknown')
  assert.equal(store.state.order.razorpayOrderId, PROVIDER_ORDER_ID)
  assert.equal(store.state.order.paymentStatus, 'processing')
  assert.equal(store.state.audits.length, 1)
  assert.equal(store.state.audits[0].actorUserId, 'reconciliation-admin')
  assert.equal(store.state.audits[0].targetId, 'attempt-local')
  assert.equal(store.state.audits[0].action, 'payment_attempt.provider_order_reconciled')
  assert.equal(store.state.audits[0].requestId, 'a7f69a19-8f02-4f89-9f7a-74f9b9d1db9e')
  assert.equal(JSON.stringify(store.state.audits).includes(PROVIDER_ORDER_ID), false)
  assert.equal(providerCalls, 0)
})

test('rejects malformed or unconfirmed provider order IDs before opening a transaction', async (context) => {
  configureRazorpayTest(context)
  const store = createStore()

  for (const body of [
    { providerOrderId: 'not-an-order', operatorConfirmed: true },
    { providerOrderId: 'order_valid', operatorConfirmed: false },
    { providerOrderId: ' order_valid ', operatorConfirmed: true },
    { providerOrderId: 'order_valid', operatorConfirmed: true, extra: 'unexpected' },
  ]) {
    const { nextError } = await invoke(store, 'POST /payment-reconciliation/attempts/:id/attach-provider-order', { body })
    assert.equal(nextError?.name, 'ZodError')
  }
  assert.equal(store.calls.transactionCount, 0)
})

test('rejects attempt and order relationship mismatches', async (context) => {
  configureRazorpayTest(context)
  const store = createStore({ attempt: { orderId: 'different-order' } })

  const { response, nextError } = await invoke(store, 'POST /payment-reconciliation/attempts/:id/attach-provider-order')

  assert.equal(nextError, undefined)
  assert.equal(response.statusCode, 409)
  assert.equal(store.state.attempt.gatewayOrderId, null)
  assert.equal(store.state.audits.length, 0)
})

test('rejects an attempt that has not reached the stale-creation threshold', async (context) => {
  configureRazorpayTest(context)
  const store = createStore({
    attempt: { creationStartedAt: new Date(Date.now() - 60 * 1000) },
  })

  const { response } = await invoke(store, 'POST /payment-reconciliation/attempts/:id/attach-provider-order')

  assert.equal(response.statusCode, 409)
  assert.equal(store.state.attempt.status, 'creating')
  assert.equal(store.state.attempt.gatewayOrderId, null)
  assert.equal(store.state.audits.length, 0)
})

test('rejects conflicting IDs on the order or another attempt', async (context) => {
  configureRazorpayTest(context)
  const conflictingOrder = createStore({ order: { razorpayOrderId: 'order_different' } })
  const duplicateAttempt = createStore({
    otherAttempts: [{
      id: 'attempt-other',
      orderId: 'order-other',
      provider: 'razorpay',
      providerEnvironment: 'test',
      gatewayOrderId: PROVIDER_ORDER_ID,
    }],
    otherOrders: [{ id: 'order-other', razorpayOrderId: null }],
  })

  for (const store of [conflictingOrder, duplicateAttempt]) {
    const { response } = await invoke(store, 'POST /payment-reconciliation/attempts/:id/attach-provider-order')
    assert.equal(response.statusCode, 409)
    assert.equal(store.state.attempt.gatewayOrderId, null)
    assert.equal(store.state.audits.length, 0)
  }
})

test('requires the dedicated reconciliation permission, not merely an admin or customer session', async (context) => {
  configureRazorpayTest(context)
  const users = [
    { id: 'restricted-admin', role: 'admin', paymentReconciliationEnabled: false },
    { id: 'ordinary-customer', role: 'customer', paymentReconciliationEnabled: false },
  ]

  for (const user of users) {
    const store = createStore({ user })
    const { response } = await invoke(store, 'POST /payment-reconciliation/attempts/:id/attach-provider-order', { user })
    assert.equal(response.statusCode, 403)
    assert.equal(store.calls.transactionCount, 0)
  }
})

test('repeated reconciliation is idempotent and creates only one audit record', async (context) => {
  configureRazorpayTest(context)
  const store = createStore()

  const first = await invoke(store, 'POST /payment-reconciliation/attempts/:id/attach-provider-order')
  const repeated = await invoke(store, 'POST /payment-reconciliation/attempts/:id/attach-provider-order')

  assert.equal(first.response.statusCode, 200)
  assert.equal(first.response.payload.data.duplicate, false)
  assert.equal(repeated.response.statusCode, 200)
  assert.equal(repeated.response.payload.data.duplicate, true)
  assert.equal(store.state.audits.length, 1)
  assert.equal(store.state.attempt.status, 'unknown')
})

test('concurrent identical reconciliations attach once and do not duplicate audit records', async (context) => {
  configureRazorpayTest(context)
  const store = createStore()
  const handlerKey = 'POST /payment-reconciliation/attempts/:id/attach-provider-order'

  const results = await Promise.all([
    invoke(store, handlerKey),
    invoke(store, handlerKey),
  ])

  assert.deepEqual(results.map(({ response }) => response.statusCode), [200, 200])
  assert.equal(store.state.attempt.gatewayOrderId, PROVIDER_ORDER_ID)
  assert.equal(store.state.audits.length, 1)
  assert.equal(store.calls.transactionCount, 2)
})

test('transaction failure leaves the attempt unchanged and unaudited', async (context) => {
  configureRazorpayTest(context)
  const store = createStore({ failTransaction: true })

  const { nextError } = await invoke(store, 'POST /payment-reconciliation/attempts/:id/attach-provider-order')

  assert.equal(nextError?.code, 'P2028')
  assert.equal(store.state.attempt.status, 'creating')
  assert.equal(store.state.attempt.gatewayOrderId, null)
  assert.equal(store.state.order.razorpayOrderId, null)
  assert.equal(store.state.audits.length, 0)
})

test('conditional order update failure rolls back the attempt update and audit', async (context) => {
  configureRazorpayTest(context)
  const store = createStore({ orderUpdateCount: 0 })

  const { nextError } = await invoke(store, 'POST /payment-reconciliation/attempts/:id/attach-provider-order')

  assert.equal(nextError?.status, 409)
  assert.equal(store.state.attempt.status, 'creating')
  assert.equal(store.state.attempt.gatewayOrderId, null)
  assert.equal(store.state.audits.length, 0)
})
