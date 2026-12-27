export const CHECKOUT_REQUEST_STORAGE_KEY = 'uvsprime_checkout_request_id'
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function checkoutRequestScopeKey({ paymentMethod = 'online', courierMethod = '', cart = [] } = {}) {
  const items = Array.isArray(cart)
    ? cart
      .map((item) => `${item?.productId || item?.id || ''}:${item?.variantId || ''}:${item?.quantity ?? 1}`)
      .sort()
      .join('|')
    : ''
  return `${paymentMethod}|${courierMethod || ''}|${items}`
}

function readCheckoutRequestMap(storage) {
  if (!storage || typeof storage.getItem !== 'function') return {}
  const raw = storage.getItem(CHECKOUT_REQUEST_STORAGE_KEY)
  if (!raw || UUID_PATTERN.test(raw)) return {}
  try {
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    return Object.fromEntries(
      Object.entries(parsed).filter(([, value]) => typeof value === 'string' && UUID_PATTERN.test(value)),
    )
  } catch {
    return {}
  }
}

export function getOrCreateCheckoutRequestId(
  storage,
  scope = {},
  createId = () => crypto.randomUUID(),
) {
  const scopeKey = checkoutRequestScopeKey(scope)
  const map = readCheckoutRequestMap(storage)
  if (map[scopeKey]) return map[scopeKey]
  const requestId = createId()
  if (storage && typeof storage.setItem === 'function') {
    storage.setItem(CHECKOUT_REQUEST_STORAGE_KEY, JSON.stringify({ ...map, [scopeKey]: requestId }))
  }
  return requestId
}

export function clearCheckoutRequestIds(storage) {
  if (storage && typeof storage.removeItem === 'function') {
    storage.removeItem(CHECKOUT_REQUEST_STORAGE_KEY)
  }
}

export function resolveCheckoutTotalsState({ totals = null, error = '', pincode = '' } = {}) {
  if (error) return { loading: false, error }
  if (totals) return { loading: false, error: '' }
  if (!/^\d{6}$/.test(pincode)) {
    return { loading: false, error: 'Enter a valid 6-digit delivery PIN code.' }
  }
  return { loading: true, error: '' }
}

export function resolvePaymentSelection(currentPaymentMethod, requestedPaymentMethod, onlinePaymentAvailable) {
  if (requestedPaymentMethod === 'cod') {
    return { paymentMethod: currentPaymentMethod, codConfirmationOpen: true }
  }
  if (requestedPaymentMethod === 'confirm-online') {
    return onlinePaymentAvailable
      ? { paymentMethod: 'online', codConfirmationOpen: false }
      : { paymentMethod: currentPaymentMethod, codConfirmationOpen: true }
  }
  if (requestedPaymentMethod === 'confirm-cod') {
    return { paymentMethod: 'cod', codConfirmationOpen: false }
  }
  return { paymentMethod: requestedPaymentMethod, codConfirmationOpen: false }
}

export function resolveCodEligibility({
  codAvailable = false,
  codUnavailableReason = '',
  pincode = '',
  quote = null,
  error = '',
  checking = false,
} = {}) {
  if (!codAvailable) {
    return { eligible: false, checking: false, reason: codUnavailableReason || 'Cash on Delivery is unavailable.' }
  }
  if (!/^\d{6}$/.test(pincode)) {
    return { eligible: false, checking: false, reason: 'Enter a valid 6-digit delivery PIN code to check Cash on Delivery.' }
  }
  if (error) return { eligible: false, checking: false, reason: error }
  if (checking || !quote) {
    return { eligible: false, checking: true, reason: 'Checking Cash on Delivery availability and order total…' }
  }
  return {
    eligible: quote.codEligibility?.eligible === true,
    checking: false,
    reason: quote.codEligibility?.reason || (quote.codEligibility?.eligible
      ? ''
      : 'Cash on Delivery is unavailable for this order.'),
  }
}
