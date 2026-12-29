import assert from 'node:assert/strict'
import test from 'node:test'
import {
  calculateDemoCheckout,
  removeDemoCheckoutItem,
  updateDemoCheckoutQuantity,
} from './demo-checkout.js'

const demoCart = [
  { id: 'demo-tee', productId: 'demo-tee', name: 'Demo tee', price: 699, quantity: 2, demoStock: 7 },
  { id: 'demo-mug', productId: 'demo-mug', name: 'Demo mug', price: 399, quantity: 1, demoStock: 5 },
]

test('calculates safe demo line totals, item count, and subtotal', () => {
  assert.deepEqual(calculateDemoCheckout(demoCart), {
    items: [
      { ...demoCart[0], unitPrice: 699, lineTotal: 1398 },
      { ...demoCart[1], unitPrice: 399, lineTotal: 399 },
    ],
    itemCount: 3,
    subtotal: 1797,
    isEmpty: false,
  })
})

test('updates demo quantity within the minimum and simulated stock limits', () => {
  const increased = updateDemoCheckoutQuantity(demoCart, 'demo-tee', 1)
  assert.equal(increased.changed, true)
  assert.equal(calculateDemoCheckout(increased.cart).items[0].quantity, 3)

  const atMinimum = updateDemoCheckoutQuantity(
    [{ ...demoCart[0], quantity: 1 }],
    'demo-tee',
    -1,
  )
  assert.equal(atMinimum.changed, false)
  assert.equal(atMinimum.cart[0].quantity, 1)

  const atStockLimit = updateDemoCheckoutQuantity(
    [{ ...demoCart[0], quantity: 7 }],
    'demo-tee',
    1,
  )
  assert.equal(atStockLimit.changed, false)
  assert.equal(atStockLimit.limitReached, true)
})

test('removes only the selected demo item and calculates the remaining subtotal', () => {
  const remaining = removeDemoCheckoutItem(demoCart, 'demo-tee')
  assert.deepEqual(remaining, [demoCart[1]])
  assert.equal(calculateDemoCheckout(remaining).subtotal, 399)
  assert.deepEqual(removeDemoCheckoutItem(demoCart, 'real-item'), demoCart)
})

test('returns an explicit empty-cart view after removing the final demo item', () => {
  const emptyCart = removeDemoCheckoutItem([demoCart[0]], 'demo-tee')
  assert.deepEqual(calculateDemoCheckout(emptyCart), {
    items: [],
    itemCount: 0,
    subtotal: 0,
    isEmpty: true,
  })
})

test('invalid prices and quantities cannot produce invalid preview totals', () => {
  const summary = calculateDemoCheckout([
    { id: 'demo-bad-price', price: Number.NaN, quantity: 2 },
    { id: 'demo-bad-quantity', price: 100, quantity: Number.POSITIVE_INFINITY },
  ])
  assert.equal(summary.items[0].unitPrice, null)
  assert.equal(summary.items[1].quantity, 1)
  assert.equal(summary.items[1].lineTotal, 100)
  assert.equal(summary.subtotal, null)
})
