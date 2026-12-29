import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import express from 'express'
import test from 'node:test'
import { createAdminMiddleware, createAuthMiddleware, hashToken } from './auth.js'
import { createAdminRouter } from './admin-routes.js'
import { createAdminProductRouter } from './routes/admin-product.routes.js'

function bearer(token) {
  return { Authorization: `Bearer ${token}` }
}

async function startProductAdminApi(t) {
  const admin = { id: 'admin-products', name: 'Product Admin', email: 'products-admin@example.test', role: 'admin' }
  const customer = { id: 'customer-products', name: 'Product Customer', email: 'products-customer@example.test', role: 'customer' }
  const adminToken = 'c'.repeat(64)
  const customerToken = 'd'.repeat(64)
  const categories = [{ id: 'category-home', name: 'Home', slug: 'home', isActive: true, sortOrder: 1 }]
  const stamp = new Date('2026-10-08T10:00:00.000Z')
  const products = [{
    id: 'product-lamp',
    name: 'Reading lamp',
    slug: 'reading-lamp',
    description: 'A considered lamp for a comfortable reading corner.',
    image: '/images/reading-lamp.webp',
    badge: null,
    badgeClass: null,
    badgeEnabled: true,
    price: 1200,
    originalPrice: 1500,
    gstRate: null,
    rating: 4.5,
    reviewCount: 8,
    stock: 4,
    isActive: true,
    isFeatured: true,
    isTrending: false,
    isNewArrival: true,
    categoryId: 'category-home',
    category: { id: 'category-home', name: 'Home', slug: 'home' },
    createdAt: stamp,
    updatedAt: stamp,
  }]
  const priceHistory = []
  const stockMovements = []
  const sessions = new Map([
    [hashToken(adminToken), { id: 'session-admin-products', userId: admin.id, expiresAt: new Date(Date.now() + 60_000), revokedAt: null, user: admin }],
    [hashToken(customerToken), { id: 'session-customer-products', userId: customer.id, expiresAt: new Date(Date.now() + 60_000), revokedAt: null, user: customer }],
  ])
  const matches = (product, where = {}) => {
    if (where.isActive !== undefined && product.isActive !== where.isActive) return false
    if (where.categoryId && product.categoryId !== where.categoryId) return false
    if (where.stock === 0 && product.stock !== 0) return false
    if (where.stock?.gt !== undefined && product.stock <= where.stock.gt) return false
    if (where.stock?.lte !== undefined && product.stock > where.stock.lte) return false
    if (where.OR && !where.OR.some((field) => Object.entries(field).some(([key, condition]) => product[key].toLowerCase().includes(condition.contains.toLowerCase())))) return false
    return true
  }
  const attachCategory = (product) => ({
    ...product,
    category: categories.find((category) => category.id === product.categoryId) || null,
  })
  const prisma = {
    product: {
      count: async ({ where } = {}) => products.filter((product) => matches(product, where)).length,
      findMany: async ({ where, skip = 0, take = products.length } = {}) => products.filter((product) => matches(product, where)).slice(skip, skip + take).map(attachCategory),
      findUnique: async ({ where }) => {
        const product = products.find((item) => item.id === where.id)
        return product ? attachCategory(product) : null
      },
      create: async ({ data }) => {
        const product = { id: `product-${products.length + 1}`, ...data, category: null, createdAt: stamp, updatedAt: stamp }
        products.push(product)
        return attachCategory(product)
      },
      updateMany: async ({ where, data }) => {
        const product = products.find((item) => item.id === where.id && item.stock === where.stock)
        if (!product) return { count: 0 }
        Object.assign(product, data)
        return { count: 1 }
      },
      update: async ({ where, data }) => {
        const product = products.find((item) => item.id === where.id)
        Object.assign(product, data, { updatedAt: stamp })
        return attachCategory(product)
      },
    },
    productPriceHistory: {
      create: async ({ data }) => {
        const entry = { id: `price-history-${priceHistory.length + 1}`, ...data, recordedAt: stamp }
        priceHistory.push(entry)
        return entry
      },
    },
    stockMovement: {
      findUnique: async ({ where }) => stockMovements.find((movement) => movement.idempotencyKey === where.idempotencyKey) || null,
      create: async ({ data }) => {
        const movement = { id: `stock-movement-${stockMovements.length + 1}`, ...data, createdAt: stamp }
        stockMovements.push(movement)
        return movement
      },
    },
    $transaction: async (operation) => operation(prisma),
    category: {
      findMany: async ({ where } = {}) => categories.filter((category) => where?.isActive === undefined || category.isActive === where.isActive),
      findFirst: async ({ where }) => categories.find((category) => category.id === where.id && category.isActive) || null,
    },
    authSession: {
      findUnique: async ({ where }) => sessions.get(where.tokenHash) || null,
      updateMany: async () => ({ count: 1 }),
    },
  }
  const app = express()
  app.use(express.json())
  app.use('/api/admin', createAuthMiddleware(prisma), createAdminMiddleware(), createAdminRouter({ prisma }), createAdminProductRouter({ prisma }))
  app.use((error, _request, response, _next) => response.status(error.status || (error.name === 'ZodError' ? 400 : 500)).json({ error: { message: error.message } }))
  const server = createServer(app)
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())))
  return { baseUrl: `http://127.0.0.1:${address.port}/api/admin`, adminToken, customerToken, products, priceHistory }
}

test('product admin API authorizes requests and supports validated product lifecycle and filters', async (t) => {
  const api = await startProductAdminApi(t)
  const root = `${api.baseUrl}/products`
  const headers = { ...bearer(api.adminToken), 'Content-Type': 'application/json' }
  const protectedRequests = [
    [root, {}],
    [`${api.baseUrl}/products/categories`, {}],
    [`${root}/product-lamp`, {}],
    [root, { method: 'POST', body: '{}' }],
    [`${root}/product-lamp`, { method: 'PATCH', body: '{}' }],
    [`${root}/product-lamp`, { method: 'DELETE' }],
  ]
  for (const [url, options] of protectedRequests) {
    assert.equal((await fetch(url, options)).status, 401)
    assert.equal((await fetch(url, { ...options, headers: bearer(api.customerToken) })).status, 403)
  }
  assert.equal((await fetch(root, { headers })).status, 200)

  const page = await fetch(`${root}?q=reading&stockStatus=low-stock&page=1&limit=1`, { headers })
  assert.equal(page.status, 200)
  const pageData = (await page.json()).data
  assert.equal(pageData.items[0].slug, 'reading-lamp')
  assert.deepEqual(pageData.pagination, { page: 1, limit: 1, total: 1, pages: 1 })

  const productInput = {
    name: 'Desk organiser',
    slug: 'desk-organiser',
    description: 'A useful organiser for a tidy workspace.',
    image: '/images/organiser.webp',
    badge: null,
    badgeClass: null,
    badgeEnabled: true,
    price: 650,
    originalPrice: 800,
    gstRate: 12,
    rating: 0,
    reviewCount: 0,
    stock: 12,
    isActive: true,
    isFeatured: false,
    isTrending: true,
    isNewArrival: false,
    categoryId: 'category-home',
    fssaiLicense: '12345678901234',
    cosmeticLicense: 'Cosmetic123',
    bisRegistration: 'R-12345678',
  }
  const invalidProductInputs = [
    { ...productInput, name: 'x' },
    { ...productInput, price: -1 },
    { ...productInput, stock: 1.5 },
    { ...productInput, stock: 2147483648 },
    { ...productInput, image: 'javascript:alert(1)' },
    { ...productInput, originalPrice: 600 },
    { ...productInput, fssaiLicense: '1234567890123' },
    { ...productInput, fssaiLicense: '1234567890123A' },
    { ...productInput, cosmeticLicense: 'Cosmetic-123' },
    { ...productInput, bisRegistration: 'R-1234567' },
    { ...productInput, bisRegistration: 'r-12345678' },
  ]
  for (const input of invalidProductInputs) {
    const invalid = await fetch(root, { method: 'POST', headers, body: JSON.stringify(input) })
    assert.equal(invalid.status, 400)
  }
  assert.equal(api.products.length, 1)

  const invalidCategory = await fetch(root, {
    method: 'POST',
    headers,
    body: JSON.stringify({ ...productInput, categoryId: 'missing-category' }),
  })
  assert.equal(invalidCategory.status, 400)

  const create = await fetch(root, { method: 'POST', headers, body: JSON.stringify(productInput) })
  assert.equal(create.status, 201, await create.clone().text())
  const created = (await create.json()).data
  assert.equal(created.category.name, 'Home')
  assert.equal(created.originalPrice, 800)
  assert.equal(created.badgeEnabled, true)
  assert.equal(created.gstRate, 12)
  assert.equal(created.fssaiLicense, '12345678901234')
  assert.equal(created.cosmeticLicense, 'Cosmetic123')
  assert.equal(created.bisRegistration, 'R-12345678')
  assert.equal('passwordHash' in created, false)
  assert.deepEqual(api.priceHistory.map(({ productId, price }) => ({ productId, price })), [
    { productId: created.id, price: 650 },
  ])

  const updateCompliance = await fetch(`${root}/${created.id}`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify({ fssaiLicense: '', cosmeticLicense: 'Beauty2026', bisRegistration: 'R-87654321' }),
  })
  assert.equal(updateCompliance.status, 200)
  const updatedCompliance = (await updateCompliance.json()).data
  assert.equal(updatedCompliance.fssaiLicense, null)
  assert.equal(updatedCompliance.cosmeticLicense, 'Beauty2026')
  assert.equal(updatedCompliance.bisRegistration, 'R-87654321')

  const invalidComplianceUpdate = await fetch(`${root}/${created.id}`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify({ bisRegistration: 'R-1234567X' }),
  })
  assert.equal(invalidComplianceUpdate.status, 400)

  const invalidGstRate = await fetch(root, {
    method: 'POST',
    headers,
    body: JSON.stringify({ ...productInput, slug: 'invalid-gst-rate', gstRate: 29 }),
  })
  assert.equal(invalidGstRate.status, 400)

  const updateZeroGstRate = await fetch(`${root}/${created.id}`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify({ gstRate: 0 }),
  })
  assert.equal(updateZeroGstRate.status, 200)
  assert.equal((await updateZeroGstRate.json()).data.gstRate, 0)

  const updateHighGstRate = await fetch(`${root}/${created.id}`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify({ gstRate: 28 }),
  })
  assert.equal(updateHighGstRate.status, 200)
  assert.equal((await updateHighGstRate.json()).data.gstRate, 28)

  const updateGstRate = await fetch(`${root}/${created.id}`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify({ gstRate: 18 }),
  })
  assert.equal(updateGstRate.status, 200)
  assert.equal((await updateGstRate.json()).data.gstRate, 18)

  const updatePrice = await fetch(`${root}/${created.id}`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify({ price: 700 }),
  })
  assert.equal(updatePrice.status, 200)
  assert.equal(api.priceHistory.length, 2)
  assert.equal(api.priceHistory[1].price, 700)

  const updateSamePrice = await fetch(`${root}/${created.id}`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify({ price: 700 }),
  })
  assert.equal(updateSamePrice.status, 200)
  assert.equal(api.priceHistory.length, 2)

  const disableBadge = await fetch(`${root}/${created.id}`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify({ badgeEnabled: false }),
  })
  assert.equal((await disableBadge.json()).data.badgeEnabled, false)

  const secondPage = await fetch(`${root}?page=2&limit=1`, { headers })
  const secondPageData = (await secondPage.json()).data
  assert.equal(secondPageData.pagination.total, 2)
  assert.equal(secondPageData.pagination.pages, 2)
  assert.equal(secondPageData.items.length, 1)

  const read = await fetch(`${root}/${created.id}`, { headers })
  assert.equal(read.status, 200)
  assert.equal((await read.json()).data.slug, 'desk-organiser')

  const update = await fetch(`${root}/${created.id}`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify({ stock: 7, isFeatured: true }),
  })
  assert.equal(update.status, 200)
  const updated = (await update.json()).data
  assert.equal(updated.stock, 7)
  assert.equal(updated.isFeatured, true)
  assert.equal(updated.isTrending, true)
  assert.equal(updated.badgeEnabled, false)

  const deactivate = await fetch(`${root}/${created.id}`, { method: 'DELETE', headers })
  assert.equal(deactivate.status, 200)
  assert.equal((await deactivate.json()).data.isActive, false)
  assert.equal(api.products.length, 2)
  const inactive = await fetch(`${root}?status=inactive`, { headers })
  assert.equal((await inactive.json()).data.pagination.total, 1)
  assert.equal((await fetch(`${root}?status=active&page=1&limit=1`, { headers })).status, 200)
})
