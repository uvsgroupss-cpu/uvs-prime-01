import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import express from 'express'
import test from 'node:test'
import { createAdminMiddleware, createAuthMiddleware, hashToken } from './auth.js'
import { createAdminRouter } from './admin-routes.js'
import { createAdminProductRouter } from './routes/admin-product.routes.js'
import { createAdaptiveMediaStorage } from './media-storage.js'

const bearer = (token) => ({ Authorization: `Bearer ${token}` })

async function startMediaApi(t, mediaStorage, storeConfigOverride) {
  const admin = { id: 'media-admin', name: 'Media Admin', email: 'media-admin@example.test', role: 'admin' }
  const customer = { id: 'media-customer', name: 'Media Customer', email: 'media-customer@example.test', role: 'customer' }
  const adminToken = 'a'.repeat(64)
  const customerToken = 'b'.repeat(64)
  const categories = [
    { id: 'category-home', name: 'Home', slug: 'home', isActive: true, sortOrder: 1 },
    { id: 'category-tech', name: 'Technology', slug: 'technology', isActive: true, sortOrder: 2 },
  ]
  const products = [
    { id: 'product-lamp', name: 'Reading lamp', slug: 'reading-lamp', description: 'A bright and useful lamp for reading.', image: '/images/reading-lamp.webp', badge: null, badgeClass: null, price: 1200, originalPrice: null, rating: 4.5, reviewCount: 8, stock: 4, isActive: true, isFeatured: true, isTrending: false, isNewArrival: true, categoryId: 'category-home', createdAt: new Date('2026-09-01T00:00:00.000Z'), updatedAt: new Date('2026-10-01T00:00:00.000Z') },
    { id: 'product-keyboard', name: 'Wireless keyboard', slug: 'wireless-keyboard', description: 'A responsive wireless keyboard for work.', image: 'https://images.example.test/keyboard.webp', badge: null, badgeClass: null, price: 2400, originalPrice: null, rating: 4.2, reviewCount: 4, stock: 10, isActive: true, isFeatured: false, isTrending: false, isNewArrival: false, categoryId: 'category-tech', createdAt: new Date('2026-09-02T00:00:00.000Z'), updatedAt: new Date('2026-10-02T00:00:00.000Z') },
    { id: 'product-speaker', name: 'Portable speaker', slug: 'portable-speaker', description: 'A compact speaker for music anywhere.', image: '/images/speaker.webp', badge: null, badgeClass: null, price: 1700, originalPrice: null, rating: 4.1, reviewCount: 3, stock: 7, isActive: false, isFeatured: false, isTrending: false, isNewArrival: false, categoryId: 'category-tech', createdAt: new Date('2026-09-03T00:00:00.000Z'), updatedAt: new Date('2026-10-03T00:00:00.000Z') },
  ]
  const historicalOrderItem = { orderId: 'historic-order', productId: 'product-lamp', productName: 'Reading lamp', image: '/images/old-lamp-snapshot.webp', unitPrice: 1100, quantity: 1 }
  const paymentRecord = { id: 'historic-payment', orderId: 'historic-order', amount: 110000, status: 'captured' }
  const shipmentRecord = { id: 'historic-shipment', orderId: 'historic-order', status: 'delivered' }
  const sessions = new Map([
    [hashToken(adminToken), { id: 'session-media-admin', userId: admin.id, expiresAt: new Date(Date.now() + 60_000), revokedAt: null, user: admin }],
    [hashToken(customerToken), { id: 'session-media-customer', userId: customer.id, expiresAt: new Date(Date.now() + 60_000), revokedAt: null, user: customer }],
  ])
  let savedBrand = { id: 'default', storeName: 'UVS Prime', tagline: 'Thoughtful finds for everyday living', logoUrl: null }
  const categoryOf = (product) => categories.find((category) => category.id === product.categoryId) || null
  const matches = (product, where = {}) => {
    if (where.categoryId && product.categoryId !== where.categoryId) return false
    if (where.OR && !where.OR.some((field) => {
      const [key, condition] = Object.entries(field)[0]
      return product[key].toLowerCase().includes(condition.contains.toLowerCase())
    })) return false
    return true
  }
  const prisma = {
    authSession: { findUnique: async ({ where }) => sessions.get(where.tokenHash) || null },
    storeConfig: storeConfigOverride || {
      findUnique: async () => ({ ...savedBrand }),
      upsert: async ({ create, update }) => {
        savedBrand = { ...(savedBrand || create), ...update, id: 'default', updatedAt: new Date() }
        return { ...savedBrand }
      },
    },
    category: {
      findMany: async ({ where } = {}) => categories.filter((category) => where?.isActive === undefined || category.isActive === where.isActive),
    },
    product: {
      findMany: async ({ where = {}, skip = 0, take = products.length } = {}) => products
        .filter((product) => matches(product, where))
        .sort((a, b) => b.updatedAt - a.updatedAt || a.name.localeCompare(b.name))
        .slice(skip, skip + take)
        .map((product) => ({ id: product.id, name: product.name, slug: product.slug, image: product.image, category: categoryOf(product) })),
      count: async ({ where = {} } = {}) => products.filter((product) => matches(product, where)).length,
      findUnique: async ({ where, select }) => {
        const product = products.find((item) => item.id === where.id)
        if (!product) return null
        if (select && Object.keys(select).length === 1 && select.id) return { id: product.id }
        return { ...product, category: categoryOf(product) }
      },
      update: async ({ where, data, select }) => {
        assert.deepEqual(Object.keys(data), ['image'])
        const product = products.find((item) => item.id === where.id)
        Object.assign(product, data)
        if (select && select.category) {
          return { id: product.id, name: product.name, slug: product.slug, image: product.image, category: categoryOf(product) }
        }
        return { ...product, category: categoryOf(product) }
      },
    },
  }
  const app = express()
  app.use(express.json())
  app.use('/api/admin', createAuthMiddleware(prisma), createAdminMiddleware(), createAdminRouter({ prisma, mediaStorage }), createAdminProductRouter({ prisma }))
  app.use((error, _request, response, _next) => response.status(error.status || (error.name === 'ZodError' ? 400 : 500)).json({ error: { message: error.message } }))
  const server = createServer(app)
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())))
  return {
    root: `http://127.0.0.1:${address.port}/api/admin`,
    adminToken,
    customerToken,
    products,
    historicalOrderItem,
    paymentRecord,
    shipmentRecord,
    getBrand: () => ({ ...savedBrand }),
  }
}

test('admin media upload endpoint is Admin-only and delegates binary data to configured storage', async (t) => {
  const uploaded = {
    url: 'https://project.supabase.co/storage/v1/object/public/store-media/image/test.png',
    path: 'image/test.png',
    mimeType: 'image/png',
    size: 9,
  }
  let receivedUpload
  const api = await startMediaApi(t, {
    getStatus: () => ({ provider: 'supabase', configured: true, persistent: true, uploadAvailable: true }),
    isConfigured: () => true,
    getLimits: () => ({ image: 1024, video: 4096 }),
    upload: async (input) => {
      receivedUpload = input
      return uploaded
    },
  })
  const endpoint = `${api.root}/media/upload`
  const bytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00])
  const headers = { ...bearer(api.adminToken), 'Content-Type': 'application/octet-stream', 'X-Media-Kind': 'image' }

  assert.equal((await fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: bytes })).status, 401)
  assert.equal((await fetch(endpoint, { method: 'POST', headers: { ...bearer(api.customerToken), 'Content-Type': 'application/octet-stream' }, body: bytes })).status, 403)

  const readiness = await fetch(`${api.root}/media/storage`, { headers: bearer(api.adminToken) })
  assert.deepEqual((await readiness.json()).data, {
    provider: 'supabase',
    configured: true,
    persistent: true,
    uploadAvailable: true,
    limits: { image: 1024, video: 4096 },
  })

  const response = await fetch(endpoint, { method: 'POST', headers, body: bytes })
  assert.equal(response.status, 201)
  assert.deepEqual((await response.json()).data, uploaded)
  assert.deepEqual(receivedUpload, { buffer: bytes, kind: 'image' })
})

test('admin store logo upload persists the public URL and rejects unauthorized callers', async (t) => {
  const uploaded = {
    url: 'https://project.supabase.co/storage/v1/object/public/store-media/image/brand.png',
    path: 'image/brand.png',
    mimeType: 'image/png',
    size: 9,
  }
  let receivedUpload
  const api = await startMediaApi(t, {
    getStatus: () => ({ provider: 'supabase', configured: true, persistent: true, uploadAvailable: true }),
    isConfigured: () => true,
    getLimits: () => ({ image: 1024, video: 4096 }),
    upload: async (input) => {
      receivedUpload = input
      return uploaded
    },
  })
  const endpoint = `${api.root}/settings/brand/logo`
  const bytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00])
  const headers = { ...bearer(api.adminToken), 'Content-Type': 'application/octet-stream' }

  assert.equal((await fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: bytes })).status, 401)
  assert.equal((await fetch(endpoint, { method: 'POST', headers: { ...bearer(api.customerToken), 'Content-Type': 'application/octet-stream' }, body: bytes })).status, 403)

  const response = await fetch(endpoint, { method: 'POST', headers, body: bytes })
  assert.equal(response.status, 201)
  assert.equal(api.getBrand().logoUrl, uploaded.url)
  assert.deepEqual(receivedUpload, { buffer: bytes, kind: 'image' })
})

test('store logo upload checks database readiness before storing an asset', async (t) => {
  let uploadCalled = false
  const api = await startMediaApi(t, {
    getStatus: () => ({ provider: 'supabase', configured: true, persistent: true, uploadAvailable: true }),
    isConfigured: () => true,
    getLimits: () => ({ image: 1024, video: 4096 }),
    upload: async () => {
      uploadCalled = true
      return { url: 'https://project.supabase.co/logo.png' }
    },
  }, {
    findUnique: async () => { throw Object.assign(new Error('table missing'), { code: 'P2021' }) },
  })
  const response = await fetch(`${api.root}/settings/brand/logo`, {
    method: 'POST',
    headers: { ...bearer(api.adminToken), 'Content-Type': 'application/octet-stream' },
    body: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  })
  assert.equal(response.status, 503)
  assert.equal(uploadCalled, false)
  assert.match((await response.json()).error.message, /database migration/)
})

test('admin media storage status reports local fallback as non-persistent', async (t) => {
  const api = await startMediaApi(t, {
    getStatus: () => ({ provider: 'local', configured: true, persistent: false, uploadAvailable: true }),
    isConfigured: () => true,
    getLimits: () => ({ image: 1024, video: 4096 }),
    upload: async () => ({ url: '/uploads/image/test.png' }),
  })
  const response = await fetch(`${api.root}/media/storage`, { headers: bearer(api.adminToken) })
  assert.deepEqual((await response.json()).data, {
    provider: 'local',
    configured: true,
    persistent: false,
    uploadAvailable: true,
    limits: { image: 1024, video: 4096 },
  })
})

test('unavailable production storage disables all upload endpoints while preserving existing image reads', async (t) => {
  let uploadCalls = 0
  const api = await startMediaApi(t, {
    getStatus: () => ({ provider: 'unavailable', configured: false, persistent: false, uploadAvailable: false }),
    isConfigured: () => false,
    getLimits: () => ({ image: 1024, video: 4096 }),
    upload: async () => {
      uploadCalls += 1
      return { url: '/uploads/image/should-not-exist.png' }
    },
  })
  const adminHeaders = bearer(api.adminToken)
  const statusResponse = await fetch(`${api.root}/media/storage`, { headers: adminHeaders })
  const status = (await statusResponse.json()).data
  assert.deepEqual(status, {
    provider: 'unavailable',
    configured: false,
    persistent: false,
    uploadAvailable: false,
    limits: { image: 1024, video: 4096 },
  })
  assert.equal(JSON.stringify(status).includes('secret'), false)

  const existingImage = await fetch(`${api.root}/media/product-lamp`, { headers: adminHeaders })
  assert.equal((await existingImage.json()).data.image, '/images/reading-lamp.webp')

  for (const endpoint of ['/media/upload', '/settings/brand/logo']) {
    const response = await fetch(`${api.root}${endpoint}`, {
      method: 'POST',
      headers: {
        ...adminHeaders,
        'Content-Type': 'application/octet-stream',
        ...(endpoint === '/media/upload' ? { 'X-Media-Kind': 'image' } : {}),
      },
      body: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]),
    })
    assert.equal(response.status, 503)
    assert.match((await response.json()).error.message, /media storage is unavailable/i)
  }
  const imageHeaders = { ...adminHeaders, 'Content-Type': 'application/json' }
  const inlineImage = await fetch(`${api.root}/media/product-lamp`, {
    method: 'PATCH',
    headers: imageHeaders,
    body: JSON.stringify({ image: 'data:image/png;base64,aGVsbG8=' }),
  })
  assert.equal(inlineImage.status, 503)
  assert.match((await inlineImage.json()).error.message, /media storage is unavailable/i)
  assert.equal(api.products.find((product) => product.id === 'product-lamp').image, '/images/reading-lamp.webp')

  const urlImage = await fetch(`${api.root}/media/product-lamp`, {
    method: 'PATCH',
    headers: imageHeaders,
    body: JSON.stringify({ image: 'https://images.example.test/replacement.webp' }),
  })
  assert.equal(urlImage.status, 200)
  assert.equal((await urlImage.json()).data.image, 'https://images.example.test/replacement.webp')
  assert.equal(uploadCalls, 0)
  assert.equal(api.getBrand().logoUrl, null)
})

test('configured Supabase upload failures return a safe error without selecting local storage', async (t) => {
  const providerError = 'synthetic-provider-error-that-must-not-leak'
  const mediaStorage = createAdaptiveMediaStorage({
    env: {
      NODE_ENV: 'production',
      MEDIA_STORAGE_PROVIDER: 'supabase',
      SUPABASE_URL: 'https://project.supabase.co',
      SUPABASE_SERVICE_ROLE_KEY: 'synthetic-server-key',
      SUPABASE_MEDIA_BUCKET: 'product-media',
    },
    fetchImpl: async () => { throw new Error(providerError) },
  })
  const api = await startMediaApi(t, mediaStorage)
  const response = await fetch(`${api.root}/media/upload`, {
    method: 'POST',
    headers: {
      ...bearer(api.adminToken),
      'Content-Type': 'application/octet-stream',
      'X-Media-Kind': 'image',
    },
    body: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]),
  })

  assert.equal(response.status, 502)
  const body = await response.json()
  assert.equal(body.error.message, 'Supabase Storage is unavailable. The file could not be uploaded.')
  assert.equal(JSON.stringify(body).includes(providerError), false)
  assert.equal(mediaStorage.getStatus().provider, 'supabase')
  assert.equal(mediaStorage.getStatus().persistent, true)
})

test('admin media API protects reads and writes and paginates/searches database product images', async (t) => {
  const api = await startMediaApi(t)
  const list = `${api.root}/media`
  const protectedPaths = [list, `${list}/product-lamp`]
  for (const url of protectedPaths) {
    assert.equal((await fetch(url)).status, 401)
    assert.equal((await fetch(url, { headers: bearer(api.customerToken) })).status, 403)
  }
  const headers = { ...bearer(api.adminToken), 'Content-Type': 'application/json' }
  const page = await fetch(`${list}?page=1&limit=2`, { headers })
  assert.equal(page.status, 200)
  const pageData = (await page.json()).data
  assert.deepEqual(pageData.pagination, { page: 1, limit: 2, total: 3, pages: 2 })
  assert.equal(pageData.items.length, 2)
  assert.equal(pageData.items[0].image, '/images/speaker.webp')
  assert.equal('price' in pageData.items[0], false)

  const second = await fetch(`${list}?page=2&limit=2`, { headers })
  assert.equal((await second.json()).data.items[0].id, 'product-lamp')
  const searched = await fetch(`${list}?q=wireless&categoryId=category-tech`, { headers })
  const searchedData = (await searched.json()).data
  assert.equal(searchedData.pagination.total, 1)
  assert.equal(searchedData.items[0].slug, 'wireless-keyboard')
  const detail = await fetch(`${list}/product-lamp`, { headers })
  assert.equal((await detail.json()).data.image, '/images/reading-lamp.webp')
  assert.equal((await fetch(`${list}/missing`, { headers })).status, 404)
})

test('admins can safely replace a required product image without changing historical snapshots or other product fields', async (t) => {
  const api = await startMediaApi(t)
  const list = `${api.root}/media`
  const headers = { ...bearer(api.adminToken), 'Content-Type': 'application/json' }
  const replacement = 'https://images.example.test/new-reading-lamp.webp?width=720'
  const update = await fetch(`${list}/product-lamp`, { method: 'PATCH', headers, body: JSON.stringify({ image: replacement }) })
  assert.equal(update.status, 200)
  assert.equal((await update.json()).data.image, replacement)
  const product = api.products.find((item) => item.id === 'product-lamp')
  assert.equal(product.image, replacement)
  assert.equal(product.price, 1200)
  assert.equal(product.stock, 4)
  assert.equal(product.isActive, true)
  assert.equal(api.historicalOrderItem.image, '/images/old-lamp-snapshot.webp')
  assert.equal(api.historicalOrderItem.productName, 'Reading lamp')
  assert.deepEqual(api.paymentRecord, { id: 'historic-payment', orderId: 'historic-order', amount: 110000, status: 'captured' })
  assert.deepEqual(api.shipmentRecord, { id: 'historic-shipment', orderId: 'historic-order', status: 'delivered' })

  const productDetail = await fetch(`${api.root}/products/product-lamp`, { headers })
  assert.equal((await productDetail.json()).data.image, replacement)
  assert.equal((await fetch(`${list}/product-lamp`, { headers: { ...bearer(api.customerToken), 'Content-Type': 'application/json' }, method: 'PATCH', body: JSON.stringify({ image: '/images/customer-change.webp' }) })).status, 403)
  assert.equal((await fetch(`${list}/product-lamp`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ image: '/images/anonymous-change.webp' }) })).status, 401)
})

test('media image input rejects unsafe schemes, traversal, credentials, excess length, and unsupported fields', async (t) => {
  const api = await startMediaApi(t)
  const headers = { ...bearer(api.adminToken), 'Content-Type': 'application/json' }
  for (const image of [
    'javascript:alert(1)',
    'data:image/svg+xml,<svg/>',
    'file:///etc/passwd',
    '//evil.example.test/image.webp',
    '/images/../../private.webp',
    '/images/%2e%2e/private.webp',
    '/images/%5c%5cprivate.webp',
    '/images/%252e%252e/private.webp',
    '/C:/private.webp',
    'https://user:pass@images.example.test/private.webp',
    `https://images.example.test/${'x'.repeat(2050)}`,
  ]) {
    const response = await fetch(`${api.root}/media/product-lamp`, { method: 'PATCH', headers, body: JSON.stringify({ image }) })
    assert.equal(response.status, 400, image.slice(0, 40))
  }
  assert.equal((await fetch(`${api.root}/media/product-lamp`, { method: 'PATCH', headers, body: JSON.stringify({ image: '' }) })).status, 400)
  assert.equal((await fetch(`${api.root}/media/product-lamp`, { method: 'PATCH', headers, body: JSON.stringify({ image: null }) })).status, 400)
  assert.equal((await fetch(`${api.root}/media/product-lamp`, { method: 'PATCH', headers, body: JSON.stringify({ image: '/images/new.webp', stock: 100 }) })).status, 400)
  assert.equal((await fetch(`${api.root}/media/missing-product`, { method: 'PATCH', headers, body: JSON.stringify({ image: '/images/new.webp' }) })).status, 404)
  assert.equal(api.products.find((item) => item.id === 'product-lamp').image, '/images/reading-lamp.webp')
})
