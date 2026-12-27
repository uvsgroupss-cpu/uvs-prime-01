export const MAX_COD_ORDER_VALUE_PAISE = 300_000
export const COD_ORDER_LIMIT_MESSAGE = 'Cash on Delivery is available for orders up to ₹3,000. Please choose online payment to complete this order.'

export function mockCodEnabled(env = process.env) {
  return env.MOCK_COD_ENABLED === 'true'
    && ['development', 'test'].includes(env.NODE_ENV)
    && (!env.VERCEL_ENV || env.VERCEL_ENV === 'development')
    && (env.SHIPPING_MODE || 'mock') === 'mock'
}

export function maxCodOrderValuePaise(env = process.env) {
  const value = env.MOCK_COD_MAX_ORDER_RUPEES
  if (mockCodEnabled(env) && typeof value === 'string' && /^\d{1,7}$/.test(value)) {
    const rupees = Number(value)
    if (rupees > 0 && rupees <= 1_000_000) return rupees * 100
  }
  return MAX_COD_ORDER_VALUE_PAISE
}

export function codOrderLimitMessage() {
  const limit = maxCodOrderValuePaise() / 100
  return limit === 3000 ? COD_ORDER_LIMIT_MESSAGE
    : `Cash on Delivery is available for orders up to ₹${limit.toLocaleString('en-IN')}. Please choose online payment to complete this order.`
}

export function isCodOrderValueEligible(total) {
  if (typeof total !== 'number' || !Number.isFinite(total)) return false
  const amount = total
  const amountPaise = Math.round(amount * 100)
  return amount >= 0
    && Number.isSafeInteger(amountPaise)
    && amountPaise <= maxCodOrderValuePaise()
}

export function assertCodOrderValueEligible(total) {
  if (isCodOrderValueEligible(total)) return
  const error = new Error(codOrderLimitMessage())
  error.status = 422
  error.code = 'COD_ORDER_LIMIT_EXCEEDED'
  throw error
}
