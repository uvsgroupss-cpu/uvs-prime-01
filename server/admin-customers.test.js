import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import express from 'express'
import test from 'node:test'
import { createAdminMiddleware, createAuthMiddleware, hashToken } from './auth.js'
import { createAdminRouter } from './admin-routes.js'

const stamp = new Date('2026-10-08T10:00:00.000Z')

function bearer(token) {
  return { Authorization: `Bearer ${token}` }
}

async function startCustomerAdminApi(t) {
  const admin = { id: 'admin-customers', name: 'Customer Admin', email: 'customer-admin@example.test', role: 'admin' }
  const first = { id: 'customer-1', name: 'Asha Customer', email: 'asha@example.test', phone: '+919876543210', role: 'customer', createdAt: stamp }
  const second = { id: 'customer-2', name: 'Ravi Buyer', email: 'ravi@example.test', phone: null, role: 'customer', createdAt: new Date('2026-10-07T10:00:00.000Z') }
  const adminToken = 'c'.repeat(64)
  const customerToken = 'd'.repeat(64)
  const customers = [first, second]
  const sessions = new Map([
    [hashToken(adminToken), { id: 'session-admin-customers', userId: admin.id, expiresAt: new Date(Date.now() + 60_000), revokedAt: null, user: admin }],
    [hashToken(customerToken), { id: 'session-customer-customers', userId: first.id, expiresAt: new Date(Date.now() + 60_000), revokedAt: null, user: first }],
  ])
  const orders = [
    { id: 'order-paid', userId: first.id, orderNumber: 'UVS-PAID-100', createdAt: stamp, total: 1000, paymentMethod: 'online', paymentStatus: 'paid', status: 'confirmed' },
    { id: 'order-delivered-cod', userId: first.id, orderNumber: 'UVS-COD-101', createdAt: new Date('2026-10-06T10:00:00.000Z'), total: 500, paymentMethod: 'cod', paymentStatus: 'pending', status: 'delivered' },
    { id: 'order-open-cod', userId: first.id, orderNumber: 'UVS-COD-102', createdAt: new Date('2026-10-05T10:00:00.000Z'), total: 300, paymentMethod: 'cod', paymentStatus: 'pending', status: 'confirmed' },
    { id: 'order-cancelled-paid', userId: first.id, orderNumber: 'UVS-REF-103', createdAt: new Date('2026-10-04T10:00:00.000Z'), total: 200, paymentMethod: 'online', paymentStatus: 'refunded', status: 'cancelled' },
  ]
  const queryMatches = (customer, where = {}) => {
    if (where.role && customer.role !== where.role) return false
    if (where.id && customer.id !== where.id) return false
    if (where.OR && !where.OR.some((condition) => customer.name.toLowerCase().includes(condition.name?.contains?.toLowerCase() || '\u0000')
      || customer.email.toLowerCase().includes(condition.email?.contains?.toLowerCase() || '\u0000'))) return false
    return true
  }
  const revenueMatches = (order, where) => {
    if (where.userId?.in && !where.userId.in.includes(order.userId)) return false
    if (where.userId && typeof where.userId === 'string' && where.userId !== order.userId) return false
    if (where.status?.not === 'cancelled' && order.status === 'cancelled') return false
    return where.OR.some((condition) => (condition.paymentStatus && condition.paymentStatus === order.paymentStatus)
      || (condition.paymentMethod && condition.paymentMethod === order.paymentMethod && condition.status === order.status))
  }
  const prisma = {
    user: {
      findMany: async ({ where, skip = 0, take = customers.length } = {}) => customers
        .filter((customer) => queryMatches(customer, where))
        .sort((left, right) => right.createdAt - left.createdAt)
        .slice(skip, skip + take)
        .map((customer) => ({
          ...customer,
          _count: { orders: orders.filter((order) => order.userId === customer.id).length },
          orders: orders.filter((order) => order.userId === customer.id).sort((left, right) => right.createdAt - left.createdAt).slice(0, 1),
        })),
      count: async ({ where } = {}) => customers.filter((customer) => queryMatches(customer, where)).length,
      findFirst: async ({ where }) => {
        const customer = customers.find((item) => queryMatches(item, where))
        return customer ? { ...customer, addresses: [{ id: 'address-1', fullName: 'Asha Customer', phone: '+919876543210', line1: '1 Market Road', locality: 'Central', city: 'Bengaluru', state: 'Karnataka', pincode: '560001', landmark: null, isDefault: true }] } : null
      },
    },
    order: {
      groupBy: async ({ where }) => customers.filter((customer) => where.userId.in.includes(customer.id)).map((customer) => {
        const total = orders.filter((order) => order.userId === customer.id && revenueMatches(order, where)).reduce((sum, order) => sum + order.total, 0)
        return { userId: customer.id, _sum: { total } }
      }),
      count: async ({ where }) => orders.filter((order) => order.userId === where.userId).length,
      aggregate: async ({ where }) => ({ _sum: { total: orders.filter((order) => order.userId === where.userId && revenueMatches(order, where)).reduce((sum, order) => sum + order.total, 0) } }),
      findMany: async ({ where, take }) => orders.filter((order) => order.userId === where.userId).sort((left, right) => right.createdAt - left.createdAt).slice(0, take),
    },
    authSession: {
      findUnique: async ({ where }) => sessions.get(where.tokenHash) || null,
      updateMany: async () => ({ count: 1 }),
    },
  }
  const app = express()
  app.use('/api/admin', createAuthMiddleware(prisma), createAdminMiddleware(), createAdminRouter({ prisma }))
  app.use((error, _request, response, _next) => response.status(error.status || (error.name === 'ZodError' ? 400 : 500)).json({ error: { message: error.message } }))
  const server = createServer(app)
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())))
  return { baseUrl: `http://127.0.0.1:${address.port}/api/admin`, adminToken, customerToken, customers }
}

test('customer admin API authorizes access and returns paginated, aggregated, privacy-safe customer data', async (t) => {
  const api = await startCustomerAdminApi(t)
  const customersUrl = `${api.baseUrl}/customers`
  assert.equal((await fetch(customersUrl)).status, 401)
  assert.equal((await fetch(customersUrl, { headers: bearer(api.customerToken) })).status, 403)

  const headers = bearer(api.adminToken)
  const listResponse = await fetch(`${customersUrl}?q=asha&page=1&limit=1`, { headers })
  assert.equal(listResponse.status, 200)
  const list = (await listResponse.json()).data
  assert.deepEqual(list.pagination, { page: 1, limit: 1, total: 1, pages: 1 })
  assert.equal(list.items[0].name, 'Asha Customer')
  assert.equal(list.items[0].orderCount, 4)
  assert.equal(list.items[0].totalSpent, 1500)
  assert.equal(list.items[0].lastOrderAt, stamp.toISOString())
  assert.equal(list.items[0].accountStatus, 'registered')
  assert.equal(JSON.stringify(list).includes('passwordHash'), false)
  assert.equal(JSON.stringify(list).includes('session'), false)

  const secondPage = await fetch(`${customersUrl}?page=2&limit=1`, { headers })
  const pageTwo = (await secondPage.json()).data
  assert.equal(pageTwo.pagination.total, 2)
  assert.equal(pageTwo.items.length, 1)
  assert.equal(pageTwo.items[0].name, 'Ravi Buyer')
  const noMatch = await fetch(`${customersUrl}?q=not-a-customer`, { headers })
  assert.equal((await noMatch.json()).data.items.length, 0)

  const detailResponse = await fetch(`${customersUrl}/customer-1`, { headers })
  assert.equal(detailResponse.status, 200)
  const detail = (await detailResponse.json()).data
  assert.equal(detail.orderCount, 4)
  assert.equal(detail.totalSpent, 1500)
  assert.equal(detail.orders.length, 4)
  assert.equal(detail.orders[0].orderNumber, 'UVS-PAID-100')
  assert.equal(detail.addresses[0].line1, '1 Market Road')
  assert.equal(JSON.stringify(detail).includes('passwordHash'), false)
  assert.equal(JSON.stringify(detail).includes('passwordResetTokens'), false)
  assert.equal((await fetch(`${customersUrl}/admin-customers`, { headers })).status, 404)
})
