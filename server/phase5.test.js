import 'dotenv/config'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { createHmac, randomUUID } from 'node:crypto'
import { createRazorpayWebhookHandler, ingestRazorpayWebhookEvent } from './razorpay-webhook.js'
import express from 'express'
import test from 'node:test'
import { createSession } from './auth.js'
import { prisma } from './db.js'
import { router } from './routes.js'
import { runWorkerCycle } from './worker-scheduler.js'
import { releaseExpiredOnlineOrders } from './maintenance.js'
import { processPaymentOutbox } from './payment-outbox.js'
import { installCheckoutShippingFixture, isIsolatedCheckoutDatabase } from './test-support/checkout-shipping-fixture.js'

process.env.AUTH_JWT_SECRET ||= 'auth-test-signing-secret-32-bytes-minimum'

test('mock checkout verifies payment, preserves COD, and simulates shipping lifecycle without provider calls', {
  skip: !isIsolatedCheckoutDatabase() && 'Requires a dedicated isolated checkout test database',
}, async (context) => {
  const originals = Object.fromEntries([
    'PAYMENT_MODE',
    'SHIPPING_MODE',
    'COD_ENABLED',
    'MOCK_SHIPPING_UNSERVICEABLE_PINCODES',
    'EMAIL_MODE',
    'BROWSER_NOTIFICATION_MODE',
    'MOCK_COD_ENABLED',
    'MOCK_COD_MAX_ORDER_RUPEES',
  ].map((key) => [key, process.env[key]]))
  process.env.PAYMENT_MODE = 'mock'
  process.env.SHIPPING_MODE = 'mock'
  process.env.COD_ENABLED = 'true'
  process.env.MOCK_COD_ENABLED = 'false'
  process.env.EMAIL_MODE = 'mock'
  process.env.BROWSER_NOTIFICATION_MODE = 'mock'
  process.env.MOCK_SHIPPING_UNSERVICEABLE_PINCODES = '799999'
  await installCheckoutShippingFixture(context, prisma)
  process.env.SHIPPING_MODE = 'mock'
  const nonce = randomUUID()
  let user
  let otherUser
  let product
  let baseUrl
  const app = express()
  app.post('/api/webhooks/razorpay', express.raw({ type: 'application/json' }), createRazorpayWebhookHandler({
    client: prisma,
    getPaymentMode: () => 'razorpay',
    ingest: (options) => ingestRazorpayWebhookEvent({ ...options, deliverOutbox: false }),
  }))
  app.use(express.json())
  app.use('/api', router)
  app.use((error, _request, response, _next) => {
    const status = error.code === 'P2002' ? 409 : error.name === 'ZodError' ? 400 : error.status || 500
    response.status(status).json({ error: { message: status >= 500 ? 'Something went wrong.' : error.message } })
  })
  const server = createServer(app)
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  baseUrl = `http://127.0.0.1:${server.address().port}/api`
  let address
  let token
  let otherToken
  let cartId

  context.after(async () => {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()))
    // The disposable database is removed as a whole after testing. Stock history is immutable.
    for (const [key, value] of Object.entries(originals)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  })

  user = await prisma.user.create({
    data: { name: 'Mock Checkout Test', email: `phase5-${nonce}@example.test`, passwordHash: 'test-only-placeholder' },
  })
  otherUser = await prisma.user.create({
    data: { name: 'Other Mock Checkout Test', email: `phase5-other-${nonce}@example.test`, passwordHash: 'test-only-placeholder' },
  })
  token = (await createSession(prisma, user.id)).token
  otherToken = (await createSession(prisma, otherUser.id)).token
  product = await prisma.product.create({
    data: {
      slug: `phase5-${nonce}`,
      name: 'Temporary Phase 5 Test Product',
      description: 'Created and removed by the mock checkout test.',
      image: 'https://example.invalid/phase5-test.png',
      price: 100,
      stock: 20,
      isActive: true,
    },
  })
  address = await prisma.address.create({
    data: {
      userId: user.id,
      fullName: 'Mock Checkout Buyer',
      phone: '+919876543210',
      line1: '12 Temporary Test Road',
      locality: 'Test Locality',
      city: 'Test City',
      state: 'Test State',
      pincode: '560001',
      isDefault: true,
    },
  })
  const cart = await prisma.cart.create({ data: { userId: user.id } })
  cartId = cart.id
  await prisma.cartItem.create({ data: { cartId, productId: product.id, quantity: 2 } })

  async function request(path, authToken = token, method = 'GET', body) {
    const response = await fetch(`${baseUrl}${path}`, {
      method,
      headers: {
        ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    return {
      status: response.status,
      payload: response.status === 204 ? null : await response.json(),
    }
  }

  const options = await request('/checkout/options', null)
  assert.equal(options.status, 200)
  assert.equal(options.payload.data.onlinePaymentAvailable, true)
  assert.equal(options.payload.data.codAvailable, false)
  assert.match(options.payload.data.codUnavailableReason, /configured courier/i)
  assert.equal(options.payload.data.shippingServiceabilityEnabled, true)
  const rates = await request('/shipping/calculate', token, 'POST', { deliveryMethod: 'standard' })
  assert.equal(rates.status, 200, rates.payload?.error?.message)
  assert.equal(rates.payload.data.subtotal, 200)
  assert.equal(rates.payload.data.shipping, 99)
  const serviceability = await request('/shipping/serviceability?pincode=799999')
  assert.equal(serviceability.status, 200)
  assert.equal(serviceability.payload.data.serviceable, false)

  const requestId = randomUUID()
  const checkout = {
    addressId: address.id,
    email: user.email,
    phone: address.phone,
    deliveryMethod: 'standard',
    paymentMethod: 'online',
    requestId,
  }
  await prisma.address.update({ where: { id: address.id }, data: { pincode: '799999' } })
  const unserviceableOrder = await request('/orders', token, 'POST', { ...checkout, requestId: randomUUID() })
  assert.equal(unserviceableOrder.status, 422)
  assert.equal(await prisma.cartItem.count({ where: { cartId } }), 1)
  await prisma.address.update({ where: { id: address.id }, data: { pincode: '560001' } })
  const created = await request('/orders', token, 'POST', checkout)
  assert.equal(created.status, 201)
  const order = created.payload.data.order
  const initialEmailEvents = await prisma.webhookEvent.findMany({
    where: { provider: 'customer-email', eventId: { startsWith: `${order.id}:` } },
  })
  assert.deepEqual(initialEmailEvents.map((event) => event.eventType), [])
  const initialWhatsAppEvents = await prisma.webhookEvent.findMany({
    where: { provider: 'customer-whatsapp', eventId: { startsWith: `${order.id}:` } },
  })
  assert.deepEqual(initialWhatsAppEvents.map((event) => event.eventType), [])
  assert.equal((await request('/notifications', null)).status, 401)
  assert.equal((await request('/notifications')).payload.data.unreadCount, 0)
  const otherNotifications = await request('/notifications', otherToken)
  assert.deepEqual(otherNotifications.payload.data.items, [])
  assert.equal(order.total, '299')
  assert.equal(order.paymentStatus, 'processing')
  assert.equal(order.status, 'pending')
  assert.equal(created.payload.data.payment.provider, 'mock')
  assert.equal(created.payload.data.payment.amount, 29900)
  assert.equal((await request(`/orders/${order.id}/invoice`, null)).status, 401)
  assert.equal((await request(`/orders/${order.id}/invoice`, otherToken)).status, 404)
  const invoiceResponse = await fetch(`${baseUrl}/orders/${encodeURIComponent(order.id)}/invoice`, {
    headers: { Authorization: `Bearer ${token}` },
  })
  assert.equal(invoiceResponse.status, 200)
  assert.equal(invoiceResponse.headers.get('content-type'), 'application/pdf')
  assert.match(invoiceResponse.headers.get('content-disposition'), /UVS-Prime-Invoice-UVS-/)
  assert.match(Buffer.from(await invoiceResponse.arrayBuffer()).toString('ascii', 0, 8), /^%PDF-/)
  assert.equal(await prisma.product.findUnique({ where: { id: product.id } }).then((row) => row.stock), 18)
  assert.equal(await prisma.cartItem.count({ where: { cartId } }), 0)

  const duplicateCreate = await request('/orders', token, 'POST', checkout)
  assert.equal(duplicateCreate.status, 200)
  assert.equal(duplicateCreate.payload.data.order.id, order.id)
  assert.equal(duplicateCreate.payload.data.payment.attemptId, created.payload.data.payment.attemptId)
  assert.equal((await request(`/orders/${order.id}/payment/verify`, token, 'POST', {})).status, 404)
  assert.equal((await request(`/orders/${order.id}/tracking`, otherToken)).status, 404)
  assert.equal((await request(`/orders/${order.id}/payment/mock-result`, otherToken, 'POST', {
    attemptId: created.payload.data.payment.attemptId,
    outcome: 'success',
  })).status, 404)

  for (const outcome of ['invalid_response', 'invalid_signature']) {
    const invalid = await request(`/orders/${order.id}/payment/mock-result`, token, 'POST', {
      attemptId: created.payload.data.payment.attemptId,
      outcome,
    })
    assert.equal(invalid.status, 400)
    assert.equal((await prisma.order.findUnique({ where: { id: order.id } })).paymentStatus, 'processing')
  }

  const failed = await request(`/orders/${order.id}/payment/mock-result`, token, 'POST', {
    attemptId: created.payload.data.payment.attemptId,
    outcome: 'failure',
  })
  assert.equal(failed.status, 200)
  assert.equal(failed.payload.data.paymentStatus, 'failed')
  const repeatedFailure = await request(`/orders/${order.id}/payment/mock-result`, token, 'POST', {
    attemptId: created.payload.data.payment.attemptId,
    outcome: 'failure',
  })
  assert.equal(repeatedFailure.status, 409)
  assert.equal(await prisma.product.findUnique({ where: { id: product.id } }).then((row) => row.stock), 20)

  const cancelledAttempt = await request(`/orders/${order.id}/payment/retry`, token, 'POST', {})
  assert.equal(cancelledAttempt.status, 200)
  const cancelled = await request(`/orders/${order.id}/payment/mock-result`, token, 'POST', {
    attemptId: cancelledAttempt.payload.data.payment.attemptId,
    outcome: 'cancelled',
  })
  assert.equal(cancelled.status, 200)
  assert.equal(cancelled.payload.data.paymentStatus, 'cancelled')
  assert.equal(await prisma.product.findUnique({ where: { id: product.id } }).then((row) => row.stock), 20)

  const retry = await request(`/orders/${order.id}/payment/retry`, token, 'POST', {})
  assert.equal(retry.status, 200)
  const paid = await request(`/orders/${order.id}/payment/mock-result`, token, 'POST', {
    attemptId: retry.payload.data.payment.attemptId,
    outcome: 'success',
  })
  assert.equal(paid.status, 200)
  assert.equal(paid.payload.data.paymentStatus, 'paid')
  assert.equal(paid.payload.data.status, 'confirmed')
  assert.ok(paid.payload.data.shipmentStatus)
  const paidNotifications = await request('/notifications')
  const paymentNotification = paidNotifications.payload.data.items.find((item) => item.type === 'PAYMENT_SUCCESS')
  assert.ok(paymentNotification)
  assert.equal((await request(`/notifications/${paymentNotification.id}/read`, null, 'PATCH')).status, 401)
  assert.equal((await request(`/notifications/${paymentNotification.id}/read`, otherToken, 'PATCH')).status, 404)
  const firstRead = await request(`/notifications/${paymentNotification.id}/read`, token, 'PATCH')
  assert.equal(firstRead.status, 200)
  assert.ok(firstRead.payload.data.readAt)
  const repeatRead = await request(`/notifications/${paymentNotification.id}/read`, token, 'PATCH')
  assert.equal(repeatRead.payload.data.readAt, firstRead.payload.data.readAt)
  for (const privateField of ['shipmentId', 'shipmentError', 'stockReserved', 'razorpayOrderId', 'razorpayPaymentId']) {
    assert.equal(Object.hasOwn(paid.payload.data, privateField), false)
  }
  assert.match(paid.payload.data.awbCode, /^UVS-MOCK-/)
  assert.equal((await request(`/orders/${order.id}/payment/retry`, token, 'POST', {})).status, 409)
  assert.equal((await request(`/orders/${order.id}/payment/mock-result`, token, 'POST', {
    attemptId: retry.payload.data.payment.attemptId,
    outcome: 'success',
  })).status, 409)

  const tracking = await request(`/orders/${order.id}/tracking`)
  assert.equal(tracking.status, 200)
  assert.equal(tracking.payload.data.status, 'created')
  assert.equal(Object.hasOwn(tracking.payload.data, 'shipmentId'), false)
  assert.ok(tracking.payload.data.awbCode)
  assert.ok(tracking.payload.data.events.some((event) => event.status === 'created'))
  const transit = await request(`/orders/${order.id}/shipment/mock-status`, token, 'POST', { status: 'in_transit' })
  assert.equal(transit.status, 200)
  assert.equal(transit.payload.data.status, 'shipped')
  const failedShipment = await request(`/orders/${order.id}/shipment/mock-status`, token, 'POST', { status: 'failed' })
  assert.equal(failedShipment.status, 200)
  assert.equal(failedShipment.payload.data.shipmentStatus, 'failed')
  const shipmentRetry = await request(`/orders/${order.id}/shipment/retry`, token, 'POST', {})
  assert.equal(shipmentRetry.status, 200)
  assert.equal(shipmentRetry.payload.data.shipmentStatus, 'created')
  assert.ok(shipmentRetry.payload.data.awbCode)
  const finalTracking = await request(`/orders/${order.id}/tracking`)
  assert.ok(finalTracking.payload.data.events.some((event) => event.status === 'in_transit'))
  assert.ok(finalTracking.payload.data.events.some((event) => event.status === 'failed'))
  const deliveryRoute = await request(`/orders/${order.id}/shipment/mock-status`, token, 'POST', { status: 'out_for_delivery' })
  assert.equal(deliveryRoute.payload.data.status, 'shipped')
  const delivered = await request(`/orders/${order.id}/shipment/mock-status`, token, 'POST', { status: 'delivered' })
  assert.equal(delivered.payload.data.status, 'delivered')
  const repeatedDelivery = await request(`/orders/${order.id}/shipment/mock-status`, token, 'POST', { status: 'delivered' })
  assert.equal(repeatedDelivery.status, 200)
  assert.ok((await request(`/orders/${order.id}/tracking`)).payload.data.events.some((event) => event.status === 'delivered'))

  const duplicatePaidOrder = await request('/orders', token, 'POST', checkout)
  assert.equal(duplicatePaidOrder.status, 200)
  assert.equal(duplicatePaidOrder.payload.data.order.paymentStatus, 'paid')
  assert.equal(duplicatePaidOrder.payload.data.payment, null)
  assert.equal((await request(`/orders/${order.id}`, otherToken)).status, 404)
  const paidEmailEvents = await prisma.webhookEvent.findMany({
    where: { provider: 'customer-email', eventId: { startsWith: `${order.id}:` } },
  })
  assert.equal(paidEmailEvents.filter((event) => event.eventType === 'order_confirmation').length, 0)
  assert.equal(paidEmailEvents.filter((event) => event.eventType === 'payment_failure').length, 2)
  assert.equal(paidEmailEvents.filter((event) => event.eventType === 'payment_success').length, 1)
  assert.equal(paidEmailEvents.filter((event) => event.eventType === 'delivery').length, 1)
  assert.ok(paidEmailEvents.some((event) => event.eventType === 'shipment'))
  const paidWhatsAppEvents = await prisma.webhookEvent.findMany({
    where: { provider: 'customer-whatsapp', eventId: { startsWith: `${order.id}:` } },
  })
  assert.equal(paidWhatsAppEvents.filter((event) => event.eventType === 'order_confirmation').length, 0)
  assert.equal(paidWhatsAppEvents.filter((event) => event.eventType === 'payment_failure').length, 2)
  assert.equal(paidWhatsAppEvents.filter((event) => event.eventType === 'payment_success').length, 1)
  assert.equal(paidWhatsAppEvents.filter((event) => event.eventType === 'delivery').length, 1)
  assert.ok(paidWhatsAppEvents.some((event) => event.eventType === 'shipment'))

  await prisma.cartItem.create({ data: { cartId, productId: product.id, quantity: 1 } })
  process.env.SHIPPING_MODE = 'shiprocket'
  const codOrder = await request('/orders', token, 'POST', {
    ...checkout,
    paymentMethod: 'cod',
    requestId: randomUUID(),
  })
  assert.equal(codOrder.status, 201)
  assert.equal(codOrder.payload.data.order.paymentMethod, 'cod')
  assert.equal(codOrder.payload.data.order.paymentStatus, 'pending')
  assert.equal(codOrder.payload.data.order.status, 'confirmed')
  assert.ok(codOrder.payload.data.order.awbCode)
  assert.equal(await prisma.cartItem.count({ where: { cartId } }), 0)
  const codEmailEvents = await prisma.webhookEvent.findMany({
    where: {
      provider: 'customer-email',
      eventId: { startsWith: `${codOrder.payload.data.order.id}:` },
    },
  })
  assert.equal(codEmailEvents.filter((event) => event.eventType === 'cod_confirmation').length, 1)
  assert.equal(codEmailEvents.filter((event) => event.eventType === 'order_confirmation').length, 0)
  const codWhatsAppEvents = await prisma.webhookEvent.findMany({
    where: {
      provider: 'customer-whatsapp',
      eventId: { startsWith: `${codOrder.payload.data.order.id}:` },
    },
  })
  assert.equal(codWhatsAppEvents.filter((event) => event.eventType === 'cod_confirmation').length, 1)
  assert.equal(codWhatsAppEvents.filter((event) => event.eventType === 'order_confirmation').length, 0)
  process.env.SHIPPING_MODE = 'mock'
  process.env.MOCK_COD_ENABLED = 'true'
  process.env.MOCK_COD_MAX_ORDER_RUPEES = '100000'
  await prisma.product.update({ where: { id: product.id }, data: { price: 4499 } })
  await prisma.cartItem.create({ data: { cartId, productId: product.id, quantity: 1 } })
  const simulatedQuote = await request('/shipping/calculate', token, 'POST', {
    deliveryMethod: 'standard', paymentMethod: 'cod', pincode: '560001',
  })
  assert.equal(simulatedQuote.status, 200)
  assert.equal(simulatedQuote.payload.data.codEligibility.eligible, true)
  assert.ok(simulatedQuote.payload.data.total > 3000)
  const simulatedCod = await request('/orders', token, 'POST', { ...checkout, paymentMethod: 'cod', requestId: randomUUID() })
  assert.equal(simulatedCod.status, 201)
  assert.equal(simulatedCod.payload.data.order.paymentStatus, 'pending')
  assert.equal(simulatedCod.payload.data.order.status, 'confirmed')
  assert.match(simulatedCod.payload.data.order.awbCode, /^UVS-MOCK-/)
  const simulatedOrderId = simulatedCod.payload.data.order.id
  const admin = await prisma.user.create({ data: {
    name: 'Checkout Test Admin', email: `phase5-admin-${nonce}@example.test`,
    passwordHash: 'test-only-placeholder', role: 'admin',
  } })
  const adminToken = (await createSession(prisma, admin.id)).token
  assert.equal((await request(`/admin/orders/${simulatedOrderId}`, token)).status, 403)
  const adminOrder = await request(`/admin/orders/${simulatedOrderId}`, adminToken)
  assert.equal(adminOrder.status, 200)
  assert.equal(adminOrder.payload.data.paymentMethod, 'cod')
  assert.equal((await request(`/admin/orders/${simulatedOrderId}/shipping`, adminToken, 'PATCH', {
    shipmentStatus: 'delivered',
  })).status, 409)
  assert.equal((await request(`/admin/orders/${simulatedOrderId}/shipping`, adminToken, 'PATCH', {
    shipmentStatus: 'delivered', deliveryConfirmed: true,
  })).status, 409)
  assert.equal((await request(`/orders/${simulatedOrderId}/shipment/mock-status`, otherToken, 'POST', { status: 'delivered' })).status, 404)
  const codTransit = await request(`/orders/${simulatedOrderId}/shipment/mock-status`, token, 'POST', { status: 'in_transit' })
  assert.equal(codTransit.status, 200)
  assert.equal(codTransit.payload.data.status, 'shipped')
  const codDelivered = await request(`/orders/${simulatedOrderId}/shipment/mock-status`, token, 'POST', { status: 'delivered' })
  assert.equal(codDelivered.status, 200)
  assert.equal(codDelivered.payload.data.status, 'delivered')
  assert.equal(codDelivered.payload.data.paymentStatus, 'pending')
  const codTracking = await request(`/orders/${simulatedOrderId}/tracking`, token)
  assert.equal(codTracking.status, 200)
  assert.ok(codTracking.payload.data.events.some((event) => event.status === 'in_transit'))
  assert.ok(codTracking.payload.data.events.some((event) => event.status === 'delivered'))
  assert.equal((await request(`/orders/${simulatedOrderId}/tracking`, otherToken)).status, 404)
  const allNotifications = await request('/notifications')
  assert.ok(allNotifications.payload.data.items.some((notification) => notification.type === 'PAYMENT_FAILED'))
  assert.ok(allNotifications.payload.data.items.some((notification) => notification.type === 'PAYMENT_SUCCESS'))
  assert.ok(allNotifications.payload.data.items.some((notification) => notification.type === 'SHIPMENT_CREATED'))
  assert.ok(allNotifications.payload.data.items.some((notification) => notification.type === 'ORDER_DELIVERED'))
  assert.ok(allNotifications.payload.data.items.some((notification) => notification.type === 'COD_CONFIRMED'))
  const markedAll = await request('/notifications/read-all', token, 'POST', {})
  assert.equal(markedAll.status, 200)
  assert.ok(markedAll.payload.data.updated > 0)
  assert.equal((await request('/notifications')).payload.data.unreadCount, 0)
  assert.equal((await request('/notifications/read-all', token, 'POST', {})).payload.data.updated, 0)

  const initialStock = (await prisma.product.findUniqueOrThrow({ where: { id: product.id } })).stock
  await prisma.cartItem.create({ data: { cartId, productId: product.id, quantity: 1 } })
  const abandoned = await request('/orders', token, 'POST', { ...checkout, requestId: randomUUID() })
  assert.equal(abandoned.status, 201)
  const expiredId = abandoned.payload.data.order.id
  await prisma.order.update({
    where: { id: expiredId }, data: { paymentExpiresAt: new Date(Date.now() - 60_000) },
  })
  const cancellations = []
  const attemptId = abandoned.payload.data.payment.attemptId
  await prisma.paymentAttempt.update({ where: { id: attemptId }, data: { status: 'unknown' } })
  await releaseExpiredOnlineOrders({
    client: prisma, failOnError: true,
    dispatchNotifications: async (event) => cancellations.push(event.orderId),
  })
  assert.equal((await prisma.order.findUniqueOrThrow({ where: { id: expiredId } })).status, 'pending')
  await prisma.paymentAttempt.update({ where: { id: attemptId }, data: { status: 'created' } })
  for (let cycle = 0; cycle < 2; cycle += 1) {
    await runWorkerCycle({
      cleanup: (options) => releaseExpiredOnlineOrders({
        ...options, client: prisma, dispatchNotifications: async (event) => cancellations.push(event.orderId),
      }),
      processOutbox: (options) => processPaymentOutbox({ ...options, client: prisma }),
      throwOnFailure: true,
    })
  }
  assert.deepEqual(cancellations, [expiredId])
  assert.equal((await prisma.product.findUniqueOrThrow({ where: { id: product.id } })).stock, initialStock)
  assert.equal((await prisma.order.findUniqueOrThrow({ where: { id: expiredId } })).status, 'cancelled')
  assert.equal((await prisma.order.findUniqueOrThrow({ where: { id: simulatedOrderId } })).status, 'delivered')

  await context.test('signed Test webhooks confirm checkout once even without a browser callback', async (t) => {
    await prisma.cartItem.create({ data: { cartId, productId: product.id, quantity: 1 } })
    const pending = await request('/orders', token, 'POST', { ...checkout, requestId: randomUUID() })
    assert.equal(pending.status, 201)
    const orderId = pending.payload.data.order.id
    const gatewayOrderId = 'order_synthetic'
    const attempt = await prisma.paymentAttempt.update({
      where: { id: pending.payload.data.payment.attemptId },
      data: { provider: 'razorpay', providerEnvironment: 'test', captureMode: 'automatic', gatewayOrderId },
    })
    await prisma.order.update({ where: { id: orderId }, data: { razorpayOrderId: gatewayOrderId } })
    await prisma.paymentDataEnvironment.upsert({
      where: { id: 'primary' }, create: { id: 'primary', environment: 'test' }, update: { environment: 'test' },
    })
    const testSettings = {
      RAZORPAY_ENV: 'test', RAZORPAY_CAPTURE_MODE: 'automatic',
      RAZORPAY_TEST_KEY_ID: 'rzp_test_synthetic', RAZORPAY_TEST_KEY_SECRET: 'synthetic-api-secret',
      RAZORPAY_TEST_WEBHOOK_SECRET: 'synthetic-webhook-secret',
    }
    const settings = new Set([...Object.keys(testSettings), 'VERCEL_ENV',
      ...Object.keys(process.env).filter((key) => key.startsWith('RAZORPAY_'))])
    const saved = new Map([...settings].map((key) => [key, process.env[key]]))
    t.after(() => {
      for (const [key, value] of saved) {
        if (value === undefined) delete process.env[key]
        else process.env[key] = value
      }
    })
    for (const key of settings) delete process.env[key]
    Object.assign(process.env, testSettings)
    async function send(status, eventId, amount = attempt.amount) {
      const body = JSON.stringify({
        event: `payment.${status}`,
        payload: { payment: { entity: { id: 'pay_synthetic', order_id: gatewayOrderId, amount, currency: 'INR', status } } },
      })
      const signature = createHmac('sha256', process.env.RAZORPAY_TEST_WEBHOOK_SECRET).update(body).digest('hex')
      const response = await fetch(`${baseUrl}/webhooks/razorpay`, {
        method: 'POST', body,
        headers: { 'content-type': 'application/json', 'x-razorpay-event-id': eventId, 'x-razorpay-signature': signature },
      })
      assert.equal(response.status, 200)
      return (await response.json()).data
    }
    const readOrder = () => prisma.order.findUniqueOrThrow({ where: { id: orderId } })
    await send('authorized', 'test-auth')
    assert.equal((await readOrder()).paymentStatus, 'processing')
    assert.equal((await prisma.paymentAttempt.findUniqueOrThrow({ where: { id: attempt.id } })).status, 'authorized')
    await send('captured', 'test-wrong-amount', attempt.amount + 1)
    assert.equal((await readOrder()).status, 'pending')
    assert.equal(await prisma.paymentOutboxEvent.count({ where: { orderId } }), 0)
    await send('captured', 'test-capture')
    assert.equal((await readOrder()).paymentStatus, 'paid')
    assert.equal((await send('captured', 'test-capture')).duplicate, true)
    await send('captured', 'test-second-event')
    const confirmed = await readOrder()
    assert.equal(confirmed.status, 'confirmed')
    assert.equal(confirmed.paymentStatus, 'paid')
    const events = await prisma.paymentOutboxEvent.findMany({ where: { orderId } })
    assert.deepEqual(events.map((event) => event.eventType).sort(), ['payment_success_notification', 'payment_success_shipment'])
  })
})
