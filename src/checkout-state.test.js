import assert from 'node:assert/strict'
import test from 'node:test'
import {
  CHECKOUT_REQUEST_STORAGE_KEY,
  clearCheckoutRequestIds,
  getOrCreateCheckoutRequestId,
  resolveCheckoutTotalsState,
  resolveCodEligibility,
  resolvePaymentSelection,
} from './checkout-state.js'

function createMemoryStorage() {
  const store = new Map()
  return {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => { store.set(key, String(value)) },
    removeItem: (key) => { store.delete(key) },
  }
}

test('checkout totals loading resolves on a valid shipping success', () => {
  assert.deepEqual(resolveCheckoutTotalsState({
    totals: { shipping: 40, total: 540 },
    pincode: '623707',
  }), { loading: false, error: '' })
})

test('checkout totals loading resolves to a clear failure', () => {
  assert.deepEqual(resolveCheckoutTotalsState({
    error: 'Shipping fees are not configured for region TN.',
    pincode: '623707',
  }), { loading: false, error: 'Shipping fees are not configured for region TN.' })
})

test('COD selection opens confirmation without changing the current payment method', () => {
  assert.deepEqual(resolvePaymentSelection('online', 'cod', false), {
    paymentMethod: 'online',
    codConfirmationOpen: true,
  })
})

test('COD remains explicitly selectable when online payment is unavailable', () => {
  assert.deepEqual(resolvePaymentSelection('online', 'cod', false), {
    paymentMethod: 'online',
    codConfirmationOpen: true,
  })
})

test('choosing online payment closes confirmation and selects online payment', () => {
  assert.deepEqual(resolvePaymentSelection('cod', 'confirm-online', true), {
    paymentMethod: 'online',
    codConfirmationOpen: false,
  })
})

test('unavailable online payment cannot be selected from the COD confirmation', () => {
  assert.deepEqual(resolvePaymentSelection('online', 'confirm-online', false), {
    paymentMethod: 'online',
    codConfirmationOpen: true,
  })
})

test('continuing with eligible COD closes confirmation and selects COD', () => {
  assert.deepEqual(resolvePaymentSelection('online', 'confirm-cod', true), {
    paymentMethod: 'cod',
    codConfirmationOpen: false,
  })
})

test('COD eligibility is derived from the server quote and a valid PIN', () => {
  assert.deepEqual(resolveCodEligibility({
    codAvailable: true,
    pincode: '623707',
    quote: { codEligibility: { eligible: true, reason: null } },
  }), { eligible: true, checking: false, reason: '' })
  assert.equal(resolveCodEligibility({
    codAvailable: true,
    pincode: '623707',
    quote: { codEligibility: { eligible: false, reason: 'Cash on Delivery is available for orders up to ₹3,000. Please choose online payment to complete this order.' } },
  }).eligible, false)
})

test('checkout request IDs rotate when switching COD -> Online and Online -> COD', () => {
  const storage = createMemoryStorage()
  const ids = [
    '11111111-1111-4111-8111-111111111111',
    '22222222-2222-4222-8222-222222222222',
    '33333333-3333-4333-8333-333333333333',
  ]
  let index = 0
  const createId = () => ids[index++]
  const cart = [{ productId: 'lamp-1', quantity: 1 }]

  const codId = getOrCreateCheckoutRequestId(storage, { paymentMethod: 'cod', courierMethod: 'shiprocket', cart }, createId)
  const onlineId = getOrCreateCheckoutRequestId(storage, { paymentMethod: 'online', courierMethod: 'shiprocket', cart }, createId)
  assert.notEqual(codId, onlineId)

  // Switching back to the same method/cart reuses its own key (idempotent double-submit/retry).
  assert.equal(getOrCreateCheckoutRequestId(storage, { paymentMethod: 'cod', courierMethod: 'shiprocket', cart }, createId), codId)
  assert.equal(getOrCreateCheckoutRequestId(storage, { paymentMethod: 'online', courierMethod: 'shiprocket', cart }, createId), onlineId)

  // Changing cart contents produces a fresh request ID even for the same payment method.
  const otherCart = [{ productId: 'bag-1', quantity: 1 }]
  const onlineOtherCartId = getOrCreateCheckoutRequestId(storage, { paymentMethod: 'online', courierMethod: 'shiprocket', cart: otherCart }, createId)
  assert.notEqual(onlineOtherCartId, onlineId)

  // Clearing removes all stored checkout request keys.
  clearCheckoutRequestIds(storage)
  assert.equal(storage.getItem(CHECKOUT_REQUEST_STORAGE_KEY), null)
})

test('legacy unscoped checkout request UUID in sessionStorage is safely replaced', () => {
  const storage = createMemoryStorage()
  const legacyId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
  storage.setItem(CHECKOUT_REQUEST_STORAGE_KEY, legacyId)
  const freshId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
  const resolved = getOrCreateCheckoutRequestId(
    storage,
    { paymentMethod: 'cod', courierMethod: 'shiprocket', cart: [{ productId: 'lamp-1', quantity: 1 }] },
    () => freshId,
  )
  assert.equal(resolved, freshId)
  assert.notEqual(resolved, legacyId)
})
