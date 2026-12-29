import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import { configureDisposableIntegrationDatabase } from './integration-test-safety.js'

process.env.AUTH_JWT_SECRET ||= 'auth-test-signing-secret-32-bytes-minimum'

test('product admin CRUD uses the database and preserves storefront visibility behavior', async (t) => {
  const safety = await configureDisposableIntegrationDatabase()
  if (safety.skipReason) return t.skip(safety.skipReason)
  const [{ default: express }, { Prisma }, { createSession }, { prisma }, { router }] = await Promise.all([
    import('express'),
    import('@prisma/client'),
    import('./auth.js'),
    import('./db.js'),
    import('./routes.js'),
  ])
  const nonce = randomUUID()
  let admin
  let productId
  let server
  t.after(async () => {
    if (server?.listening) {
      await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()))
    }
    // Stock movements are append-only and reference the product and actor.
    // The disposable database owns those fixtures. Revoke the session immediately.
    if (productId) await prisma.product.updateMany({ where: { id: productId }, data: { isActive: false } })
    if (admin?.id) {
      await prisma.authSession.deleteMany({ where: { userId: admin.id } })
      if (!productId) await prisma.user.deleteMany({ where: { id: admin.id } })
    }
  })

  admin = await prisma.user.create({
    data: {
      name: 'Product API Integration Admin',
      email: `admin-products-${nonce}@example.test`,
      passwordHash: 'integration-test-only',
      role: 'admin',
    },
  })
  const session = await createSession(prisma, admin.id)
  const app = express()
  app.use(express.json())
  app.use('/api', router)
  app.use((error, _request, response, _next) => {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      return response.status(409).json({ error: { message: 'A record with those details already exists.' } })
    }
    if (error?.name === 'ZodError') return response.status(400).json({ error: { message: 'Please check the information you entered.' } })
    response.status(error.status || 500).json({ error: { message: error.message } })
  })
  server = createServer(app)
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  const baseUrl = `http://127.0.0.1:${address.port}/api`
  const headers = {
    Authorization: `Bearer ${session.token}`,
    'Content-Type': 'application/json',
  }

  const slug = `step-three-product-${nonce}`
  const createdResponse = await fetch(`${baseUrl}/admin/products`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      name: 'Step Three Integration Product',
      slug,
      description: 'A database-backed product created for product administration verification.',
      image: '/images/integration-product.webp',
      badge: 'Integration pick',
      badgeClass: 'bestseller',
      price: 1250,
      originalPrice: 1500,
      gstRate: 18,
      rating: 0,
      reviewCount: 0,
      stock: 9,
      isActive: true,
      isFeatured: true,
      isTrending: false,
      isNewArrival: true,
      categoryId: null,
    }),
  })
  const createdResponseBody = await createdResponse.json()
  assert.equal(createdResponse.status, 201, JSON.stringify(createdResponseBody))
  const created = createdResponseBody.data
  productId = created.id

  const adminRead = await fetch(`${baseUrl}/admin/products/${productId}`, { headers })
  assert.equal(adminRead.status, 200)
  const productData = (await adminRead.json()).data
  assert.equal(productData.slug, slug)
  assert.equal(productData.gstRate, 18)
  assert.equal(productData.badge, 'Integration pick')
  assert.equal(productData.badgeEnabled, true)

  const storefrontRead = await fetch(`${baseUrl}/products/${slug}`)
  assert.equal(storefrontRead.status, 200)
  const initialStorefrontProduct = (await storefrontRead.json()).data
  assert.equal(initialStorefrontProduct.name, 'Step Three Integration Product')
  assert.equal(initialStorefrontProduct.badge, 'Integration pick')
  assert.equal(initialStorefrontProduct.badgeEnabled, true)
  assert.deepEqual(initialStorefrontProduct.priceHistory.map(({ price }) => price), [1250])

  const priceUpdateResponse = await fetch(`${baseUrl}/admin/products/${productId}`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify({ price: 1300, badgeEnabled: false }),
  })
  assert.equal(priceUpdateResponse.status, 200)
  const priceUpdate = (await priceUpdateResponse.json()).data
  assert.equal(priceUpdate.price, 1300)
  assert.equal(priceUpdate.badgeEnabled, false)

  const duplicatePriceResponse = await fetch(`${baseUrl}/admin/products/${productId}`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify({ price: 1300 }),
  })
  assert.equal(duplicatePriceResponse.status, 200)
  const updatedStorefrontProduct = (await (await fetch(`${baseUrl}/products/${slug}`)).json()).data
  assert.equal(updatedStorefrontProduct.badgeEnabled, false)
  assert.deepEqual(updatedStorefrontProduct.priceHistory.map(({ price }) => price), [1250, 1300])

  const storefrontList = await fetch(`${baseUrl}/products?q=Integration`)
  assert.equal((await storefrontList.json()).data.some((product) => product.slug === slug), true)

  const updateResponse = await fetch(`${baseUrl}/admin/products/${productId}`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify({ name: 'Updated Integration Product', stock: 6 }),
  })
  assert.equal(updateResponse.status, 200)
  assert.equal((await updateResponse.json()).data.isFeatured, true)
  assert.equal((await (await fetch(`${baseUrl}/products/${slug}`)).json()).data.name, 'Updated Integration Product')

  const deactivateResponse = await fetch(`${baseUrl}/admin/products/${productId}`, { method: 'DELETE', headers })
  assert.equal(deactivateResponse.status, 200)
  assert.equal((await deactivateResponse.json()).data.isActive, false)
  assert.equal((await fetch(`${baseUrl}/products/${slug}`)).status, 404)
  const hiddenStorefrontList = await fetch(`${baseUrl}/products?q=Integration`)
  assert.equal((await hiddenStorefrontList.json()).data.some((product) => product.slug === slug), false)
  assert.equal((await prisma.product.findUnique({ where: { id: productId } })).isActive, false)

  const listResponse = await fetch(`${baseUrl}/admin/products?q=${encodeURIComponent(nonce)}&status=inactive`, { headers })
  assert.equal(listResponse.status, 200)
  const listData = (await listResponse.json()).data
  assert.equal(listData.pagination.total, 1)
  assert.equal(listData.items[0].id, productId)
})
