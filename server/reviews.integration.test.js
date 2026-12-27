import 'dotenv/config'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import { configureDisposableIntegrationDatabase } from './integration-test-safety.js'

test('customer review submissions require moderation and only approved reviews are publicly visible', async (context) => {
  const safety = await configureDisposableIntegrationDatabase()
  if (safety.skipReason) return context.skip(safety.skipReason)
  const [{ default: express }, { hashToken }, { prisma }, { router }] = await Promise.all([
    import('express'),
    import('./auth.js'),
    import('./db.js'),
    import('./routes.js'),
  ])
  const nonce = randomUUID()
  const customerToken = 'c'.repeat(64)
  const adminToken = 'd'.repeat(64)
  let customer
  let admin
  let product
  let reviewId
  let customerSession
  let adminSession
  const app = express()
  app.use(express.json())
  app.use('/api', router)
  app.use((error, _request, response, _next) => response.status(error.name === 'ZodError' ? 400 : error.status || 500).json({ error: { message: error.message } }))
  const server = createServer(app)
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const baseUrl = `http://127.0.0.1:${server.address().port}/api`

  context.after(async () => {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()))
    if (reviewId) await prisma.review.deleteMany({ where: { id: reviewId } })
    if (customerSession || adminSession) {
      await prisma.authSession.deleteMany({ where: { id: { in: [customerSession?.id, adminSession?.id].filter(Boolean) } } })
    }
    if (customer) await prisma.user.deleteMany({ where: { id: customer.id } })
    if (admin) await prisma.user.deleteMany({ where: { id: admin.id } })
    if (product) await prisma.product.deleteMany({ where: { id: product.id } })
  })

  customer = await prisma.user.create({
    data: { name: `Review Customer ${nonce.slice(0, 8)}`, email: `review-customer-${nonce}@example.test`, passwordHash: 'test-only-placeholder' },
  })
  admin = await prisma.user.create({
    data: { name: `Review Admin ${nonce.slice(0, 8)}`, email: `review-admin-${nonce}@example.test`, passwordHash: 'test-only-placeholder', role: 'admin' },
  })
  customerSession = await prisma.authSession.create({
    data: { userId: customer.id, tokenHash: hashToken(customerToken), expiresAt: new Date(Date.now() + 60_000) },
  })
  adminSession = await prisma.authSession.create({
    data: { userId: admin.id, tokenHash: hashToken(adminToken), expiresAt: new Date(Date.now() + 60_000) },
  })
  product = await prisma.product.create({
    data: {
      slug: `review-test-${nonce}`,
      name: 'Review Integration Product',
      description: 'Temporary product for review moderation integration testing.',
      image: 'https://example.invalid/review-test.png',
      price: 100,
      rating: 4.2,
      reviewCount: 17,
      stock: 4,
    },
  })
  const customerHeaders = { Authorization: `Bearer ${customerToken}`, 'Content-Type': 'application/json' }
  const adminHeaders = { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' }
  const publicReviewsUrl = `${baseUrl}/products/${encodeURIComponent(product.slug)}/reviews`

  const submission = await fetch(`${baseUrl}/products/${encodeURIComponent(product.slug)}/reviews`, {
    method: 'POST',
    headers: customerHeaders,
    body: JSON.stringify({ rating: 5, title: 'Excellent', body: 'Works exactly as described.' }),
  })
  assert.equal(submission.status, 201, JSON.stringify(await submission.clone().json()))
  const submitted = (await submission.json()).data
  reviewId = submitted.id
  assert.equal(submitted.status, 'pending')
  assert.equal((await fetch(publicReviewsUrl).then((response) => response.json())).data.length, 0)
  assert.equal((await fetch(`${baseUrl}/admin/reviews`)).status, 401)
  assert.equal((await fetch(`${baseUrl}/admin/reviews`, { headers: customerHeaders })).status, 403)
  const adminList = await fetch(`${baseUrl}/admin/reviews?status=pending&productId=${encodeURIComponent(product.id)}`, { headers: adminHeaders })
  assert.equal(adminList.status, 200)
  const adminListData = (await adminList.json()).data
  assert.equal(adminListData.items.length, 1)
  assert.equal(adminListData.items[0].id, reviewId)
  assert.equal('email' in adminListData.items[0].customer, false)
  const productOptions = await fetch(`${baseUrl}/admin/reviews/products`, { headers: adminHeaders })
  assert.equal(productOptions.status, 200)
  assert.equal((await productOptions.json()).data.some((row) => row.id === product.id), true)

  const pendingReviewStatus = await fetch(`${baseUrl}/admin/reviews/${reviewId}/status`, {
    method: 'PATCH',
    headers: customerHeaders,
    body: JSON.stringify({ status: 'approved' }),
  })
  assert.equal(pendingReviewStatus.status, 403)
  const approved = await fetch(`${baseUrl}/admin/reviews/${reviewId}/status`, {
    method: 'PATCH',
    headers: adminHeaders,
    body: JSON.stringify({ status: 'approved' }),
  })
  assert.equal(approved.status, 200)
  const publicResponse = await fetch(publicReviewsUrl)
  assert.equal(publicResponse.status, 200)
  const publicData = (await publicResponse.json()).data
  assert.equal(publicData.length, 1)
  assert.equal(publicData[0].body, 'Works exactly as described.')
  assert.equal(publicData[0].customerName, customer.name)
  assert.equal('email' in publicData[0], false)

  const originalProductRating = { rating: Number(product.rating), reviewCount: product.reviewCount }
  const originalCustomer = await prisma.user.findUnique({ where: { id: customer.id }, select: { name: true, email: true, role: true } })
  const reviewBeforeReject = await prisma.review.findUnique({ where: { id: reviewId } })
  const rejected = await fetch(`${baseUrl}/admin/reviews/${reviewId}/status`, {
    method: 'PATCH',
    headers: adminHeaders,
    body: JSON.stringify({ status: 'rejected' }),
  })
  assert.equal(rejected.status, 200)
  assert.equal((await fetch(publicReviewsUrl).then((response) => response.json())).data.length, 0)
  const reviewAfterReject = await prisma.review.findUnique({ where: { id: reviewId } })
  const productAfterModeration = await prisma.product.findUnique({ where: { id: product.id }, select: { rating: true, reviewCount: true } })
  const customerAfterModeration = await prisma.user.findUnique({ where: { id: customer.id }, select: { name: true, email: true, role: true } })
  assert.equal(reviewAfterReject.body, reviewBeforeReject.body)
  assert.equal(reviewAfterReject.rating, reviewBeforeReject.rating)
  assert.equal(reviewAfterReject.productId, reviewBeforeReject.productId)
  assert.equal(reviewAfterReject.userId, reviewBeforeReject.userId)
  assert.deepEqual({ rating: Number(productAfterModeration.rating), reviewCount: productAfterModeration.reviewCount }, originalProductRating)
  assert.deepEqual(customerAfterModeration, originalCustomer)
})
