import assert from 'node:assert/strict'
import test from 'node:test'
import {
  loadNextOrderPage,
  logoutCustomerSession,
  mergeGuestCart,
  shouldMergeGuestData,
} from './customerData.js'

test('guest data is merged only when no previous account owns the local cache', () => {
  assert.equal(shouldMergeGuestData(null, true), true)
  assert.equal(shouldMergeGuestData('', true), true)
  assert.equal(shouldMergeGuestData('customer-a', true), false)
  assert.equal(shouldMergeGuestData('customer-a', false), false)
  assert.equal(shouldMergeGuestData('unknown', true), false)
  assert.equal(shouldMergeGuestData('pending:customer-a', false, 'customer-a'), true)
  assert.equal(shouldMergeGuestData('pending:customer-a', false, 'customer-b'), false)
})

test('guest cart merge preserves simple and selected variant lines without duplicating quantities', async () => {
  const requests = []
  const guestItems = [
    { id: 'simple-1', productId: 'simple-1', quantity: 2 },
    { id: 'variant-1', productId: 'shirt-1', variantId: 'variant-1', quantity: 3 },
    { id: 'variant-2', productId: 'shirt-1', variantAttributes: { Color: 'Blue', Size: 'M' }, quantity: 4 },
  ]
  const initialCart = {
    items: [
      { id: 'simple-1', productId: 'simple-1', variantId: null, quantity: 2 },
      { id: 'variant-1', productId: 'shirt-1', variantId: 'variant-1', quantity: 1 },
      { id: 'variant-2', productId: 'shirt-1', variantId: 'variant-2', variantAttributes: { Color: 'Blue', Size: 'M' }, quantity: 1 },
    ],
  }
  const result = await mergeGuestCart(guestItems, initialCart, {
    addItem: async (body) => {
      requests.push({ operation: 'add', body })
      return initialCart
    },
    updateItem: async (id, quantity) => {
      requests.push({ operation: 'update', id, quantity })
      return initialCart
    },
  })

  assert.deepEqual(requests, [
    { operation: 'update', id: 'variant-1', quantity: 3 },
    { operation: 'update', id: 'variant-2', quantity: 4 },
  ])
  assert.equal(result, initialCart)
  assert.equal(guestItems.length, 3)
})

test('guest cart merge sends a variant identifier or its exact selection to the server', async () => {
  const requests = []
  await mergeGuestCart([
    { id: 'variant-a', productId: 'product-a', quantity: 2 },
    { id: 'product-b', productId: 'product-b', variantAttributes: { Color: 'Red' }, quantity: 1 },
  ], { items: [] }, {
    addItem: async (body) => {
      requests.push(body)
      return { items: [] }
    },
    updateItem: async () => assert.fail('No existing cart line should be updated.'),
  })
  assert.deepEqual(requests, [
    { productId: 'product-a', variantId: 'variant-a', quantity: 2 },
    { productId: 'product-b', selection: { Color: 'Red' }, quantity: 1 },
  ])
})

test('guest cart merge rejects invalid items and preserves server rejection for retry', async () => {
  const guestItems = [{ id: 'variant-a', productId: 'product-a', variantId: 'missing-variant', quantity: 1 }]
  let serverCart = { items: [] }
  let attempts = 0
  const operations = {
    addItem: async (body) => {
      attempts += 1
      if (attempts === 1) {
        serverCart = { items: [{ id: 'missing-variant', productId: body.productId, variantId: body.variantId, quantity: body.quantity }] }
        throw new Error('The selected variation is no longer available.')
      }
      return serverCart
    },
    updateItem: async (id, quantity) => {
      const item = serverCart.items.find((entry) => entry.id === id)
      item.quantity = quantity
      return serverCart
    },
  }

  await assert.rejects(mergeGuestCart(guestItems, serverCart, operations), /selected variation/)
  const retryResult = await mergeGuestCart(guestItems, serverCart, operations)
  assert.equal(attempts, 1)
  assert.equal(retryResult.items.length, 1)
  assert.equal(retryResult.items[0].quantity, 1)
  await assert.rejects(mergeGuestCart([{ id: '', productId: '', quantity: 0 }], serverCart, operations), /invalid/)
})

test('order pagination deduplicates rows and prevents loads while busy or on the last page', async () => {
  const state = {
    data: [{ id: 'order-1' }],
    meta: { page: 1, pages: 2, limit: 12, total: 13 },
    loadingMore: false,
    pageError: '',
  }
  let requests = 0
  const loaded = await loadNextOrderPage(state, async (page, limit) => {
    requests += 1
    assert.equal(page, 2)
    assert.equal(limit, 12)
    return { data: [{ id: 'order-1' }, { id: 'order-2' }], meta: { page: 2, pages: 2, limit: 12, total: 13 } }
  })
  assert.deepEqual(loaded.data.map((order) => order.id), ['order-1', 'order-2'])
  assert.equal(loaded.meta.page, 2)
  assert.equal(requests, 1)

  const busy = await loadNextOrderPage({ ...state, loadingMore: true }, async () => {
    requests += 1
    return { data: [], meta: {} }
  })
  assert.equal(busy.meta.page, 1)
  assert.equal(requests, 1)
})

test('order pagination retains existing orders after request errors and does not request past the final page', async () => {
  const state = {
    data: [{ id: 'order-1' }],
    meta: { page: 1, pages: 2, limit: 12, total: 13 },
    loadingMore: false,
    pageError: '',
  }
  const failed = await loadNextOrderPage(state, async () => { throw new Error('Network unavailable.') })
  assert.deepEqual(failed.data, state.data)
  assert.equal(failed.meta.page, 1)
  assert.equal(failed.pageError, 'Network unavailable.')

  let requests = 0
  const lastPage = await loadNextOrderPage({ ...state, meta: { ...state.meta, page: 2 } }, async () => {
    requests += 1
    return { data: [], meta: {} }
  })
  assert.equal(lastPage.meta.page, 2)
  assert.equal(requests, 0)
})

test('logout always clears the local token and reports server revocation outcomes accurately', async () => {
  let cleared = 0
  const confirmed = await logoutCustomerSession({
    revokeSession: async () => {},
    clearToken: () => { cleared += 1 },
  })
  assert.deepEqual(confirmed, { serverStatus: 'revoked', error: null, tokenClearError: null })

  const unavailable = await logoutCustomerSession({
    revokeSession: async () => { throw new Error('Network unavailable.') },
    clearToken: () => { cleared += 1 },
  })
  assert.equal(unavailable.serverStatus, 'unknown')
  assert.match(unavailable.error.message, /Network unavailable/)

  const expired = await logoutCustomerSession({
    revokeSession: async () => { throw Object.assign(new Error('Unauthorized'), { status: 401 }) },
    clearToken: () => { cleared += 1 },
  })
  assert.deepEqual(expired, { serverStatus: 'expired', error: null, tokenClearError: null })
  assert.equal(cleared, 3)

  const clearFailed = await logoutCustomerSession({
    revokeSession: async () => {},
    clearToken: () => { throw new Error('Storage unavailable.') },
  })
  assert.match(clearFailed.tokenClearError.message, /Storage unavailable/)
})
