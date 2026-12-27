import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import { configureDisposableIntegrationDatabase } from './integration-test-safety.js'

process.env.AUTH_JWT_SECRET ||= 'auth-test-signing-secret-32-bytes-minimum'

test('category admin CRUD validates hierarchy and preserves storefront category behavior', async (t) => {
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
  let customer
  const categoryIds = []
  let productId
  let server
  t.after(async () => {
    if (server?.listening) {
      await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()))
    }
    if (productId) await prisma.product.deleteMany({ where: { id: productId } })
    if (categoryIds.length) await prisma.category.deleteMany({ where: { id: { in: categoryIds } } })
    const userIds = [admin?.id, customer?.id].filter(Boolean)
    if (userIds.length) {
      await prisma.authSession.deleteMany({ where: { userId: { in: userIds } } })
      await prisma.user.deleteMany({ where: { id: { in: userIds } } })
    }
  })

  admin = await prisma.user.create({
    data: {
      name: 'Category API Integration Admin',
      email: `admin-categories-${nonce}@example.test`,
      passwordHash: 'integration-test-only',
      role: 'admin',
    },
  })
  customer = await prisma.user.create({
    data: {
      name: 'Category API Integration Customer',
      email: `customer-categories-${nonce}@example.test`,
      passwordHash: 'integration-test-only',
      role: 'customer',
    },
  })
  const adminSession = await createSession(prisma, admin.id)
  const customerSession = await createSession(prisma, customer.id)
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
  const adminHeaders = { Authorization: `Bearer ${adminSession.token}`, 'Content-Type': 'application/json' }
  const customerHeaders = { Authorization: `Bearer ${customerSession.token}`, 'Content-Type': 'application/json' }

  const rootSlug = `step-four-root-${nonce}`
  const childSlug = `step-four-child-${nonce}`
  const leafSlug = `step-four-leaf-${nonce}`
  const rootResponse = await fetch(`${baseUrl}/admin/categories`, {
    method: 'POST',
    headers: adminHeaders,
    body: JSON.stringify({ name: 'Integration root', slug: rootSlug, image: null, parentId: null, sortOrder: 1, isActive: true }),
  })
  assert.equal(rootResponse.status, 201, await rootResponse.clone().text())
  const root = (await rootResponse.json()).data
  categoryIds.push(root.id)

  const childResponse = await fetch(`${baseUrl}/admin/categories`, {
    method: 'POST',
    headers: adminHeaders,
    body: JSON.stringify({ name: 'Integration child', slug: childSlug, image: null, parentId: root.id, sortOrder: 2, isActive: true }),
  })
  assert.equal(childResponse.status, 201)
  const child = (await childResponse.json()).data
  categoryIds.push(child.id)

  const leafResponse = await fetch(`${baseUrl}/admin/categories`, {
    method: 'POST',
    headers: adminHeaders,
    body: JSON.stringify({ name: 'Integration leaf', slug: leafSlug, image: null, parentId: child.id, sortOrder: 3, isActive: true }),
  })
  assert.equal(leafResponse.status, 201)
  const leaf = (await leafResponse.json()).data
  categoryIds.push(leaf.id)

  const protectedRequests = [
    [`${baseUrl}/admin/categories`, {}],
    [`${baseUrl}/admin/categories/options`, {}],
    [`${baseUrl}/admin/categories/${root.id}`, {}],
    [`${baseUrl}/admin/categories`, { method: 'POST', body: '{}' }],
    [`${baseUrl}/admin/categories/${root.id}`, { method: 'PATCH', body: '{}' }],
    [`${baseUrl}/admin/categories/${root.id}`, { method: 'DELETE' }],
  ]
  for (const [url, options] of protectedRequests) {
    assert.equal((await fetch(url, options)).status, 401)
    assert.equal((await fetch(url, { ...options, headers: customerHeaders })).status, 403)
  }

  const duplicateSlug = await fetch(`${baseUrl}/admin/categories`, {
    method: 'POST',
    headers: adminHeaders,
    body: JSON.stringify({ name: 'Duplicate slug category', slug: childSlug, image: null, parentId: null, sortOrder: 9, isActive: true }),
  })
  assert.equal(duplicateSlug.status, 409)

  const selfParent = await fetch(`${baseUrl}/admin/categories/${leaf.id}`, {
    method: 'PATCH',
    headers: adminHeaders,
    body: JSON.stringify({ parentId: leaf.id }),
  })
  assert.equal(selfParent.status, 400)
  const circularParent = await fetch(`${baseUrl}/admin/categories/${root.id}`, {
    method: 'PATCH',
    headers: adminHeaders,
    body: JSON.stringify({ parentId: leaf.id }),
  })
  assert.equal(circularParent.status, 400)
  const missingParent = await fetch(`${baseUrl}/admin/categories`, {
    method: 'POST',
    headers: adminHeaders,
    body: JSON.stringify({ name: 'Invalid parent', slug: `invalid-parent-${nonce}`, image: null, parentId: 'missing-category-id', sortOrder: 0, isActive: true }),
  })
  assert.equal(missingParent.status, 400)

  const read = await fetch(`${baseUrl}/admin/categories/${child.id}`, { headers: adminHeaders })
  assert.equal(read.status, 200)
  assert.equal((await read.json()).data.parentId, root.id)
  const patch = await fetch(`${baseUrl}/admin/categories/${child.id}`, {
    method: 'PATCH',
    headers: adminHeaders,
    body: JSON.stringify({ sortOrder: 4 }),
  })
  assert.equal(patch.status, 200)
  assert.equal((await patch.json()).data.parentId, root.id)

  const blockedRootDeactivation = await fetch(`${baseUrl}/admin/categories/${root.id}`, {
    method: 'DELETE',
    headers: adminHeaders,
  })
  assert.equal(blockedRootDeactivation.status, 409)

  const hierarchyResponse = await fetch(`${baseUrl}/categories`)
  assert.equal(hierarchyResponse.status, 200)
  const hierarchy = (await hierarchyResponse.json()).data
  const rootNode = hierarchy.find((category) => category.id === root.id)
  assert.equal(rootNode.children[0].id, child.id)
  assert.equal(rootNode.children[0].children[0].id, leaf.id)

  const product = await prisma.product.create({
    data: {
      name: 'Hierarchy verification item',
      slug: `step-four-product-${nonce}`,
      description: 'A product assigned to a nested category for storefront verification.',
      image: '/images/category-integration.webp',
      price: 250,
      stock: 5,
      categoryId: leaf.id,
    },
  })
  productId = product.id
  const leafProducts = await fetch(`${baseUrl}/categories/${leafSlug}/products`)
  assert.equal(leafProducts.status, 200)
  assert.ok((await leafProducts.json()).data.some((item) => item.id === productId))
  const rootProducts = await fetch(`${baseUrl}/categories/${rootSlug}/products`)
  assert.equal(rootProducts.status, 200)
  assert.ok((await rootProducts.json()).data.some((item) => item.id === productId))

  const deactivateLeaf = await fetch(`${baseUrl}/admin/categories/${leaf.id}`, {
    method: 'DELETE',
    headers: adminHeaders,
  })
  assert.equal(deactivateLeaf.status, 200)
  const inactiveLeaf = (await deactivateLeaf.json()).data
  assert.equal(inactiveLeaf.isActive, false)
  assert.equal(inactiveLeaf.productCount, 1)
  assert.equal((await prisma.product.findUnique({ where: { id: productId } })).categoryId, leaf.id)
  const afterDeactivate = await fetch(`${baseUrl}/categories`)
  assert.equal(JSON.stringify((await afterDeactivate.json()).data).includes(leaf.id), false)

  const adminList = await fetch(`${baseUrl}/admin/categories?q=${encodeURIComponent(nonce)}&status=inactive`, { headers: adminHeaders })
  assert.equal(adminList.status, 200)
  const list = (await adminList.json()).data
  assert.equal(list.pagination.total, 1)
  assert.equal(list.items[0].id, leaf.id)
})
