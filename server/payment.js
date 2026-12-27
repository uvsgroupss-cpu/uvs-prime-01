import { createHmac, timingSafeEqual } from 'node:crypto'
import { resolveRazorpayEnvironment } from './payment-environment.js'

const RAZORPAY_API = 'https://api.razorpay.com/v1'
const DEFINITIVE_ORDER_REJECTION_STATUSES = new Set([400, 401, 403, 422, 429])

function stripControlChars(value) {
  return [...value]
    .map((ch) => {
      const code = ch.charCodeAt(0)
      return code <= 31 || code === 127 ? ' ' : ch
    })
    .join('')
}

function sanitizeProviderToken(value, pattern, maxLength = 80) {
  if (typeof value !== 'string') return null
  const cleaned = stripControlChars(value).trim()
  if (!cleaned || cleaned.length > maxLength || !pattern.test(cleaned)) return null
  return cleaned
}

function sanitizeProviderText(value, maxLength = 200) {
  if (typeof value !== 'string') return null
  const cleaned = stripControlChars(value)
    .replace(/rzp_(?:test|live)_[A-Za-z0-9_-]*/gi, '[REDACTED_KEY]')
    .replace(/Basic\s+[A-Za-z0-9+/=_-]+/gi, 'Basic [REDACTED]')
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]')
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, '[REDACTED_EMAIL]')
    .replace(/\b(?:\+?\d[\d\s-]{8,}\d)\b/g, '[REDACTED_PHONE]')
    .replace(/(https?:\/\/[^\s?#]+)[?#][^\s]*/gi, '$1')
    .replace(/\s+/g, ' ')
    .trim()
  if (!cleaned) return null
  return cleaned.length > maxLength ? `${cleaned.slice(0, maxLength)}…` : cleaned
}

function sanitizeProviderError(payload, status) {
  const err = payload && typeof payload === 'object' && !Array.isArray(payload) && payload.error && typeof payload.error === 'object'
    ? payload.error
    : null
  const details = { status }
  if (!err) return details
  const code = sanitizeProviderToken(err.code, /^[A-Z][A-Z0-9_]{1,63}$/, 64)
  if (code) details.code = code
  for (const field of ['reason', 'field', 'step', 'source']) {
    const cleaned = sanitizeProviderToken(err[field], /^[A-Za-z0-9_.-]{1,80}$/, 80)
    if (cleaned) details[field] = cleaned
  }
  const description = sanitizeProviderText(err.description, 200)
  if (description) details.description = description
  return details
}

function paymentError(message, status = 503, code, providerError = undefined) {
  const error = new Error(message)
  error.status = status
  if (code) error.code = code
  if (providerError) error.providerError = providerError
  return error
}

export function razorpayEnabled() {
  return Boolean(razorpayConfiguration())
}

export function razorpayEnvironment() {
  return razorpayConfiguration()?.environment || null
}

export function razorpayCaptureMode() {
  return razorpayConfiguration()?.captureMode || null
}

export async function assertPaymentDataEnvironment(client, expectedEnvironment = razorpayEnvironment()) {
  if (!expectedEnvironment || !client?.paymentDataEnvironment) {
    throw paymentError('Online payment is unavailable until this database environment is verified.', 503, 'PAYMENT_DATA_ENVIRONMENT_UNVERIFIED')
  }
  const marker = await client.paymentDataEnvironment.findUnique({ where: { id: 'primary' } })
  if (marker?.environment !== expectedEnvironment) {
    throw paymentError('Online payment is unavailable until this database environment is verified.', 503, 'PAYMENT_DATA_ENVIRONMENT_MISMATCH')
  }
}

const RAZORPAY_CREDENTIALS = {
  test: {
    keyId: 'RAZORPAY_TEST_KEY_ID',
    keySecret: 'RAZORPAY_TEST_KEY_SECRET',
    webhookSecret: 'RAZORPAY_TEST_WEBHOOK_SECRET',
  },
  live: {
    keyId: 'RAZORPAY_LIVE_KEY_ID',
    keySecret: 'RAZORPAY_LIVE_KEY_SECRET',
    webhookSecret: 'RAZORPAY_LIVE_WEBHOOK_SECRET',
  },
}

const LEGACY_RAZORPAY_CREDENTIALS = [
  'RAZORPAY_KEY_ID',
  'RAZORPAY_KEY_SECRET',
  'RAZORPAY_WEBHOOK_SECRET',
]
function configuredValue(name) {
  const value = process.env[name]
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

function razorpayConfiguration() {
  const environment = configuredValue('RAZORPAY_ENV')
  if (!Object.hasOwn(RAZORPAY_CREDENTIALS, environment)) return null
  const expectedEnvironment = resolveRazorpayEnvironment(process.env)
  if (!expectedEnvironment) return null
  if (environment !== expectedEnvironment) return null
  const captureMode = configuredValue('RAZORPAY_CAPTURE_MODE')
  if (!['automatic', 'manual'].includes(captureMode)) return null

  const selected = RAZORPAY_CREDENTIALS[environment]
  const inactive = RAZORPAY_CREDENTIALS[environment === 'test' ? 'live' : 'test']
  if (LEGACY_RAZORPAY_CREDENTIALS.some(configuredValue)
    || Object.values(inactive).some(configuredValue)) {
    return null
  }

  const keyId = configuredValue(selected.keyId)
  const keySecret = configuredValue(selected.keySecret)
  const webhookSecret = configuredValue(selected.webhookSecret)
  const expectedKeyPrefix = environment === 'test' ? 'rzp_test_' : 'rzp_live_'
  if (!keyId || !keyId.startsWith(expectedKeyPrefix) || keyId.length === expectedKeyPrefix.length
    || !keySecret || !webhookSecret || /^https?:\/\//i.test(webhookSecret)) return null

  return { environment, captureMode, keyId, keySecret, webhookSecret }
}

export function razorpayPublicKeyId() {
  return razorpayConfiguration()?.keyId || null
}

export function razorpayOrderExpiryDate() {
  const expirySeconds = Math.min(3600, Math.max(900, Number(process.env.RAZORPAY_ORDER_EXPIRY_SECONDS) || 1800))
  return new Date(Date.now() + expirySeconds * 1000)
}

function credentials() {
  const configuration = razorpayConfiguration()
  if (!configuration) throw paymentError('Online payment is temporarily unavailable.')
  return configuration
}

async function razorpayRequest(path, { method = 'GET', body, definitiveRejectionStatuses = null } = {}) {
  const { keyId, keySecret } = credentials()
  let response
  try {
    response = await fetch(`${RAZORPAY_API}${path}`, {
      method,
      headers: {
        Authorization: `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString('base64')}`,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(12000),
    })
  } catch {
    console.error('Razorpay request failed.', { method })
    throw paymentError(
      'The payment provider outcome is uncertain. This payment requires reconciliation.',
      503,
      'RAZORPAY_PROVIDER_OUTCOME_UNKNOWN',
    )
  }
  const payload = await response.json().catch(() => null)
  if (!response.ok) {
    const providerError = sanitizeProviderError(payload, response.status)
    console.error('Razorpay returned an unsuccessful response.', providerError)
    if (definitiveRejectionStatuses?.has(response.status)) {
      const authFailure = response.status === 401 || response.status === 403
      const rateLimited = response.status === 429
      throw paymentError(
        authFailure
          ? 'Online payment could not be authenticated with the payment provider. No payment was taken.'
          : rateLimited
            ? 'Too many payment requests right now. No payment was taken. Please wait a minute and try again.'
            : 'The payment provider rejected this payment request. No payment was taken. Please try again.',
        authFailure ? 502 : rateLimited ? 429 : 422,
        'RAZORPAY_PROVIDER_REJECTED',
        providerError,
      )
    }
    throw paymentError(
      'The payment provider outcome is uncertain. This payment requires reconciliation.',
      503,
      'RAZORPAY_PROVIDER_OUTCOME_UNKNOWN',
      providerError,
    )
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    console.error('Razorpay returned an invalid response.', { status: response.status })
    throw paymentError(
      'The payment provider outcome is uncertain. This payment requires reconciliation.',
      503,
      'RAZORPAY_PROVIDER_OUTCOME_UNKNOWN',
    )
  }
  return payload
}

export async function createRazorpayOrder({ orderNumber, amount }) {
  const gatewayOrder = await razorpayRequest('/orders', {
    method: 'POST',
    body: {
      amount,
      currency: 'INR',
      receipt: orderNumber,
    },
    definitiveRejectionStatuses: DEFINITIVE_ORDER_REJECTION_STATUSES,
  })
  if (typeof gatewayOrder?.id !== 'string'
    || !gatewayOrder.id.trim()
    || gatewayOrder.id !== gatewayOrder.id.trim()
    || gatewayOrder.amount !== amount
    || gatewayOrder.currency !== 'INR'
    || gatewayOrder.receipt !== orderNumber) {
    throw paymentError(
      'The payment provider outcome is uncertain. This payment requires reconciliation.',
      503,
      'RAZORPAY_PROVIDER_OUTCOME_UNKNOWN',
    )
  }
  return { gatewayOrder, keyId: credentials().keyId }
}

export async function verifyRazorpayPayment({ gatewayOrderId, paymentId, signature, expectedAmount }) {
  const { keySecret } = credentials()
  if (typeof signature !== 'string' || signature.length !== 64 || !/^[a-f0-9]{64}$/i.test(signature)) return false
  const expected = createHmac('sha256', keySecret).update(`${gatewayOrderId}|${paymentId}`).digest()
  let provided
  try {
    provided = Buffer.from(signature, 'hex')
  } catch {
    return false
  }
  if (provided.length !== expected.length || !timingSafeEqual(provided, expected)) return false

  const payment = await razorpayRequest(`/payments/${encodeURIComponent(paymentId)}`)
  if (payment.id !== paymentId
    || payment.order_id !== gatewayOrderId
    || payment.amount !== expectedAmount
    || payment.currency !== 'INR') {
    throw paymentError(
      'Provider payment evidence does not match the payment operation; manual reconciliation is required.',
      409,
      'RAZORPAY_PAYMENT_EVIDENCE_CONFLICT',
    )
  }
  if (payment.status === 'captured') return true
  if (payment.status === 'failed') {
    throw paymentError(
      'Payment was confirmed as failed by the provider.',
      409,
      'RAZORPAY_PAYMENT_FAILED',
    )
  }
  if (payment.status === 'authorized') {
    throw paymentError(
      `The provider payment is authorized but not captured under the configured ${razorpayCaptureMode()} capture mode.`,
      409,
      'RAZORPAY_CAPTURE_PENDING',
    )
  }
  throw paymentError(
    'Provider payment status is unresolved; manual reconciliation is required.',
    409,
    'RAZORPAY_PAYMENT_EVIDENCE_CONFLICT',
  )
}

export function verifyRazorpayWebhook(rawBody, signature) {
  const secret = razorpayConfiguration()?.webhookSecret
  if (!secret || !Buffer.isBuffer(rawBody) || typeof signature !== 'string'
    || signature.length !== 64 || !/^[a-f0-9]{64}$/i.test(signature)) return false
  const expected = createHmac('sha256', secret).update(rawBody).digest()
  let provided
  try {
    provided = Buffer.from(signature, 'hex')
  } catch {
    return false
  }
  return provided.length === expected.length && timingSafeEqual(provided, expected)
}

export async function fetchRazorpayPayment(paymentId) {
  return razorpayRequest(`/payments/${encodeURIComponent(paymentId)}`)
}

export async function fetchRazorpayTestOrder(orderId) {
  if (razorpayEnvironment() !== 'test') {
    throw paymentError('Razorpay Test order diagnostics are unavailable in this environment.')
  }
  if (typeof orderId !== 'string' || !/^order_[A-Za-z0-9_-]{1,72}$/.test(orderId)) {
    throw paymentError('A valid Razorpay order ID is required.', 400, 'RAZORPAY_ORDER_ID_INVALID')
  }

  const encodedOrderId = encodeURIComponent(orderId)
  const [order, paymentsPayload] = await Promise.all([
    razorpayRequest(`/orders/${encodedOrderId}`),
    razorpayRequest(`/orders/${encodedOrderId}/payments`),
  ])
  if (order.id !== orderId
    || !Number.isSafeInteger(order.amount)
    || order.currency !== 'INR'
    || typeof order.status !== 'string'
    || !order.status
    || !Number.isSafeInteger(order.amount_paid)
    || !Number.isSafeInteger(order.amount_due)
    || order.amount_paid + order.amount_due !== order.amount
    || !Number.isSafeInteger(order.attempts)
    || order.attempts < 0
    || !Array.isArray(paymentsPayload.items)) {
    throw paymentError(
      'Razorpay returned incomplete or conflicting order evidence.',
      409,
      'RAZORPAY_ORDER_EVIDENCE_CONFLICT',
    )
  }

  const paymentAttempts = paymentsPayload.items.map((payment) => {
    if (payment.order_id !== orderId
      || typeof payment.id !== 'string'
      || !payment.id
      || typeof payment.status !== 'string'
      || !payment.status
      || !Number.isSafeInteger(payment.amount)
      || payment.currency !== 'INR') {
      throw paymentError(
        'Razorpay returned payment attempts that do not match the requested order.',
        409,
        'RAZORPAY_ORDER_EVIDENCE_CONFLICT',
      )
    }
    return {
      id: payment.id,
      status: payment.status,
      amountInr: payment.amount / 100,
      currency: payment.currency,
      captured: payment.captured === true,
      createdAt: Number.isSafeInteger(payment.created_at) ? payment.created_at : null,
    }
  })

  return {
    order: {
      id: order.id,
      amountInr: order.amount / 100,
      currency: order.currency,
      status: order.status,
      amountPaidInr: order.amount_paid / 100,
      amountDueInr: order.amount_due / 100,
      attempts: order.attempts,
    },
    paymentAttempts,
    checkedAt: new Date().toISOString(),
  }
}
