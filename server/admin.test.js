import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import express from 'express'
import test from 'node:test'
import { createAdminMiddleware, createAuthMiddleware, hashToken } from './auth.js'
import { createAdminRouter } from './admin-routes.js'
import { createSupplementaryAuthRouter } from './auth-routes.js'
import { createAuthRouter } from './routes/auth.routes.js'
import { DEFAULT_SITE_CONTENT } from '../shared/site-content.js'

async function startAdminApi(t) {
  const user = { id: 'user-1', name: 'Test Admin', email: 'admin@example.test', role: 'admin' }
  const customer = { id: 'user-2', name: 'Test Customer', email: 'customer@example.test', role: 'customer' }
  const adminToken = 'a'.repeat(64)
  const customerToken = 'b'.repeat(64)
  const categories = [
    { id: 'category-men', name: 'Men', slug: 'men', parentId: null, sortOrder: 1 },
    { id: 'category-topwear', name: 'Topwear', slug: 'topwear', parentId: 'category-men', sortOrder: 2 },
  ]
  const sessions = new Map([
    [hashToken(adminToken), { id: 'session-admin', userId: user.id, expiresAt: new Date(Date.now() + 60_000), revokedAt: null, user }],
    [hashToken(customerToken), { id: 'session-customer', userId: customer.id, expiresAt: new Date(Date.now() + 60_000), revokedAt: null, user: customer }],
  ])
  const attributes = []
  const taxonomyRows = []
  let siteContent = null
  const aggregateQueries = []
  const prisma = {
    storeConfig: {
      findUnique: async () => ({ siteContent }),
      upsert: async ({ create, update }) => {
        siteContent = update.siteContent || create.siteContent
        return { siteContent }
      },
    },
    product: {
      count: async ({ where } = {}) => {
        if (where?.isActive) return 17
        if (where?.stock) return 2
        return 24
      },
      findMany: async (query = {}) => query.select?.variationAttributes
        ? [{
          variationAttributes: [{ name: 'Package Size', values: ['Small'] }],
          variants: [{ attributes: { 'Package Size': 'Small' } }],
        }]
        : query.select?.brand
          ? [{ brand: null, tags: [] }]
        : [
          { id: 'product-1', name: 'Low-stock item', stock: 0 },
          { id: 'product-2', name: 'Nearly out', stock: 3 },
        ],
    },
    productAttribute: {
      count: async () => attributes.length,
      findMany: async () => attributes,
      findFirst: async ({ where }) => attributes.find((attribute) =>
        where.OR
          ? where.OR.some((condition) => Object.entries(condition).every(([key, value]) => attribute[key] === value))
          : Object.entries(where).every(([key, value]) => key === 'id' && value.not ? attribute.id !== value.not : attribute[key] === value)) || null,
      findUnique: async ({ where }) => attributes.find((attribute) => Object.entries(where).every(([key, value]) => attribute[key] === value)) || null,
      create: async ({ data }) => {
        const attribute = { id: `attribute-${attributes.length + 1}`, ...data }
        attributes.push(attribute)
        return attribute
      },
      update: async ({ where, data }) => {
        const attribute = attributes.find((row) => row.id === where.id)
        if (!attribute) throw Object.assign(new Error('Attribute not found.'), { status: 404 })
        Object.assign(attribute, data)
        return attribute
      },
      delete: async ({ where }) => {
        const index = attributes.findIndex((row) => row.id === where.id)
        if (index < 0) throw Object.assign(new Error('Attribute not found.'), { status: 404 })
        return attributes.splice(index, 1)[0]
      },
    },
    category: {
      findMany: async ({ select }) => categories.map((category) =>
        Object.fromEntries(Object.keys(select).map((key) => [key, category[key]]))),
    },
    productTaxonomy: {
      findMany: async ({ where } = {}) => taxonomyRows.filter((row) => row.kind === where?.kind),
      upsert: async ({ where, create, update }) => {
        const existing = taxonomyRows.find((row) => row.kind === where.kind_slug.kind && row.slug === where.kind_slug.slug)
        if (existing) return Object.assign(existing, update)
        const row = { id: `taxonomy-${taxonomyRows.length + 1}`, ...create }
        taxonomyRows.push(row)
        return row
      },
      update: async ({ where, data }) => {
        const row = taxonomyRows.find((item) => item.id === where.id && item.kind === where.kind)
        if (!row) throw Object.assign(new Error('Taxonomy not found.'), { status: 404 })
        return Object.assign(row, data)
      },
      delete: async ({ where }) => {
        const index = taxonomyRows.findIndex((item) => item.id === where.id && item.kind === where.kind)
        if (index < 0) throw Object.assign(new Error('Taxonomy not found.'), { status: 404 })
        return taxonomyRows.splice(index, 1)[0]
      },
    },
    order: {
      count: async ({ where } = {}) => {
        if (where?.status === 'pending') return 4
        if (where?.createdAt) return 2
        return 31
      },
      aggregate: async (options = {}) => {
        aggregateQueries.push(options)
        return options._sum?.subtotal
          ? { _sum: { subtotal: '2750.25' } }
          : { _sum: { total: '12840.50' } }
      },
      findMany: async () => [{
        orderNumber: 'UVS-TEST-001',
        createdAt: new Date('2026-10-07T10:00:00.000Z'),
        total: '1499.00',
        paymentStatus: 'paid',
        status: 'processing',
        user: { name: 'Test Customer' },
      }],
    },
    user: {
      count: async () => 12,
    },
    authSession: {
      findUnique: async ({ where }) => sessions.get(where.tokenHash) || null,
      updateMany: async ({ where, data }) => {
        const session = [...sessions.values()].find((item) => item.id === where.id)
        if (!session || (where.revokedAt === null && session.revokedAt !== null)) return { count: 0 }
        Object.assign(session, data)
        return { count: 1 }
      },
    },
  }
  const authenticate = createAuthMiddleware(prisma)
  const app = express()
  app.use(express.json())
  app.use('/api/admin', authenticate, createAdminMiddleware(), createAdminRouter({ prisma }))
  app.use('/api/auth', createAuthRouter({ prisma, authenticate }))
  app.use('/api/auth', createSupplementaryAuthRouter({ prisma, authenticate, isEmailConfigured: () => false }))
  app.use((error, _request, response, _next) => response.status(error.status || (error.name === 'ZodError' ? 400 : 500)).json({ error: { message: error.message } }))
  const server = createServer(app)
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())))
  return { baseUrl: `http://127.0.0.1:${address.port}/api`, adminToken, customerToken, sessions, aggregateQueries }
}

const bearer = (token) => ({ Authorization: `Bearer ${token}` })

test('admin API requires an authenticated administrator and returns safe identity only', async (t) => {
  const api = await startAdminApi(t)
  const anonymous = await fetch(`${api.baseUrl}/admin/me`)
  assert.equal(anonymous.status, 401)

  const customer = await fetch(`${api.baseUrl}/admin/me`, { headers: bearer(api.customerToken) })
  assert.equal(customer.status, 403)

  const customerDashboard = await fetch(`${api.baseUrl}/admin/dashboard`, { headers: bearer(api.customerToken) })
  assert.equal(customerDashboard.status, 403)

  const admin = await fetch(`${api.baseUrl}/admin/me`, { headers: bearer(api.adminToken) })
  assert.equal(admin.status, 200)
  const { data } = await admin.json()
  assert.deepEqual(data, { id: 'user-1', name: 'Test Admin', email: 'admin@example.test', role: 'admin' })
  assert.equal(JSON.stringify(data).includes('password'), false)
  assert.equal(JSON.stringify(data).includes('token'), false)
})

test('admin storefront content endpoint reads defaults and validates persisted updates', async (t) => {
  const api = await startAdminApi(t)
  const headers = { ...bearer(api.adminToken), 'Content-Type': 'application/json' }
  const initial = await fetch(`${api.baseUrl}/admin/site-content`, { headers })
  assert.equal(initial.status, 200)
  assert.deepEqual((await initial.json()).data, DEFAULT_SITE_CONTENT)

  const updated = structuredClone(DEFAULT_SITE_CONTENT)
  updated.footer.tagline = 'Shop thoughtfully.'
  const response = await fetch(`${api.baseUrl}/admin/site-content`, {
    method: 'PUT',
    headers,
    body: JSON.stringify(updated),
  })
  assert.equal(response.status, 200)
  assert.equal((await response.json()).data.footer.tagline, 'Shop thoughtfully.')

  const invalid = await fetch(`${api.baseUrl}/admin/site-content`, {
    method: 'PUT',
    headers,
    body: JSON.stringify({ ...updated, extra: 'not allowed' }),
  })
  assert.equal(invalid.status, 400)
})

test('admin logout revokes the existing session and removes admin API access', async (t) => {
  const api = await startAdminApi(t)
  const headers = bearer(api.adminToken)
  assert.equal((await fetch(`${api.baseUrl}/admin/me`, { headers })).status, 200)
  assert.equal((await fetch(`${api.baseUrl}/admin/dashboard`, { headers })).status, 200)
  assert.equal((await fetch(`${api.baseUrl}/auth/logout`, { method: 'POST', headers })).status, 204)
  assert.equal((await fetch(`${api.baseUrl}/admin/me`, { headers })).status, 401)
  assert.equal((await fetch(`${api.baseUrl}/admin/dashboard`, { headers })).status, 401)
})

test('dashboard API is admin-only and returns safe aggregated summaries', async (t) => {
  const api = await startAdminApi(t)
  assert.equal((await fetch(`${api.baseUrl}/admin/dashboard`)).status, 401)
  assert.equal((await fetch(`${api.baseUrl}/admin/dashboard`, { headers: bearer(api.customerToken) })).status, 403)

  const response = await fetch(`${api.baseUrl}/admin/dashboard`, { headers: bearer(api.adminToken) })
  assert.equal(response.status, 200)
  const { data } = await response.json()
  assert.deepEqual(data.summary, {
    totalProducts: 24,
    activeProducts: 17,
    totalOrders: 31,
    pendingOrders: 4,
    totalCustomers: 12,
    lowStockProducts: 2,
    totalRevenue: 12840.5,
    todaysGrossSales: 2750.25,
    todaysOrders: 2,
  })
  const todayGrossSalesQuery = api.aggregateQueries.find((query) => query._sum?.subtotal)
  const todayStart = todayGrossSalesQuery.where.createdAt.gte
  assert.equal(todayStart.getUTCHours(), 0)
  assert.equal(todayStart.getUTCMinutes(), 0)
  assert.equal(todayStart.getUTCSeconds(), 0)
  assert.equal(todayStart.getUTCMilliseconds(), 0)
  const tomorrowStart = new Date(todayStart)
  tomorrowStart.setUTCDate(tomorrowStart.getUTCDate() + 1)
  assert.deepEqual(todayGrossSalesQuery.where.createdAt, { gte: todayStart, lt: tomorrowStart })
  assert.deepEqual(todayGrossSalesQuery.where.status, { not: 'cancelled' })

  assert.deepEqual(data.recentOrders, [{
    orderNumber: 'UVS-TEST-001',
    customerName: 'Test Customer',
    createdAt: '2026-10-07T10:00:00.000Z',
    total: 1499,
    paymentStatus: 'paid',
    status: 'processing',
  }])
  assert.deepEqual(data.lowStockProducts, [
    { id: 'product-1', name: 'Low-stock item', stock: 0, status: 'out-of-stock' },
    { id: 'product-2', name: 'Nearly out', stock: 3, status: 'low-stock' },
  ])
  assert.equal(JSON.stringify(data).includes('password'), false)
  assert.equal(JSON.stringify(data).includes('email'), false)
})

test('admin-created attributes and terms persist, reorder, search, and delete without preset rows', async (t) => {
  const api = await startAdminApi(t)
  const headers = { ...bearer(api.adminToken), 'Content-Type': 'application/json' }
  const root = `${api.baseUrl}/admin/attributes`
  const initial = await fetch(root, { headers })
  assert.equal(initial.status, 200)
  assert.deepEqual((await initial.json()).data, { items: [] })

  const createdResponse = await fetch(root, { method: 'POST', headers, body: JSON.stringify({ name: 'Package Size', type: 'Select' }) })
  const createdPayload = await createdResponse.json()
  assert.equal(createdResponse.status, 201, createdPayload.error?.message)
  const attribute = createdPayload.data
  assert.equal(attribute.slug, 'package-size')
  assert.deepEqual(attribute.terms, [])

  const createTerm = async (name) => {
    const response = await fetch(`${root}/${attribute.slug}/terms`, { method: 'POST', headers, body: JSON.stringify({ name }) })
    assert.equal(response.status, 201)
    return (await response.json()).data
  }
  const small = await createTerm('Small')
  assert.equal(small.count, 1)
  const large = await createTerm('Large')
  const search = await fetch(`${root}/${attribute.slug}/terms?q=lar`, { headers })
  assert.equal(search.status, 200)
  const searchedTerms = (await search.json()).data.terms
  assert.deepEqual(searchedTerms.map((term) => term.name), ['Large'])
  assert.equal(searchedTerms[0].count, 0)

  const reorder = await fetch(`${root}/${attribute.slug}/terms/reorder`, { method: 'PATCH', headers, body: JSON.stringify({ termIds: [large.id, small.id] }) })
  assert.equal(reorder.status, 200)
  assert.deepEqual((await reorder.json()).data.map((term) => term.name), ['Large', 'Small'])

  const bulkDelete = await fetch(`${root}/${attribute.slug}/terms/bulk-delete`, { method: 'POST', headers, body: JSON.stringify({ termIds: [small.id, large.id] }) })
  assert.equal(bulkDelete.status, 200)
  assert.deepEqual((await bulkDelete.json()).data, [])
  assert.equal((await fetch(`${root}/${attribute.slug}`, { method: 'DELETE', headers })).status, 204)
})

test('product category options include hierarchy fields for nested selectors', async (t) => {
  const api = await startAdminApi(t)
  const response = await fetch(`${api.baseUrl}/admin/products/categories`, { headers: bearer(api.adminToken) })
  assert.equal(response.status, 200)
  assert.deepEqual((await response.json()).data, [
    { id: 'category-men', name: 'Men', slug: 'men', parentId: null, sortOrder: 1 },
    { id: 'category-topwear', name: 'Topwear', slug: 'topwear', parentId: 'category-men', sortOrder: 2 },
  ])
})

test('brand and tag collection routes return empty item lists and expose CRUD aliases', async (t) => {
  const api = await startAdminApi(t)
  const headers = { ...bearer(api.adminToken), 'Content-Type': 'application/json' }
  for (const [path, name] of [['brands', 'Brand'], ['tags', 'Tag']]) {
    const root = `${api.baseUrl}/admin/${path}`
    const empty = await fetch(root, { headers })
    assert.equal(empty.status, 200)
    assert.deepEqual((await empty.json()).data, { items: [] })

    const createdResponse = await fetch(root, { method: 'POST', headers, body: JSON.stringify({ name: `Test ${name}`, description: 'A taxonomy entry' }) })
    assert.equal(createdResponse.status, 201)
    const created = (await createdResponse.json()).data
    const listed = await fetch(root, { headers })
    assert.equal(listed.status, 200)
    assert.equal((await listed.json()).data[0].id, created.id)
    assert.equal((await fetch(`${root}/${created.id}`, { method: 'PATCH', headers, body: JSON.stringify({ name: `Updated ${name}` }) })).status, 200)
    assert.equal((await fetch(`${root}/${created.id}`, { method: 'DELETE', headers })).status, 204)
  }
})
