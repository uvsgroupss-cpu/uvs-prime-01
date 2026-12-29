import test from 'node:test'
import assert from 'node:assert/strict'
import { createVendorInventoryController } from './controllers/vendor-inventory.controller.js'

function response() {
  return {
    statusCode: 200,
    status(code) {
      this.statusCode = code
      return this
    },
    json(body) {
      this.body = body
      return this
    },
  }
}

test('vendor inventory queries are scoped to the authorized vendor', async () => {
  const productQueries = []
  const prisma = {
    product: {
      async findMany(query) {
        productQueries.push(query)
        return [{
          id: 'product-a',
          name: 'Tea set',
          slug: 'tea-set',
          image: '/tea.webp',
          stock: 3,
          productType: 'simple',
          status: 'published',
          isActive: true,
          category: { id: 'category-a', name: 'Home' },
          variants: [],
        }]
      },
      async count(query) {
        productQueries.push(query)
        return 1
      },
    },
  }
  const result = response()

  await createVendorInventoryController({ prisma }).listInventory({
    vendorId: 'vendor-a',
    query: { page: '1', limit: '20', stockStatus: 'low-stock' },
  }, result)

  assert.equal(productQueries.length, 2)
  assert.ok(productQueries.every(({ where }) => where.vendorId === 'vendor-a'))
  assert.ok(productQueries.every(({ where }) => where.stock.lte === 5))
  assert.equal(result.body.data.items[0].stockStatus, 'low-stock')
  assert.equal(result.body.data.lowStockThreshold, 5)
})

test('stock movement history is vendor-scoped and does not expose actor credentials', async () => {
  const queries = []
  const prisma = {
    stockMovement: {
      async findMany(query) {
        queries.push(query)
        return []
      },
      async count(query) {
        queries.push(query)
        return 0
      },
    },
  }
  const result = response()

  await createVendorInventoryController({ prisma }).listMovements({
    vendorId: 'vendor-a',
    query: { q: 'tea', from: '2026-10-01', to: '2026-10-02' },
  }, result)

  assert.equal(queries.length, 2)
  assert.ok(queries.every(({ where }) => where.product.is.vendorId === 'vendor-a'))
  assert.ok(queries.every(({ where }) => where.createdAt.gte instanceof Date && where.createdAt.lt instanceof Date))
  assert.deepEqual(queries[0].select.actor.select, { id: true })
})

test('vendor stock adjustment uses the authorized product scope and stock ledger', async () => {
  let stock = 4
  let movementData
  let productGuard
  const tx = {
    product: {
      async findFirst({ where, select }) {
        if (where.vendorId) productGuard = where
        if (where.id !== 'product-a' || where.vendorId !== 'vendor-a') return null
        return select?.name
          ? {
              id: 'product-a',
              name: 'Tea set',
              slug: 'tea-set',
              image: '/tea.webp',
              stock,
              productType: 'simple',
              status: 'published',
              isActive: true,
              category: { id: 'category-a', name: 'Home' },
              variants: [],
            }
          : { id: 'product-a', productType: 'simple' }
      },
      async findUnique() {
        return { stock }
      },
      async updateMany({ where, data }) {
        assert.deepEqual(where, { id: 'product-a', stock: 4, vendorId: 'vendor-a' })
        stock = data.stock
        return { count: 1 }
      },
    },
    stockMovement: {
      async findUnique() { return null },
      async create({ data }) {
        movementData = data
        return { id: 'movement-a', ...data }
      },
    },
  }
  const prisma = {
    async $transaction(callback, options) {
      assert.deepEqual(options, { isolationLevel: 'Serializable' })
      return callback(tx)
    },
  }
  const result = response()

  await createVendorInventoryController({ prisma }).adjustStock({
    params: { productId: 'product-a' },
    vendorId: 'vendor-a',
    user: { id: 'vendor-owner' },
    body: { stock: 9, note: 'Counted shelf stock' },
    get(name) { return name === 'Idempotency-Key' ? 'inventory-adjustment-1' : null },
  }, result)

  assert.deepEqual(productGuard, { id: 'product-a', vendorId: 'vendor-a' })
  assert.equal(movementData.quantityBefore, 4)
  assert.equal(movementData.quantityDelta, 5)
  assert.equal(movementData.quantityAfter, 9)
  assert.equal(movementData.reason, 'manual_adjustment')
  assert.equal(movementData.actorId, 'vendor-owner')
  assert.equal(result.body.data.stock, 9)
})

test('vendor stock adjustment cannot update another vendor product', async () => {
  const prisma = {
    async $transaction(callback) {
      return callback({
        product: {
          async findFirst() { return null },
        },
      })
    },
  }
  const result = response()

  await createVendorInventoryController({ prisma }).adjustStock({
    params: { productId: 'product-b' },
    vendorId: 'vendor-a',
    user: { id: 'vendor-owner' },
    body: { stock: 9, note: 'Counted shelf stock' },
    get() { return 'inventory-adjustment-2' },
  }, result)

  assert.equal(result.statusCode, 404)
})
