import 'dotenv/config'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { randomUUID } from 'node:crypto'
import express from 'express'
import test from 'node:test'
import { createSession } from './auth.js'
import { prisma } from './db.js'
import { router } from './routes.js'
import { installCheckoutShippingFixture, isIsolatedCheckoutDatabase } from './test-support/checkout-shipping-fixture.js'

process.env.AUTH_JWT_SECRET ||= 'auth-test-signing-secret-32-bytes-minimum'

test('order lifecycle uses server data, reserves stock, scopes reads, and is idempotent', {
  skip: !isIsolatedCheckoutDatabase() && 'Requires a dedicated isolated checkout test database',
}, async (context) => {
  await installCheckoutShippingFixture(context, prisma)
  const nonce = randomUUID()
  const originalCodSetting = process.env.COD_ENABLED
  const paymentConfigurationKeys = [
    'PAYMENT_MODE',
    'RAZORPAY_ENV',
    'RAZORPAY_CAPTURE_MODE',
    'RAZORPAY_TEST_KEY_ID',
    'RAZORPAY_TEST_KEY_SECRET',
    'RAZORPAY_TEST_WEBHOOK_SECRET',
    'RAZORPAY_LIVE_KEY_ID',
    'RAZORPAY_LIVE_KEY_SECRET',
    'RAZORPAY_LIVE_WEBHOOK_SECRET',
    'RAZORPAY_KEY_ID',
    'RAZORPAY_KEY_SECRET',
    'RAZORPAY_WEBHOOK_SECRET',
  ]
  const originalPaymentConfiguration = Object.fromEntries(
    paymentConfigurationKeys.map((key) => [key, process.env[key]]),
  )
  process.env.COD_ENABLED = 'true'
  process.env.PAYMENT_MODE = 'razorpay'
  for (const key of paymentConfigurationKeys) {
    if (key !== 'PAYMENT_MODE') delete process.env[key]
  }
  const email = `order-test-${nonce}@example.test`
  const otherEmail = `order-other-${nonce}@example.test`
  const slug = `order-test-${nonce}`
  let user
  let otherUser
  let product
  let unavailableProduct
  let cartId
  let address
  let baseUrl

  const app = express()
  app.use(express.json())
  app.use('/api', router)
  app.use((error, _request, response, _next) => {
    const status = error.code === 'P2002' ? 409 : error.name === 'ZodError' ? 400 : error.status || 500
    response.status(status).json({ error: { message: status >= 500 ? 'Something went wrong.' : error.message } })
  })
  const server = createServer(app)
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  baseUrl = `http://127.0.0.1:${server.address().port}/api`
  context.after(async () => {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()))
    // The disposable database is removed as a whole after testing. Stock history is immutable.
    if (originalCodSetting === undefined) delete process.env.COD_ENABLED
    else process.env.COD_ENABLED = originalCodSetting
    for (const [key, value] of Object.entries(originalPaymentConfiguration)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  })

  user = await prisma.user.create({
    data: { name: 'Order Integration Test', email, passwordHash: 'test-only-placeholder' },
  })
  otherUser = await prisma.user.create({
    data: { name: 'Other Order Test', email: otherEmail, passwordHash: 'test-only-placeholder' },
  })
  const token = (await createSession(prisma, user.id)).token
  const otherToken = (await createSession(prisma, otherUser.id)).token
  product = await prisma.product.create({
    data: {
      slug,
      name: 'Temporary Order Test Product',
      description: 'Created and removed by the order service test.',
      image: 'https://example.invalid/order-test.png',
      price: 100,
      gstRate: 18,
      stock: 10,
      isActive: true,
    },
  })
  unavailableProduct = await prisma.product.create({
    data: {
      slug: `${slug}-inactive`,
      name: 'Temporary Inactive Order Test Product',
      description: 'Created and removed by the order service test.',
      image: 'https://example.invalid/order-test-inactive.png',
      price: 100,
      stock: 10,
      isActive: false,
    },
  })
  address = await prisma.address.create({
    data: {
      userId: user.id,
      fullName: 'Order Test Buyer',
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

  const requestId = randomUUID()
  const orderInput = {
    addressId: address.id,
    email,
    phone: address.phone,
    deliveryMethod: 'standard',
    paymentMethod: 'cod',
    couponCode: 'WELCOME10',
    requestId,
  }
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

  assert.equal((await request('/orders', null)).status, 401)
  assert.equal((await request('/addresses', null)).status, 401)
  assert.equal((await request('/auth/me', null)).status, 401)

  const addressList = await request('/addresses')
  assert.equal(addressList.status, 200)
  assert.equal(addressList.payload.data.length, 1)
  assert.equal(addressList.payload.data[0].id, address.id)
  assert.equal(addressList.payload.data[0].isDefault, true)
  assert.equal(Object.hasOwn(addressList.payload.data[0], 'userId'), false)
  assert.deepEqual((await request('/addresses', otherToken)).payload.data, [])

  const extraAddressInput = {
    fullName: 'Second Order Test Buyer',
    phone: '+919876543210',
    line1: '34 Temporary Test Road',
    locality: 'Another Test Locality',
    city: 'Test City',
    state: 'Test State',
    pincode: '560002',
    landmark: null,
    isDefault: false,
  }
  assert.equal((await request('/addresses', token, 'POST', { ...extraAddressInput, userId: otherUser.id })).status, 400)
  const createdAddress = await request('/addresses', token, 'POST', extraAddressInput)
  assert.equal(createdAddress.status, 201)
  assert.equal(Object.hasOwn(createdAddress.payload.data, 'userId'), false)
  const addressId = createdAddress.payload.data.id
  const updatedAddress = await request(`/addresses/${addressId}`, token, 'PUT', { ...extraAddressInput, locality: 'Updated Test Locality' })
  assert.equal(updatedAddress.status, 200)
  assert.equal(updatedAddress.payload.data.locality, 'Updated Test Locality')
  assert.equal((await request(`/addresses/${addressId}`, otherToken, 'PUT', extraAddressInput)).status, 404)
  assert.equal((await request(`/addresses/${addressId}`, otherToken, 'PATCH', { city: 'Private update' })).status, 404)
  assert.equal((await request(`/addresses/${addressId}`, otherToken, 'DELETE')).status, 404)
  assert.equal((await request(`/addresses/${addressId}/default`, otherToken, 'POST', {})).status, 404)
  assert.equal((await request('/addresses/not-a-real-address', token, 'PUT', extraAddressInput)).status, 404)
  assert.equal((await request('/addresses/not-a-real-address', token, 'DELETE')).status, 404)
  assert.equal((await request('/addresses/not-a-real-address/default', token, 'POST', {})).status, 404)
  assert.equal((await request(`/addresses/${addressId}/default`, token, 'POST', {})).status, 200)
  assert.equal(await prisma.address.count({ where: { userId: user.id, isDefault: true } }), 1)
  const newDefault = await request('/addresses', token, 'POST', { ...extraAddressInput, fullName: 'Third Order Test Buyer', isDefault: true })
  assert.equal(newDefault.status, 201)
  assert.equal(await prisma.address.count({ where: { userId: user.id, isDefault: true } }), 1)
  const defaultList = await request('/addresses')
  assert.equal(defaultList.payload.data[0].id, newDefault.payload.data.id)
  assert.equal((await request(`/addresses/${newDefault.payload.data.id}`, token, 'DELETE')).status, 204)
  assert.equal(await prisma.address.count({ where: { userId: user.id, isDefault: true } }), 1)
  assert.equal((await prisma.address.findFirst({ where: { userId: user.id, isDefault: true } })).id, address.id)
  assert.equal((await request(`/addresses/${addressId}`, token, 'DELETE')).status, 204)
  assert.equal((await prisma.address.findFirst({ where: { userId: user.id, isDefault: true } })).id, address.id)

  const options = await request('/checkout/options', null)
  assert.equal(options.status, 200)
  assert.equal(options.payload.data.onlinePaymentAvailable, false)

  const untrustedTotals = await request('/orders', token, 'POST', {
    ...orderInput,
    subtotal: 1,
    discount: 0,
    shipping: 0,
    total: 1,
  })
  assert.equal(untrustedTotals.status, 400)
  assert.equal((await prisma.cartItem.count({ where: { cartId } })), 1)

  await prisma.cartItem.create({ data: { cartId, productId: unavailableProduct.id, quantity: 1 } })
  const unavailableOrder = await request('/orders', token, 'POST', {
    ...orderInput,
    requestId: randomUUID(),
  })
  assert.equal(unavailableOrder.status, 409)
  assert.equal(await prisma.cartItem.count({ where: { cartId } }), 2)
  await prisma.cartItem.deleteMany({ where: { cartId, productId: unavailableProduct.id } })

  await prisma.product.update({ where: { id: product.id }, data: { stock: 0 } })
  const outOfStockOrder = await request('/orders', token, 'POST', { ...orderInput, requestId: randomUUID() })
  assert.equal(outOfStockOrder.status, 409)
  assert.equal((await prisma.product.findUnique({ where: { id: product.id } })).stock, 0)
  assert.equal((await prisma.cartItem.findFirst({ where: { cartId } })).quantity, 2)

  await prisma.product.update({ where: { id: product.id }, data: { stock: 1 } })
  const insufficientStock = await request('/orders', token, 'POST', { ...orderInput, requestId: randomUUID() })
  assert.equal(insufficientStock.status, 409)
  assert.equal((await prisma.cartItem.findFirst({ where: { cartId } })).quantity, 2)
  await prisma.product.update({ where: { id: product.id }, data: { stock: 10 } })

  const online = await request('/orders', token, 'POST', {
    ...orderInput,
    paymentMethod: 'online',
    requestId: randomUUID(),
  })
  assert.equal(online.status, 503)
  assert.equal((await prisma.cartItem.count({ where: { cartId } })), 1)

  const createAttempts = await Promise.all([
    request('/orders', token, 'POST', orderInput),
    request('/orders', token, 'POST', orderInput),
  ])
  const created = createAttempts.find((result) => result.status === 201)
  const duplicateResponse = createAttempts.find((result) => result.status === 200)
  assert.ok(created, JSON.stringify(createAttempts.map(({ status, payload }) => ({ status, error: payload?.error?.message }))))
  assert.ok(duplicateResponse)
  const order = created.payload.data.order
  assert.equal(duplicateResponse.payload.data.order.id, order.id)
  assert.equal(order.subtotal, '200')
  assert.equal(order.discount, '20')
  assert.equal(Number(order.total), Number(order.subtotal) - Number(order.discount) + Number(order.shipping) + Number(order.codFee))
  assert.equal(order.items[0].gstRate, 18)
  assert.equal(order.items[0].taxableValue, '169.49')
  assert.equal(order.items[0].gstAmount, '30.51')
  assert.equal(Number(order.codFee) >= 0, true)
  assert.equal(order.status, 'confirmed')
  assert.equal(order.paymentStatus, 'pending')
  assert.deepEqual(order.items.map((item) => ({
    productName: item.productName,
    productSlug: item.productSlug,
    unitPrice: Number(item.unitPrice),
    quantity: item.quantity,
    lineTotal: Number(item.lineTotal),
  })), [{
    productName: product.name,
    productSlug: product.slug,
    unitPrice: 100,
    quantity: 2,
    lineTotal: 200,
  }])
  assert.equal(order.shippingAddress.pincode, address.pincode)
  assert.equal(await prisma.product.findUnique({ where: { id: product.id } }).then((row) => row.stock), 8)
  assert.equal(await prisma.cartItem.count({ where: { cartId } }), 0)

  const duplicateReplay = await request('/orders', token, 'POST', orderInput)
  assert.equal(duplicateReplay.status, 200)
  assert.equal(duplicateReplay.payload.data.order.id, order.id)
  assert.equal(await prisma.product.findUnique({ where: { id: product.id } }).then((row) => row.stock), 8)

  const emptyCart = await request('/orders', token, 'POST', { ...orderInput, requestId: randomUUID() })
  assert.equal(emptyCart.status, 400)

  const list = await request('/orders')
  assert.equal(list.status, 200)
  assert.equal(list.payload.data.some((item) => item.id === order.id), true)
  const listedOrder = list.payload.data.find((item) => item.id === order.id)
  for (const privateField of ['userId', 'checkoutRequestId', 'shipmentId', 'shipmentError', 'stockReserved', 'couponUsageCounted', 'razorpayOrderId', 'razorpayPaymentId', 'paymentAttempts']) {
    assert.equal(Object.hasOwn(listedOrder, privateField), false)
  }
  assert.equal(list.payload.meta.total >= 1, true)
  const otherList = await request('/orders', otherToken)
  assert.equal(otherList.status, 200)
  assert.equal(otherList.payload.data.some((item) => item.id === order.id), false)
  assert.equal((await request(`/orders/${encodeURIComponent(order.id)}`, null)).status, 401)
  const details = await request(`/orders/${encodeURIComponent(order.id)}`)
  assert.equal(details.status, 200)
  assert.equal(details.payload.data.id, order.id)
  assert.equal(details.payload.data.items[0].productSlug, product.slug)
  assert.equal(details.payload.data.subtotal, order.subtotal)
  assert.equal(details.payload.data.total, order.total)
  assert.equal(details.payload.data.shippingAddress.phone, address.phone)
  assert.equal(details.payload.data.items[0].gstRate, 18)
  assert.equal(details.payload.data.items[0].taxableValue, '169.49')
  assert.equal(details.payload.data.items[0].gstAmount, '30.51')
  for (const privateField of ['userId', 'checkoutRequestId', 'shipmentId', 'shipmentError', 'stockReserved', 'couponUsageCounted', 'razorpayOrderId', 'razorpayPaymentId', 'paymentAttempts']) {
    assert.equal(Object.hasOwn(details.payload.data, privateField), false)
  }
  assert.equal((await request(`/orders/${encodeURIComponent(order.orderNumber)}`)).payload.data.id, order.id)
  assert.equal((await request(`/orders/${encodeURIComponent(order.id)}`, otherToken)).status, 404)
  assert.equal((await request('/orders/not-a-real-order', token)).status, 404)
  assert.equal((await request(`/orders/${encodeURIComponent(order.id)}/invoice`, null)).status, 401)
  assert.equal((await request(`/orders/${encodeURIComponent(order.id)}/invoice`, otherToken)).status, 404)
  const invoice = await fetch(`${baseUrl}/orders/${encodeURIComponent(order.id)}/invoice`, {
    headers: { Authorization: ['Bearer', token].join(' ') },
  })
  assert.equal(invoice.status, 200)
  assert.equal(invoice.headers.get('content-type'), 'application/pdf')

  await prisma.product.update({ where: { id: product.id }, data: { gstRate: 5 } })
  const afterRateChange = await request(`/orders/${encodeURIComponent(order.id)}`)
  assert.equal(afterRateChange.payload.data.items[0].gstRate, 18)
  assert.equal(afterRateChange.payload.data.items[0].taxableValue, '169.49')
  assert.equal(afterRateChange.payload.data.items[0].gstAmount, '30.51')
})
