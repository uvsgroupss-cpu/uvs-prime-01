import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import test from 'node:test'
import { demoProducts, getDemoDiscoveryResult, isDemoProduct, isDemoProductId } from './demo-catalogue.js'

test('demo catalogue contains varied fictional products with explicit demo stock and prices', () => {
  assert.equal(demoProducts.length, 28)
  assert.deepEqual(new Set(demoProducts.map((product) => product.category)), new Set([
    'Fashion',
    'Electronics',
    'Accessories',
    'Home & Lifestyle',
  ]))
  assert.deepEqual(Object.fromEntries(
    [...new Set(demoProducts.map((product) => product.category))]
      .map((category) => [category, demoProducts.filter((product) => product.category === category).length]),
  ), {
    Fashion: 8,
    Electronics: 9,
    Accessories: 5,
    'Home & Lifestyle': 6,
  })
  for (const product of demoProducts) {
    assert.equal(isDemoProduct(product), true)
    assert.equal(isDemoProductId(product.id), true)
    assert.equal(typeof product.description, 'string')
    assert.ok(product.description.length > 0)
    assert.equal(typeof product.numericPrice, 'number')
    assert.ok(product.numericPrice > 0)
    assert.equal(typeof product.demoStock, 'number')
    assert.equal(product.stock, product.demoStock)
    assert.equal(product.rating, undefined)
    assert.equal(product.reviews, undefined)
  }
})

test('only uses an existing local product image', () => {
  const imageProducts = demoProducts.filter((product) => product.image)
  assert.equal(imageProducts.length, 1)
  for (const product of imageProducts) {
    assert.ok(existsSync(resolve(process.cwd(), 'public', product.image.slice(1))))
  }
})

test('demo discovery supports category, search, price, availability, and sorting', () => {
  const result = getDemoDiscoveryResult({
    search: 'wireless',
    category: 'electronics',
    minPrice: undefined,
    maxPrice: 2000,
    availability: 'in-stock',
    rating: 0,
    sort: 'price-asc',
    page: 1,
  })

  assert.ok(result.items.length > 0)
  assert.ok(result.items.every((product) => product.category === 'Electronics'))
  assert.ok(result.items.every((product) => product.name.toLowerCase().includes('wireless')
    && product.numericPrice <= 2000
    && product.demoStock > 0))
  assert.equal(result.total, result.items.length)
  assert.deepEqual(result.filters.categories.map((category) => category.name), [
    'Fashion',
    'Electronics',
    'Accessories',
    'Home & Lifestyle',
  ])
})

test('demo rating filters do not imply fabricated ratings', () => {
  const result = getDemoDiscoveryResult({
    search: '',
    category: '',
    minPrice: undefined,
    maxPrice: undefined,
    availability: '',
    rating: 4,
    sort: 'newest',
    page: 1,
  })
  assert.deepEqual(result.items, [])
})

test('demo availability filters expose only explicitly simulated stock', () => {
  const outOfStock = getDemoDiscoveryResult({
    search: '',
    category: '',
    minPrice: undefined,
    maxPrice: undefined,
    availability: 'out-of-stock',
    rating: 0,
    sort: 'newest',
    page: 1,
  })
  assert.deepEqual(outOfStock.items.map((product) => product.demoStock), [0])
})
