import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import express from 'express'
import test from 'node:test'
import { createAdminMiddleware, createAuthMiddleware, hashToken } from './auth.js'
import { createAdminRouter } from './admin-routes.js'
import { calculateTotals } from './routes.js'

const now = new Date('2026-10-08T10:00:00.000Z')

function bearer(token) {
  return { Authorization: `Bearer ${token}` }
}

async function startCouponAdminApi(t) {
  const admin = { id: 'coupon-admin', name: 'Coupon Admin', email: 'coupon-admin@example.test', role: 'admin' }
  const customer = { id: 'coupon-customer', name: 'Coupon Customer', email: 'coupon-customer@example.test', role: 'customer' }
  const adminToken = 'a'.repeat(64)
  const customerToken = 'b'.repeat(64)
  const coupons = [{
    id: 'coupon-welcome',
    code: 'WELCOME10',
    type: 'percentage',
    value: 10,
    minOrderAmount: 0,
    maxDiscount: 500,
    expiresAt: null,
    usageLimit: null,
    usageCount: 2,
    isActive: true,
    createdAt: now,
    updatedAt: now,
  }]
  const historicalOrders = [{ id: 'historical-order', couponCode: 'WELCOME10', subtotal: 2000, discount: 200, total: 1899 }]
  const sessions = new Map([
    [hashToken(adminToken), { id: 'session-coupon-admin', userId: admin.id, expiresAt: new Date(Date.now() + 60_000), revokedAt: null, user: admin }],
    [hashToken(customerToken), { id: 'session-coupon-customer', userId: customer.id, expiresAt: new Date(Date.now() + 60_000), revokedAt: null, user: customer }],
  ])
  let nextId = 1
  const coupon = {
    findMany: async ({ where = {}, skip = 0, take = coupons.length } = {}) => coupons
      .filter((item) => (!Object.hasOwn(where, 'isActive') || item.isActive === where.isActive)
        && (!where.code?.contains || item.code.includes(where.code.contains)))
      .sort((left, right) => right.createdAt - left.createdAt)
      .slice(skip, skip + take),
    count: async ({ where = {} } = {}) => coupons.filter((item) => (!Object.hasOwn(where, 'isActive') || item.isActive === where.isActive)
      && (!where.code?.contains || item.code.includes(where.code.contains))).length,
    findUnique: async ({ where }) => coupons.find((item) => item.id === where.id || item.code === where.code) || null,
    create: async ({ data }) => {
      if (coupons.some((item) => item.code === data.code)) {
        const error = new Error('Unique constraint failed')
        error.code = 'P2002'
        throw error
      }
      const created = { id: `coupon-new-${nextId++}`, usageCount: 0, createdAt: now, updatedAt: now, ...data }
      coupons.push(created)
      return created
    },
    update: async ({ where, data }) => {
      const existing = coupons.find((item) => item.id === where.id)
      if (!existing) return null
      if (data.code && coupons.some((item) => item.code === data.code && item.id !== existing.id)) {
        const error = new Error('Unique constraint failed')
        error.code = 'P2002'
        throw error
      }
      Object.assign(existing, data, { updatedAt: new Date() })
      return existing
    },
  }
  const prisma = {
    coupon,
    authSession: { findUnique: async ({ where }) => sessions.get(where.tokenHash) || null },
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
    coupons,
    historicalOrders,
  }
}

test('coupon admin API protects CRUD, validates inputs, normalizes codes, and preserves order snapshots', async (t) => {
  const api = await startCouponAdminApi(t)
  const couponsUrl = `${api.baseUrl}/coupons`
  assert.equal((await fetch(couponsUrl)).status, 401)
  assert.equal((await fetch(couponsUrl, { headers: bearer(api.customerToken) })).status, 403)

  const adminHeaders = { ...bearer(api.adminToken), 'Content-Type': 'application/json' }
  const initialList = await fetch(`${couponsUrl}?q=welcome&status=active&page=1&limit=1`, { headers: adminHeaders })
  assert.equal(initialList.status, 200)
  const list = (await initialList.json()).data
  assert.equal(list.items[0].code, 'WELCOME10')
  assert.equal(list.items[0].usageCount, 2)
  assert.equal(list.pagination.total, 1)
  assert.equal(JSON.stringify(list).includes('password'), false)
  assert.equal(JSON.stringify(list).includes('token'), false)

  const createPayload = {
    code: '  spring-25 ',
    type: 'percentage',
    value: 25,
    minOrderAmount: 500,
    maxDiscount: 300,
    expiresAt: null,
    usageLimit: 20,
    isActive: true,
  }
  const create = (body) => fetch(couponsUrl, { method: 'POST', headers: adminHeaders, body: JSON.stringify(body) })
  const createdResponse = await create(createPayload)
  assert.equal(createdResponse.status, 201)
  const created = (await createdResponse.json()).data
  assert.equal(created.code, 'SPRING-25')
  assert.equal(created.usageCount, 0)

  assert.equal((await create(createPayload)).status, 409)
  assert.equal((await create({ ...createPayload, code: '' })).status, 400)
  assert.equal((await create({ ...createPayload, code: 'BAD CODE' })).status, 400)
  assert.equal((await create({ ...createPayload, code: 'OVER100', value: 101 })).status, 400)
  assert.equal((await create({ ...createPayload, code: 'NEGATIVE', value: -1 })).status, 400)
  assert.equal((await create({ ...createPayload, code: 'BADDATE', expiresAt: 'yesterday' })).status, 400)

  assert.equal((await fetch(`${couponsUrl}/${created.id}`, { headers: adminHeaders })).status, 200)
  assert.equal((await fetch(`${couponsUrl}/missing-coupon`, { headers: adminHeaders })).status, 404)
  assert.equal((await fetch(`${couponsUrl}/${created.id}`, {
    method: 'PATCH',
    headers: adminHeaders,
    body: JSON.stringify({ code: 'WELCOME10' }),
  })).status, 409)
  const updateResponse = await fetch(`${couponsUrl}/${created.id}`, {
    method: 'PATCH',
    headers: adminHeaders,
    body: JSON.stringify({ value: 30, minOrderAmount: 750 }),
  })
  assert.equal(updateResponse.status, 200)
  const updated = (await updateResponse.json()).data
  assert.equal(updated.value, 30)
  assert.equal(updated.minOrderAmount, 750)
  assert.equal(updated.usageCount, 0)
  assert.equal((await fetch(`${couponsUrl}/${created.id}`, {
    method: 'PATCH',
    headers: adminHeaders,
    body: JSON.stringify({ usageCount: 500 }),
  })).status, 400)
  assert.equal((await fetch(`${couponsUrl}/${created.id}`, {
    method: 'PATCH',
    headers: adminHeaders,
    body: JSON.stringify({ value: 120 }),
  })).status, 400)

  assert.equal((await fetch(`${couponsUrl}/${created.id}`, {
    method: 'PATCH',
    headers: { ...bearer(api.customerToken), 'Content-Type': 'application/json' },
    body: JSON.stringify({ value: 1 }),
  })).status, 403)
  const deactivateResponse = await fetch(`${couponsUrl}/${created.id}`, { method: 'DELETE', headers: adminHeaders })
  assert.equal(deactivateResponse.status, 200)
  assert.equal((await deactivateResponse.json()).data.isActive, false)
  assert.equal((await fetch(`${couponsUrl}?status=inactive`, { headers: adminHeaders })).status, 200)
  assert.deepEqual(api.historicalOrders, [{ id: 'historical-order', couponCode: 'WELCOME10', subtotal: 2000, discount: 200, total: 1899 }])
})

test('admin-created and existing coupon records follow the existing checkout validation rules', async () => {
  const activeCoupon = {
    code: 'SPRING-25',
    type: 'percentage',
    value: 25,
    minOrderAmount: 500,
    maxDiscount: 300,
    expiresAt: null,
    usageLimit: 5,
    usageCount: 0,
    isActive: true,
  }
  const clientFor = (coupon) => ({
    shippingConfig: { findUnique: async () => ({ freeThreshold: 1000, standardFee: 99, expressFee: 199 }) },
    shippingPolicy: {
      findMany: async () => [{
        policyKey: 'GLOBAL',
        vendorId: null,
        status: 'ACTIVE',
        rules: [{ regionCode: 'IN:*', freeShippingThreshold: 1000, standardFee: null, expressFee: null }],
      }],
    },
    coupon: { findUnique: async ({ where }) => where.code === coupon?.code ? coupon : null },
  })
  const createdTotals = await calculateTotals(999, ' spring-25 ', 'standard', clientFor(activeCoupon))
  assert.equal(createdTotals.couponCode, 'SPRING-25')
  assert.equal(createdTotals.discount, 249.75)
  assert.equal(createdTotals.shipping, 99)
  assert.equal((await calculateTotals(2000, ' welcome10 ', 'standard', clientFor({
    ...activeCoupon,
    code: 'WELCOME10',
    value: 10,
    minOrderAmount: 0,
    maxDiscount: 500,
    usageLimit: null,
  }))).discount, 200)

  const invalidConfigurations = [
    { ...activeCoupon, isActive: false },
    { ...activeCoupon, expiresAt: new Date(Date.now() - 1000) },
    { ...activeCoupon, usageLimit: 1, usageCount: 1 },
  ]
  for (const coupon of invalidConfigurations) {
    await assert.rejects(calculateTotals(1500, coupon.code, 'standard', clientFor(coupon)), { status: 400 })
  }
})
