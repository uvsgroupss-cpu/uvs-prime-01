import assert from 'node:assert/strict'
import test from 'node:test'
import { createAdminAnalyticsController } from './controllers/admin-analytics.controller.js'

const requestId = '4d13e9c2-6184-4af6-9aa9-968020f5f75a'
const dashboardOperations = [
  'dashboard.products.total',
  'dashboard.products.active',
  'dashboard.orders.total',
  'dashboard.orders.pending',
  'dashboard.customers.total',
  'dashboard.products.low-stock-count',
  'dashboard.revenue.total',
  'dashboard.revenue.today',
  'dashboard.orders.today',
  'dashboard.orders.recent',
  'dashboard.products.low-stock-list',
]

function createPrisma(failingOperation, error, metrics) {
  const resolve = (operation, value) => operation === failingOperation
    ? Promise.reject(error)
    : Promise.resolve(value)
  const track = (operation, value) => {
    if (!metrics) return resolve(operation, value)
    metrics.active += 1
    metrics.started += 1
    metrics.maximum = Math.max(metrics.maximum, metrics.active)
    return Promise.resolve().then(() => {
      metrics.active -= 1
      return operation === failingOperation ? Promise.reject(error) : value
    })
  }
  let productCount = 0
  let orderCount = 0

  return {
    product: {
      count(options = {}) {
        let operation
        if (options.where?.isActive) operation = 'dashboard.products.active'
        else if (options.where?.stock) operation = 'dashboard.products.low-stock-count'
        else operation = productCount++ === 0
          ? 'dashboard.products.total'
          : 'dashboard.products.low-stock-count'
        return track(operation, 0)
      },
      findMany() {
        return track('dashboard.products.low-stock-list', [])
      },
    },
    order: {
      count(options = {}) {
        const operation = options.where?.status
          ? 'dashboard.orders.pending'
          : options.where?.createdAt
            ? 'dashboard.orders.today'
            : orderCount++ === 0
              ? 'dashboard.orders.total'
              : 'dashboard.orders.today'
        return track(operation, 0)
      },
      aggregate(options) {
        return track(
          options._sum?.subtotal ? 'dashboard.revenue.today' : 'dashboard.revenue.total',
          { _sum: { total: 0, subtotal: 0 } },
        )
      },
      findMany() {
        return track('dashboard.orders.recent', [])
      },
    },
    user: {
      count() {
        return track('dashboard.customers.total', 0)
      },
    },
  }
}

test('dashboard runs its independent queries one at a time without changing the response shape', async () => {
  const metrics = { active: 0, started: 0, maximum: 0 }
  const controller = createAdminAnalyticsController({ prisma: createPrisma(null, null, metrics) })
  let payload

  await controller.getDashboard(
    { correlationId: requestId },
    { json: (body) => { payload = body } },
  )

  assert.equal(metrics.started, dashboardOperations.length)
  assert.equal(metrics.maximum, 1)
  assert.equal(metrics.active, 0)
  assert.deepEqual(payload, {
    data: {
      summary: {
        totalProducts: 0,
        activeProducts: 0,
        totalOrders: 0,
        pendingOrders: 0,
        totalCustomers: 0,
        lowStockProducts: 0,
        totalRevenue: 0,
        todaysGrossSales: 0,
        todaysOrders: 0,
      },
      recentOrders: [],
      lowStockProducts: [],
    },
  })
})

test('each Dashboard Prisma operation logs only safe diagnostics and rethrows the original error', async () => {
  const originalConsoleError = console.error
  try {
    for (const operation of dashboardOperations) {
      const error = Object.assign(new Error('customer@example.test password=private token=secret SELECT * FROM orders'), {
        name: 'PrismaClientKnownRequestError',
        code: 'P2022',
        stack: [
          'PrismaClientKnownRequestError: customer@example.test password=private',
          '    at query (server/controllers/admin-analytics.controller.js:401:12)',
        ].join('\n'),
      })
      const records = []
      console.error = (...args) => records.push(args)
      const controller = createAdminAnalyticsController({ prisma: createPrisma(operation, error) })
      const response = { json: () => assert.fail('Failed Dashboard query must not send a success response.') }

      await assert.rejects(
        controller.getDashboard({ correlationId: requestId }, response),
        (caught) => caught === error,
      )

      assert.equal(records.length, 1)
      assert.equal(records[0][0], 'Admin dashboard query failed.')
      assert.deepEqual(records[0][1], {
        operation,
        errorClass: 'PrismaClientKnownRequestError',
        prismaErrorCode: 'P2022',
        stackLocation: 'server/controllers/admin-analytics.controller.js:401:12',
        requestId,
      })
      const serializedLog = JSON.stringify(records)
      for (const secret of ['customer@example.test', 'private', 'secret', 'SELECT', 'orders WHERE']) {
        assert.equal(serializedLog.includes(secret), false)
      }
    }
  } finally {
    console.error = originalConsoleError
  }
})
