import test from 'node:test'
import assert from 'node:assert/strict'
import { hasGenuineDiscount, hasKnownStock } from './storeUtils.js'

test('recognizes a formatted original price above the current price', () => {
  assert.equal(hasGenuineDiscount({ numericPrice: 9749, original: '₹14,999' }), true)
})

test('recognizes numeric prices from the product API', () => {
  assert.equal(hasGenuineDiscount({ price: '15.50', originalPrice: '20.00' }), true)
})

test('does not treat missing, non-numeric, or non-reduced prices as discounts', () => {
  assert.equal(hasGenuineDiscount({ price: '₹1,000', original: 'MRP' }), false)
  assert.equal(hasGenuineDiscount({ price: '₹1,000', original: '₹1,000' }), false)
  assert.equal(hasGenuineDiscount({ price: '₹1,000' }), false)
})

test('only treats explicit numeric stock values as known availability', () => {
  assert.equal(hasKnownStock(0), true)
  assert.equal(hasKnownStock('4'), true)
  assert.equal(hasKnownStock(undefined), false)
  assert.equal(hasKnownStock(null), false)
  assert.equal(hasKnownStock(''), false)
  assert.equal(hasKnownStock('unknown'), false)
  assert.equal(hasKnownStock(true), false)
  assert.equal(hasKnownStock(false), false)
})
