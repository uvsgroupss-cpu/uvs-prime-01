import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import express from 'express'
import test from 'node:test'
import { includeAvailableCart, isAvailableProduct } from './controllers/order.controller.js'
import { paymentTransactionStage, paymentTransactionTiming } from './payment-diagnostics.js'
import { p2028FailureResponse } from './p2028-error.js'
import { createOrderRouter } from './routes/order.routes.js'

async function startApi(t, prisma) {
  const app = express()
  app.use(express.json())
  app.use((_request, _response, next) => {
    _request.user = { id: 'customer-1' }
    next()
  })
  app.use('/api', createOrderRouter({ prisma, authenticate: (_request, _response, next) => next() }))
  app.use((error, _request, response, _next) => {
    if (error.code === 'P2028') {
      const { status, message } = p2028FailureResponse(error, '/api/cart/items')
      return response.status(status).json({ error: { message } })
    }
    response.status(error.status || (error.name === 'ZodError' ? 400 : 500)).json({ error: { message: error.message } })
  })
  const server = createServer(app)
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve())
  }))
  return `http://127.0.0.1:${server.address().port}/api`
}

function matchesCartItemWhere(item, where, products) {
  if (where.cartId !== undefined && item.cartId !== where.cartId) return false
  if (where.productId !== undefined && item.productId !== where.productId) return false
  if (where.variantId !== undefined && item.variantId !== where.variantId) return false
  if (!where.OR) return true
  const product = products.find((entry) => entry.id === item.productId)
  return where.OR.some((condition) => {
    if (condition.variantId !== undefined && item.variantId !== condition.variantId) return false
    if (condition.product) {
      return Boolean(condition.product.OR?.some((match) => match.id === item.productId || match.slug === product?.slug))
    }
    return condition.variantId !== undefined
  })
}

function createCartPrisma(productOverrides = {}) {
  const { additionalProducts = [], ...baseProductOverrides } = productOverrides
  const product = {
    id: 'product-1',
    slug: 'reading-lamp',
    name: 'Reading lamp',
    description: 'A considered lamp for a comfortable reading corner.',
    image: '/images/lamp.webp',
    badge: null,
    badgeClass: null,
    badgeEnabled: true,
    rating: 4.5,
    reviewCount: 2,
    originalPrice: 120,
    price: 100,
    stock: 10,
    isActive: true,
    status: 'published',
    productType: 'simple',
    category: { name: 'Home', slug: 'home' },
    variants: [],
    commerceMetadata: {},
    ...baseProductOverrides,
  }
  const products = [product, ...additionalProducts.map((additional) => ({ ...product, ...additional }))]
  const productQueries = []
  const items = []
  const transactionOptions = []
  const cartFindUniqueInTransaction = []
  const cart = { id: 'cart-1', userId: 'customer-1' }
  const testState = { productQueries, items, transactionOptions, cartFindUniqueInTransaction }
  let inTransaction = false
  let nextCartItemId = 1
  const prisma = {
    $queryRaw: async () => [],
    $transaction: async (operation, options) => {
      transactionOptions.push(options)
      inTransaction = true
      try {
        return await operation(prisma)
      } finally {
        inTransaction = false
      }
    },
    product: {
      findFirst: async (query) => {
        productQueries.push(query)
        const productIdentity = query.where.AND?.find((condition) =>
          condition.OR?.some((match) => match.id !== undefined || match.slug !== undefined))
        return products.find((candidate) => productIdentity?.OR?.some((match) =>
          match.id === candidate.id || match.slug === candidate.slug)) || null
      },
    },
    cart: {
      upsert: async () => cart,
      findUnique: async () => {
        cartFindUniqueInTransaction.push(inTransaction)
        return {
          ...cart,
          items: items.map((item) => ({
            ...item,
            product: products.find((candidate) => candidate.id === item.productId) || product,
            variant: null,
          })),
        }
      },
    },
    cartItem: {
      findFirst: async ({ where }) => {
        const item = items.find((entry) => matchesCartItemWhere(entry, where, products))
        const itemProduct = item && products.find((candidate) => candidate.id === item.productId)
        return item ? { ...item, product: itemProduct || product, variant: null } : null
      },
      create: async ({ data }) => {
        const item = { id: `cart-item-${nextCartItemId++}`, ...data }
        items.push(item)
        return item
      },
      update: async ({ where, data }) => {
        const item = items.find((entry) => entry.id === where.id)
        Object.assign(item, data)
        return item
      },
      deleteMany: async ({ where }) => {
        const before = items.length
        for (let index = items.length - 1; index >= 0; index--) {
          if (!matchesCartItemWhere(items[index], where, products)) continue
          items.splice(index, 1)
        }
        return { count: before - items.length }
      },
    },
  }
  prisma.testState = testState
  return prisma
}

test('cart routes add, update, remove, and clear items through the authenticated router', async (t) => {
  const prisma = createCartPrisma()
  const baseUrl = await startApi(t, prisma)
  const read = await fetch(`${baseUrl}/cart`)
  assert.equal(read.status, 200)
  assert.equal((await read.json()).data.count, 0)

  const added = await fetch(`${baseUrl}/cart/items`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ productId: 'reading-lamp', quantity: 2 }),
  })
  assert.equal(added.status, 200)
  const addedData = (await added.json()).data
  assert.equal(addedData.id, 'cart-1')
  assert.equal(addedData.count, 2)
  assert.equal(addedData.subtotal, 200)
  assert.equal(addedData.items[0].productId, 'product-1')
  assert.equal(addedData.items[0].quantity, 2)
  assert.equal(addedData.items[0].price, '₹100')
  assert.deepEqual(prisma.testState.cartFindUniqueInTransaction, [true, true])
  assert.deepEqual(prisma.testState.transactionOptions.slice(0, 2), [
    { maxWait: 5_000, timeout: 10_000 },
    { maxWait: 5_000, timeout: 10_000 },
  ])

  const updated = await fetch(`${baseUrl}/cart/items/product-1`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ quantity: 3 }),
  })
  assert.equal((await updated.json()).data.count, 3)

  const removed = await fetch(`${baseUrl}/cart/items/product-1`, { method: 'DELETE' })
  assert.equal((await removed.json()).data.count, 0)

  const cleared = await fetch(`${baseUrl}/cart`, { method: 'DELETE' })
  assert.equal((await cleared.json()).data.count, 0)
})

test('cart add maps P2028 to a safe conflict and records bounded stage timings', async (t) => {
  const prisma = createCartPrisma()
  const error = Object.assign(new Error('Interactive transaction timed out.'), { code: 'P2028' })
  prisma.$transaction = async (operation, options) => {
    assert.deepEqual(options, { maxWait: 5_000, timeout: 10_000 })
    return operation({
      ...prisma,
      $queryRaw: async () => { throw error },
    })
  }
  const baseUrl = await startApi(t, prisma)
  const response = await fetch(`${baseUrl}/cart/items`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ productId: 'reading-lamp', quantity: 1 }),
  })

  assert.equal(response.status, 409)
  assert.equal((await response.json()).error.message, 'Your cart could not be processed safely. Please try again.')
  assert.equal(paymentTransactionStage(error), 'checkout.cart.add')
  const timing = paymentTransactionTiming(error)
  assert.ok(Number.isSafeInteger(timing.durationMs))
  assert.deepEqual(timing.stages.map(({ name }) => name), ['cart.user-lock'])
  assert.ok(Number.isSafeInteger(timing.stages[0].durationMs))
})

test('cart keeps different products in separate lines and increments only the matching product', async (t) => {
  const prisma = createCartPrisma({
    additionalProducts: [{
      id: 'product-2',
      slug: 'travel-mug',
      name: 'Travel mug',
      price: 150,
      stock: 10,
    }],
  })
  const baseUrl = await startApi(t, prisma)
  const addItem = (productId, quantity) => fetch(`${baseUrl}/cart/items`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ productId, quantity }),
  })

  assert.equal((await addItem('reading-lamp', 1)).status, 200)
  assert.equal((await addItem('travel-mug', 1)).status, 200)
  const response = await addItem('travel-mug', 1)
  assert.equal(response.status, 200)
  const cart = (await response.json()).data
  const lines = [...cart.items].sort((left, right) => left.productId.localeCompare(right.productId))

  assert.equal(cart.count, 3)
  assert.equal(cart.subtotal, 400)
  assert.deepEqual(lines.map(({ productId, name, quantity }) => ({ productId, name, quantity })), [
    { productId: 'product-1', name: 'Reading lamp', quantity: 1 },
    { productId: 'product-2', name: 'Travel mug', quantity: 2 },
  ])
})

test('cart does not add a suspended vendor product and available-cart queries require active vendors', async (t) => {
  const prisma = createCartPrisma({
    vendorId: 'vendor-a',
    categoryId: 'category-a',
    category: { id: 'category-a', name: 'Home', slug: 'home', isActive: true, commissionRate: '10.00' },
    vendor: { status: 'SUSPENDED' },
  })
  const baseUrl = await startApi(t, prisma)
  const response = await fetch(`${baseUrl}/cart/items`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ productId: 'reading-lamp', quantity: 1 }),
  })
  const body = await response.json()

  assert.equal(response.status, 404)
  assert.equal(body.error.message, 'Product not found.')
  assert.equal(prisma.testState.items.length, 0)
  const ownershipFilter = prisma.testState.productQueries[0].where.AND.find((condition) =>
    condition.OR?.some((part) => part.vendorId === null))
  assert.ok(ownershipFilter.OR.some((condition) => condition.AND?.some((part) => part.vendor?.is?.status === 'ACTIVE')))
  assert.ok(includeAvailableCart.items.where.product.OR.some((condition) =>
    condition.AND?.some((part) => part.vendor?.is?.status === 'ACTIVE')))
})

test('checkout availability blocks suspended or uncategorized vendor products but preserves platform products', () => {
  const activeVendorProduct = {
    isActive: true,
    status: 'published',
    vendorId: 'vendor-a',
    vendor: { status: 'ACTIVE' },
    categoryId: 'category-a',
    category: { isActive: true },
  }

  assert.equal(isAvailableProduct(activeVendorProduct), true)
  assert.equal(isAvailableProduct({
    ...activeVendorProduct,
    vendor: { status: 'SUSPENDED' },
  }), false)
  assert.equal(isAvailableProduct({
    ...activeVendorProduct,
    categoryId: null,
    category: null,
  }), false)
  assert.equal(isAvailableProduct({
    isActive: true,
    status: 'published',
    vendorId: null,
  }), true)
})

test('customer order detail remains scoped to the authenticated user', async (t) => {
  let queriedWhere
  const order = {
    id: 'order-1',
    orderNumber: 'UVS-ORDER-1',
    userId: 'customer-1',
    items: [],
    shippingAddress: { city: 'Bengaluru' },
  }
  const prisma = {
    order: {
      findFirst: async ({ where }) => {
        queriedWhere = where
        return order
      },
    },
  }
  const baseUrl = await startApi(t, prisma)

  const response = await fetch(`${baseUrl}/orders/UVS-ORDER-1`)

  assert.equal(response.status, 200)
  assert.deepEqual(queriedWhere, {
    OR: [{ id: 'UVS-ORDER-1' }, { orderNumber: 'UVS-ORDER-1' }],
    userId: 'customer-1',
  })
  assert.equal((await response.json()).data.id, 'order-1')
})


test('listOrders schedules throttled background cleanup without blocking the GET response', async (t) => {
  const { createOrderController } = await import('./controllers/order.controller.js')
  let cleanupScheduled = 0
  let cleanupResolved = false
  const controller = createOrderController({
    prisma: {
      order: {
        findMany: async () => [{
          id: 'order-1',
          orderNumber: 'UVS-1',
          userId: 'customer-1',
          items: [],
          total: 100,
          subtotal: 100,
          discount: 0,
          shipping: 0,
          codFee: 0,
          createdAt: new Date('2026-01-01T00:00:00.000Z'),
          updatedAt: new Date('2026-01-01T00:00:00.000Z'),
        }],
        count: async () => 1,
      },
    },
    scheduleExpiredOrderCleanup: () => {
      cleanupScheduled += 1
      return new Promise(() => {}) // intentionally never resolves to prove GET does not await it
    },
  })
  const app = express()
  app.use((request, _response, next) => { request.user = { id: 'customer-1' }; next() })
  app.get('/orders', controller.listOrders)
  const server = createServer(app)
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())))

  const response = await fetch(`http://127.0.0.1:${server.address().port}/orders`)
  const body = await response.json()
  assert.equal(response.status, 200)
  assert.equal(cleanupScheduled, 1)
  assert.equal(cleanupResolved, false)
  assert.equal(body.data.length, 1)
  assert.equal(body.meta.total, 1)
})


test('cart update and remove require explicit variantId and do not touch variants via parent product ID or slug', async (t) => {
  const prisma = createCartPrisma({
    productType: 'variable',
    variationAttributes: [{ name: 'Size', values: ['S', 'M'] }],
    variants: [
      { id: 'var-s', sku: 'SKU-S', attributes: { Size: 'S' }, price: 100, stock: 5, isActive: true },
      { id: 'var-m', sku: 'SKU-M', attributes: { Size: 'M' }, price: 110, stock: 5, isActive: true },
    ],
  })
  prisma.testState.items.push(
    { id: 'ci-1', cartId: 'cart-1', productId: 'product-1', variantId: 'var-s', quantity: 1 },
    { id: 'ci-2', cartId: 'cart-1', productId: 'product-1', variantId: 'var-m', quantity: 2 },
  )
  const originalFindUnique = prisma.cart.findUnique
  const variantsById = new Map([
    ['var-s', { id: 'var-s', sku: 'SKU-S', attributes: { Size: 'S' }, price: 100, stock: 5, isActive: true }],
    ['var-m', { id: 'var-m', sku: 'SKU-M', attributes: { Size: 'M' }, price: 110, stock: 5, isActive: true }],
  ])
  prisma.cart.findUnique = async () => {
    const cart = await originalFindUnique()
    return { ...cart, items: cart.items.map((item) => ({ ...item, variant: variantsById.get(item.variantId) || null })) }
  }
  const originalFindFirst = prisma.cartItem.findFirst
  prisma.cartItem.findFirst = async (args) => {
    const item = await originalFindFirst(args)
    return item ? { ...item, variant: variantsById.get(item.variantId) || null } : null
  }
  const baseUrl = await startApi(t, prisma)

  // Parent product ID/slug must NOT update arbitrary variant
  const patchParent = await fetch(`${baseUrl}/cart/items/product-1`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ quantity: 4 }),
  })
  assert.equal(patchParent.status, 404)
  assert.deepEqual(prisma.testState.items.map(({ variantId, quantity }) => ({ variantId, quantity })), [
    { variantId: 'var-s', quantity: 1 },
    { variantId: 'var-m', quantity: 2 },
  ])

  // Parent product slug must NOT delete all variants
  const deleteParentSlug = await fetch(`${baseUrl}/cart/items/reading-lamp`, { method: 'DELETE' })
  assert.equal(deleteParentSlug.status, 200)
  assert.equal(prisma.testState.items.length, 2)

  // Explicit variantId updates and removes only that variant
  const patchVariant = await fetch(`${baseUrl}/cart/items/var-s`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ quantity: 3 }),
  })
  assert.equal(patchVariant.status, 200)
  assert.deepEqual(prisma.testState.items.map(({ variantId, quantity }) => ({ variantId, quantity })), [
    { variantId: 'var-s', quantity: 3 },
    { variantId: 'var-m', quantity: 2 },
  ])

  const deleteVariant = await fetch(`${baseUrl}/cart/items/var-s`, { method: 'DELETE' })
  assert.equal(deleteVariant.status, 200)
  assert.deepEqual(prisma.testState.items.map(({ variantId, quantity }) => ({ variantId, quantity })), [
    { variantId: 'var-m', quantity: 2 },
  ])
})
