import assert from 'node:assert/strict'
import test from 'node:test'
import { p2028CustomerMessage, p2028FailureResponse } from './p2028-error.js'

test('uses a Cart-specific message for cart P2028 routes', () => {
  assert.equal(p2028CustomerMessage('/api/cart'), 'Your cart could not be processed safely. Please try again.')
  assert.equal(p2028CustomerMessage('/api/cart/items'), 'Your cart could not be processed safely. Please try again.')
  assert.equal(p2028CustomerMessage('/api/cart/items/:productId'), 'Your cart could not be processed safely. Please try again.')
})

test('maps cart P2028 errors to a conflict without exposing database details', () => {
  assert.deepEqual(
    p2028FailureResponse(Object.assign(new Error('private transaction detail'), { code: 'P2028' }), '/api/cart/items'),
    { status: 409, message: 'Your cart could not be processed safely. Please try again.' },
  )
})

test('preserves explicit service-unavailable status for P2028 errors', () => {
  assert.deepEqual(
    p2028FailureResponse(Object.assign(new Error('Cart service is unavailable.'), { status: 503 }), '/api/cart/items'),
    { status: 503, message: 'Cart service is unavailable.' },
  )
})

test('preserves the payment message for non-Cart P2028 routes', () => {
  assert.equal(
    p2028CustomerMessage('/api/orders/:id/payment/verify'),
    'Payment or checkout could not be safely confirmed. Check order status before trying again.',
  )
  assert.equal(
    p2028CustomerMessage('/api/cartoon'),
    'Payment or checkout could not be safely confirmed. Check order status before trying again.',
  )
})
