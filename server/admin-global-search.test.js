import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import express from 'express'
import test from 'node:test'
import { createAdminMiddleware, createAuthMiddleware, hashToken } from './auth.js'
import { canSearchMarketplaceEntities } from './middleware/marketplace.js'
import { createAdminSearchRouter } from './routes/admin-search.routes.js'
import { getAdminSearchDestination, resolveAdminPage } from '../src/adminNavigation.js'

function bearer(token) {
  return { Authorization: `Bearer ${token}` }
}

test('global search destinations resolve only to existing Admin pages', () => {
  const destinations = [
    ['products', 'product/with space', '/admin/products/product%2Fwith%20space/edit', 'products'],
    ['orders', 'order-1', '/admin/orders/order-1', 'orders'],
    ['customers', 'customer-1', '/admin/customers/customer-1', 'customers'],
    ['categories', 'category-1', '/admin/categories/category-1/edit', 'categories'],
    ['vendors', 'vendor-1', '/admin/marketplace/payouts', 'vendorPayouts'],
  ]

  for (const [type, id, path, page] of destinations) {
    assert.equal(getAdminSearchDestination(type, id), path)
    assert.equal(resolveAdminPage(path).key, page)
  }
  assert.equal(getAdminSearchDestination('unknown', 'record-1'), null)
  assert.equal(getAdminSearchDestination('products', ''), null)
})

async function startSearchApi(t, { marketplacePermissions = ['MARKETPLACE_ADMIN_REVIEW'] } = {}) {
  const adminToken = 'global-search-admin-token'
  const customerToken = 'global-search-customer-token'
  const admin = { id: 'global-search-admin', name: 'Search Admin', email: 'search-admin@example.test', role: 'admin' }
  const customer = { id: 'global-search-customer', name: 'Search Customer', email: 'search-customer@example.test', role: 'customer' }
  const sessions = new Map([
    [hashToken(adminToken), { id: 'search-admin-session', userId: admin.id, expiresAt: new Date(Date.now() + 60_000), revokedAt: null, user: admin }],
    [hashToken(customerToken), { id: 'search-customer-session', userId: customer.id, expiresAt: new Date(Date.now() + 60_000), revokedAt: null, user: customer }],
  ])
  const calls = []
  const rows = (createRow) => Array.from({ length: 7 }, (_, index) => createRow(index))
  const prisma = {
    authSession: { findUnique: async ({ where }) => sessions.get(where.tokenHash) || null },
    marketplacePermissionGrant: {
      findFirst: async ({ where }) => marketplacePermissions.includes(where.permission)
        ? { id: 'search-marketplace-review-grant' }
        : null,
    },
    product: {
      findMany: async (query) => {
        calls.push({ kind: 'product', query })
        return rows((index) => ({
          id: `product-${index}`,
          name: `Product ${index}`,
          variants: [{ sku: `SKU-${index}` }],
          price: 99,
          vendor: { email: 'private-vendor@example.test' },
        }))
      },
    },
    order: {
      findMany: async (query) => {
        calls.push({ kind: 'order', query })
        return rows((index) => ({
          id: `order-${index}`,
          orderNumber: `UVS-${index}`,
          status: 'confirmed',
          user: { name: `Customer ${index}` },
          razorpayPaymentId: 'private-payment-id',
        }))
      },
    },
    user: {
      findMany: async (query) => {
        calls.push({ kind: 'customer', query })
        return rows((index) => ({
          id: `customer-${index}`,
          name: `Customer ${index}`,
          email: `customer-${index}@example.test`,
          phone: `+91000000000${index}`,
          passwordHash: 'private-password-hash',
          sessions: [{ tokenHash: 'private-token' }],
        }))
      },
    },
    vendor: {
      findMany: async (query) => {
        calls.push({ kind: 'vendor', query })
        return rows((index) => ({
          id: `vendor-${index}`,
          displayName: `Vendor ${index}`,
          status: 'ACTIVE',
          memberships: [{ user: { email: `member-${index}@example.test` } }],
          applications: [{
            applicationData: {
              contactDetails: { email: `vendor-${index}@example.test` },
              gstin: 'private-vendor-tax-identity',
            },
            applicant: { email: `applicant-${index}@example.test` },
          }],
          taxIdentity: 'private-tax-identity',
        }))
      },
    },
    category: {
      findMany: async (query) => {
        calls.push({ kind: 'category', query })
        return rows((index) => ({ id: `category-${index}`, name: `Category ${index}`, privateData: 'not returned' }))
      },
    },
  }
  const app = express()
  app.use(
    '/api/admin',
    createAuthMiddleware(prisma),
    createAdminMiddleware(),
    createAdminSearchRouter({
      prisma,
      canSearchMarketplace: (request) => canSearchMarketplaceEntities(prisma, request.user.id),
    }),
  )
  app.use((error, _request, response, _next) => {
    response.status(error.status || (error.name === 'ZodError' ? 400 : 500)).json({ error: { message: error.message } })
  })
  const server = createServer(app)
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())))
  return {
    baseUrl: `http://127.0.0.1:${address.port}/api/admin/global-search`,
    adminToken,
    customerToken,
    calls,
  }
}

test('global Admin search requires an administrator and returns bounded, privacy-safe grouped results', async (t) => {
  const api = await startSearchApi(t)
  assert.equal((await fetch(`${api.baseUrl}?q=uvs`)).status, 401)
  assert.equal((await fetch(`${api.baseUrl}?q=uvs`, { headers: bearer(api.customerToken) })).status, 403)

  const response = await fetch(`${api.baseUrl}?q=uvs`, { headers: bearer(api.adminToken) })
  assert.equal(response.status, 200)
  const results = (await response.json()).data
  assert.deepEqual(Object.keys(results), ['products', 'orders', 'customers', 'vendors', 'categories'])
  for (const group of Object.values(results)) assert.equal(group.length, 5)
  assert.ok(api.calls.every(({ query }) => query.take === 5))
  assert.equal(results.products[0].sku, 'SKU-0')
  assert.equal(results.orders[0].orderNumber, 'UVS-0')
  assert.equal(results.customers[0].phone, '+910000000000')
  assert.equal(results.vendors[0].email, 'vendor-0@example.test')
  const queryFor = (kind) => api.calls.find((call) => call.kind === kind).query
  assert.deepEqual(queryFor('product').where.OR.map((condition) => Object.keys(condition)[0]), ['name', 'variants'])
  assert.equal(queryFor('product').where.OR[1].variants.some.sku.contains, 'uvs')
  assert.deepEqual(queryFor('order').where.OR.map((condition) => Object.keys(condition)[0]), ['id', 'orderNumber'])
  assert.equal(queryFor('customer').where.role, 'customer')
  assert.deepEqual(queryFor('customer').where.OR.map((condition) => Object.keys(condition)[0]), ['name', 'email', 'phone'])
  assert.deepEqual(queryFor('vendor').where.OR.map((condition) => Object.keys(condition)[0]), ['displayName', 'memberships', 'applications', 'applications'])
  assert.equal(queryFor('vendor').where.OR[1].memberships.some.user.email.contains, 'uvs')
  assert.equal(queryFor('vendor').where.OR[2].applications.some.applicant.is.email.contains, 'uvs')
  assert.deepEqual(queryFor('vendor').where.OR[3].applications.some.applicationData, {
    path: ['contactDetails', 'email'],
    string_contains: 'uvs',
    mode: 'insensitive',
  })
  assert.equal(queryFor('category').where.name.contains, 'uvs')
  assert.equal(JSON.stringify(results).includes('passwordHash'), false)
  assert.equal(JSON.stringify(results).includes('private-token'), false)
  assert.equal(JSON.stringify(results).includes('private-payment-id'), false)
  assert.equal(JSON.stringify(results).includes('private-tax-identity'), false)
})

test('global Admin search validates short and overlong queries before querying records', async (t) => {
  const api = await startSearchApi(t)
  const headers = bearer(api.adminToken)
  assert.equal((await fetch(`${api.baseUrl}?q=x`, { headers })).status, 400)
  assert.equal((await fetch(`${api.baseUrl}?q=${'x'.repeat(81)}`, { headers })).status, 400)
  assert.equal(api.calls.length, 0)
})

test('global Admin search omits vendor data without a marketplace read grant', async (t) => {
  const api = await startSearchApi(t, { marketplacePermissions: [] })
  const response = await fetch(`${api.baseUrl}?q=uvs`, { headers: bearer(api.adminToken) })
  assert.equal(response.status, 200)
  const results = (await response.json()).data
  assert.deepEqual(results.vendors, [])
  assert.equal(api.calls.some(({ kind }) => kind === 'vendor'), false)
  assert.equal(results.products.length, 5)
})

test('global Admin search omits vendor data for conflicting marketplace grants', async (t) => {
  const api = await startSearchApi(t, {
    marketplacePermissions: ['MARKETPLACE_ADMIN_REVIEW', 'MARKETPLACE_FINANCE_ADMIN'],
  })
  const response = await fetch(`${api.baseUrl}?q=uvs`, { headers: bearer(api.adminToken) })
  assert.equal(response.status, 200)
  const results = (await response.json()).data
  assert.deepEqual(results.vendors, [])
  assert.equal(api.calls.some(({ kind }) => kind === 'vendor'), false)
})


test('marketplace SoD blocks payout-policy grant combined with review, finance, or reconciliation across all authorizers and search', async (t) => {
  const {
    canSearchMarketplaceEntities,
    createMarketplaceFinanceAuthorization,
    createMarketplacePayoutPolicyAuthorization,
    createMarketplacePayoutReadAuthorization,
    createMarketplacePayoutReconciliationAuthorization,
    createMarketplaceReviewAuthorization,
  } = await import('./middleware/marketplace.js')

  const makePrisma = (permissions) => ({
    marketplacePermissionGrant: {
      findFirst: async ({ where }) => permissions.includes(where.permission) ? { id: `grant-${where.permission}` } : null,
    },
  })
  const runMiddleware = (middleware) => new Promise((resolve) => {
    const request = { user: { id: 'admin-1', role: 'admin' } }
    middleware(request, {}, (error) => resolve(error || null))
  })

  for (const conflict of [
    ['MARKETPLACE_PAYOUT_POLICY_ADMIN', 'MARKETPLACE_ADMIN_REVIEW'],
    ['MARKETPLACE_PAYOUT_POLICY_ADMIN', 'MARKETPLACE_FINANCE_ADMIN'],
    ['MARKETPLACE_PAYOUT_POLICY_ADMIN', 'MARKETPLACE_PAYOUT_RECONCILER'],
  ]) {
    const prisma = makePrisma(conflict)
    assert.equal(await canSearchMarketplaceEntities(prisma, 'admin-1'), false)
    assert.equal((await runMiddleware(createMarketplacePayoutPolicyAuthorization(prisma)))?.status, 403)
    assert.equal((await runMiddleware(createMarketplacePayoutReconciliationAuthorization(prisma)))?.status, 403)
    assert.equal((await runMiddleware(createMarketplaceReviewAuthorization(prisma)))?.status, 403)
    assert.equal((await runMiddleware(createMarketplacePayoutReadAuthorization(prisma)))?.status, 403)
    assert.equal((await runMiddleware(createMarketplaceFinanceAuthorization(prisma)))?.status, 403)
  }

  const api = await startSearchApi(t, {
    marketplacePermissions: ['MARKETPLACE_PAYOUT_POLICY_ADMIN', 'MARKETPLACE_ADMIN_REVIEW'],
  })
  const response = await fetch(`${api.baseUrl}?q=uvs`, { headers: bearer(api.adminToken) })
  assert.equal(response.status, 200)
  assert.deepEqual((await response.json()).data.vendors, [])
})
