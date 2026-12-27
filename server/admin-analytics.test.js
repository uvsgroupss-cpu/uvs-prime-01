import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import express from 'express'
import test from 'node:test'
import { createAdminMiddleware, createAuthMiddleware, hashToken } from './auth.js'
import { createAdminRouter } from './admin-routes.js'

function bearer(token) {
  return { Authorization: `Bearer ${token}` }
}

async function startAnalyticsApi(t) {
  const admin = { id: 'analytics-admin', name: 'Analytics Admin', email: 'analytics-admin@example.test', role: 'admin' }
  const customer = { id: 'analytics-customer', name: 'Analytics Customer', email: 'analytics-customer@example.test', role: 'customer' }
  const adminToken = 'a'.repeat(64)
  const customerToken = 'b'.repeat(64)
  const sessions = new Map([
    [hashToken(adminToken), { id: 'session-analytics-admin', userId: admin.id, expiresAt: new Date(Date.now() + 60_000), revokedAt: null, user: admin }],
    [hashToken(customerToken), { id: 'session-analytics-customer', userId: customer.id, expiresAt: new Date(Date.now() + 60_000), revokedAt: null, user: customer }],
  ])
  const orderGroups = [
    { paymentMethod: 'online', paymentStatus: 'paid', status: 'confirmed', _count: { _all: 2 }, _sum: { total: 2000, subtotal: 2200, discount: 200 } },
    { paymentMethod: 'online', paymentStatus: 'pending', status: 'pending', _count: { _all: 1 }, _sum: { total: 500, subtotal: 600, discount: 100 } },
    { paymentMethod: 'online', paymentStatus: 'failed', status: 'pending', _count: { _all: 1 }, _sum: { total: 600, subtotal: 600, discount: 0 } },
    { paymentMethod: 'cod', paymentStatus: 'pending', status: 'delivered', _count: { _all: 1 }, _sum: { total: 400, subtotal: 400, discount: 0 } },
    { paymentMethod: 'cod', paymentStatus: 'paid', status: 'cancelled', _count: { _all: 1 }, _sum: { total: 1000, subtotal: 1000, discount: 0 } },
  ]
  const couponGroups = [
    { couponCode: 'WELCOME10', _count: { _all: 2 }, _sum: { discount: 300 } },
    { couponCode: 'NEW50', _count: { _all: 1 }, _sum: { discount: 50 } },
  ]
  const calls = { groups: [], raw: [], userCounts: [] }
  const prisma = {
    authSession: { findUnique: async ({ where }) => sessions.get(where.tokenHash) || null },
    order: {
      groupBy: async (options) => {
        calls.groups.push(options)
        if (options.by.includes('paymentMethod')) return orderGroups
        if (options.by.includes('couponCode')) return couponGroups.slice(0, options.take)
        return [
          { status: 'confirmed', _count: { _all: 2 } },
          { status: 'pending', _count: { _all: 2 } },
          { status: 'delivered', _count: { _all: 1 } },
          { status: 'cancelled', _count: { _all: 1 } },
        ]
      },
      aggregate: async ({ where }) => {
        assert.deepEqual(where.couponCode, { not: null })
        return { _count: { _all: 3 }, _sum: { discount: 350 } }
      },
    },
    user: {
      count: async (options) => {
        calls.userCounts.push(options)
        return 4
      },
    },
    product: {
      count: async ({ where }) => {
        if (where.stock === 0) return 1
        if (where.stock?.lte) return 2
        if (where.stock?.gt) return 7
        return 10
      },
    },
    $queryRaw: async (strings, ...values) => {
      const sql = strings.join(' ')
      calls.raw.push({ sql, values })
      if (sql.includes('"customersWithOrders"')) return [{ customersWithOrders: 2, repeatCustomers: 1 }]
      if (sql.includes('DATE_TRUNC')) {
        const start = values[0]
        const end = values[1]
        const lastDay = new Date(end)
        lastDay.setUTCDate(lastDay.getUTCDate() - 1)
        const firstDate = new Date(start)
        if (firstDate.getTime() === lastDay.getTime()) return [{ date: start, orders: 6, revenue: 2400 }]
        return [
          { date: start, orders: 3, revenue: 2000 },
          { date: lastDay, orders: 3, revenue: 400 },
        ]
      }
      if (sql.includes('WITH product_sales')) {
        return [
          { productId: 'product-1', productName: 'Historic product name', units: 3, revenue: 2000, totalUnits: 5 },
          { productId: 'product-2', productName: 'Second historic product', units: 2, revenue: 400, totalUnits: 5 },
        ]
      }
      throw new Error('Unexpected analytics SQL query.')
    },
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
    url: `http://127.0.0.1:${address.port}/api/admin/analytics`,
    adminToken,
    customerToken,
    calls,
  }
}

test('analytics API protects aggregate data and reports recognized revenue without exposing private records', async (t) => {
  const api = await startAnalyticsApi(t)
  assert.equal((await fetch(api.url)).status, 401)
  assert.equal((await fetch(api.url, { headers: bearer(api.customerToken) })).status, 403)

  const response = await fetch(api.url, { headers: bearer(api.adminToken) })
  assert.equal(response.status, 200)
  const { data } = await response.json()
  assert.equal(data.period.range, '7d')
  assert.equal(data.period.endDate, new Date().toISOString().slice(0, 10))
  assert.deepEqual(data.summary, {
    revenue: 2400,
    grossSales: 2600,
    totalOrders: 6,
    averageOrderValue: 800,
    revenueOrders: 3,
    paidOrders: 2,
    codOrders: 1,
    cancelledOrders: 1,
    failedPayments: 1,
    onlineOrders: 4,
    paidAmount: 2000,
    pendingAmount: 500,
    newCustomers: 4,
    customersWithOrders: 2,
    repeatCustomers: 1,
    productsSold: 5,
    couponOrders: 3,
    couponDiscount: 350,
    mostUsedCoupon: { code: 'WELCOME10', orders: 2, discount: 300 },
  })
  assert.deepEqual(data.products, [
    { id: 'product-1', name: 'Historic product name', units: 3, revenue: 2000 },
    { id: 'product-2', name: 'Second historic product', units: 2, revenue: 400 },
  ])
  assert.deepEqual(data.orderStatuses, [
    { status: 'confirmed', count: 2 },
    { status: 'pending', count: 2 },
    { status: 'delivered', count: 1 },
    { status: 'cancelled', count: 1 },
  ])
  assert.deepEqual(data.inventory, {
    activeProducts: 10,
    inStockProducts: 7,
    lowStockProducts: 2,
    outOfStockProducts: 1,
    lowStockThreshold: 5,
  })
  assert.equal(data.trend.length, 7)
  assert.equal(data.trend[0].revenue, 2000)
  assert.equal(data.trend.at(-1).revenue, 400)
  assert.equal(data.categories.available, false)
  const rangeStart = new Date(`${data.period.startDate}T00:00:00.000Z`)
  const rangeEndExclusive = new Date(`${data.period.endDate}T00:00:00.000Z`)
  rangeEndExclusive.setUTCDate(rangeEndExclusive.getUTCDate() + 1)
  for (const call of api.calls.groups) {
    assert.deepEqual(call.where.createdAt, { gte: rangeStart, lt: rangeEndExclusive })
  }
  assert.deepEqual(api.calls.userCounts[0].where.createdAt, { gte: rangeStart, lt: rangeEndExclusive })
  for (const call of api.calls.raw) {
    assert.deepEqual(call.values.slice(0, 2), [rangeStart, rangeEndExclusive])
  }
  const serialized = JSON.stringify(data)
  for (const privateValue of ['analytics-customer@example.test', 'passwordHash', 'tokenHash', 'Razorpay', 'Shiprocket']) {
    assert.equal(serialized.includes(privateValue), false)
  }
  assert.equal(api.calls.raw.length, 3)
})

test('analytics API applies UTC preset/custom dates and rejects invalid or unbounded ranges', async (t) => {
  const api = await startAnalyticsApi(t)
  const headers = bearer(api.adminToken)
  const today = new Date()
  today.setUTCHours(0, 0, 0, 0)
  const todayString = today.toISOString().slice(0, 10)
  const expectedStarts = new Map([
    ['today', today],
    ['7d', new Date(today.getTime() - 6 * 86400000)],
    ['30d', new Date(today.getTime() - 29 * 86400000)],
    ['month', new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1))],
  ])

  for (const [range, expectedStart] of expectedStarts) {
    const response = await fetch(`${api.url}?range=${range}`, { headers })
    assert.equal(response.status, 200)
    const { data } = await response.json()
    assert.equal(data.period.startDate, expectedStart.toISOString().slice(0, 10))
    assert.equal(data.period.endDate, todayString)
  }

  const start = new Date(today)
  start.setUTCDate(start.getUTCDate() - 2)
  const from = start.toISOString().slice(0, 10)
  const groupCountBeforeCustom = api.calls.groups.length
  const rawCountBeforeCustom = api.calls.raw.length
  const userCountBeforeCustom = api.calls.userCounts.length
  const custom = await fetch(`${api.url}?range=custom&from=${from}&to=${todayString}`, { headers })
  assert.equal(custom.status, 200)
  const customData = (await custom.json()).data
  assert.deepEqual(customData.period, { range: 'custom', startDate: from, endDate: todayString })
  assert.equal(customData.trend.length, 3)
  const customStart = new Date(`${from}T00:00:00.000Z`)
  const customEndExclusive = new Date(`${todayString}T00:00:00.000Z`)
  customEndExclusive.setUTCDate(customEndExclusive.getUTCDate() + 1)
  for (const call of api.calls.groups.slice(groupCountBeforeCustom)) {
    assert.deepEqual(call.where.createdAt, { gte: customStart, lt: customEndExclusive })
  }
  assert.deepEqual(api.calls.userCounts[userCountBeforeCustom].where.createdAt, { gte: customStart, lt: customEndExclusive })
  for (const call of api.calls.raw.slice(rawCountBeforeCustom)) {
    assert.deepEqual(call.values.slice(0, 2), [customStart, customEndExclusive])
  }

  const invalidUrls = [
    `${api.url}?range=custom&from=${from}`,
    `${api.url}?range=custom&from=not-a-date&to=${todayString}`,
    `${api.url}?range=custom&from=${todayString}&to=${from}`,
    `${api.url}?range=custom&from=2020-01-01&to=${todayString}`,
    `${api.url}?range=7d&from=${from}&to=${todayString}`,
    `${api.url}?range=custom&from=${from}&to=2999-01-01`,
  ]
  for (const url of invalidUrls) assert.equal((await fetch(url, { headers })).status, 400)
})
