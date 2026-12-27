import assert from 'node:assert/strict'
import test from 'node:test'
import {
  CART_STORAGE_KEY,
  DEMO_CART_STORAGE_KEY,
  DEMO_WISHLIST_STORAGE_KEY,
  PENDING_GUEST_CART_STORAGE_KEY,
  clearPendingGuestCart,
  readDemoCart,
  readDemoWishlist,
  readOfflineCart,
  readOfflineWishlist,
  readPendingGuestCart,
  WISHLIST_STORAGE_KEY,
  writePendingGuestCart,
  writeDemoCart,
  writeDemoWishlist,
  writeOfflineCart,
  writeOfflineWishlist,
} from './storefront-storage.js'

function createStorage(initial = {}) {
  const values = new Map(Object.entries(initial))
  return {
    values,
    localStorage: {
      getItem: (key) => values.get(key) ?? null,
      setItem: (key, value) => values.set(key, value),
      removeItem: (key) => values.delete(key),
    },
  }
}

test('restores valid cart and wishlist state while excluding invalid records', () => {
  const storage = createStorage({
    [CART_STORAGE_KEY]: JSON.stringify([
      { id: 'variant-1', productId: 'product-1', variantId: 'variant-1', variantAttributes: { Color: 'Blue', Size: 'M' }, name: 'Product', price: 25, quantity: 2, image: 'https://example.test/item.jpg', password: 'discard me' },
      { id: 'bad id', productId: 'product-2', name: 'Invalid ID', price: 10, quantity: 1 },
      { id: 'product-3', productId: 'product-3', name: 'Invalid price', price: '10', quantity: 1 },
    ]),
    [WISHLIST_STORAGE_KEY]: JSON.stringify(['product-1', '', 'bad id', 'product-1', 5]),
  })

  const warnings = []
  const originalWarn = console.warn
  console.warn = (...args) => warnings.push(args)
  try {
    assert.deepEqual(readOfflineCart(storage), [{
      id: 'variant-1',
      productId: 'product-1',
      variantId: 'variant-1',
      variantLabel: '',
      variantAttributes: { Color: 'Blue', Size: 'M' },
      name: 'Product',
      price: 25,
      image: 'https://example.test/item.jpg',
      quantity: 2,
    }])
    assert.deepEqual(readOfflineWishlist(storage), ['product-1'])
  } finally {
    console.warn = originalWarn
  }
  assert.equal(warnings.length, 2)
})

test('persists only safe cart fields and valid wishlist product IDs', () => {
  const storage = createStorage()
  const warnings = []
  const originalWarn = console.warn
  console.warn = (...args) => warnings.push(args)
  try {
    writeOfflineCart([{
      id: 'product-1',
      productId: 'product-1',
      name: 'Product',
      price: 12.5,
      quantity: 3,
      image: '/products/item.jpg',
      variantAttributes: { Color: 'Blue', Size: 'M' },
      token: 'discard me',
    }], storage)
    writeOfflineWishlist(['product-1', '../invalid', 'product-2'], storage)
  } finally {
    console.warn = originalWarn
  }
  assert.equal(warnings.length, 1)

  assert.deepEqual(JSON.parse(storage.values.get(CART_STORAGE_KEY)), [{
    id: 'product-1',
    productId: 'product-1',
    variantId: null,
    variantLabel: '',
    variantAttributes: { Color: 'Blue', Size: 'M' },
    name: 'Product',
    price: 12.5,
    image: '/products/item.jpg',
    quantity: 3,
  }])
  assert.deepEqual(JSON.parse(storage.values.get(WISHLIST_STORAGE_KEY)), ['product-1', 'product-2'])
})

test('malformed JSON is logged and restored as empty state', () => {
  const storage = createStorage({
    [CART_STORAGE_KEY]: '{',
    [WISHLIST_STORAGE_KEY]: 'not-json',
  })
  const errors = []
  const originalError = console.error
  console.error = (...args) => errors.push(args)
  try {
    assert.deepEqual(readOfflineCart(storage), [])
    assert.deepEqual(readOfflineWishlist(storage), [])
  } finally {
    console.error = originalError
  }
  assert.equal(errors.length, 2)
})

test('pending guest-cart snapshots are account-bound, validated, and safely cleared', () => {
  const storage = createStorage()
  const items = [{
    id: 'variant-1',
    productId: 'product-1',
    variantId: 'variant-1',
    variantAttributes: { Color: 'Blue', Size: 'M' },
    variantLabel: 'Blue / M',
    name: 'Product',
    price: 25,
    quantity: 2,
  }]

  writePendingGuestCart('pending:customer-a', items, storage)
  assert.deepEqual(readPendingGuestCart('pending:customer-a', storage), items)
  const errors = []
  const warnings = []
  const originalError = console.error
  const originalWarn = console.warn
  console.error = (...args) => errors.push(args)
  console.warn = (...args) => warnings.push(args)
  try {
    assert.throws(() => readPendingGuestCart('pending:customer-b', storage), /could not be restored/)
    assert.throws(() => writePendingGuestCart('pending:customer-a', [{ ...items[0], quantity: 0 }], storage), /invalid data/)
  } finally {
    console.error = originalError
    console.warn = originalWarn
  }
  assert.equal(errors.length, 1)
  assert.equal(warnings.length, 1)
  assert.equal(clearPendingGuestCart(storage), true)
  assert.equal(storage.values.has(PENDING_GUEST_CART_STORAGE_KEY), false)
})

test('unavailable localStorage does not crash restoration or persistence', () => {
  const errors = []
  const originalError = console.error
  console.error = (...args) => errors.push(args)
  try {
    const unavailableStorage = {
      get localStorage() {
        throw new Error('Storage unavailable')
      },
    }
    assert.deepEqual(readOfflineCart(unavailableStorage), [])
    assert.deepEqual(readOfflineWishlist(unavailableStorage), [])
    writeOfflineCart([], unavailableStorage)
    writeOfflineWishlist([], unavailableStorage)
  } finally {
    console.error = originalError
  }
  assert.equal(errors.length, 4)
})

test('demo cart and wishlist use isolated keys and retain only demo product identifiers', () => {
  const realCart = JSON.stringify([{ id: 'real-product', quantity: 1 }])
  const realWishlist = JSON.stringify(['real-product'])
  const storage = createStorage({
    [CART_STORAGE_KEY]: realCart,
    [WISHLIST_STORAGE_KEY]: realWishlist,
  })

  writeDemoCart([
    { id: 'demo-cotton-tee', productId: 'demo-cotton-tee', name: 'Demo tee', price: 699, quantity: 2, demoStock: 7 },
    { id: 'real-product', productId: 'real-product', name: 'Real product', price: 100, quantity: 1 },
  ], storage)
  writeDemoWishlist(['demo-cotton-tee', 'real-product'], storage)

  assert.deepEqual(readDemoCart(storage).map((item) => item.id), ['demo-cotton-tee'])
  assert.equal(readDemoCart(storage)[0].demoStock, 7)
  assert.deepEqual(readDemoWishlist(storage), ['demo-cotton-tee'])
  assert.equal(storage.values.get(CART_STORAGE_KEY), realCart)
  assert.equal(storage.values.get(WISHLIST_STORAGE_KEY), realWishlist)
  assert.ok(storage.values.has(DEMO_CART_STORAGE_KEY))
  assert.ok(storage.values.has(DEMO_WISHLIST_STORAGE_KEY))
})
