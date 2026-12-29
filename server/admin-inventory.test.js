import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import express from 'express'
import test from 'node:test'
import { createAdminMiddleware, createAuthMiddleware, hashToken } from './auth.js'
import { createAdminRouter } from './admin-routes.js'

function bearer(token) {
  return { Authorization: `Bearer ${token}` }
}

async function startInventoryApi(t) {
  const admin = { id: 'inventory-admin', name: 'Inventory Admin', email: 'inventory-admin@example.test', role: 'admin' }
  const customer = { id: 'inventory-customer', name: 'Inventory Customer', email: 'inventory-customer@example.test', role: 'customer' }
  const adminToken = 'e'.repeat(64)
  const customerToken = 'f'.repeat(64)
  const products = [
    { id: 'product-out', name: 'Empty Storage Box', slug: 'empty-storage-box', image: '/empty.png', stock: 0, isActive: true, categoryId: 'category-home', category: { id: 'category-home', name: 'Home' } },
    { id: 'product-low', name: 'Low Stock Lamp', slug: 'low-stock-lamp', image: '/lamp.png', stock: 3, isActive: false, categoryId: 'category-home', category: { id: 'category-home', name: 'Home' } },
    { id: 'product-good', name: 'Desk Organiser', slug: 'desk-organiser', image: '/desk.png', stock: 12, isActive: true, categoryId: 'category-work', category: { id: 'category-work', name: 'Work' } },
  ]
  const historicOrder = { id: 'order-snapshot', itemName: 'Order-time product name', quantity: 1, unitPrice: 50 }
  const movements = new Map()
  const sessions = new Map([
    [hashToken(adminToken), { id: 'session-inventory-admin', userId: admin.id, expiresAt: new Date(Date.now() + 60_000), revokedAt: null, user: admin }],
    [hashToken(customerToken), { id: 'session-inventory-customer', userId: customer.id, expiresAt: new Date(Date.now() + 60_000), revokedAt: null, user: customer }],
  ])
  let forceStockConflict = false
  const matches = (product, where = {}) => {
    if (where.categoryId && product.categoryId !== where.categoryId) return false
    if (where.stock === 0 && product.stock !== 0) return false
    if (where.stock?.gt !== undefined && product.stock <= where.stock.gt) return false
    if (where.stock?.lte !== undefined && product.stock > where.stock.lte) return false
    if (where.OR && !where.OR.some((condition) => {
      if (condition.name) return product.name.toLowerCase().includes(condition.name.contains.toLowerCase())
      if (condition.slug) return product.slug.toLowerCase().includes(condition.slug.contains.toLowerCase())
      return false
    })) return false
    return true
  }
  const byId = (id) => products.find((product) => product.id === id) || null
  const prisma = {
    product: {
      findMany: async ({ where = {}, skip = 0, take = products.length } = {}) => products.filter((product) => matches(product, where)).slice(skip, skip + take),
      count: async ({ where = {} } = {}) => products.filter((product) => matches(product, where)).length,
      findUnique: async ({ where }) => byId(where.id),
      updateMany: async ({ where, data }) => {
        const product = byId(where.id)
        if (forceStockConflict) {
          forceStockConflict = false
          product.stock += 1
        }
        if (!product || product.stock !== where.stock) return { count: 0 }
        product.stock = data.stock
        return { count: 1 }
      },
      update: async ({ where, data }) => {
        const product = byId(where.id)
        Object.assign(product, data)
        return product
      },
    },
    category: {
      findMany: async () => [
        { id: 'category-home', name: 'Home', slug: 'home', parentId: null, sortOrder: 1 },
        { id: 'category-work', name: 'Work', slug: 'work', parentId: null, sortOrder: 2 },
      ],
    },
    stockMovement: {
      findUnique: async ({ where }) => movements.get(where.idempotencyKey) || null,
      create: async ({ data }) => {
        const movement = {
          id: `movement-${movements.size + 1}`,
          ...data,
          createdAt: new Date(),
          product: { id: data.productId, name: byId(data.productId).name },
          variant: null,
          order: null,
          orderItem: null,
          actor: data.actorId ? admin : null,
        }
        movements.set(data.idempotencyKey, movement)
        return movement
      },
      findMany: async ({ where = {}, skip = 0, take = 20 }) => [...movements.values()]
        .filter((movement) => (!where.reason || movement.reason === where.reason)
          && (!where.productId || movement.productId === where.productId)
          && (!where.variantId || movement.variantId === where.variantId)
          && (!where.orderId || movement.orderId === where.orderId))
        .sort((left, right) => right.createdAt - left.createdAt)
        .slice(skip, skip + take),
      count: async ({ where = {} } = {}) => [...movements.values()].filter((movement) =>
        (!where.reason || movement.reason === where.reason)
        && (!where.productId || movement.productId === where.productId)).length,
    },
    authSession: { findUnique: async ({ where }) => sessions.get(where.tokenHash) || null },
    $transaction: async (callback) => callback(prisma),
  }
  const app = express()
  app.use(express.json())
  app.use('/api/admin', createAuthMiddleware(prisma), createAdminMiddleware(), createAdminRouter({ prisma }))
  app.use((error, _request, response, _next) => response.status(error.status || (error.name === 'ZodError' ? 400 : 500)).json({ error: { message: error.message } }))
  const server = createServer(app)
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())))
  return {
    baseUrl: `http://127.0.0.1:${address.port}/api/admin`,
    adminToken,
    customerToken,
    products,
    historicOrder,
    causeConcurrentStockChange: () => { forceStockConflict = true },
  }
}

test('inventory API protects reads and stock mutation; filters, paginates, and returns only inventory fields', async (t) => {
  const api = await startInventoryApi(t)
  const root = `${api.baseUrl}/inventory`
  const adminHeaders = { ...bearer(api.adminToken), 'Content-Type': 'application/json' }
  assert.equal((await fetch(root)).status, 401)
  assert.equal((await fetch(root, { headers: bearer(api.customerToken) })).status, 403)
  assert.equal((await fetch(root, { headers: bearer(api.adminToken) })).status, 200)

  const page = await fetch(`${root}?q=lamp&stockStatus=low-stock&page=1&limit=1`, { headers: adminHeaders })
  assert.equal(page.status, 200)
  const result = (await page.json()).data
  assert.deepEqual(result.pagination, { page: 1, limit: 1, total: 1, pages: 1 })
  assert.equal(result.lowStockThreshold, 5)
  assert.equal(result.items[0].id, 'product-low')
  assert.equal(result.items[0].stockStatus, 'low-stock')
  assert.equal(result.items[0].isActive, false)
  assert.equal('price' in result.items[0], false)
  assert.equal((await fetch(`${root}?stockStatus=in-stock&categoryId=category-work`, { headers: adminHeaders })).status, 200)
  const inStock = (await fetch(`${root}?stockStatus=in-stock`, { headers: adminHeaders })).json()
  assert.equal((await inStock).data.items[0].stockStatus, 'in-stock')
  const outOfStockResponse = await fetch(`${root}?stockStatus=out-of-stock`, { headers: adminHeaders })
  assert.equal((await outOfStockResponse.json()).data.items[0].stockStatus, 'out-of-stock')

  const detailResponse = await fetch(`${root}/product-good`, { headers: adminHeaders })
  assert.equal(detailResponse.status, 200)
  assert.equal((await detailResponse.json()).data.stock, 12)
  assert.equal((await fetch(`${root}/missing-product`, { headers: adminHeaders })).status, 404)

  const update = (id, token, body) => fetch(`${root}/${id}`, {
    method: 'PATCH',
    headers: { ...bearer(token), 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  assert.equal((await update('product-good', api.customerToken, { stock: 4 })).status, 403)
  assert.equal((await update('product-good', api.adminToken, { stock: -1 })).status, 400)
  assert.equal((await update('product-good', api.adminToken, { stock: 1.5 })).status, 400)
  assert.equal((await update('product-good', api.adminToken, { stock: '6' })).status, 400)
  assert.equal((await update('product-good', api.adminToken, { stock: 6, isActive: false })).status, 400)
  assert.equal((await update('missing-product', api.adminToken, { stock: 6 })).status, 404)
  assert.equal((await update('product-good', null, { stock: 6 })).status, 401)

  const updatedResponse = await update('product-good', api.adminToken, { stock: 0 })
  assert.equal(updatedResponse.status, 200)
  const updated = (await updatedResponse.json()).data
  assert.equal(updated.stock, 0)
  assert.equal(updated.stockStatus, 'out-of-stock')
  assert.equal(updated.isActive, true)
  const historyResponse = await fetch(`${api.baseUrl}/inventory-movements?productId=product-good&page=1&limit=1`, { headers: adminHeaders })
  assert.equal(historyResponse.status, 200)
  const history = (await historyResponse.json()).data
  assert.equal(history.pagination.total, 1)
  assert.equal(history.items[0].quantityBefore, 12)
  assert.equal(history.items[0].quantityDelta, -12)
  assert.equal(history.items[0].quantityAfter, 0)
  assert.equal(history.items[0].reason, 'manual_adjustment')
  assert.equal((await fetch(`${api.baseUrl}/inventory-movements`, { headers: bearer(api.customerToken) })).status, 403)
  assert.deepEqual(api.historicOrder, { id: 'order-snapshot', itemName: 'Order-time product name', quantity: 1, unitPrice: 50 })

  api.causeConcurrentStockChange()
  const conflict = await update('product-good', api.adminToken, { stock: 2 })
  assert.equal(conflict.status, 409)
})
