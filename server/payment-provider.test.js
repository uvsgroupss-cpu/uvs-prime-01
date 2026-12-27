import assert from 'node:assert/strict'
import test from 'node:test'
import {
  createProviderPaymentOrder,
  mockPaymentsEnabled,
  paymentAvailable,
  paymentMode,
  razorpayPublicKeyId,
  simulateMockPaymentResult,
  verifyMockPaymentResult,
} from './payment-provider.js'
import { paymentPayload } from './routes.js'

const CONFIGURATION_KEYS = [
  'PAYMENT_MODE',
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

function saveConfiguration(context) {
  const original = Object.fromEntries(CONFIGURATION_KEYS.map((key) => [key, process.env[key]]))
  context.after(() => {
    for (const [key, value] of Object.entries(original)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  })
}

function configureRazorpay(
  environment,
  runtime = environment === 'live' ? 'production' : 'development',
  vercelEnvironment,
) {
  for (const key of CONFIGURATION_KEYS) delete process.env[key]
  process.env.PAYMENT_MODE = 'razorpay'
  process.env.NODE_ENV = runtime
  if (vercelEnvironment) process.env.VERCEL_ENV = vercelEnvironment
  process.env.RAZORPAY_ENV = environment
  process.env.RAZORPAY_CAPTURE_MODE = 'automatic'
  const prefix = environment === 'live' ? 'RAZORPAY_LIVE' : 'RAZORPAY_TEST'
  process.env[`${prefix}_KEY_ID`] = environment === 'live' ? 'rzp_live_synthetic' : 'rzp_test_synthetic'
  process.env[`${prefix}_KEY_SECRET`] = `${environment}-synthetic-secret`
  process.env[`${prefix}_WEBHOOK_SECRET`] = `${environment}-synthetic-webhook-secret`
}

test('mock mode stays local and is unavailable in production', async (context) => {
  saveConfiguration(context)
  const originalFetch = globalThis.fetch
  context.after(() => { globalThis.fetch = originalFetch })
  for (const key of CONFIGURATION_KEYS) delete process.env[key]
  process.env.PAYMENT_MODE = 'mock'
  process.env.NODE_ENV = 'development'
  globalThis.fetch = async () => { throw new Error('Mock provider must not use the network.') }

  assert.equal(paymentMode(), 'mock')
  assert.equal(paymentAvailable(), true)
  const created = await createProviderPaymentOrder({ orderNumber: 'UVS-MOCK-1', amount: 12345 })
  assert.equal(created.provider, 'mock')
  assert.equal(created.gatewayOrder.amount, 12345)
  assert.equal(created.gatewayOrder.currency, 'INR')

  const attempt = { gatewayOrderId: created.gatewayOrder.id, amount: 12345, currency: 'INR' }
  for (const outcome of ['success', 'failure', 'cancelled']) {
    const result = simulateMockPaymentResult(attempt, outcome)
    assert.equal(result.valid, true)
    assert.equal(result.status, { success: 'captured', failure: 'failed', cancelled: 'cancelled' }[outcome])
  }
  assert.equal(simulateMockPaymentResult(attempt, 'invalid_response').valid, false)
  assert.equal(simulateMockPaymentResult(attempt, 'invalid_signature').valid, false)

  process.env.NODE_ENV = 'production'
  assert.equal(paymentAvailable(), false)
  await assert.rejects(createProviderPaymentOrder({ orderNumber: 'UVS-MOCK-2', amount: 12345 }), /non-production runtime/)
})

test('mock payments fail closed for missing, invalid, and production runtimes', async (context) => {
  saveConfiguration(context)
  const attempt = { gatewayOrderId: 'mock_order_test', amount: 12345, currency: 'INR' }
  process.env.PAYMENT_MODE = 'mock'

  for (const runtime of [undefined, '', 'Production', 'prod', 'preview']) {
    if (runtime === undefined) delete process.env.NODE_ENV
    else process.env.NODE_ENV = runtime
    assert.equal(mockPaymentsEnabled(), false)
    assert.equal(paymentAvailable(), false)
    assert.equal(simulateMockPaymentResult(attempt, 'success'), null)
    assert.equal(verifyMockPaymentResult({ signature: '0'.repeat(64) }), false)
    await assert.rejects(
      createProviderPaymentOrder({ orderNumber: 'UVS-MOCK-INVALID', amount: 12345 }),
      /explicitly configured non-production runtime/,
    )
  }
})

test('mock payments require an explicit mode and allow only development or test runtime', async (context) => {
  saveConfiguration(context)
  const attempt = { gatewayOrderId: 'mock_order_test', amount: 12345, currency: 'INR' }
  delete process.env.PAYMENT_MODE
  process.env.NODE_ENV = 'development'
  assert.equal(paymentAvailable(), false)
  assert.throws(() => paymentMode(), /explicitly set/)
  await assert.rejects(
    createProviderPaymentOrder({ orderNumber: 'UVS-MOCK-UNSET', amount: 12345 }),
    /explicitly set/,
  )

  process.env.PAYMENT_MODE = 'mock'
  for (const runtime of ['development', 'test']) {
    process.env.NODE_ENV = runtime
    assert.equal(mockPaymentsEnabled(), true)
    assert.equal(paymentAvailable(), true)
    const result = simulateMockPaymentResult(attempt, 'success')
    assert.equal(result.valid, true)
    assert.equal(verifyMockPaymentResult(result), true)
  }
})

test('empty or misspelled payment mode never enables mock payments', (context) => {
  saveConfiguration(context)
  process.env.NODE_ENV = 'development'
  for (const mode of [undefined, '', 'moock']) {
    if (mode === undefined) delete process.env.PAYMENT_MODE
    else process.env.PAYMENT_MODE = mode
    assert.equal(paymentAvailable(), false)
    assert.throws(() => paymentMode(), /explicitly set/)
  }
})

test('mock payment payloads are unavailable in production or an unknown runtime', (context) => {
  saveConfiguration(context)
  process.env.PAYMENT_MODE = 'mock'
  for (const runtime of ['production', 'preview', '']) {
    process.env.NODE_ENV = runtime
    assert.throws(() => paymentPayload(
      { id: 'order-local', orderNumber: 'UVS-TEST' },
      {
        id: 'attempt-local',
        provider: 'mock',
        gatewayOrderId: 'mock_order_local',
        amount: 12345,
        currency: 'INR',
      },
      null,
    ), /Mock payment sessions are unavailable/)
  }
})

for (const environment of ['test', 'live']) {
  test(`Razorpay ${environment} mode uses only its selected credentials`, async (context) => {
    saveConfiguration(context)
    const originalFetch = globalThis.fetch
    context.after(() => { globalThis.fetch = originalFetch })
    configureRazorpay(environment)
    let requestOptions
    globalThis.fetch = async (_url, options) => {
      requestOptions = options
      return new Response(JSON.stringify({
        id: `order_${environment}`,
        amount: 12345,
        currency: 'INR',
        receipt: 'UVS-TEST',
      }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    assert.equal(paymentAvailable(), true)
    const keyId = environment === 'live' ? 'rzp_live_synthetic' : 'rzp_test_synthetic'
    assert.equal(razorpayPublicKeyId(), keyId)
    const result = await createProviderPaymentOrder({ orderNumber: 'UVS-TEST', amount: 12345 })
    assert.equal(result.provider, 'razorpay')
    assert.equal(result.keyId, keyId)
    assert.deepEqual(Object.keys(result).sort(), ['gatewayOrder', 'keyId', 'provider'])
    assert.ok(!JSON.stringify(result).includes(`${environment}-synthetic-secret`))
    assert.ok(!JSON.stringify(result).includes(`${environment}-synthetic-webhook-secret`))
    assert.equal(
      requestOptions.headers.Authorization,
      `Basic ${Buffer.from(`${keyId}:${environment}-synthetic-secret`).toString('base64')}`,
    )
  })
}

test('missing, incomplete, mixed, legacy, and environment-mismatched configuration disables online payments', async (context) => {
  saveConfiguration(context)
  const originalFetch = globalThis.fetch
  context.after(() => { globalThis.fetch = originalFetch })
  let requests = 0
  globalThis.fetch = async () => {
    requests += 1
    throw new Error('A provider request must not be made for invalid configuration.')
  }

  const invalidConfigurations = [
    () => {
      configureRazorpay('test')
      delete process.env.RAZORPAY_TEST_KEY_ID
    },
    () => {
      configureRazorpay('test')
      process.env.RAZORPAY_TEST_KEY_ID = 'rzp_live_wrong_environment'
    },
    () => {
      configureRazorpay('test')
      delete process.env.RAZORPAY_TEST_KEY_SECRET
    },
    () => {
      configureRazorpay('test')
      delete process.env.RAZORPAY_TEST_WEBHOOK_SECRET
    },
    () => {
      configureRazorpay('test')
      process.env.RAZORPAY_LIVE_KEY_ID = 'rzp_live_synthetic'
    },
    () => {
      configureRazorpay('test')
      delete process.env.RAZORPAY_CAPTURE_MODE
    },
    () => {
      configureRazorpay('test')
      process.env.RAZORPAY_KEY_ID = 'legacy-public-key'
    },
    () => configureRazorpay('live', 'development'),
    () => configureRazorpay('test', 'production'),
    () => configureRazorpay('test', 'production', 'production'),
    () => configureRazorpay('test', 'staging', 'production'),
    () => configureRazorpay('live', 'production', 'preview'),
    () => configureRazorpay('test', 'development', 'unknown'),
    () => {
      configureRazorpay('test')
      delete process.env.NODE_ENV
    },
    () => configureRazorpay('test', 'unknown-runtime'),
    () => {
      configureRazorpay('test')
      process.env.RAZORPAY_ENV = 'sandbox'
    },
  ]

  for (const configureInvalid of invalidConfigurations) {
    configureInvalid()
    assert.equal(paymentAvailable(), false)
    assert.equal(razorpayPublicKeyId(), null)
    await assert.rejects(
      createProviderPaymentOrder({ orderNumber: 'UVS-INVALID', amount: 12345 }),
      /Razorpay payment configuration is invalid/,
    )
  }
  assert.equal(requests, 0)
})

test('an unsupported payment mode is rejected without falling back to mock', (context) => {
  saveConfiguration(context)
  process.env.PAYMENT_MODE = 'unexpected'
  assert.equal(paymentAvailable(), false)
  assert.throws(() => paymentMode(), /PAYMENT_MODE/)
})

test('staging accepts Test Mode and rejects Live Mode', (context) => {
  saveConfiguration(context)
  configureRazorpay('test', 'staging')
  assert.equal(paymentAvailable(), true)

  configureRazorpay('live', 'staging')
  assert.equal(paymentAvailable(), false)
})

test('Vercel Preview accepts Test Mode with production NODE_ENV only', (context) => {
  saveConfiguration(context)
  configureRazorpay('test', 'production', 'preview')
  assert.equal(paymentAvailable(), true)
  assert.equal(razorpayPublicKeyId(), 'rzp_test_synthetic')
  process.env.PAYMENT_MODE = 'test'
  assert.throws(() => paymentMode(), /PAYMENT_MODE/)
})

test('Vercel Production accepts Live Mode only with production NODE_ENV', (context) => {
  saveConfiguration(context)
  configureRazorpay('live', 'production', 'production')
  assert.equal(paymentAvailable(), true)
  assert.equal(razorpayPublicKeyId(), 'rzp_live_synthetic')
})

test('mock payments are unavailable in Vercel Production even with a non-production NODE_ENV', (context) => {
  saveConfiguration(context)
  process.env.PAYMENT_MODE = 'mock'
  process.env.NODE_ENV = 'development'
  process.env.VERCEL_ENV = 'production'
  assert.equal(mockPaymentsEnabled(), false)
  assert.equal(paymentAvailable(), false)
})

test('checkout payment payload exposes the selected public key and no server secrets', (context) => {
  saveConfiguration(context)
  configureRazorpay('test')
  const payload = paymentPayload(
    { id: 'order-local', orderNumber: 'UVS-TEST' },
    {
      id: 'attempt-local',
      provider: 'razorpay',
      providerEnvironment: 'test',
      captureMode: 'automatic',
      gatewayOrderId: 'order_provider',
      amount: 12345,
      currency: 'INR',
    },
    razorpayPublicKeyId(),
  )

  assert.deepEqual(payload, {
    orderId: 'order-local',
    orderNumber: 'UVS-TEST',
    attemptId: 'attempt-local',
    razorpayOrderId: 'order_provider',
    provider: 'razorpay',
    keyId: 'rzp_test_synthetic',
    amount: 12345,
    currency: 'INR',
  })
  assert.ok(!JSON.stringify(payload).includes('test-synthetic-secret'))
  assert.ok(!JSON.stringify(payload).includes('test-synthetic-webhook-secret'))
})

test('checkout rejects legacy and cross-environment Razorpay attempts', (context) => {
  saveConfiguration(context)
  configureRazorpay('test')
  const order = { id: 'order-local', orderNumber: 'UVS-TEST' }
  const baseAttempt = {
    id: 'attempt-local',
    provider: 'razorpay',
    captureMode: 'automatic',
    gatewayOrderId: 'order_provider',
    amount: 12345,
    currency: 'INR',
  }

  assert.throws(
    () => paymentPayload(order, { ...baseAttempt, providerEnvironment: null }, razorpayPublicKeyId()),
    (error) => error.status === 409,
  )
  assert.throws(
    () => paymentPayload(order, { ...baseAttempt, providerEnvironment: 'live' }, razorpayPublicKeyId()),
    (error) => error.status === 409,
  )
})
