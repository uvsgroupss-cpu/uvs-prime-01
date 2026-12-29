import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import express from 'express'
import test from 'node:test'
import { createOrderRouter } from './routes/order.routes.js'

function createCheckoutPrisma() {
  const vendors = [
    { id: 'vendor-a', displayName: 'Vendor A', publicSlug: 'vendor-a' },
    { id: 'vendor-b', displayName: 'Vendor B', publicSlug: 'vendor-b' },
  ]
  const products = [
    {
      id: 'product-a',
      name: 'A product',
      slug: 'a-product',
      image: '/a.webp',
      price: 100,
      stock: 3,
      isActive: true,
      status: 'published',
      productType: 'simple',
      vendorId: 'vendor-a',
      vendor: { status: 'ACTIVE' },
      categoryId: 'category-a',
      category: { id: 'category-a', isActive: true, commissionRate: 10 },
      gstRate: 18,
      commerceMetadata: {},
    },
    {
      id: 'product-b',
      name: 'B product',
      slug: 'b-product',
      image: '/b.webp',
      price: 200,
      stock: 2,
      isActive: true,
      status: 'published',
      productType: 'simple',
      vendorId: 'vendor-b',
      vendor: { status: 'ACTIVE' },
      categoryId: 'category-b',
      category: { id: 'category-b', isActive: true, commissionRate: 20 },
      gstRate: 18,
      commerceMetadata: {},
    },
  ]
  const cartItems = products.map((product) => ({
    id: `cart-item-${product.id}`,
    cartId: 'cart-a',
    productId: product.id,
    variantId: null,
    quantity: 1,
    product,
    variant: null,
  }))
  const state = {
    orders: new Map(),
    items: [],
    vendorOrders: [],
    paymentAttempts: [],
    stockMovements: new Map(),
    cartItems,
    transactionOptions: [],
  }
  const address = {
    id: 'address-a',
    userId: 'customer-a',
    fullName: 'Test Customer',
    phone: '9876543210',
    line1: '1 Test Street',
    locality: 'Test Area',
    city: 'Chennai',
    state: 'Tamil Nadu',
    pincode: '600001',
    landmark: null,
  }
  const prisma = {
    address: {
      async findFirst({ where }) {
        return where.id === address.id && where.userId === address.userId ? address : null
      },
    },
    shippingConfig: {
      async findUnique() {
        return { standardFee: 50, expressFee: 100, codFee: 0 }
      },
    },
    shippingPolicy: {
      async findMany() {
        return [{
          policyKey: 'GLOBAL',
          vendorId: null,
          status: 'ACTIVE',
          rules: [
            { regionCode: 'TN', freeShippingThreshold: 899, standardFee: null, expressFee: null },
            { regionCode: 'IN:*', freeShippingThreshold: 1499, standardFee: null, expressFee: null },
          ],
        }]
      },
    },
    coupon: {
      async findUnique() { return null },
    },
    vendor: {
      async findMany({ where }) {
        return vendors.filter((vendor) => where.id.in.includes(vendor.id))
      },
    },
    cart: {
      async findUnique() {
        return { id: 'cart-a', items: state.cartItems }
      },
    },
    cartItem: {
      async deleteMany() {
        state.cartItems = []
        return { count: 2 }
      },
    },
    product: {
      async findUnique({ where }) {
        const product = products.find((entry) => entry.id === where.id)
        return product ? { stock: product.stock } : null
      },
      async updateMany({ where, data }) {
        const product = products.find((entry) => entry.id === where.id && entry.stock === where.stock)
        if (!product) return { count: 0 }
        product.stock = data.stock
        return { count: 1 }
      },
    },
    productVariant: {},
    stockMovement: {
      async findUnique({ where }) {
        return state.stockMovements.get(where.idempotencyKey) || null
      },
      async create({ data }) {
        const movement = { id: `stock-movement-${state.stockMovements.size + 1}`, ...data }
        state.stockMovements.set(data.idempotencyKey, movement)
        return movement
      },
    },
    vendorOrder: {
      async create({ data }) {
        const row = { id: `vendor-order-${state.vendorOrders.length + 1}`, ...data }
        state.vendorOrders.push(row)
        return { id: row.id }
      },
    },
    orderItem: {
      async createMany({ data }) {
        state.items = data.map((item, index) => ({ id: `order-item-${index + 1}`, ...item }))
        return { count: state.items.length }
      },
    },
    order: {
      async findFirst({ where }) {
        if (where.checkoutRequestId) {
          const order = [...state.orders.values()].find((entry) => entry.userId === where.userId
            && entry.checkoutRequestId === where.checkoutRequestId)
          return order ? { ...order, items: state.items.filter((item) => item.orderId === order.id) } : null
        }
        const expectedId = where.OR?.map((condition) => condition.id || condition.orderNumber)
        const order = [...state.orders.values()].find((entry) => entry.userId === where.userId
          && expectedId?.some((value) => value === entry.id || value === entry.orderNumber))
        return order ? { ...order, items: state.items.filter((item) => item.orderId === order.id) } : null
      },
      async findUnique({ where }) {
        const order = state.orders.get(where.id)
        return order ? { ...order, items: state.items.filter((item) => item.orderId === order.id) } : null
      },
      async create({ data }) {
        const order = { id: 'parent-order-a', createdAt: new Date(), updatedAt: new Date(), ...data }
        state.orders.set(order.id, order)
        return order
      },
      async update({ where, data }) {
        const order = state.orders.get(where.id)
        Object.assign(order, data, { updatedAt: new Date() })
        return { ...order, items: state.items.filter((item) => item.orderId === order.id) }
      },
    },
    paymentAttempt: {
      async create({ data }) {
        const attempt = { id: `payment-attempt-${state.paymentAttempts.length + 1}`, ...data }
        state.paymentAttempts.push(attempt)
        return attempt
      },
    },
    async $queryRaw() { return [] },
    async $transaction(operation, options) {
      state.transactionOptions.push(options)
      return operation(prisma)
    },
  }
  return { prisma, state }
}

async function startApi(t, prisma) {
  const app = express()
  app.use(express.json())
  app.use((request, _response, next) => {
    request.user = { id: 'customer-a' }
    next()
  })
  app.use('/api', createOrderRouter({ prisma, authenticate: (_request, _response, next) => next() }))
  app.use((error, _request, response, _next) => {
    response.status(error.status || (error.name === 'ZodError' ? 400 : 500))
      .json({ error: { message: error.message } })
  })
  const server = createServer(app)
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve())
  }))
  return `http://127.0.0.1:${server.address().port}/api`
}

test('one mock online payment remains attached to one parent customer order with multiple vendor orders', async (t) => {
  const original = {
    NODE_ENV: process.env.NODE_ENV,
    PAYMENT_MODE: process.env.PAYMENT_MODE,
    SHIPPING_MODE: process.env.SHIPPING_MODE,
    COD_ENABLED: process.env.COD_ENABLED,
    STOCK_WRITES_PAUSED: process.env.STOCK_WRITES_PAUSED,
  }
  process.env.NODE_ENV = 'test'
  process.env.PAYMENT_MODE = 'mock'
  process.env.SHIPPING_MODE = 'mock'
  process.env.COD_ENABLED = 'true'
  process.env.STOCK_WRITES_PAUSED = 'false'
  t.after(() => {
    for (const [name, value] of Object.entries(original)) {
      if (value === undefined) delete process.env[name]
      else process.env[name] = value
    }
  })

  const { prisma, state } = createCheckoutPrisma()
  const baseUrl = await startApi(t, prisma)
  const requestId = '95e46be8-2c88-4824-8b2f-92e55721ca31'
  const createResponse = await fetch(`${baseUrl}/orders`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      addressId: 'address-a',
      email: 'customer@example.test',
      phone: '9876543210',
      deliveryMethod: 'standard',
      paymentMethod: 'online',
      requestId,
    }),
  })
  assert.equal(createResponse.status, 201)
  const created = (await createResponse.json()).data
  assert.equal(state.orders.size, 1)
  assert.equal(state.vendorOrders.length, 2)
  assert.equal(state.paymentAttempts.length, 1)
  assert.equal(state.paymentAttempts[0].orderId, created.order.id)
  assert.equal(state.paymentAttempts[0].provider, 'mock')
  assert.deepEqual(state.transactionOptions[0], {
    isolationLevel: 'ReadCommitted',
    maxWait: 5_000,
    timeout: 10_000,
  })

  const dashboardResponse = await fetch(`${baseUrl}/orders/${created.order.id}`)
  assert.equal(dashboardResponse.status, 200)
  const customerOrder = (await dashboardResponse.json()).data
  assert.equal(customerOrder.id, created.order.id)
  assert.equal(customerOrder.items.length, 2)
  assert.equal(Object.hasOwn(customerOrder, 'vendorOrders'), false)
  assert.equal(customerOrder.paymentMethod, 'online')
  assert.equal(state.vendorOrders.every((vendorOrder) => vendorOrder.orderId === customerOrder.id), true)
})
