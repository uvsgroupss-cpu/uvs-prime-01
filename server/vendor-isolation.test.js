import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import express from 'express'
import test from 'node:test'
import { createMarketplaceFinanceAuthorization, createMarketplacePayoutReadAuthorization } from './middleware/marketplace.js'
import { createVendorAuthorization } from './middleware/vendor.js'
import { createFinanceRouter } from './routes/finance.routes.js'
import { createVendorOrderRouter } from './routes/vendor-order.routes.js'
import { createVendorProductRouter } from './routes/vendor-product.routes.js'

async function startApi(t, prisma) {
  const app = express()
  app.use(express.json())
  app.use((request, _response, next) => {
    request.user = { id: 'vendor-user-a', role: 'vendor' }
    next()
  })
  const authenticate = (_request, _response, next) => next()
  const authorizeVendor = createVendorAuthorization(prisma)
  app.use('/api/vendor/products', createVendorProductRouter({ prisma, authenticate, authorizeVendor }))
  app.use('/api/vendor/orders', createVendorOrderRouter({ prisma, authenticate, authorizeVendor }))
  app.use('/api', createFinanceRouter({
    prisma,
    authenticate,
    authorizeVendor,
    authorizePayoutRead: createMarketplacePayoutReadAuthorization(prisma),
    authorizeFinance: createMarketplaceFinanceAuthorization(prisma),
    authorizeReview: (_request, _response, next) => next(),
    authorizePayoutPolicy: (_request, _response, next) => next(),
    authorizePayoutReconciliation: (_request, _response, next) => next(),
  }))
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

function createSyntheticPrisma() {
  const products = [
    { id: 'product-a', vendorId: 'vendor-a', name: 'Vendor A product', price: 10, stock: 5, status: 'draft', isActive: false },
    { id: 'product-b', vendorId: 'vendor-b', name: 'Vendor B private product', price: 20, stock: 4, status: 'draft', isActive: false },
  ]
  const orders = [
    {
      id: 'vendor-order-a',
      vendorId: 'vendor-a',
      status: 'PENDING',
      items: [{ id: 'item-a', productName: 'A item', productSlug: 'a-item', image: '/a.webp', unitPrice: 10, quantity: 1, lineTotal: 10 }],
      order: {
        orderNumber: 'UVS-A',
        createdAt: new Date('2026-01-01T00:00:00Z'),
        status: 'confirmed',
        paymentMethod: 'online',
        paymentStatus: 'paid',
        shippingAddress: { fullName: 'Customer A', phone: '1111111111', city: 'Chennai' },
        contactPhone: '1111111111',
        cancellationRequest: null,
      },
    },
    {
      id: 'vendor-order-b',
      vendorId: 'vendor-b',
      status: 'PENDING',
      items: [{ id: 'item-b', productName: 'B item', productSlug: 'b-item', image: '/b.webp', unitPrice: 20, quantity: 1, lineTotal: 20 }],
      order: {
        orderNumber: 'UVS-B',
        createdAt: new Date('2026-01-02T00:00:00Z'),
        status: 'confirmed',
        paymentMethod: 'online',
        paymentStatus: 'paid',
        shippingAddress: { fullName: 'Customer B Private', phone: '2222222222', city: 'Madurai' },
        contactPhone: '2222222222',
        cancellationRequest: null,
      },
    },
  ]
  const productQueries = []
  const orderQueries = []
  const financialQueries = []
  const prisma = {
    vendorMembership: {
      async findMany({ where }) {
        return where.userId === 'vendor-user-a' ? [{ vendorId: 'vendor-a' }] : []
      },
    },
    product: {
      async findMany({ where }) {
        productQueries.push(where)
        return products.filter((product) => product.vendorId === where.vendorId)
      },
      async count({ where }) {
        return products.filter((product) => product.vendorId === where.vendorId).length
      },
      async findFirst({ where }) {
        return products.find((product) => product.id === where.id && product.vendorId === where.vendorId) || null
      },
    },
    vendorOrder: {
      async findMany({ where }) {
        orderQueries.push(where)
        return orders.filter((order) => order.vendorId === where.vendorId)
      },
      async count({ where }) {
        return orders.filter((order) => order.vendorId === where.vendorId).length
      },
      async findFirst({ where }) {
        orderQueries.push(where)
        return orders.find((order) => order.id === where.id && order.vendorId === where.vendorId) || null
      },
      async aggregate({ where }) {
        financialQueries.push(where)
        const matching = orders.filter((order) => order.vendorId === where.vendorId)
        return {
          _sum: { netPayoutAmount: matching.length ? '10.00' : null },
          _count: { _all: matching.length },
        }
      },
    },
    vendorPayout: {
      async aggregate({ where }) {
        financialQueries.push(where)
        return { _sum: { amount: '0.00' } }
      },
      async findMany({ where }) {
        financialQueries.push(where)
        return []
      },
    },
    marketplacePermissionGrant: {
      async findFirst() { return null },
    },
    async $transaction(operation) {
      return operation(prisma)
    },
  }
  return { prisma, products, productQueries, orderQueries, financialQueries }
}

test('Vendor A cannot read or modify Vendor B data through vendor routes or spoof vendorId', async (t) => {
  const state = createSyntheticPrisma()
  const baseUrl = await startApi(t, state.prisma)

  const tamperedProductList = await fetch(`${baseUrl}/vendor/products?vendorId=vendor-b`)
  assert.equal(tamperedProductList.status, 400)
  const productList = await fetch(`${baseUrl}/vendor/products`)
  assert.equal(productList.status, 200)
  const listedProducts = await productList.json()
  assert.deepEqual(listedProducts.data.items.map((product) => product.id), ['product-a'])
  assert.deepEqual(state.productQueries[0], { vendorId: 'vendor-a' })

  const productUpdate = await fetch(`${baseUrl}/vendor/products/product-b?vendorId=vendor-b`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Unauthorized edit to Vendor B product' }),
  })
  assert.equal(productUpdate.status, 404)
  assert.equal(state.products.find((product) => product.id === 'product-b').name, 'Vendor B private product')
  assert.equal(state.productQueries.some((where) => where.vendorId === 'vendor-b'), false)

  const tamperedOrderList = await fetch(`${baseUrl}/vendor/orders?vendorId=vendor-b`)
  assert.equal(tamperedOrderList.status, 400)
  const orderList = await fetch(`${baseUrl}/vendor/orders`)
  assert.equal(orderList.status, 200)
  const listedOrders = await orderList.json()
  assert.deepEqual(listedOrders.data.items.map((order) => order.orderNumber), ['UVS-A'])

  const privateOrder = await fetch(`${baseUrl}/vendor/orders/vendor-order-b?vendorId=vendor-b`)
  assert.equal(privateOrder.status, 404)
  assert.equal(state.orderQueries.every((where) => where.vendorId === 'vendor-a'), true)
  assert.equal(JSON.stringify(listedOrders).includes('Customer B Private'), false)

  const financials = await fetch(`${baseUrl}/vendor/finance/earnings?vendorId=vendor-b`)
  assert.equal(financials.status, 200)
  assert.equal(state.financialQueries.every((where) => where.vendorId === 'vendor-a'), true)

  const deleteProduct = await fetch(`${baseUrl}/vendor/products/product-b`, { method: 'DELETE' })
  assert.equal(deleteProduct.status, 404)
})
