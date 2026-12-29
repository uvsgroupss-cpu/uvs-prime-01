import assert from 'node:assert/strict'
import test from 'node:test'
import { createCheckoutController } from './controllers/checkout.controller.js'
import { createPaymentAttempt } from './controllers/order.controller.js'
import { createOrderController } from './controllers/order.controller.js'

const CONFIGURATION_KEYS = [
  'PAYMENT_MODE',
  'NODE_ENV',
  'VERCEL_ENV',
  'COD_ENABLED',
  'SHIPPING_MODE',
  'MOCK_SHIPPING_UNSERVICEABLE_PINCODES',
  'SHIPROCKET_TOKEN',
  'SHIPROCKET_PICKUP_PINCODE',
  'SHIPROCKET_API_URL',
  'SHIPROCKET_COD_SHIPMENT_ENABLED',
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

function configureRazorpayTest(context) {
  const original = Object.fromEntries(CONFIGURATION_KEYS.map((key) => [key, process.env[key]]))
  context.after(() => {
    for (const [key, value] of Object.entries(original)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  })
  for (const key of CONFIGURATION_KEYS) delete process.env[key]
  process.env.PAYMENT_MODE = 'razorpay'
  process.env.NODE_ENV = 'test'
  process.env.RAZORPAY_ENV = 'test'
  process.env.RAZORPAY_CAPTURE_MODE = 'automatic'
  process.env.COD_ENABLED = 'false'
  process.env.RAZORPAY_TEST_KEY_ID = 'rzp_test_synthetic'
  process.env.RAZORPAY_TEST_KEY_SECRET = 'synthetic-private-key'
  process.env.RAZORPAY_TEST_WEBHOOK_SECRET = 'synthetic-webhook-secret'
}

function responseStub() {
  return {
    statusCode: 200,
    status(code) {
      this.statusCode = code
      return this
    },
    json(payload) {
      this.payload = payload
      return this
    },
  }
}

function checkoutOptionsPrisma(marker, { standardFee = 99, expressFee = 199, codFee = 0 } = {}) {
  return {
    paymentDataEnvironment: { findUnique: async () => marker },
    shippingConfig: {
      findUnique: async () => ({ standardFee, expressFee, codFee }),
    },
    shippingProviderConfig: {
      findUnique: async () => ({ shiprocketEnabled: false, manualCourierEnabled: true }),
    },
    shippingPolicy: {
      findMany: async () => [{
        policyKey: 'GLOBAL',
        vendorId: null,
        status: 'ACTIVE',
        rules: [{
          regionCode: 'IN:*',
          freeShippingThreshold: 1499,
          standardFee,
          expressFee,
        }],
      }],
    },
  }
}

function configureOfflineShiprocket(context, { serviceable = true } = {}) {
  const originalFetch = globalThis.fetch
  context.after(() => { globalThis.fetch = originalFetch })
  process.env.SHIPPING_MODE = 'shiprocket'
  process.env.SHIPROCKET_TOKEN = 'offline-test-token'
  process.env.SHIPROCKET_PICKUP_PINCODE = '560001'
  process.env.SHIPROCKET_API_URL = 'https://shiprocket.example.test/v1'
  globalThis.fetch = async () => ({
    ok: true,
    status: 200,
    json: async () => ({
      data: {
        available_courier_companies: serviceable
          ? [{ courier_company_id: 7, courier_name: 'Offline test courier' }]
          : [],
      },
    }),
  })
}

function codQuotePrisma(price) {
  const client = checkoutOptionsPrisma(null, { standardFee: 0, expressFee: 0 })
  client.shippingConfig = {
    findUnique: async () => ({ standardFee: 0, expressFee: 0, codFee: 40 }),
  }
  client.shippingProviderConfig = {
    findUnique: async () => ({ shiprocketEnabled: true, manualCourierEnabled: false }),
  }
  client.cart = {
    findUnique: async () => ({
      items: [{ quantity: 1, product: { price, vendorId: null } }],
    }),
  }
  client.address = {
    findFirst: async () => ({ state: 'Karnataka', pincode: '560001' }),
  }
  return client
}

function codOrderPlacementPrisma({ standardFee = 0, state = 'Karnataka', pincode = '560001' } = {}) {
  let orderCreateCalls = 0
  const order = {
    findFirst: async () => null,
    create: async () => { orderCreateCalls += 1 },
  }
  const tx = {
    $queryRaw: async () => [],
    order,
    cart: {
      findUnique: async () => ({
        id: 'cart-1',
        items: [{
          productId: 'product-1',
          variantId: null,
          quantity: 1,
          product: {
            id: 'product-1',
            name: 'Offline COD test product',
            price: 2960.01,
            stock: 5,
            isActive: true,
            status: 'published',
            productType: 'simple',
            vendorId: null,
            gstRate: null,
            commerceMetadata: { freeDelivery: false },
          },
          variant: null,
        }],
      }),
    },
    shippingConfig: {
      findUnique: async () => ({
        standardFee,
        expressFee: 0,
        codFee: 40,
        freeThreshold: null,
      }),
    },
    shippingPolicy: {
      findMany: async () => [{
        vendorId: null,
        policyKey: 'GLOBAL',
        source: 'ADMIN',
        status: 'ACTIVE',
        rules: [{
          regionCode: 'IN:*',
          standardFee,
          expressFee: 0,
          freeShippingThreshold: null,
        }],
      }],
    },
  }
  return {
    orderCreateCalls: () => orderCreateCalls,
    prisma: {
      $transaction: async (callback) => callback(tx),
      order,
      address: {
        findFirst: async () => ({
          id: 'address-1',
          fullName: 'Offline Test Customer',
          phone: '+919876543210',
          line1: 'Test Road',
          locality: 'Test Locality',
          city: 'Test City',
          state,
          pincode,
        }),
      },
      shippingProviderConfig: {
        findUnique: async () => ({ shiprocketEnabled: true, manualCourierEnabled: false }),
      },
    },
  }
}

test('checkout options do not advertise Razorpay until the database marker matches', async (context) => {
  configureRazorpayTest(context)
  const originalCodSetting = process.env.COD_ENABLED
  process.env.COD_ENABLED = 'true'
  context.after(() => {
    if (originalCodSetting === undefined) delete process.env.COD_ENABLED
    else process.env.COD_ENABLED = originalCodSetting
  })
  const response = responseStub()
  await createCheckoutController({ prisma: checkoutOptionsPrisma(null) })
    .getCheckoutOptions({}, response)

  assert.equal(response.payload.data.onlinePaymentAvailable, false)
  assert.equal(response.payload.data.paymentMethods.includes('online'), false)
  assert.match(response.payload.data.onlinePaymentUnavailableReason, /database environment is verified/)
  assert.equal(response.payload.data.codAvailable, false)
  assert.match(response.payload.data.codUnavailableReason, /courier that can verify COD serviceability/)

  const verifiedResponse = responseStub()
  await createCheckoutController({
    prisma: checkoutOptionsPrisma({ environment: 'test' }),
  }).getCheckoutOptions({}, verifiedResponse)
  assert.equal(verifiedResponse.payload.data.onlinePaymentAvailable, true)
  assert.equal(verifiedResponse.payload.data.paymentMethods.includes('online'), true)
})

test('Razorpay Test payment initiation stops before provider access without a matching database marker', async (context) => {
  configureRazorpayTest(context)
  let providerCalls = 0
  await assert.rejects(
    createPaymentAttempt({
      id: 'test-order',
      orderNumber: 'UVS-TEST-ORDER',
      total: 1000,
    }, {
      client: {
        order: { findUnique: async () => ({ id: 'test-order', status: 'pending' }) },
        paymentDataEnvironment: { findUnique: async () => null },
      },
      createProviderOrder: async () => {
        providerCalls += 1
        throw new Error('Provider must not be called.')
      },
    }),
    { code: 'PAYMENT_DATA_ENVIRONMENT_MISMATCH' },
  )
  assert.equal(providerCalls, 0)
})

test('checkout rejects COD when only Manual Courier is configured', async (context) => {
  configureRazorpayTest(context)
  process.env.COD_ENABLED = 'true'
  process.env.SHIPPING_MODE = 'mock'
  const client = checkoutOptionsPrisma(null)
  client.cart = {
    findUnique: async () => ({
      items: [{ quantity: 1, product: { price: 100, vendorId: null } }],
    }),
  }
  client.address = {
    findFirst: async () => ({ state: 'Karnataka', pincode: '560001' }),
  }
  const response = responseStub()
  await createCheckoutController({ prisma: client }).calculateShipping({
    user: { id: 'customer-1' },
    body: { addressId: 'address-1', paymentMethod: 'cod', courierMethod: 'manual' },
  }, response)

  assert.equal(response.statusCode, 422)
  assert.match(response.payload.error.message, /unavailable for this courier or delivery PIN code/)
})

test('checkout rejects COD for vendor-supplied items without vendor shipment eligibility', async (context) => {
  configureRazorpayTest(context)
  process.env.COD_ENABLED = 'true'
  const client = checkoutOptionsPrisma(null)
  client.cart = {
    findUnique: async () => ({
      items: [{ quantity: 1, product: { price: 100, vendorId: 'vendor-1' } }],
    }),
  }
  const response = responseStub()
  await createCheckoutController({ prisma: client }).calculateShipping({
    user: { id: 'customer-1' },
    body: { paymentMethod: 'cod' },
  }, response)

  assert.equal(response.statusCode, 422)
  assert.match(response.payload.error.message, /vendor-supplied items/)
})

test('COD quote accepts a ₹3,000 final total and rejects totals above the limit', async (context) => {
  configureRazorpayTest(context)
  process.env.COD_ENABLED = 'true'
  configureOfflineShiprocket(context)
  const controller = createCheckoutController({ prisma: codQuotePrisma(2960) })
  const acceptedResponse = responseStub()
  await controller.calculateShipping({
    user: { id: 'customer-1' },
    body: { addressId: 'address-1', paymentMethod: 'cod', courierMethod: 'shiprocket' },
  }, acceptedResponse)
  assert.equal(acceptedResponse.statusCode, 200)
  assert.equal(acceptedResponse.payload.data.total, 3000)
  assert.deepEqual(acceptedResponse.payload.data.codEligibility, { eligible: true, reason: null })

  const rejectedResponse = responseStub()
  await createCheckoutController({ prisma: codQuotePrisma(2960.01) }).calculateShipping({
    user: { id: 'customer-1' },
    body: { addressId: 'address-1', paymentMethod: 'cod', courierMethod: 'shiprocket' },
  }, rejectedResponse)
  assert.equal(rejectedResponse.statusCode, 200)
  assert.equal(rejectedResponse.payload.data.total, 3000.01)
  assert.equal(rejectedResponse.payload.data.codEligibility.eligible, false)
  assert.match(rejectedResponse.payload.data.codEligibility.reason, /orders up to ₹3,000/)
})

test('COD quote rejects PINs that the courier does not report as serviceable', async (context) => {
  configureRazorpayTest(context)
  process.env.COD_ENABLED = 'true'
  configureOfflineShiprocket(context, { serviceable: false })
  const response = responseStub()
  await createCheckoutController({ prisma: codQuotePrisma(1000) }).calculateShipping({
    user: { id: 'customer-1' },
    body: { addressId: 'address-1', paymentMethod: 'cod', courierMethod: 'shiprocket' },
  }, response)

  assert.equal(response.statusCode, 422)
  assert.match(response.payload.error.message, /not available for this PIN code/)
})

test('order placement rejects COD above ₹3,000 using server-calculated product and COD fees', async (context) => {
  configureRazorpayTest(context)
  process.env.COD_ENABLED = 'true'
  process.env.SHIPPING_MODE = 'shiprocket'
  configureOfflineShiprocket(context)
  const fixture = codOrderPlacementPrisma()
  const controller = createOrderController({ prisma: fixture.prisma })

  await assert.rejects(
    controller.placeOrder({
      user: { id: 'customer-1' },
      body: {
        addressId: 'address-1',
        email: 'buyer@example.test',
        phone: '+919876543210',
        courierMethod: 'shiprocket',
        paymentMethod: 'cod',
        requestId: 'e0b15a72-8933-4f15-9b01-fb1d1b40d8dd',
      },
    }, responseStub()),
    (error) => error.status === 422
      && error.code === 'COD_ORDER_LIMIT_EXCEEDED'
      && /orders up to ₹3,000/.test(error.message),
  )

  assert.equal(fixture.orderCreateCalls(), 0)
})

test('order placement rejects COD when the server cannot calculate the regional shipping quote', async (context) => {
  configureRazorpayTest(context)
  process.env.COD_ENABLED = 'true'
  process.env.SHIPPING_MODE = 'shiprocket'
  configureOfflineShiprocket(context)
  const fixture = codOrderPlacementPrisma({
    standardFee: null,
    state: 'Tamil Nadu',
    pincode: '623707',
  })

  await assert.rejects(
    createOrderController({ prisma: fixture.prisma }).placeOrder({
      user: { id: 'customer-1' },
      body: {
        addressId: 'address-1',
        email: 'buyer@example.test',
        phone: '+919876543210',
        courierMethod: 'shiprocket',
        paymentMethod: 'cod',
        requestId: 'e0b15a72-8933-4f15-9b01-fb1d1b40d8dd',
      },
    }, responseStub()),
    (error) => error.code === 'SHIPPING_FEE_NOT_CONFIGURED'
      && error.message === 'Shipping fees are not configured for region TN.',
  )

  assert.equal(fixture.orderCreateCalls(), 0)
})

test('checkout options keep standard delivery available when express has no configured fee', async (context) => {
  configureRazorpayTest(context)
  const response = responseStub()
  await createCheckoutController({
    prisma: checkoutOptionsPrisma({ environment: 'test' }, { expressFee: null }),
  }).getCheckoutOptions({}, response)

  assert.equal(response.statusCode, 200)
  assert.deepEqual(response.payload.data.shippingMethods, ['standard'])
  assert.deepEqual(response.payload.data.shippingFees, { standard: 99, express: null })
})

test('checkout options calculate Standard and Express for the selected Tamil Nadu address', async (context) => {
  configureRazorpayTest(context)
  const client = checkoutOptionsPrisma({ environment: 'test' }, { standardFee: null, expressFee: null })
  client.cart = {
    findUnique: async () => ({
      items: [{ quantity: 1, product: { price: 500, vendorId: null, commerceMetadata: { freeDelivery: false } } }],
    }),
  }
  client.address = {
    findFirst: async ({ where }) => {
      assert.deepEqual(where, { id: 'address-tn', userId: 'customer-1' })
      return { state: 'Tamil Nadu', pincode: '623707' }
    },
  }
  client.shippingPolicy = {
    findMany: async () => [{
      policyKey: 'GLOBAL',
      vendorId: null,
      status: 'ACTIVE',
      rules: [
        { regionCode: 'IN:*', freeShippingThreshold: 1499, standardFee: 60, expressFee: 90 },
        { regionCode: 'TN', freeShippingThreshold: 899, standardFee: 40, expressFee: 70 },
      ],
    }],
  }
  const response = responseStub()
  await createCheckoutController({ prisma: client }).getCheckoutOptions({
    user: { id: 'customer-1' },
    query: { addressId: 'address-tn', pincode: '623707' },
  }, response)

  assert.equal(response.statusCode, 200)
  assert.deepEqual(response.payload.data.shippingMethods, ['standard', 'express'])
  assert.deepEqual(response.payload.data.shippingFees, { standard: 40, express: 70 })
  assert.equal(response.payload.data.freeShippingThreshold, 899)
})

test('checkout options keep COD unavailable when its configured fee is missing', async (context) => {
  configureRazorpayTest(context)
  process.env.COD_ENABLED = 'true'
  const response = responseStub()
  await createCheckoutController({
    prisma: checkoutOptionsPrisma({ environment: 'test' }, { codFee: null }),
  }).getCheckoutOptions({}, response)

  assert.equal(response.payload.data.codAvailable, false)
  assert.equal(response.payload.data.codUnavailableReason, 'Cash on Delivery is unavailable because its fee is not configured.')
})

test('checkout options keep payment readiness separate when delivery fees are missing', async (context) => {
  configureRazorpayTest(context)
  process.env.VERCEL_ENV = 'preview'
  const response = responseStub()

  await createCheckoutController({
    prisma: checkoutOptionsPrisma({ environment: 'test' }, { standardFee: null, expressFee: null }),
  }).getCheckoutOptions({}, response)

  assert.equal(response.statusCode, 200)
  assert.equal(response.payload.data.onlinePaymentAvailable, true)
  assert.equal(response.payload.data.razorpayTestModeReady, true)
  assert.deepEqual(response.payload.data.paymentMethods, ['online'])
  assert.deepEqual(response.payload.data.shippingMethods, [])
  assert.deepEqual(response.payload.data.courierMethods, [])
  assert.deepEqual(response.payload.data.shippingFees, { standard: null, express: null })
  assert.match(response.payload.data.shippingConfigurationError, /IN:\*/)
})

test('order creation checks the environment marker before touching checkout data', async (context) => {
  configureRazorpayTest(context)
  let orderReads = 0
  const controller = createOrderController({
    prisma: {
      paymentDataEnvironment: { findUnique: async () => null },
      order: { findFirst: async () => { orderReads += 1; return null } },
    },
  })

  await assert.rejects(
    controller.placeOrder({
      user: { id: 'customer-1' },
      body: {
        addressId: 'address-1',
        email: 'buyer@example.test',
        phone: '9876543210',
        paymentMethod: 'online',
        requestId: '95e46be8-2c88-4824-8b2f-92e55721ca31',
      },
    }, responseStub()),
    (error) => error.code === 'PAYMENT_DATA_ENVIRONMENT_MISMATCH',
  )
  assert.equal(orderReads, 0)
})

test('duplicate checkout cannot reopen an unknown payment attempt', async (context) => {
  configureRazorpayTest(context)
  const controller = createOrderController({
    prisma: {
      paymentDataEnvironment: { findUnique: async () => ({ environment: 'test' }) },
      order: {
        findFirst: async () => ({
          id: 'order-1',
          orderNumber: 'UVS-TEST',
          paymentMethod: 'online',
          paymentStatus: 'processing',
          status: 'pending',
        }),
      },
      paymentAttempt: {
        findFirst: async () => ({
          id: 'attempt-1',
          provider: 'razorpay',
          providerEnvironment: 'test',
          captureMode: 'automatic',
          gatewayOrderId: 'order_provider_unknown',
          amount: 12500,
          currency: 'INR',
          status: 'unknown',
        }),
      },
    },
  })
  const response = responseStub()
  await controller.placeOrder({
    user: { id: 'customer-1' },
    body: {
      addressId: 'address-1',
      email: 'buyer@example.test',
      phone: '9876543210',
      paymentMethod: 'online',
      requestId: '95e46be8-2c88-4824-8b2f-92e55721ca31',
    },
  }, response)

  assert.equal(response.statusCode, 409)
  assert.match(response.payload.error.message, /manual reconciliation/)
  assert.equal(response.payload.data, undefined)
})

test('same checkout request ID is rejected across payment methods (409) while separate request IDs allow COD <-> Online', async (context) => {
  configureRazorpayTest(context)
  process.env.COD_ENABLED = 'true'
  process.env.SHIPPING_MODE = 'mock'
  const orders = new Map()
  const controller = createOrderController({
    prisma: {
      paymentDataEnvironment: { findUnique: async () => ({ environment: 'test' }) },
      order: {
        findFirst: async ({ where }) => orders.get(`${where.userId}:${where.checkoutRequestId}`) || null,
      },
      paymentAttempt: {
        findFirst: async () => null,
      },
    },
  })

  // Seed an existing COD order under requestId-1
  const codRequestId = '11111111-1111-4111-8111-111111111111'
  orders.set(`customer-1:${codRequestId}`, {
    id: 'order-cod-1',
    orderNumber: 'UVS-COD-1',
    userId: 'customer-1',
    checkoutRequestId: codRequestId,
    paymentMethod: 'cod',
    courierMethod: 'shiprocket',
    paymentStatus: 'pending',
    status: 'confirmed',
    total: 500,
    items: [],
  })

  // Reusing the COD requestId for online fails with 409 (guard preserved).
  const mismatchOnline = responseStub()
  await controller.placeOrder({
    user: { id: 'customer-1' },
    body: {
      addressId: 'address-1',
      email: 'buyer@example.test',
      phone: '9876543210',
      courierMethod: 'shiprocket',
      paymentMethod: 'online',
      requestId: codRequestId,
    },
  }, mismatchOnline)
  assert.equal(mismatchOnline.statusCode, 409)
  assert.match(mismatchOnline.payload.error.message, /different payment method/)

  // Double-submitting the SAME COD requestId returns the existing single COD order.
  const duplicateCod = responseStub()
  await controller.placeOrder({
    user: { id: 'customer-1' },
    body: {
      addressId: 'address-1',
      email: 'buyer@example.test',
      phone: '9876543210',
      courierMethod: 'shiprocket',
      paymentMethod: 'cod',
      requestId: codRequestId,
    },
  }, duplicateCod)
  assert.equal(duplicateCod.statusCode, 200)
  assert.equal(duplicateCod.payload.data.order.id, 'order-cod-1')

  // Seed an existing Online order under requestId-2
  const onlineRequestId = '22222222-2222-4222-8222-222222222222'
  orders.set(`customer-1:${onlineRequestId}`, {
    id: 'order-online-1',
    orderNumber: 'UVS-ONLINE-1',
    userId: 'customer-1',
    checkoutRequestId: onlineRequestId,
    paymentMethod: 'online',
    courierMethod: 'shiprocket',
    paymentStatus: 'processing',
    status: 'pending',
    total: 500,
    items: [],
  })

  // Reusing the Online requestId for COD fails with 409 (guard preserved).
  const mismatchCod = responseStub()
  await controller.placeOrder({
    user: { id: 'customer-1' },
    body: {
      addressId: 'address-1',
      email: 'buyer@example.test',
      phone: '9876543210',
      courierMethod: 'shiprocket',
      paymentMethod: 'cod',
      requestId: onlineRequestId,
    },
  }, mismatchCod)
  assert.equal(mismatchCod.statusCode, 409)
  assert.match(mismatchCod.payload.error.message, /different payment method/)
})

test('double-submit same online request ID returns existing order and retries after failed payment without duplicating', async (context) => {
  configureRazorpayTest(context)
  const onlineRequestId = '33333333-3333-4333-8333-333333333333'
  let attemptStatus = 'created'
  let orderCreates = 0
  const existingOrder = {
    id: 'order-online-retry',
    orderNumber: 'UVS-ONLINE-RETRY',
    userId: 'customer-1',
    checkoutRequestId: onlineRequestId,
    paymentMethod: 'online',
    courierMethod: 'shiprocket',
    paymentStatus: 'processing',
    status: 'pending',
    total: 4499,
    items: [],
  }
  const controller = createOrderController({
    prisma: {
      paymentDataEnvironment: { findUnique: async () => ({ environment: 'test' }) },
      order: {
        findFirst: async () => existingOrder,
        create: async () => { orderCreates += 1; throw new Error('Should not create duplicate order') },
      },
      paymentAttempt: {
        findFirst: async () => ({
          id: 'attempt-1',
          provider: 'razorpay',
          providerEnvironment: 'test',
          captureMode: 'automatic',
          gatewayOrderId: 'order_existing_rzp',
          amount: 449900,
          currency: 'INR',
          status: attemptStatus,
        }),
      },
    },
  })

  // Double-submit while attempt is still created returns the same Razorpay order payload.
  const firstRetry = responseStub()
  await controller.placeOrder({
    user: { id: 'customer-1' },
    body: {
      addressId: 'address-1',
      email: 'buyer@example.test',
      phone: '9876543210',
      courierMethod: 'shiprocket',
      paymentMethod: 'online',
      requestId: onlineRequestId,
    },
  }, firstRetry)
  assert.equal(firstRetry.statusCode, 200)
  assert.equal(firstRetry.payload.data.order.id, existingOrder.id)
  assert.equal(firstRetry.payload.data.payment.razorpayOrderId, 'order_existing_rzp')
  assert.equal(orderCreates, 0)

  // After a failed attempt, resubmitting the same requestId returns retryPayment: true without creating a second order.
  attemptStatus = 'failed'
  const retryAfterFailure = responseStub()
  await controller.placeOrder({
    user: { id: 'customer-1' },
    body: {
      addressId: 'address-1',
      email: 'buyer@example.test',
      phone: '9876543210',
      courierMethod: 'shiprocket',
      paymentMethod: 'online',
      requestId: onlineRequestId,
    },
  }, retryAfterFailure)
  assert.equal(retryAfterFailure.statusCode, 200)
  assert.equal(retryAfterFailure.payload.data.order.id, existingOrder.id)
  assert.equal(retryAfterFailure.payload.data.retryPayment, true)
  assert.equal(retryAfterFailure.payload.data.payment, null)
  assert.equal(orderCreates, 0)
})

test('definitive Razorpay rejection marks attempt failed (retryable) while true unknown locks for reconciliation', async (context) => {
  configureRazorpayTest(context)
  const makeClient = () => {
    const state = {
      order: {
        id: 'order-reject-1',
        orderNumber: 'UVS-REJECT-1',
        total: 4499,
        paymentExpiresAt: new Date(Date.now() + 30 * 60 * 1000),
        stockReservationId: 'res-1',
        status: 'pending',
        paymentStatus: 'pending',
        cancellationRequest: null,
      },
      attempts: [],
      nextId: 1,
    }
    const client = {
      state,
      $queryRaw: async () => [],
      $transaction: async (cb) => cb(client),
      paymentDataEnvironment: { findUnique: async () => ({ id: 'primary', environment: 'test' }) },
      order: {
        findUnique: async () => state.order,
        update: async ({ data }) => Object.assign(state.order, data),
      },
      paymentAttempt: {
        findFirst: async ({ where }) => state.attempts
          .filter((a) => a.orderId === where.orderId && where.status.in.includes(a.status))
          .sort((a, b) => b.createdAt - a.createdAt)[0] || null,
        create: async ({ data }) => {
          const a = { id: `att-${state.nextId++}`, createdAt: new Date(), ...data }
          state.attempts.push(a)
          return a
        },
        findUnique: async ({ where }) => state.attempts.find((a) => a.id === where.id) || null,
        update: async ({ where, data }) => {
          const a = state.attempts.find((x) => x.id === where.id)
          Object.assign(a, data)
          return a
        },
      },
    }
    return client
  }

  // Definitive 400/401 rejection marks attempt failed & order failed (retryable!).
  const rejectedClient = makeClient()
  await assert.rejects(
    createPaymentAttempt(rejectedClient.state.order, {
      client: rejectedClient,
      createProviderOrder: async () => {
        const err = new Error('The payment provider rejected this payment request.')
        err.status = 422
        err.code = 'RAZORPAY_PROVIDER_REJECTED'
        throw err
      },
    }),
    (err) => err.code === 'RAZORPAY_PROVIDER_REJECTED',
  )
  assert.equal(rejectedClient.state.attempts[0].status, 'failed')
  assert.equal(rejectedClient.state.order.paymentStatus, 'failed')

  // Fresh retry succeeds on the same order without locking.
  const retried = await createPaymentAttempt(rejectedClient.state.order, {
    client: rejectedClient,
    createProviderOrder: async () => ({
      gatewayOrder: { id: 'order_retry_ok', amount: 449900, currency: 'INR' },
      keyId: 'rzp_test_synthetic',
    }),
  })
  assert.equal(retried.attempt.status, 'created')
  assert.equal(retried.attempt.gatewayOrderId, 'order_retry_ok')

  // True unknown outcome still locks attempt as unknown and blocks retry.
  const unknownClient = makeClient()
  await assert.rejects(
    createPaymentAttempt(unknownClient.state.order, {
      client: unknownClient,
      createProviderOrder: async () => {
        const err = new Error('The payment provider outcome is uncertain.')
        err.status = 503
        err.code = 'RAZORPAY_PROVIDER_OUTCOME_UNKNOWN'
        throw err
      },
    }),
    (err) => err.code === 'RAZORPAY_PROVIDER_OUTCOME_UNKNOWN',
  )
  assert.equal(unknownClient.state.attempts[0].status, 'unknown')
  await assert.rejects(
    createPaymentAttempt(unknownClient.state.order, {
      client: unknownClient,
      createProviderOrder: async () => { throw new Error('Must not call provider for unknown attempt') },
    }),
    (err) => err.status === 409 && /manual reconciliation/.test(err.message),
  )
})


test('P2002 race and in-transaction duplicates share cancellation guards and return retryPayment/payment payloads', async (context) => {
  configureRazorpayTest(context)
  configureOfflineShiprocket(context)
  const requestId = '44444444-4444-4444-8444-444444444444'
  let attemptStatus = 'failed'
  let duplicateOrder = {
    id: 'order-race-online',
    orderNumber: 'UVS-RACE-1',
    userId: 'customer-1',
    checkoutRequestId: requestId,
    paymentMethod: 'online',
    courierMethod: 'shiprocket',
    paymentStatus: 'failed',
    status: 'pending',
    total: 999,
    items: [],
    cancellationRequest: null,
  }
  let findFirstCalls = 0
  const prisma = {
    paymentDataEnvironment: { findUnique: async () => ({ environment: 'test' }) },
    address: { findFirst: async () => ({ id: 'address-1', userId: 'customer-1', pincode: '560001', state: 'Karnataka' }) },
    order: {
      findFirst: async () => {
        findFirstCalls += 1
        return findFirstCalls === 1 ? null : duplicateOrder
      },
    },
    paymentAttempt: {
      findFirst: async () => ({
        id: 'attempt-race-1',
        provider: 'razorpay',
        providerEnvironment: 'test',
        captureMode: 'automatic',
        gatewayOrderId: 'order_race_rzp',
        amount: 99900,
        currency: 'INR',
        status: attemptStatus,
      }),
    },
    $transaction: async () => {
      const error = new Error('Unique constraint failed')
      error.code = 'P2002'
      throw error
    },
  }
  const controller = createOrderController({ prisma })
  const makeRequest = (paymentMethod = 'online') => ({
    user: { id: 'customer-1' },
    body: {
      addressId: 'address-1',
      email: 'buyer@example.test',
      phone: '9876543210',
      courierMethod: 'shiprocket',
      paymentMethod,
      requestId,
    },
  })

  // 1. P2002 race on online order with failed attempt -> retryPayment: true
  findFirstCalls = 0
  const raceFailed = responseStub()
  await controller.placeOrder(makeRequest('online'), raceFailed)
  assert.equal(raceFailed.statusCode, 200)
  assert.equal(raceFailed.payload.data.order.id, 'order-race-online')
  assert.equal(raceFailed.payload.data.retryPayment, true)
  assert.equal(raceFailed.payload.data.payment, null)

  // 2. P2002 race on online order with created attempt -> returns payment payload
  findFirstCalls = 0
  attemptStatus = 'created'
  const raceCreated = responseStub()
  await controller.placeOrder(makeRequest('online'), raceCreated)
  assert.equal(raceCreated.statusCode, 200)
  assert.equal(raceCreated.payload.data.payment.razorpayOrderId, 'order_race_rzp')

  // 3. P2002 race on online order under cancellation review -> 409
  findFirstCalls = 0
  duplicateOrder = { ...duplicateOrder, cancellationRequest: { status: 'requested' } }
  const raceCancelled = responseStub()
  await controller.placeOrder(makeRequest('online'), raceCancelled)
  assert.equal(raceCancelled.statusCode, 409)
  assert.match(raceCancelled.payload.error.message, /cancellation request/)

  // 4. In-transaction duplicate on cancelled online order -> 409
  let txFindCalls = 0
  duplicateOrder = { ...duplicateOrder, status: 'cancelled', cancellationRequest: null }
  prisma.$transaction = async (operation) => operation({
    $queryRaw: async () => [],
    order: { findFirst: async () => { txFindCalls += 1; return duplicateOrder } },
  })
  findFirstCalls = 0
  const inTxCancelled = responseStub()
  await controller.placeOrder(makeRequest('online'), inTxCancelled)
  assert.equal(txFindCalls, 1)
  assert.equal(inTxCancelled.statusCode, 409)
  assert.match(inTxCancelled.payload.error.message, /cancellation request/)

  // 5. In-transaction duplicate on COD order returns 200 without invoking createOrderShipment
  process.env.COD_ENABLED = 'true'
  duplicateOrder = {
    ...duplicateOrder,
    paymentMethod: 'cod',
    paymentStatus: 'pending',
    status: 'confirmed',
    shipmentId: null,
  }
  prisma.order.updateMany = async () => { throw new Error('Must not trigger shipment creation for duplicate COD order') }
  prisma.order.update = async () => { throw new Error('Must not update duplicate COD order') }
  prisma.vendorShipment = { upsert: async () => { throw new Error('Must not create vendor shipment for duplicate COD order') } }
  findFirstCalls = 0
  const inTxCodDup = responseStub()
  await controller.placeOrder(makeRequest('cod'), inTxCodDup)
  assert.equal(inTxCodDup.statusCode, 200)
  assert.equal(inTxCodDup.payload.data.order.id, 'order-race-online')
  assert.equal(inTxCodDup.payload.data.payment, null)
})


test('placeOrder reserves coupons atomically with conditional UPDATE checking active, expiry, and usageLimit', async (context) => {
  configureRazorpayTest(context)
  configureOfflineShiprocket(context)
  process.env.COD_ENABLED = 'true'
  const rawCalls = []
  let reserveResult = 0
  const prisma = {
    paymentDataEnvironment: { findUnique: async () => ({ environment: 'test' }) },
    address: { findFirst: async () => ({ id: 'addr-1', userId: 'customer-1', fullName: 'Buyer', phone: '9876543210', line1: 'Line 1', city: 'Bengaluru', state: 'Karnataka', pincode: '560001' }) },
    order: { findFirst: async () => null },
    shippingConfig: { findUnique: async () => ({ standardFee: 0, expressFee: 0, codFee: 0, freeThreshold: 0 }) },
    shippingProviderConfig: { findUnique: async () => ({ shiprocketEnabled: true, manualCourierEnabled: false }) },
    shippingPolicy: { findMany: async () => [{ policyKey: 'GLOBAL', vendorId: null, status: 'ACTIVE', rules: [{ regionCode: 'IN:*', freeShippingThreshold: 0, standardFee: 0, expressFee: 0 }] }] },
    $transaction: async (operation) => operation({
      $queryRaw: async () => [],
      $executeRaw: async (strings, ...values) => {
        rawCalls.push({ sql: strings.join('?'), values })
        return reserveResult
      },
      order: { findFirst: async () => null },
      cart: {
        findUnique: async () => ({
          id: 'cart-1',
          items: [{
            productId: 'p1',
            variantId: null,
            quantity: 1,
            product: { id: 'p1', name: 'Lamp', slug: 'lamp', price: 500, stock: 5, isActive: true, status: 'published', productType: 'simple', vendorId: null, gstRate: 18, commerceMetadata: {} },
            variant: null,
          }],
        }),
      },
      coupon: {
        findUnique: async () => ({
          code: 'SAVE10',
          type: 'percentage',
          value: 10,
          minOrderAmount: 0,
          maxDiscount: null,
          usageLimit: 5,
          usageCount: 4,
          expiresAt: new Date(Date.now() + 60_000),
          isActive: true,
        }),
        updateMany: async () => { throw new Error('Must not use stale coupon.updateMany') },
      },
      shippingConfig: { findUnique: async () => ({ standardFee: 0, expressFee: 0, codFee: 0, freeThreshold: 0 }) },
      shippingPolicy: { findMany: async () => [{ policyKey: 'GLOBAL', vendorId: null, status: 'ACTIVE', rules: [{ regionCode: 'IN:*', freeShippingThreshold: 0, standardFee: 0, expressFee: 0 }] }] },
    }),
  }

  const controller = createOrderController({ prisma })
  await assert.rejects(
    controller.placeOrder({
      user: { id: 'customer-1' },
      body: {
        addressId: 'addr-1',
        email: 'buyer@example.test',
        phone: '9876543210',
        courierMethod: 'shiprocket',
        paymentMethod: 'cod',
        couponCode: 'save10',
        requestId: '55555555-5555-4555-8555-555555555555',
      },
    }, responseStub()),
    (error) => error.status === 409 && /coupon/i.test(error.message),
  )

  assert.equal(rawCalls.length, 1)
  assert.match(rawCalls[0].sql, /UPDATE "Coupon"/)
  assert.match(rawCalls[0].sql, /"isActive" = true/)
  assert.match(rawCalls[0].sql, /"expiresAt" IS NULL OR "expiresAt" > statement_timestamp()/)
  assert.match(rawCalls[0].sql, /"usageLimit" IS NULL OR "usageCount" < "usageLimit"/)
  assert.deepEqual(rawCalls[0].values, ['SAVE10'])
})
