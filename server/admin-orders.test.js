import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import express from 'express'
import test from 'node:test'
import { createAdminMiddleware, createAuthMiddleware, hashToken } from './auth.js'
import { createAdminRouter } from './admin-routes.js'
import { createAdminOrderRouter } from './routes/admin-order.routes.js'

const stamp = new Date('2026-10-08T10:00:00.000Z')

function bearer(token) {
  return { Authorization: `Bearer ${token}` }
}

async function startOrderAdminApi(t) {
  const admin = { id: 'admin-orders', name: 'Orders Admin', email: 'orders-admin@example.test', role: 'admin' }
  const customer = { id: 'customer-orders', name: 'Orders Customer', email: 'orders-customer@example.test', role: 'customer' }
  const adminToken = 'e'.repeat(64)
  const customerToken = 'f'.repeat(64)
  const orders = [
    {
      id: 'order-cod',
      orderNumber: 'UVS-COD-001',
      userId: customer.id,
      user: { name: customer.name },
      createdAt: stamp,
      contactEmail: 'buyer@example.test',
      contactPhone: '+919876543210',
      total: 1350,
      subtotal: 1200,
      discount: 0,
      shipping: 150,
      couponCode: null,
      deliveryMethod: 'standard',
      paymentMethod: 'cod',
      paymentStatus: 'pending',
      paymentUpdatedAt: stamp,
      status: 'confirmed',
      shipmentId: 'mock_shipment_cod',
      shipmentStatus: 'created',
      shipmentCreatedAt: stamp,
      shipmentError: null,
      courierName: 'Standard Courier',
      awbCode: 'MOCK-AWB-COD',
      trackingUrl: 'https://tracking.example.test/cod',
      shippingAddress: { fullName: 'Buyer', line1: '1 Main Road', locality: 'Central', city: 'Bengaluru', state: 'Karnataka', pincode: '560001', phone: '+919876543210' },
      items: [{ id: 'item-cod', productId: 'product-1', productName: 'Snapshot product', productSlug: 'snapshot-product', image: '/images/snapshot.webp', quantity: 2, unitPrice: 600, lineTotal: 1200 }],
    },
    {
      id: 'order-online',
      orderNumber: 'UVS-ONLINE-002',
      userId: customer.id,
      user: { name: customer.name },
      createdAt: new Date('2026-10-07T10:00:00.000Z'),
      contactEmail: 'buyer@example.test',
      contactPhone: '+919876543210',
      total: 900,
      subtotal: 900,
      discount: 0,
      shipping: 0,
      couponCode: null,
      deliveryMethod: 'express',
      paymentMethod: 'online',
      paymentStatus: 'processing',
      paymentUpdatedAt: stamp,
      paymentExpiresAt: new Date('2026-10-09T10:00:00.000Z'),
      status: 'pending',
      shipmentId: null,
      shipmentStatus: null,
      shipmentCreatedAt: null,
      shipmentError: null,
      courierName: null,
      awbCode: null,
      trackingUrl: null,
      shippingAddress: { fullName: 'Buyer', line1: '1 Main Road', city: 'Bengaluru', state: 'Karnataka', pincode: '560001' },
      items: [],
    },
  ]
  const sessions = new Map([
    [hashToken(adminToken), { id: 'session-admin-orders', userId: admin.id, expiresAt: new Date(Date.now() + 60_000), revokedAt: null, user: admin }],
    [hashToken(customerToken), { id: 'session-customer-orders', userId: customer.id, expiresAt: new Date(Date.now() + 60_000), revokedAt: null, user: customer }],
  ])
  const matches = (order, where = {}) => {
    if (where.status && order.status !== where.status) return false
    if (where.paymentStatus && order.paymentStatus !== where.paymentStatus) return false
    if (where.paymentMethod && order.paymentMethod !== where.paymentMethod) return false
    if (where.shipmentStatus && order.shipmentStatus !== where.shipmentStatus) return false
    if (where.userId && order.userId !== where.userId) return false
    if (where.createdAt?.gte && order.createdAt < where.createdAt.gte) return false
    if (where.createdAt?.lt && order.createdAt >= where.createdAt.lt) return false
    if (where.OR && !where.OR.some((condition) => {
      if (condition.orderNumber) return order.orderNumber.toLowerCase().includes(condition.orderNumber.contains.toLowerCase())
      if (condition.contactEmail) return order.contactEmail.toLowerCase().includes(condition.contactEmail.contains.toLowerCase())
      if (condition.user) return order.user.name.toLowerCase().includes(condition.user.name.contains.toLowerCase())
      return false
    })) return false
    return true
  }
  const prisma = {
    order: {
      findMany: async ({ where = {}, skip = 0, take = orders.length } = {}) => orders.filter((order) => matches(order, where)).slice(skip, skip + take),
      count: async ({ where = {} } = {}) => orders.filter((order) => matches(order, where)).length,
      findUnique: async ({ where }) => orders.find((order) => order.id === where.id) || null,
      updateMany: async ({ where, data }) => {
        const order = orders.find((item) => item.id === where.id && item.status === where.status)
        if (!order) return { count: 0 }
        Object.assign(order, data)
        return { count: 1 }
      },
    },
    authSession: {
      findUnique: async ({ where }) => sessions.get(where.tokenHash) || null,
      updateMany: async () => ({ count: 1 }),
    },
    orderCancellationRequest: { findMany: async () => [] },
    returnRequest: { findMany: async () => [] },
    refundReview: { findMany: async () => [] },
  }
  prisma.$transaction = async (operation) => operation({
    ...prisma,
    $queryRaw: async () => [],
  })
  const app = express()
  app.use(express.json())
  app.use('/api/admin', createAuthMiddleware(prisma), createAdminMiddleware(), createAdminRouter({ prisma }), createAdminOrderRouter({ prisma }))
  app.use((error, _request, response, _next) => response.status(error.status || (error.name === 'ZodError' ? 400 : 500)).json({ error: { message: error.message } }))
  const server = createServer(app)
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())))
  return { baseUrl: `http://127.0.0.1:${address.port}/api/admin`, adminToken, customerToken, orders }
}

test('admin orders API protects every operation, filters data, returns safe details, and limits status transitions', async (t) => {
  const api = await startOrderAdminApi(t)
  const ordersUrl = `${api.baseUrl}/orders`
  const anonymousRequests = [
    [ordersUrl, {}],
    [`${ordersUrl}/order-cod`, {}],
    [`${ordersUrl}/order-cod/status`, { method: 'PATCH', body: JSON.stringify({ status: 'processing' }) }],
  ]
  for (const [url, options] of anonymousRequests) {
    assert.equal((await fetch(url, options)).status, 401)
    assert.equal((await fetch(url, { ...options, headers: bearer(api.customerToken) })).status, 403)
  }

  const headers = { ...bearer(api.adminToken), 'Content-Type': 'application/json' }
  const invoiceUrl = `${ordersUrl}/order-cod/invoice`
  assert.equal((await fetch(invoiceUrl)).status, 401)
  assert.equal((await fetch(invoiceUrl, { headers: bearer(api.customerToken) })).status, 403)
  const invoiceResponse = await fetch(invoiceUrl, { headers: bearer(api.adminToken) })
  assert.equal(invoiceResponse.status, 200)
  assert.equal(invoiceResponse.headers.get('content-type'), 'application/pdf')
  assert.match(invoiceResponse.headers.get('content-disposition'), /UVS-Prime-Invoice-UVS-COD-001\.pdf/)
  assert.match(Buffer.from(await invoiceResponse.arrayBuffer()).toString('ascii', 0, 8), /^%PDF-/)

  const lifecycleQueueUrl = `${ordersUrl}/lifecycle-requests`
  assert.equal((await fetch(lifecycleQueueUrl)).status, 401)
  assert.equal((await fetch(lifecycleQueueUrl, { headers: bearer(api.customerToken) })).status, 403)
  assert.deepEqual((await (await fetch(lifecycleQueueUrl, { headers })).json()).data, {
    cancellations: [],
    returns: [],
    refunds: [],
  })

  const list = await fetch(`${ordersUrl}?q=buyer&paymentStatus=pending&paymentMethod=cod&shipmentStatus=created&page=1&limit=1`, { headers })
  assert.equal(list.status, 200)
  const listed = (await list.json()).data
  assert.equal(listed.items.length, 1)
  assert.equal(listed.items[0].orderNumber, 'UVS-COD-001')
  assert.deepEqual(listed.pagination, { page: 1, limit: 1, total: 1, pages: 1 })
  assert.equal('passwordHash' in listed.items[0], false)

  const onlineList = await fetch(`${ordersUrl}?paymentMethod=online&paymentStatus=processing`, { headers })
  assert.equal((await onlineList.json()).data.items[0].paymentStatus, 'processing')
  const byOrderNumber = await fetch(`${ordersUrl}?q=ONLINE-002`, { headers })
  assert.equal((await byOrderNumber.json()).data.items[0].id, 'order-online')
  const dateFilter = await fetch(`${ordersUrl}?from=2026-10-08&to=2026-10-08`, { headers })
  assert.equal((await dateFilter.json()).data.pagination.total, 1)
  assert.equal((await fetch(`${ordersUrl}?from=2026-10-09&to=2026-10-08`, { headers })).status, 400)

  const detailResponse = await fetch(`${ordersUrl}/order-cod`, { headers })
  assert.equal(detailResponse.status, 200)
  const detail = (await detailResponse.json()).data
  assert.equal(detail.paymentMethod, 'cod')
  assert.equal(detail.paymentStatus, 'pending')
  assert.equal(detail.currency, 'INR')
  assert.equal(detail.items[0].unitPrice, 600)
  assert.equal(detail.items[0].lineTotal, 1200)
  assert.equal(detail.shippingAddress.line1, '1 Main Road')
  assert.equal(detail.shipment.awbCode, 'MOCK-AWB-COD')
  assert.equal(detail.shipment.trackingUrl, 'https://tracking.example.test/cod')
  assert.equal(JSON.stringify(detail).includes('password'), false)
  assert.equal(JSON.stringify(detail).includes('gatewayOrderId'), false)

  const onlineDetail = await fetch(`${ordersUrl}/order-online`, { headers })
  const onlineData = (await onlineDetail.json()).data
  assert.equal(onlineData.paymentMethod, 'online')
  assert.equal(onlineData.paymentStatus, 'processing')
  assert.equal(onlineData.shipment.status, null)

  api.orders[0].cancellationRequest = { status: 'requested' }
  const pendingCancellation = await fetch(`${ordersUrl}/order-cod/status`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify({ status: 'processing' }),
  })
  assert.equal(pendingCancellation.status, 409)
  delete api.orders[0].cancellationRequest
  const validUpdate = await fetch(`${ordersUrl}/order-cod/status`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify({ status: 'processing' }),
  })
  assert.equal(validUpdate.status, 200)
  assert.equal((await validUpdate.json()).data.status, 'processing')
  assert.equal(api.orders[0].paymentStatus, 'pending')
  assert.equal(api.orders[0].total, 1350)
  const unsupportedTransition = await fetch(`${ordersUrl}/order-cod/status`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify({ status: 'confirmed' }),
  })
  assert.equal(unsupportedTransition.status, 400)
  const invalidTransition = await fetch(`${ordersUrl}/order-online/status`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify({ status: 'processing' }),
  })
  assert.equal(invalidTransition.status, 409)
  const paymentMutation = await fetch(`${ordersUrl}/order-online/status`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify({ status: 'processing', paymentStatus: 'paid' }),
  })
  assert.equal(paymentMutation.status, 400)
})
