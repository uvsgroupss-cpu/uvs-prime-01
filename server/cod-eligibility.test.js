import assert from 'node:assert/strict'
import test from 'node:test'
import { assertCodOrderValueEligible, isCodOrderValueEligible, maxCodOrderValuePaise } from './cod-eligibility.js'

function useRealCodLimit(context) {
  const original = process.env.MOCK_COD_ENABLED
  process.env.MOCK_COD_ENABLED = 'false'
  context.after(() => {
    if (original === undefined) delete process.env.MOCK_COD_ENABLED
    else process.env.MOCK_COD_ENABLED = original
  })
}

test('COD order-value eligibility includes exactly ₹3,000 and rejects higher or invalid totals', (context) => {
  useRealCodLimit(context)
  assert.equal(isCodOrderValueEligible(3000), true)
  assert.equal(isCodOrderValueEligible(3000.01), false)
  assert.equal(isCodOrderValueEligible(2999.99), true)
  assert.equal(isCodOrderValueEligible(Number.NaN), false)
  assert.equal(isCodOrderValueEligible(Number.POSITIVE_INFINITY), false)
  assert.equal(isCodOrderValueEligible(-1), false)
  assert.equal(isCodOrderValueEligible(null), false)
  assert.equal(isCodOrderValueEligible(''), false)
  assert.equal(isCodOrderValueEligible('not-a-number'), false)
  assert.equal(isCodOrderValueEligible('3000'), false)
})

test('backend COD order guard rejects an amount above ₹3,000 with a customer-facing error', (context) => {
  useRealCodLimit(context)
  assert.throws(
    () => assertCodOrderValueEligible(3000.01),
    (error) => error.status === 422
      && error.code === 'COD_ORDER_LIMIT_EXCEEDED'
      && error.message === 'Cash on Delivery is available for orders up to ₹3,000. Please choose online payment to complete this order.',
  )
  assert.doesNotThrow(() => assertCodOrderValueEligible(3000))
})

test('only explicitly opted-in local simulated COD can use a higher limit', () => {
  const env = { NODE_ENV: 'development', SHIPPING_MODE: 'mock', MOCK_COD_ENABLED: 'true', MOCK_COD_MAX_ORDER_RUPEES: '100000' }
  assert.equal(maxCodOrderValuePaise(env), 10_000_000)
  for (const override of [
    { NODE_ENV: 'production' }, { VERCEL_ENV: 'preview' }, { VERCEL_ENV: 'production' },
    { SHIPPING_MODE: 'shiprocket' }, { MOCK_COD_ENABLED: 'false' }, { MOCK_COD_MAX_ORDER_RUPEES: 'invalid' },
  ]) assert.equal(maxCodOrderValuePaise({ ...env, ...override }), 300_000)
})
