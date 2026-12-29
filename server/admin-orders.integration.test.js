import 'dotenv/config'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { randomUUID } from 'node:crypto'
import express from 'express'
import test from 'node:test'
import { configureDisposableIntegrationDatabase } from './integration-test-safety.js'

process.env.AUTH_JWT_SECRET ||= 'auth-test-signing-secret-32-bytes-minimum'

test('admin order detail preserves COD and mock online order data without breaking customer order history', async (t) => {
  const safety = await configureDisposableIntegrationDatabase()
  if (safety.skipReason) return t.skip(safety.skipReason)
  const [{ Prisma }, { createSession }, { prisma }, { router }] = await Promise.all([
    import('@prisma/client'),
    import('./auth.js'),
    import('./db.js'),
    import('./routes.js'),
  ])
  const nonce = randomUUID()
  let admin
  let customer
  let product
  let codOrder
  let onlineOrder
  let server

  t.after(async () => {
    if (server?.listening) {
      await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()))
    }
    const orderIds = [codOrder?.id, onlineOrder?.id].filter(Boolean)
    if (orderIds.length) await prisma.order.deleteMany({ where: { id: { in: orderIds } } })
    const userIds = [admin?.id, customer?.id].filter(Boolean)
    if (userIds.length) {
      await prisma.authSession.deleteMany({ where: { userId: { in: userIds } } })
      await prisma.user.deleteMany({ where: { id: { in: userIds } } })
    }
    if (product?.id) await prisma.product.deleteMany({ where: { id: product.id } })
  })

  admin = await prisma.user.create({
    data: {
      name: 'Order API Integration Admin',
      email: `admin-orders-${nonce}@example.test`,
      passwordHash: 'integration-test-only',
      role: 'admin',
    },
  })
  customer = await prisma.user.create({
    data: {
      name: 'Order API Integration Buyer',
      email: `buyer-orders-${nonce}@example.test`,
      passwordHash: 'integration-test-only',
    },
  })
  const adminSession = await createSession(prisma, admin.id)
  const customerSession = await createSession(prisma, customer.id)
  product = await prisma.product.create({
    data: {
      name: 'Historical order item',
      slug: `historical-order-item-${nonce}`,
      description: 'Product used to verify historical order item snapshots.',
      image: '/images/historical-order.webp',
      price: 700,
      stock: 5,
    },
  })
  const baseOrder = {
    userId: customer.id,
    subtotal: 700,
    discount: 0,
    shipping: 99,
    total: 799,
    contactEmail: `order-contact-${nonce}@example.test`,
    contactPhone: '+919876543210',
    deliveryMethod: 'standard',
    shippingAddress: {
      fullName: 'Historical Recipient',
      phone: '+919876543210',
      line1: '12 Snapshot Road',
      locality: 'Old Town',
      city: 'Bengaluru',
      state: 'Karnataka',
      pincode: '560001',
      landmark: 'Near the old library',
    },
    items: {
      create: [{
        productId: product.id,
        productName: 'Name from order snapshot',
        productSlug: product.slug,
        image: '/images/order-snapshot.webp',
        unitPrice: 700,
        quantity: 1,
        lineTotal: 700,
      }],
    },
  }
  codOrder = await prisma.order.create({
    data: {
      ...baseOrder,
      orderNumber: `UVS-ADMIN-COD-${nonce}`,
      paymentMethod: 'cod',
      paymentStatus: 'pending',
      status: 'confirmed',
      shipmentId: `mock_shipment_${nonce}`,
      shipmentStatus: 'created',
      shipmentCreatedAt: new Date(),
      courierName: 'Standard Courier',
      awbCode: `MOCK-AWB-${nonce.slice(0, 8)}`,
      trackingUrl: 'https://tracking.example.test/mock',
    },
  })
  onlineOrder = await prisma.order.create({
    data: {
      ...baseOrder,
      orderNumber: `UVS-ADMIN-ONLINE-${nonce}`,
      paymentMethod: 'online',
      paymentStatus: 'processing',
      status: 'pending',
      paymentExpiresAt: new Date(Date.now() + 60 * 60 * 1000),
      paymentAttempts: {
        create: {
          gatewayOrderId: `mock_order_${nonce}`,
          amount: 79900,
          currency: 'INR',
          status: 'created',
        },
      },
    },
  })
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

  const codDetailsResponse = await fetch(`${baseUrl}/admin/orders/${codOrder.id}`, { headers: adminHeaders })
  assert.equal(codDetailsResponse.status, 200)
  const codDetails = (await codDetailsResponse.json()).data
  assert.equal(codDetails.paymentMethod, 'cod')
  assert.equal(codDetails.paymentStatus, 'pending')
  assert.equal(codDetails.items[0].name, 'Name from order snapshot')
  assert.equal(codDetails.items[0].image, '/images/order-snapshot.webp')
  assert.equal(codDetails.shippingAddress.line1, '12 Snapshot Road')
  assert.equal(codDetails.shipment.awbCode.startsWith('MOCK-AWB-'), true)
  assert.equal(JSON.stringify(codDetails).includes('gatewayOrderId'), false)
  assert.equal(JSON.stringify(codDetails).includes('passwordHash'), false)

  const onlineList = await fetch(`${baseUrl}/admin/orders?q=${encodeURIComponent(onlineOrder.orderNumber)}&paymentStatus=processing&paymentMethod=online`, { headers: adminHeaders })
  assert.equal(onlineList.status, 200)
  const onlineListData = (await onlineList.json()).data
  assert.equal(onlineListData.pagination.total, 1)
  assert.equal(onlineListData.items[0].paymentStatus, 'processing')
  const onlineDetailsResponse = await fetch(`${baseUrl}/admin/orders/${onlineOrder.id}`, { headers: adminHeaders })
  assert.equal(onlineDetailsResponse.status, 200)
  const onlineDetails = (await onlineDetailsResponse.json()).data
  assert.equal(onlineDetails.paymentStatus, 'processing')
  assert.equal(JSON.stringify(onlineDetails).includes(`mock_order_${nonce}`), false)

  const customerHistory = await fetch(`${baseUrl}/orders`, { headers: customerHeaders })
  assert.equal(customerHistory.status, 200)
  const history = (await customerHistory.json()).data
  assert.deepEqual(new Set(history.map((order) => order.id)), new Set([codOrder.id, onlineOrder.id]))
  assert.equal(history.find((order) => order.id === codOrder.id).shippingAddress.line1, '12 Snapshot Road')
})
