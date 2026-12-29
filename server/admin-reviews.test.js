import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import express from 'express'
import test from 'node:test'
import { createAdminMiddleware, createAuthMiddleware, hashToken } from './auth.js'
import { createAdminRouter } from './admin-routes.js'

function bearer(token) {
  return { Authorization: `Bearer ${token}` }
}

async function startReviewAdminApi(t) {
  const admin = { id: 'review-admin', name: 'Review Admin', email: 'review-admin@example.test', role: 'admin' }
  const customer = { id: 'review-customer', name: 'Review Customer', email: 'review-customer@example.test', role: 'customer' }
  const adminToken = 'a'.repeat(64)
  const customerToken = 'b'.repeat(64)
  const reviewRows = [
    {
      id: 'review-one',
      rating: 5,
      title: 'Lovely product',
      body: 'The finish and quality exceeded expectations.',
      status: 'pending',
      createdAt: new Date('2026-10-08T10:00:00.000Z'),
      updatedAt: new Date('2026-10-08T10:00:00.000Z'),
      product: { id: 'product-one', name: 'Desk Lamp', slug: 'desk-lamp' },
      user: { id: customer.id, name: customer.name },
    },
    {
      id: 'review-two',
      rating: 2,
      title: null,
      body: 'Not as expected.',
      status: 'approved',
      createdAt: new Date('2026-10-07T10:00:00.000Z'),
      updatedAt: new Date('2026-10-07T10:00:00.000Z'),
      product: { id: 'product-two', name: 'Storage Box', slug: 'storage-box' },
      user: { id: 'customer-two', name: 'Another Customer' },
    },
  ]
  const sessions = new Map([
    [hashToken(adminToken), { id: 'session-review-admin', userId: admin.id, expiresAt: new Date(Date.now() + 60_000), revokedAt: null, user: admin }],
    [hashToken(customerToken), { id: 'session-review-customer', userId: customer.id, expiresAt: new Date(Date.now() + 60_000), revokedAt: null, user: customer }],
  ])
  const matches = (review, where = {}) => {
    if (where.status && review.status !== where.status) return false
    if (where.rating && review.rating !== where.rating) return false
    if (where.productId && review.product.id !== where.productId) return false
    if (where.OR && !where.OR.some((condition) => {
      if (condition.title) return review.title?.toLowerCase().includes(condition.title.contains.toLowerCase())
      if (condition.body) return review.body.toLowerCase().includes(condition.body.contains.toLowerCase())
      if (condition.product) return review.product.name.toLowerCase().includes(condition.product.name.contains.toLowerCase())
      if (condition.user) return review.user.name.toLowerCase().includes(condition.user.name.contains.toLowerCase())
      return false
    })) return false
    return true
  }
  const prisma = {
    review: {
      findMany: async ({ where = {}, skip = 0, take = reviewRows.length } = {}) => reviewRows
        .filter((review) => matches(review, where))
        .sort((left, right) => right.createdAt - left.createdAt)
        .slice(skip, skip + take),
      count: async ({ where = {} } = {}) => reviewRows.filter((review) => matches(review, where)).length,
      findUnique: async ({ where }) => reviewRows.find((review) => review.id === where.id) || null,
      updateMany: async ({ where, data }) => {
        const review = reviewRows.find((row) => row.id === where.id)
        if (!review) return { count: 0 }
        Object.assign(review, data, { updatedAt: new Date() })
        return { count: 1 }
      },
    },
    product: {
      findMany: async () => [
        { id: 'product-one', name: 'Desk Lamp', slug: 'desk-lamp' },
        { id: 'product-two', name: 'Storage Box', slug: 'storage-box' },
      ],
    },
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
  return { baseUrl: `http://127.0.0.1:${address.port}/api/admin`, adminToken, customerToken, reviewRows }
}

test('review admin API protects access, filters and paginates safely, and only changes moderation status', async (t) => {
  const api = await startReviewAdminApi(t)
  const root = `${api.baseUrl}/reviews`
  const adminHeaders = { ...bearer(api.adminToken), 'Content-Type': 'application/json' }
  assert.equal((await fetch(root)).status, 401)
  assert.equal((await fetch(root, { headers: bearer(api.customerToken) })).status, 403)
  assert.equal((await fetch(`${root}/products`, { headers: bearer(api.customerToken) })).status, 403)

  const listResponse = await fetch(`${root}?q=quality&rating=5&status=pending&productId=product-one&page=1&limit=1`, { headers: adminHeaders })
  assert.equal(listResponse.status, 200)
  const list = (await listResponse.json()).data
  assert.deepEqual(list.pagination, { page: 1, limit: 1, total: 1, pages: 1 })
  assert.equal(list.items[0].product.name, 'Desk Lamp')
  assert.equal(list.items[0].customer.name, 'Review Customer')
  assert.equal('email' in list.items[0].customer, false)
  assert.equal(JSON.stringify(list).includes('password'), false)
  assert.equal(JSON.stringify(list).includes('token'), false)

  const all = await fetch(`${root}?page=1&limit=1`, { headers: adminHeaders })
  assert.equal((await all.json()).data.pagination.total, 2)
  assert.equal((await fetch(`${root}?status=rejected`, { headers: adminHeaders }).then((response) => response.json())).data.items.length, 0)
  assert.equal((await fetch(`${root}/review-one`, { headers: adminHeaders })).status, 200)
  assert.equal((await fetch(`${root}/missing-review`, { headers: adminHeaders })).status, 404)

  const initial = api.reviewRows[0]
  const immutableFields = { rating: initial.rating, title: initial.title, body: initial.body, product: initial.product, user: initial.user }
  const moderate = (token, body) => fetch(`${root}/review-one/status`, {
    method: 'PATCH',
    headers: { ...bearer(token), 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  assert.equal((await moderate(api.customerToken, { status: 'approved' })).status, 403)
  assert.equal((await fetch(`${root}/review-one/status`, {
    method: 'PATCH',
    headers: adminHeaders,
    body: JSON.stringify({ status: 'deleted' }),
  })).status, 400)
  assert.equal((await moderate(api.adminToken, { status: 'approved', body: 'edited review' })).status, 400)
  assert.equal((await fetch(`${root}/review-one/status`, { method: 'PATCH', body: JSON.stringify({ status: 'approved' }) })).status, 401)
  const approvedResponse = await moderate(api.adminToken, { status: 'approved' })
  assert.equal(approvedResponse.status, 200)
  assert.equal((await approvedResponse.json()).data.status, 'approved')
  assert.deepEqual({ rating: initial.rating, title: initial.title, body: initial.body, product: initial.product, user: initial.user }, immutableFields)
  const rejectedResponse = await moderate(api.adminToken, { status: 'rejected' })
  assert.equal((await rejectedResponse.json()).data.status, 'rejected')
  assert.equal((await moderate(api.adminToken, { status: 'pending' })).status, 200)
})
