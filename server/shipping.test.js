import assert from 'node:assert/strict'
import test from 'node:test'
import {
  checkCourierMethods,
  checkServiceability,
  codEnabled,
  createOrderShipment,
  createShipment,
  mockCodEnabled,
  mockShippingAllowed,
  resolveCourierMethod,
  shiprocketEnabled,
  shippingAvailable,
} from './shipping.js'
import { isShipmentCancellationEvent, nextOrderStatusFromShipmentEvent } from './shipping-status.js'

test('simulated COD requires explicit local development or test opt-in', async (context) => {
  const keys = ['NODE_ENV', 'VERCEL_ENV', 'SHIPPING_MODE', 'MOCK_COD_ENABLED', 'MOCK_SHIPPING_UNSERVICEABLE_PINCODES']
  const originals = Object.fromEntries(keys.map((key) => [key, process.env[key]]))
  context.after(() => {
    for (const [key, value] of Object.entries(originals)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  })
  Object.assign(process.env, { NODE_ENV: 'test', SHIPPING_MODE: 'mock', MOCK_COD_ENABLED: 'false' })
  delete process.env.VERCEL_ENV
  delete process.env.MOCK_SHIPPING_UNSERVICEABLE_PINCODES
  const client = { shippingProviderConfig: { findUnique: async () => ({ shiprocketEnabled: true, manualCourierEnabled: false }) } }
  await assert.rejects(resolveCourierMethod({ pincode: '560001', cod: true }, { client }))
  process.env.MOCK_COD_ENABLED = 'true'
  assert.equal(mockCodEnabled(), true)
  assert.equal(await resolveCourierMethod({ pincode: '560001', cod: true }, { client }), 'shiprocket')
  process.env.MOCK_SHIPPING_UNSERVICEABLE_PINCODES = '799999'
  await assert.rejects(resolveCourierMethod({ pincode: '799999', cod: true }, { client }), { status: 422 })
  process.env.NODE_ENV = 'production'
  assert.equal(mockCodEnabled(), false)
  process.env.NODE_ENV = 'test'
  process.env.VERCEL_ENV = 'preview'
  assert.equal(mockCodEnabled(), false)
})

test('shipment webhook status mapping accepts exact provider states and protects terminal orders', () => {
  assert.equal(nextOrderStatusFromShipmentEvent('confirmed', 'Delivered'), 'delivered')
  assert.equal(nextOrderStatusFromShipmentEvent('processing', 'Out for Delivery'), 'shipped')
  assert.equal(nextOrderStatusFromShipmentEvent('processing', 'pickup_generated'), 'shipped')
  assert.equal(nextOrderStatusFromShipmentEvent('processing', 'shipment cancelled'), null)
  assert.equal(nextOrderStatusFromShipmentEvent('processing', 'RTO'), null)
  assert.equal(isShipmentCancellationEvent('shipment cancelled'), true)
  assert.equal(nextOrderStatusFromShipmentEvent('processing', 'undelivered'), null)
  assert.equal(nextOrderStatusFromShipmentEvent('processing', 'not delivered'), null)
  assert.equal(nextOrderStatusFromShipmentEvent('processing', 'delivery exception'), null)
  assert.equal(nextOrderStatusFromShipmentEvent('delivered', 'in transit'), null)
  assert.equal(nextOrderStatusFromShipmentEvent('cancelled', 'delivered'), null)
  assert.equal(nextOrderStatusFromShipmentEvent('delivered', 'delivered'), 'delivered')
})

test('COD and Shiprocket availability are backend environment controlled', () => {
  const originalCod = process.env.COD_ENABLED
  const originalEmail = process.env.SHIPROCKET_EMAIL
  const originalPassword = process.env.SHIPROCKET_PASSWORD
  const originalToken = process.env.SHIPROCKET_TOKEN
  process.env.COD_ENABLED = 'false'
  delete process.env.SHIPROCKET_EMAIL
  delete process.env.SHIPROCKET_PASSWORD
  delete process.env.SHIPROCKET_TOKEN
  assert.equal(codEnabled(), false)
  assert.equal(shiprocketEnabled(), false)
  if (originalCod === undefined) delete process.env.COD_ENABLED
  else process.env.COD_ENABLED = originalCod
  if (originalEmail !== undefined) process.env.SHIPROCKET_EMAIL = originalEmail
  if (originalPassword !== undefined) process.env.SHIPROCKET_PASSWORD = originalPassword
  if (originalToken !== undefined) process.env.SHIPROCKET_TOKEN = originalToken
})

test('Shiprocket mode does not treat an unconfigured provider as deliverable', async (context) => {
  const keys = ['SHIPPING_MODE', 'SHIPROCKET_EMAIL', 'SHIPROCKET_PASSWORD', 'SHIPROCKET_TOKEN']
  const originals = Object.fromEntries(keys.map((key) => [key, process.env[key]]))
  context.after(() => {
    for (const [key, value] of Object.entries(originals)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  })

  test('Manual Courier is available for a valid PIN when Shiprocket is unavailable and has no invented estimate', async (context) => {
    const keys = ['SHIPPING_MODE', 'NODE_ENV', 'SHIPROCKET_EMAIL', 'SHIPROCKET_PASSWORD', 'SHIPROCKET_TOKEN']
    const originals = Object.fromEntries(keys.map((key) => [key, process.env[key]]))
    context.after(() => {
      for (const [key, value] of Object.entries(originals)) {
        if (value === undefined) delete process.env[key]
        else process.env[key] = value
      }
    })
    process.env.SHIPPING_MODE = 'shiprocket'
    process.env.NODE_ENV = 'test'
    delete process.env.SHIPROCKET_EMAIL
    delete process.env.SHIPROCKET_PASSWORD
    delete process.env.SHIPROCKET_TOKEN
    const client = {
      shippingProviderConfig: {
        findUnique: async () => ({ shiprocketEnabled: true, manualCourierEnabled: true }),
      },
    }
    const options = await checkCourierMethods({ pincode: '600001' }, { client })
    assert.equal(options.serviceable, true)
    assert.deepEqual(options.options.map(({ method, serviceable }) => ({ method, serviceable })), [
      { method: 'shiprocket', serviceable: false },
      { method: 'manual', serviceable: true },
    ])
    assert.equal(options.options.find(({ method }) => method === 'manual').estimatedDeliveryDays, null)
    assert.equal(options.options.find(({ method }) => method === 'manual').supportsCod, false)
    assert.equal(await resolveCourierMethod({ pincode: '600001' }, { client }), 'manual')
    await assert.rejects(
      resolveCourierMethod({ method: 'manual', pincode: '600001', cod: true }, { client }),
      /Cash on Delivery is unavailable/,
    )
    await assert.rejects(checkCourierMethods({ pincode: '000000' }, { client }), { status: 400 })
  })

  test('Manual Courier must be explicitly enabled and cannot deliver to unsupported PIN codes', async () => {
    const client = {
      shippingProviderConfig: {
        findUnique: async () => ({ shiprocketEnabled: false, manualCourierEnabled: false }),
      },
    }
    await assert.rejects(
      resolveCourierMethod({ method: 'manual', pincode: '600001' }, { client }),
      { status: 503 },
    )
  })

  test('manual fulfillment creates one pending shipment per vendor and retries are idempotent', async () => {
    const records = new Map()
    const vendorOrders = [
      { id: 'vendor-order-a', orderId: 'order-1', vendorId: 'vendor-a', items: [{ productName: 'Item A' }] },
      { id: 'vendor-order-b', orderId: 'order-1', vendorId: 'vendor-b', items: [{ productName: 'Item B' }] },
    ]
    const order = {
      id: 'order-1',
      courierMethod: 'manual',
      paymentMethod: 'cod',
      paymentStatus: 'pending',
      status: 'confirmed',
      shipmentId: null,
      vendorOrders,
      cancellationRequest: null,
    }
    const client = {
      order: {
        findUnique: async () => order,
        updateMany: async ({ data }) => {
          Object.assign(order, data)
          return { count: 1 }
        },
      },
      vendorShipment: {
        upsert: async ({ where, create }) => {
          if (!records.has(where.vendorOrderId)) records.set(where.vendorOrderId, { id: `shipment-${where.vendorOrderId}`, ...create })
          return records.get(where.vendorOrderId)
        },
      },
    }
    await createOrderShipment(order.id, { client })
    await createOrderShipment(order.id, { client })
    assert.equal(records.size, 2)
    assert.deepEqual([...records.values()].map(({ method, status }) => ({ method, status })), [
      { method: 'manual', status: 'pending_dispatch' },
      { method: 'manual', status: 'pending_dispatch' },
    ])
  })

  test('Shiprocket creates idempotent provider shipments per vendor using only that vendor’s order items', async (context) => {
    const keys = ['SHIPPING_MODE', 'NODE_ENV']
    const originals = Object.fromEntries(keys.map((key) => [key, process.env[key]]))
    context.after(() => {
      for (const [key, value] of Object.entries(originals)) {
        if (value === undefined) delete process.env[key]
        else process.env[key] = value
      }
    })
    process.env.SHIPPING_MODE = 'mock'
    process.env.NODE_ENV = 'test'
    const records = new Map()
    const trackingEvents = []
    const vendorOrders = [
      { id: 'vendora', orderId: 'order-1', vendorId: 'vendor-a', items: [{ productName: 'Item A', productSlug: 'item-a', quantity: 1, unitPrice: 100 }] },
      { id: 'vendorb', orderId: 'order-1', vendorId: 'vendor-b', items: [{ productName: 'Item B', productSlug: 'item-b', quantity: 2, unitPrice: 50 }] },
    ]
    const order = {
      id: 'order-1',
      orderNumber: 'UVS-ORDER-1',
      courierMethod: 'shiprocket',
      paymentMethod: 'cod',
      paymentStatus: 'pending',
      status: 'confirmed',
      shipmentId: null,
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
      shippingAddress: { fullName: 'Buyer', phone: '9876543210', line1: 'Test Street', city: 'Chennai', state: 'Tamil Nadu', pincode: '600001' },
      contactEmail: 'buyer@example.test',
      subtotal: 200,
      vendorOrders,
      cancellationRequest: null,
    }
    const client = {
      order: {
        findUnique: async () => order,
        updateMany: async ({ data }) => { Object.assign(order, data); return { count: 1 } },
        update: async ({ data }) => { Object.assign(order, data); return order },
      },
      vendorShipment: {
        upsert: async ({ where, create }) => {
          if (!records.has(where.vendorOrderId)) records.set(where.vendorOrderId, { id: `shipment-${where.vendorOrderId}`, updatedAt: new Date(), ...create })
          return records.get(where.vendorOrderId)
        },
        updateMany: async ({ where, data }) => {
          const record = records.get(vendorOrders.find((vendorOrder) => `shipment-${vendorOrder.id}` === where.id)?.id)
          if (!record || record.shipmentId || !where.OR.some((condition) => condition.status === record.status)) return { count: 0 }
          Object.assign(record, data, { updatedAt: new Date() })
          return { count: 1 }
        },
        update: async ({ where, data }) => {
          const record = [...records.values()].find((shipment) => shipment.id === where.id)
          Object.assign(record, data, { updatedAt: new Date() })
          return record
        },
        findUnique: async ({ where }) => [...records.values()].find((shipment) => shipment.id === where.id) || null,
      },
      vendorShipmentTrackingEvent: {
        createMany: async ({ data }) => { trackingEvents.push(...data); return { count: data.length } },
      },
    }
    let notifications = 0
    await createOrderShipment(order.id, {
      client,
      dispatchNotifications: async () => { notifications += 1; return { email: { outcome: 'success' } } },
    })
    await createOrderShipment(order.id, {
      client,
      dispatchNotifications: async () => { notifications += 1; return { email: { outcome: 'success' } } },
    })
    assert.equal(records.size, 2)
    assert.equal(trackingEvents.length, 2)
    assert.equal(notifications, 1)
    assert.deepEqual([...records.values()].map(({ method, status, trackingNumber }) => ({ method, status, trackingNumber })), [
      { method: 'shiprocket', status: 'created', trackingNumber: 'UVS-MOCK-UVS-ORDER-1-Vvendora' },
      { method: 'shiprocket', status: 'created', trackingNumber: 'UVS-MOCK-UVS-ORDER-1-Vvendorb' },
    ])
  })

  process.env.SHIPPING_MODE = 'shiprocket'
  delete process.env.SHIPROCKET_EMAIL
  delete process.env.SHIPROCKET_PASSWORD
  delete process.env.SHIPROCKET_TOKEN

  assert.deepEqual(await checkServiceability({ pincode: '600001' }), {
    configured: false,
    serviceable: false,
    courier: null,
  })
})

test('checks serviceability and requests an AWB-backed shipment using the order snapshot', async (context) => {
  const originalFetch = globalThis.fetch
  const originals = Object.fromEntries([
    'SHIPPING_MODE',
    'SHIPROCKET_EMAIL',
    'SHIPROCKET_PASSWORD',
    'SHIPROCKET_TOKEN',
    'SHIPROCKET_PICKUP_LOCATION',
    'SHIPROCKET_PICKUP_PINCODE',
  ].map((key) => [key, process.env[key]]))
  context.after(() => {
    globalThis.fetch = originalFetch
    for (const [key, value] of Object.entries(originals)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  })
  process.env.SHIPPING_MODE = 'shiprocket'
  process.env.SHIPROCKET_EMAIL = 'test@example.invalid'
  process.env.SHIPROCKET_PASSWORD = 'not-a-real-password'
  delete process.env.SHIPROCKET_TOKEN
  process.env.SHIPROCKET_PICKUP_LOCATION = 'test-pickup'
  process.env.SHIPROCKET_PICKUP_PINCODE = '110001'
  const requests = []
  globalThis.fetch = async (url, options = {}) => {
    requests.push({ url: String(url), options })
    const payload = requests.length === 1
      ? { token: 'test-token' }
      : requests.length === 2
        ? { data: { available_courier_companies: [{ courier_company_id: 17, courier_name: 'Test Courier' }] } }
        : requests.length === 3
          ? { data: { available_courier_companies: [] } }
          : requests.length === 4
          ? { shipment_id: 456, status: 'created' }
          : { response: { data: { awb_code: 'AWB-123', courier_name: 'Test Courier', status: 'assigned' } } }
    return new Response(JSON.stringify(payload), { status: 200, headers: { 'Content-Type': 'application/json' } })
  }

  const serviceability = await checkServiceability({ pincode: '560001', cod: true })
  assert.equal(serviceability.serviceable, true)
  assert.match(requests[1].url, /delivery_postcode=560001/)
  assert.match(requests[1].url, /cod=1/)
  const unavailable = await checkServiceability({ pincode: '999999' })
  assert.equal(unavailable.serviceable, false)

  const shipment = await createShipment({
    orderNumber: 'UVS-TEST-ORDER',
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    paymentMethod: 'cod',
    contactEmail: 'buyer@example.invalid',
    subtotal: 1000,
    courierId: '17',
    courierName: 'Test Courier',
    shippingAddress: {
      fullName: 'Test Buyer',
      phone: '+919876543210',
      line1: '1 Test Street',
      locality: 'Test locality',
      city: 'Test City',
      state: 'Test State',
      pincode: '560001',
    },
    items: [{ productName: 'Sample', productSlug: 'sample', quantity: 2, unitPrice: 500 }],
  })
  assert.equal(shipment.shipmentId, '456')
  assert.equal(shipment.awbCode, 'AWB-123')
  assert.equal(shipment.courierName, 'Test Courier')
  assert.equal(requests.length, 5)
  assert.match(requests[3].url, /orders\/create\/adhoc/)
  assert.deepEqual(JSON.parse(requests[3].options.body).order_items, [{
    name: 'Sample',
    sku: 'sample',
    units: 2,
    selling_price: 500,
  }])
})

test('Shiprocket stops follow-on provider calls when the outbox lease becomes uncertain', async (context) => {
  const originalFetch = globalThis.fetch
  const keys = ['SHIPPING_MODE', 'SHIPROCKET_TOKEN', 'SHIPROCKET_PICKUP_LOCATION', 'SHIPROCKET_PICKUP_PINCODE']
  const originals = Object.fromEntries(keys.map((key) => [key, process.env[key]]))
  context.after(() => {
    globalThis.fetch = originalFetch
    for (const [key, value] of Object.entries(originals)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  })

  process.env.SHIPPING_MODE = 'shiprocket'
  process.env.SHIPROCKET_TOKEN = 'test-only-token'
  process.env.SHIPROCKET_PICKUP_LOCATION = 'test-pickup'
  process.env.SHIPROCKET_PICKUP_PINCODE = '110001'
  const requests = []
  globalThis.fetch = async (url) => {
    requests.push(String(url))
    return new Response(JSON.stringify({ shipment_id: 456 }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })
  }
  let guardCalls = 0
  const beforeProviderCall = async () => {
    guardCalls += 1
    if (guardCalls > 1) {
      throw Object.assign(new Error('lease uncertain'), { code: 'OUTBOX_LEASE_UNCERTAIN' })
    }
  }

  await assert.rejects(createShipment({
    orderNumber: 'UVS-TEST-ORDER',
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    paymentMethod: 'cod',
    contactEmail: 'buyer@example.invalid',
    subtotal: 1000,
    courierId: '17',
    courierName: 'Test Courier',
    shippingAddress: {
      fullName: 'Test Buyer',
      phone: '+919876543210',
      line1: '1 Test Street',
      locality: 'Test locality',
      city: 'Test City',
      state: 'Test State',
      pincode: '560001',
    },
    items: [{ productName: 'Sample', productSlug: 'sample', quantity: 2, unitPrice: 500 }],
  }, async () => {}, { beforeProviderCall }), (error) => error.code === 'OUTBOX_LEASE_UNCERTAIN')

  assert.equal(guardCalls, 2)
  assert.equal(requests.length, 1)
  assert.match(requests[0], /orders\/create\/adhoc/)
})

test('Shiprocket request logs omit provider exception messages', async (context) => {
  const originalFetch = globalThis.fetch
  const originalError = console.error
  const originalToken = process.env.SHIPROCKET_TOKEN
  const originalMode = process.env.SHIPPING_MODE
  const originalPickupPincode = process.env.SHIPROCKET_PICKUP_PINCODE
  const logs = []
  context.after(() => {
    globalThis.fetch = originalFetch
    console.error = originalError
    if (originalToken === undefined) delete process.env.SHIPROCKET_TOKEN
    else process.env.SHIPROCKET_TOKEN = originalToken
    if (originalMode === undefined) delete process.env.SHIPPING_MODE
    else process.env.SHIPPING_MODE = originalMode
    if (originalPickupPincode === undefined) delete process.env.SHIPROCKET_PICKUP_PINCODE
    else process.env.SHIPROCKET_PICKUP_PINCODE = originalPickupPincode
  })

  process.env.SHIPPING_MODE = 'shiprocket'
  process.env.SHIPROCKET_TOKEN = 'test-only-token'
  process.env.SHIPROCKET_PICKUP_PINCODE = '560001'
  globalThis.fetch = async () => { throw Object.assign(new Error('private provider response'), { code: 'ECONNRESET' }) }
  console.error = (...args) => logs.push(args)

  await assert.rejects(checkServiceability({ pincode: '560001' }), /temporarily unavailable/)
  assert.deepEqual(logs, [['Shiprocket request failed.', { errorCode: 'ECONNRESET' }]])
  assert.doesNotMatch(JSON.stringify(logs), /private provider response|test-only-token/)
})

test('mock shipping simulates serviceability, courier rates, shipment and AWB without network calls', async (context) => {
  const originalFetch = globalThis.fetch
  const originals = Object.fromEntries(['SHIPPING_MODE', 'MOCK_SHIPPING_UNSERVICEABLE_PINCODES', 'NODE_ENV']
    .map((key) => [key, process.env[key]]))
  context.after(() => {
    globalThis.fetch = originalFetch
    for (const [key, value] of Object.entries(originals)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  })
  process.env.SHIPPING_MODE = 'mock'
  process.env.MOCK_SHIPPING_UNSERVICEABLE_PINCODES = '999999'
  globalThis.fetch = async () => { throw new Error('Mock provider must not use the network.') }

  process.env.NODE_ENV = 'production'
  assert.equal(shippingAvailable(), false)
  await assert.rejects(createShipment({}), /disabled in production/)
  if (originals.NODE_ENV === undefined) delete process.env.NODE_ENV
  else process.env.NODE_ENV = originals.NODE_ENV

  const available = await checkServiceability({ pincode: '560001', cod: true })
  assert.equal(available.configured, true)
  assert.equal(available.serviceable, true)
  assert.equal(available.courier.rate, 99)
  assert.equal((await checkServiceability({ pincode: '999999' })).serviceable, false)

  let createdShipment
  const shipment = await createShipment({
    orderNumber: 'UVS-MOCK-SHIPMENT',
    shippingAddress: { pincode: '560001' },
    paymentMethod: 'cod',
  }, async (details) => { createdShipment = details })
  assert.equal(shipment.enabled, true)
  assert.match(shipment.shipmentId, /^mock_shipment_/)
  assert.equal(shipment.awbCode, 'UVS-MOCK-UVS-MOCK-SHIPMENT')
  assert.equal(shipment.courierName, 'Standard Courier')
  assert.deepEqual(createdShipment, { shipmentId: shipment.shipmentId, shipmentStatus: 'created' })
})

test('mock shipping is allowed in Vercel Preview only with explicit opt-in and never in Vercel Production', async (context) => {
  const keys = ['NODE_ENV', 'VERCEL_ENV', 'SHIPPING_MODE', 'ALLOW_PREVIEW_MOCK_SHIPPING']
  const originals = Object.fromEntries(keys.map((key) => [key, process.env[key]]))
  context.after(() => {
    for (const [key, value] of Object.entries(originals)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  })

  assert.equal(mockShippingAllowed({ NODE_ENV: 'development' }), true)
  assert.equal(mockShippingAllowed({ NODE_ENV: 'test' }), true)
  assert.equal(mockShippingAllowed({ NODE_ENV: 'production' }), false)
  assert.equal(mockShippingAllowed({ NODE_ENV: 'production', VERCEL_ENV: 'preview' }), false)
  assert.equal(mockShippingAllowed({ NODE_ENV: 'production', VERCEL_ENV: 'preview', ALLOW_PREVIEW_MOCK_SHIPPING: 'true' }), true)
  assert.equal(mockShippingAllowed({ NODE_ENV: 'production', VERCEL_ENV: 'production', ALLOW_PREVIEW_MOCK_SHIPPING: 'true' }), false)
  assert.equal(mockShippingAllowed({ NODE_ENV: 'development', VERCEL_ENV: 'production', ALLOW_PREVIEW_MOCK_SHIPPING: 'true' }), false)

  Object.assign(process.env, {
    NODE_ENV: 'production',
    VERCEL_ENV: 'preview',
    SHIPPING_MODE: 'mock',
  })
  delete process.env.ALLOW_PREVIEW_MOCK_SHIPPING
  assert.equal(shippingAvailable(), false)
  assert.equal((await checkServiceability({ pincode: '560001' })).configured, false)

  process.env.ALLOW_PREVIEW_MOCK_SHIPPING = 'true'
  assert.equal(shippingAvailable(), true)
  const previewCheck = await checkServiceability({ pincode: '560001', cod: false })
  assert.equal(previewCheck.configured, true)
  assert.equal(previewCheck.serviceable, true)
  assert.equal(mockCodEnabled(), false)

  process.env.VERCEL_ENV = 'production'
  assert.equal(shippingAvailable(), false)
  await assert.rejects(createShipment({}), /disabled in production/)
})

test('Shiprocket COD eligibility requires its COD serviceability response', async (context) => {
  const originalWeight = process.env.SHIPROCKET_DEFAULT_WEIGHT_KG
  context.after(() => {
    if (originalWeight === undefined) delete process.env.SHIPROCKET_DEFAULT_WEIGHT_KG
    else process.env.SHIPROCKET_DEFAULT_WEIGHT_KG = originalWeight
  })
  process.env.SHIPROCKET_DEFAULT_WEIGHT_KG = '1.25'
  const keys = ['SHIPPING_MODE', 'NODE_ENV', 'SHIPROCKET_TOKEN', 'SHIPROCKET_PICKUP_PINCODE', 'SHIPROCKET_API_URL']
  const originals = Object.fromEntries(keys.map((key) => [key, process.env[key]]))
  const originalFetch = globalThis.fetch
  let requestedUrl
  context.after(() => {
    globalThis.fetch = originalFetch
    for (const [key, value] of Object.entries(originals)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  })
  process.env.SHIPPING_MODE = 'shiprocket'
  process.env.NODE_ENV = 'test'
  process.env.SHIPROCKET_TOKEN = 'offline-test-token'
  process.env.SHIPROCKET_PICKUP_PINCODE = '560001'
  process.env.SHIPROCKET_API_URL = 'https://shiprocket.example.test/v1'
  globalThis.fetch = async (url) => {
    requestedUrl = String(url)
    return {
      ok: true,
      status: 200,
      json: async () => ({
        data: {
          available_courier_companies: [{
            courier_company_id: 7,
            courier_name: 'Offline test courier',
          }],
        },
      }),
    }
  }
  const client = {
    shippingProviderConfig: {
      findUnique: async () => ({ shiprocketEnabled: true, manualCourierEnabled: false }),
    },
  }

  const result = await checkCourierMethods({ pincode: '560001', cod: true }, { client })

  assert.equal(new URL(requestedUrl).searchParams.get('cod'), '1')
  assert.equal(new URL(requestedUrl).searchParams.get('weight'), '1.25')
  assert.equal(new URL(requestedUrl).searchParams.get('pickup_postcode'), '560001')
  assert.equal(result.options[0].serviceable, true)
  assert.equal(result.options[0].supportsCod, true)
  assert.equal(await resolveCourierMethod({ pincode: '560001', cod: true }, { client }), 'shiprocket')
  const couriers = [{ courier_company_id: 11, courier_name: 'Prepaid only', cod: 0 }]
  globalThis.fetch = async (url) => {
    requestedUrl = String(url)
    return Response.json({ data: { available_courier_companies: couriers } })
  }
  const prepaid = await checkCourierMethods({ pincode: '600001', weight: 2 }, { client })
  assert.equal(prepaid.serviceable, true)
  assert.equal(new URL(requestedUrl).searchParams.get('cod'), '0')
  assert.equal(new URL(requestedUrl).searchParams.get('weight'), '2')
  assert.equal(new URL(requestedUrl).searchParams.get('delivery_postcode'), '600001')
  for (const flag of [0, '0', false, 'false', null, 'invalid']) {
    couriers[0].cod = flag
    await assert.rejects(resolveCourierMethod({ pincode: '600001', cod: true }, { client }), { status: 422 })
  }
  couriers.push({ courier_company_id: 12, courier_name: 'COD courier', cod: 1 })
  const mixed = await checkCourierMethods({ pincode: '600001', cod: true }, { client })
  assert.equal(mixed.options[0].courier, 'COD courier')
  assert.equal(mixed.options[0].supportsCod, true)
})


test('Shiprocket vendor shipments send sub_total calculated from vendorOrder.items only', async (context) => {
  const keys = ['SHIPPING_MODE', 'NODE_ENV', 'SHIPROCKET_TOKEN', 'SHIPROCKET_PICKUP_LOCATION', 'SHIPROCKET_PICKUP_PINCODE', 'SHIPROCKET_API_URL']
  const originals = Object.fromEntries(keys.map((key) => [key, process.env[key]]))
  const originalFetch = globalThis.fetch
  context.after(() => {
    globalThis.fetch = originalFetch
    for (const [key, value] of Object.entries(originals)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  })
  process.env.SHIPPING_MODE = 'shiprocket'
  process.env.NODE_ENV = 'test'
  process.env.SHIPROCKET_TOKEN = 'test-token'
  process.env.SHIPROCKET_PICKUP_LOCATION = 'Primary'
  process.env.SHIPROCKET_PICKUP_PINCODE = '560001'
  process.env.SHIPROCKET_API_URL = 'https://shiprocket.example.test/v1'

  const createdBodies = []
  globalThis.fetch = async (url, options = {}) => {
    const target = String(url)
    if (target.includes('/courier/serviceability/')) {
      return Response.json({
        data: { available_courier_companies: [{ courier_company_id: 9, courier_name: 'FastTest' }] },
      })
    }
    if (target.includes('/orders/create/adhoc')) {
      const body = JSON.parse(options.body)
      createdBodies.push(body)
      return Response.json({ shipment_id: `sr-${createdBodies.length}` })
    }
    if (target.includes('/courier/assign/awb')) {
      return Response.json({ response: { data: { awb_code: 'AWB-TEST', courier_name: 'FastTest', status: 'created' } } })
    }
    throw new Error(`Unexpected fetch: ${target}`)
  }

  const records = new Map()
  const vendorOrders = [
    { id: 'vendora123', orderId: 'order-mv', vendorId: 'vendor-a', items: [{ productName: 'Item A', productSlug: 'item-a', quantity: 1, unitPrice: 100 }] },
    { id: 'vendorb456', orderId: 'order-mv', vendorId: 'vendor-b', items: [{ productName: 'Item B', productSlug: 'item-b', quantity: 2, unitPrice: 75, lineTotal: 150 }] },
  ]
  const order = {
    id: 'order-mv',
    orderNumber: 'UVS-MV-1',
    courierMethod: 'shiprocket',
    paymentMethod: 'online',
    paymentStatus: 'paid',
    status: 'confirmed',
    shipmentId: null,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    shippingAddress: { fullName: 'Buyer Test', phone: '9876543210', line1: 'Test Street', city: 'Chennai', state: 'Tamil Nadu', pincode: '600001' },
    contactEmail: 'buyer@example.test',
    subtotal: 250,
    vendorOrders,
    cancellationRequest: null,
  }
  const client = {
    order: {
      findUnique: async () => order,
      updateMany: async ({ data }) => { Object.assign(order, data); return { count: 1 } },
      update: async ({ data }) => { Object.assign(order, data); return order },
    },
    vendorShipment: {
      upsert: async ({ where, create }) => {
        if (!records.has(where.vendorOrderId)) records.set(where.vendorOrderId, { id: `shipment-${where.vendorOrderId}`, updatedAt: new Date(), ...create })
        return records.get(where.vendorOrderId)
      },
      updateMany: async ({ where, data }) => {
        const record = [...records.values()].find((shipment) => shipment.id === where.id)
        if (!record || record.shipmentId) return { count: 0 }
        Object.assign(record, data, { updatedAt: new Date() })
        return { count: 1 }
      },
      update: async ({ where, data }) => {
        const record = [...records.values()].find((shipment) => shipment.id === where.id)
        Object.assign(record, data, { updatedAt: new Date() })
        return record
      },
      findUnique: async ({ where }) => [...records.values()].find((shipment) => shipment.id === where.id) || null,
    },
    vendorShipmentTrackingEvent: { createMany: async () => ({ count: 1 }) },
  }

  await createOrderShipment(order.id, {
    client,
    dispatchNotifications: async () => ({ email: { outcome: 'success' } }),
  })

  assert.equal(createdBodies.length, 2)
  assert.equal(createdBodies[0].sub_total, 100)
  assert.equal(createdBodies[1].sub_total, 150)
})


test('vendor shipment partial failure records partially_created instead of overwriting progress as failed', async (context) => {
  const keys = ['SHIPPING_MODE', 'NODE_ENV', 'SHIPROCKET_TOKEN', 'SHIPROCKET_PICKUP_LOCATION', 'SHIPROCKET_PICKUP_PINCODE', 'SHIPROCKET_API_URL']
  const originals = Object.fromEntries(keys.map((key) => [key, process.env[key]]))
  const originalFetch = globalThis.fetch
  context.after(() => {
    globalThis.fetch = originalFetch
    for (const [key, value] of Object.entries(originals)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  })
  process.env.SHIPPING_MODE = 'shiprocket'
  process.env.NODE_ENV = 'test'
  process.env.SHIPROCKET_TOKEN = 'test-token'
  process.env.SHIPROCKET_PICKUP_LOCATION = 'Primary'
  process.env.SHIPROCKET_PICKUP_PINCODE = '560001'
  process.env.SHIPROCKET_API_URL = 'https://shiprocket.example.test/v1'

  let createCalls = 0
  globalThis.fetch = async (url) => {
    const target = String(url)
    if (target.includes('/courier/serviceability/')) {
      return Response.json({ data: { available_courier_companies: [{ courier_company_id: 9, courier_name: 'FastTest' }] } })
    }
    if (target.includes('/orders/create/adhoc')) {
      createCalls += 1
      if (createCalls === 1) return Response.json({ shipment_id: 'sr-vendor-a' })
      return Response.json({ message: 'error' }, { status: 500 })
    }
    if (target.includes('/courier/assign/awb')) {
      return Response.json({ response: { data: { awb_code: 'AWB-A', courier_name: 'FastTest', status: 'created' } } })
    }
    throw new Error(`Unexpected fetch: ${target}`)
  }

  const records = new Map()
  const vendorOrders = [
    { id: 'vendor-ok', orderId: 'order-partial', vendorId: 'vendor-a', items: [{ productName: 'Item A', productSlug: 'a', quantity: 1, unitPrice: 100 }] },
    { id: 'vendor-fail', orderId: 'order-partial', vendorId: 'vendor-b', items: [{ productName: 'Item B', productSlug: 'b', quantity: 1, unitPrice: 200 }] },
  ]
  const order = {
    id: 'order-partial',
    orderNumber: 'UVS-PARTIAL-1',
    courierMethod: 'shiprocket',
    paymentMethod: 'online',
    paymentStatus: 'paid',
    status: 'confirmed',
    shipmentId: null,
    shipmentStatus: null,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    shippingAddress: { fullName: 'Buyer', phone: '9876543210', line1: 'Line 1', city: 'Chennai', state: 'Tamil Nadu', pincode: '600001' },
    contactEmail: 'buyer@example.test',
    subtotal: 300,
    vendorOrders,
    cancellationRequest: null,
  }
  const client = {
    order: {
      findUnique: async () => order,
      updateMany: async ({ where, data }) => {
        if (where.status?.not === 'cancelled' && order.status === 'cancelled') return { count: 0 }
        Object.assign(order, data)
        return { count: 1 }
      },
      update: async () => { throw new Error('Should use guarded updateMany') },
    },
    vendorShipment: {
      upsert: async ({ where, create }) => {
        if (!records.has(where.vendorOrderId)) records.set(where.vendorOrderId, { id: `sh-${where.vendorOrderId}`, updatedAt: new Date(), ...create })
        return records.get(where.vendorOrderId)
      },
      updateMany: async ({ where, data }) => {
        const record = [...records.values()].find((item) => item.id === where.id)
        if (!record || record.shipmentId) return { count: 0 }
        Object.assign(record, data, { updatedAt: new Date() })
        return { count: 1 }
      },
      update: async ({ where, data }) => {
        const record = [...records.values()].find((item) => item.id === where.id)
        Object.assign(record, data, { updatedAt: new Date() })
        return record
      },
      findUnique: async ({ where }) => [...records.values()].find((item) => item.id === where.id) || null,
    },
    vendorShipmentTrackingEvent: { createMany: async () => ({ count: 1 }) },
  }

  const outcome = await createOrderShipment(order.id, { client })
  assert.deepEqual(outcome, { outcome: 'unknown' })
  assert.equal(order.shipmentStatus, 'partially_created')
  assert.match(order.shipmentError, /1 of 2 vendor shipment/)
  assert.equal(records.get('vendor-ok').status, 'created')
  assert.equal(records.get('vendor-fail').status, 'failed')
})

test('single shipment isolates notification failures and respects concurrent cancellation', async (context) => {
  const keys = ['SHIPPING_MODE', 'NODE_ENV']
  const originals = Object.fromEntries(keys.map((key) => [key, process.env[key]]))
  context.after(() => {
    for (const [key, value] of Object.entries(originals)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  })
  process.env.SHIPPING_MODE = 'mock'
  process.env.NODE_ENV = 'test'

  const order = {
    id: 'order-notif-fail',
    orderNumber: 'UVS-NOTIF-1',
    courierMethod: 'shiprocket',
    paymentMethod: 'online',
    paymentStatus: 'paid',
    status: 'confirmed',
    shipmentId: null,
    shipmentStatus: null,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    shippingAddress: { fullName: 'Buyer', phone: '9876543210', line1: 'Line 1', city: 'Chennai', state: 'Tamil Nadu', pincode: '600001' },
    contactEmail: 'buyer@example.test',
    subtotal: 100,
    items: [{ productName: 'Item', productSlug: 'item', quantity: 1, unitPrice: 100 }],
    vendorOrders: [],
    cancellationRequest: null,
  }
  let updateManyCalls = []
  const client = {
    order: {
      findUnique: async () => order,
      updateMany: async ({ where, data }) => {
        updateManyCalls.push({ where, data })
        if (where.status?.not === 'cancelled' && order.status === 'cancelled') return { count: 0 }
        Object.assign(order, data)
        return { count: 1 }
      },
      update: async () => { throw new Error('Should use guarded updateMany') },
    },
    webhookEvent: { create: async () => ({}) },
  }

  // Notification throw after shipment succeeds must NOT overwrite shipmentStatus with failed
  const result = await createOrderShipment(order.id, {
    client,
    dispatchNotifications: async () => { throw new Error('smtp down') },
  })
  assert.deepEqual(result, { outcome: 'unknown' })
  assert.equal(order.shipmentStatus, 'created')
  assert.equal(order.shipmentError, null)
  assert.ok(updateManyCalls.every(({ where }) => where.status?.not === 'cancelled'))
})
