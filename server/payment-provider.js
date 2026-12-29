import { createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import { createRazorpayOrder, razorpayEnabled, razorpayPublicKeyId } from './payment.js'
import { isKnownVercelEnvironment } from './payment-environment.js'

export { razorpayPublicKeyId }

const mockSigningSecret = randomBytes(32)

function configurationError(message) {
  const error = new Error(message)
  error.status = 503
  return error
}

const NON_PRODUCTION_ENVIRONMENTS = new Set(['development', 'test', 'staging'])

export function paymentMode() {
  const mode = process.env.PAYMENT_MODE
  if (mode !== 'mock' && mode !== 'razorpay') {
    throw configurationError('PAYMENT_MODE must be explicitly set to either "mock" or "razorpay".')
  }
  return mode
}

export function mockPaymentsEnabled() {
  const vercelEnvironment = typeof process.env.VERCEL_ENV === 'string'
    ? process.env.VERCEL_ENV.trim()
    : undefined
  if (!isKnownVercelEnvironment(vercelEnvironment) || vercelEnvironment === 'production') return false
  if (vercelEnvironment === 'development' && process.env.NODE_ENV !== 'development') return false
  return process.env.PAYMENT_MODE === 'mock'
    && NON_PRODUCTION_ENVIRONMENTS.has(process.env.NODE_ENV)
}

export function paymentAvailable() {
  try {
    const mode = paymentMode()
    return mode === 'mock' ? mockPaymentsEnabled() : razorpayEnabled()
  } catch {
    return false
  }
}

export async function createProviderPaymentOrder({ orderNumber, amount }) {
  if (paymentMode() === 'mock') {
    if (!mockPaymentsEnabled()) {
      throw configurationError('Mock payments require an explicitly configured non-production runtime.')
    }
    return {
      provider: 'mock',
      keyId: null,
      gatewayOrder: {
        id: `mock_order_${randomUUID()}`,
        amount,
        currency: 'INR',
      },
    }
  }
  if (!razorpayEnabled()) {
    throw configurationError('Razorpay payment configuration is invalid.')
  }
  const { gatewayOrder, keyId } = await createRazorpayOrder({ orderNumber, amount })
  return { provider: 'razorpay', gatewayOrder, keyId }
}

function mockSignature(payload) {
  return createHmac('sha256', mockSigningSecret)
    .update(`${payload.orderId}|${payload.paymentId}|${payload.amount}|${payload.currency}|${payload.status}`)
    .digest()
}

export function verifyMockPaymentResult(payload) {
  if (!mockPaymentsEnabled() || !payload || typeof payload !== 'object' || !payload.signature) return false
  const expected = mockSignature(payload)
  let provided
  try {
    provided = Buffer.from(payload.signature, 'hex')
  } catch {
    return false
  }
  return provided.length === expected.length && timingSafeEqual(provided, expected)
}

export function simulateMockPaymentResult(attempt, outcome) {
  if (!mockPaymentsEnabled()) return null
  const statusByOutcome = {
    success: 'captured',
    failure: 'failed',
    cancelled: 'cancelled',
    invalid_response: 'captured',
    invalid_signature: 'captured',
  }
  const status = statusByOutcome[outcome]
  if (!status) return null
  const payload = {
    orderId: attempt.gatewayOrderId,
    paymentId: `mock_payment_${randomUUID()}`,
    amount: attempt.amount + (outcome === 'invalid_response' ? 1 : 0),
    currency: attempt.currency,
    status,
  }
  payload.signature = mockSignature(payload).toString('hex')
  if (outcome === 'invalid_signature') {
    payload.signature = `${payload.signature[0] === '0' ? '1' : '0'}${payload.signature.slice(1)}`
  }
  return {
    ...payload,
    valid: verifyMockPaymentResult(payload)
      && payload.orderId === attempt.gatewayOrderId
      && payload.amount === attempt.amount
      && payload.currency === attempt.currency,
  }
}
