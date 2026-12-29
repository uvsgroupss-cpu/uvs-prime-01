import test from 'node:test'
import assert from 'node:assert/strict'
import { createVendorDashboardController } from './controllers/vendor-dashboard.controller.js'

test('vendor dashboard aggregates and recent activity are scoped to the authorized vendor', async () => {
  const queries = []
  const prisma = {
    product: {
      async count(query) {
        queries.push(query)
        return query.where.stock?.lte !== undefined ? 2 : query.where.stock === 0 ? 1 : 8
      },
    },
    vendorOrder: {
      async groupBy(query) {
        queries.push(query)
        return [
          { status: 'PENDING', _count: { _all: 3 } },
          { status: 'PROCESSING', _count: { _all: 2 } },
        ]
      },
      async findMany(query) {
        queries.push(query)
        return [{
          id: 'vendor-order-a',
          status: 'PENDING',
          createdAt: new Date('2026-11-17T00:00:00Z'),
          order: { orderNumber: 'UVS-100', createdAt: new Date('2026-11-17T00:00:00Z') },
          items: [{ quantity: 2, lineTotal: '25.50' }],
        }]
      },
    },
  }
  const response = {
    json(body) { this.body = body },
  }

  await createVendorDashboardController({ prisma }).getSummary({ vendorId: 'vendor-a' }, response)

  assert.ok(queries.every((query) => query.where.vendorId === 'vendor-a'))
  assert.equal(response.body.data.productCount, 8)
  assert.equal(response.body.data.lowStockCount, 2)
  assert.equal(response.body.data.outOfStockCount, 1)
  assert.equal(response.body.data.pendingOrderCount, 3)
  assert.equal(response.body.data.recentOrders[0].vendorTotal, 25.5)
  assert.equal(response.body.data.recentOrders[0].itemCount, 2)
})
