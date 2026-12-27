import test from 'node:test'
import assert from 'node:assert/strict'
import { createVendorReportController } from './controllers/vendor-report.controller.js'

test('vendor sales report scopes counts, sums, and rows to the authorized vendor', async () => {
  const queries = []
  const prisma = {
    vendorOrder: {
      async count(query) {
        queries.push(query)
        return 1
      },
      async groupBy(query) {
        queries.push(query)
        return [{ status: 'DELIVERED', _count: { _all: 1 } }]
      },
      async findMany(query) {
        queries.push(query)
        return [{
          id: 'vendor-order-a',
          status: 'DELIVERED',
          order: { orderNumber: 'UVS-100', createdAt: new Date('2026-11-17T12:00:00Z') },
          items: [{ productName: 'Lamp', quantity: 2, lineTotal: '25.50' }],
        }]
      },
    },
    orderItem: {
      async aggregate(query) {
        queries.push(query)
        return { _count: { _all: 1 }, _sum: { quantity: 2, lineTotal: '25.50' } }
      },
    },
  }
  const response = { json(body) { this.body = body } }

  await createVendorReportController({ prisma }).getSalesReport({
    vendorId: 'vendor-a',
    query: { from: '2026-11-01', to: '2026-11-30', page: '1', limit: '50' },
  }, response)

  assert.ok(queries.every((query) => query.where.vendorId === 'vendor-a'))
  assert.equal(response.body.data.summary.vendorItemSales, 25.5)
  assert.equal(response.body.data.summary.unitCount, 2)
  assert.equal(response.body.data.summary.statusCounts.DELIVERED, 1)
  assert.equal(response.body.data.items[0].orderNumber, 'UVS-100')
})

test('vendor sales report rejects ranges longer than one year', async () => {
  const controller = createVendorReportController({ prisma: {} })
  await assert.rejects(controller.getSalesReport({
    vendorId: 'vendor-a',
    query: { from: '2025-01-01', to: '2026-11-30' },
  }, { json() {} }), /Report date ranges cannot exceed 366 days/)
})
