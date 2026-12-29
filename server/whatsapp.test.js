import assert from 'node:assert/strict'
import test from 'node:test'
import { dispatchOrderNotifications } from './order-notifications.js'
import { buildWhatsAppMessage, whatsappNotificationEvents } from './whatsapp-templates.js'
import { dispatchOrderWhatsAppNotification, maskWhatsAppPhone, sendWhatsAppNotification } from './whatsapp.js'

function withEnvironment(values, operation) {
  const previous = new Map()
  for (const [key, value] of Object.entries(values)) {
    previous.set(key, process.env[key])
    if (value === undefined) delete process.env[key]
    else process.env[key] = value
  }
  return Promise.resolve().then(operation).finally(() => {
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  })
}

function createFakeClient(order) {
  const events = new Map()
  return {
    events,
    order: { findUnique: async () => order },
    webhookEvent: {
      create: async ({ data }) => {
        const key = `${data.provider}:${data.eventId}`
        if (events.has(key)) {
          const error = new Error('Unique constraint failed')
          error.code = 'P2002'
          throw error
        }
        events.set(key, data)
        return data
      },
    },
  }
}

function sampleOrder(overrides = {}) {
  return {
    id: 'order-whatsapp-1',
    orderNumber: 'UVS-WA-101',
    total: '1499.00',
    paymentMethod: 'online',
    paymentStatus: 'processing',
    status: 'pending',
    paymentUpdatedAt: new Date('2026-10-08T10:00:00.000Z'),
    shipmentId: null,
    shipmentStatus: null,
    courierName: null,
    awbCode: null,
    trackingUrl: null,
    contactPhone: '+919876543210',
    shippingAddress: { phone: '+919876543210' },
    user: { phone: '+919876543210' },
    ...overrides,
  }
}

test('WhatsApp message builders create concise UVS Prime messages for supported lifecycle events', () => {
  const base = sampleOrder()
  const messages = Object.fromEntries(whatsappNotificationEvents.map((event) => [event, buildWhatsAppMessage(event, base)]))
  assert.match(messages.order_confirmation, /UVS Prime.*UVS-WA-101.*confirmed.*INR 1,499\.00/)
  assert.match(messages.cod_confirmation, /Cash on Delivery.*INR 1,499\.00/)
  assert.match(messages.payment_success, /Payment confirmed.*INR 1,499\.00/)
  assert.match(messages.payment_failure, /was not completed.*retry payment/)
  assert.match(buildWhatsAppMessage('shipment', {
    ...base, shipmentStatus: 'in_transit', courierName: 'Courier A', awbCode: 'AWB-123',
    trackingUrl: 'https://tracking.example.test/AWB-123',
  }), /in_transit.*Courier A.*AWB-123.*https:\/\/tracking\.example\.test/)
  assert.match(buildWhatsAppMessage('delivery', { ...base, status: 'delivered' }), /has been delivered/)
  assert.match(buildWhatsAppMessage('cancellation', { ...base, status: 'cancelled' }), /is cancelled/)
  assert.doesNotMatch(messages.cancellation, /refund/i)
  assert.throws(() => buildWhatsAppMessage('refund', base), /Unsupported/)
})

test('mock provider works without credentials, makes no network request, and logs only masked safe metadata', async () => {
  await withEnvironment({
    WHATSAPP_MODE: undefined,
    WHATSAPP_PROVIDER: undefined,
    WHATSAPP_BUSINESS_NUMBER: undefined,
    WHATSAPP_ACCESS_TOKEN: 'do-not-log-access-token',
    WHATSAPP_VERIFY_TOKEN: 'do-not-log-verify-token',
  }, async () => {
    const originalFetch = globalThis.fetch
    const originalInfo = console.info
    const logs = []
    globalThis.fetch = async () => { throw new Error('External network request must not occur') }
    console.info = (...args) => logs.push(args)
    try {
      const result = await sendWhatsAppNotification({
        event: 'order_confirmation',
        order: sampleOrder(),
      })
      assert.equal(result.provider, 'mock')
      assert.equal(result.status, 'simulated')
      assert.equal(result.channel, 'whatsapp')
      assert.equal(result.brand, 'UVS Prime')
      assert.equal(result.to, '+919876543210')
      assert.match(result.message, /UVS Prime/)
      assert.equal(maskWhatsAppPhone('+919876543210'), '********3210')
      assert.equal(JSON.stringify(logs).includes('+919876543210'), false)
      assert.equal(JSON.stringify(logs).includes('do-not-log-access-token'), false)
      assert.equal(JSON.stringify(logs).includes('do-not-log-verify-token'), false)
      assert.equal(JSON.stringify(logs).includes(result.message), false)
    } finally {
      globalThis.fetch = originalFetch
      console.info = originalInfo
    }
  })
})

test('WhatsApp dispatch is idempotent in a namespace separate from customer email', async () => {
  await withEnvironment({ WHATSAPP_MODE: 'mock' }, async () => {
    const client = createFakeClient(sampleOrder({ paymentMethod: 'cod' }))
    const first = await dispatchOrderWhatsAppNotification(
      { orderId: 'order-whatsapp-1', event: 'cod_confirmation' },
      { client, sender: async () => ({ provider: 'mock', status: 'simulated' }) },
    )
    const duplicate = await dispatchOrderWhatsAppNotification(
      { orderId: 'order-whatsapp-1', event: 'cod_confirmation' },
      { client, sender: async () => ({ provider: 'mock', status: 'simulated' }) },
    )
    assert.deepEqual(first, { sent: true, status: 'simulated', provider: 'mock' })
    assert.deepEqual(duplicate, { sent: false, reason: 'duplicate' })
    assert.deepEqual([...client.events.values()].map(({ provider }) => provider), ['customer-whatsapp'])
  })
})

test('WhatsApp dispatcher only sends notifications for supported persisted event states', async () => {
  const invalidPaymentClient = createFakeClient(sampleOrder({ paymentStatus: 'processing' }))
  assert.deepEqual(await dispatchOrderWhatsAppNotification(
    { orderId: 'order-whatsapp-1', event: 'payment_success' },
    { client: invalidPaymentClient, sender: async () => assert.fail('unverified payment must not notify') },
  ), { sent: false, reason: 'event-not-applicable' })

  const cancellationClient = createFakeClient(sampleOrder({ status: 'cancelled' }))
  let notified = false
  const cancellation = await dispatchOrderWhatsAppNotification(
    { orderId: 'order-whatsapp-1', event: 'cancellation' },
    {
      client: cancellationClient,
      sender: async ({ event, order }) => {
        notified = event === 'cancellation' && order.status === 'cancelled'
        return { provider: 'mock', status: 'simulated' }
      },
    },
  )
  assert.equal(notified, true)
  assert.equal(cancellation.sent, true)
})

test('missing customer phone safely skips notification without logging a full number', async () => {
  const client = createFakeClient(sampleOrder({
    contactPhone: null,
    shippingAddress: { fullName: 'Buyer' },
    user: { phone: null },
  }))
  assert.deepEqual(await dispatchOrderWhatsAppNotification(
    { orderId: 'order-whatsapp-1', event: 'order_confirmation' },
    { client, sender: async () => assert.fail('missing recipient must not notify') },
  ), { sent: false, reason: 'missing-recipient' })
  assert.equal(client.events.size, 0)
})

test('WhatsApp failures remain isolated while the existing order email still dispatches', async () => {
  const client = createFakeClient(sampleOrder({ paymentStatus: 'paid' }))
  let emailSent = false
  const originalError = console.error
  console.error = () => {}
  try {
    const result = await dispatchOrderNotifications(
      { orderId: 'order-whatsapp-1', event: 'payment_success' },
      {
        email: {
          client,
          senders: { payment_success: async () => { emailSent = true; return { delivered: true } } },
        },
        whatsapp: {
          client,
          sender: async () => { throw new Error('provider secret and customer data') },
        },
      },
    )
    assert.equal(emailSent, true)
    assert.equal(result.email.sent, true)
    assert.deepEqual(result.whatsapp, { sent: false, reason: 'delivery-failed' })
  } finally {
    console.error = originalError
  }
})

test('unimplemented provider mode fails safely without a network call', async () => {
  await withEnvironment({ WHATSAPP_MODE: 'cloud-api' }, async () => {
    const logs = []
    const result = await sendWhatsAppNotification(
      { event: 'order_confirmation', order: sampleOrder() },
      { logger: { info: (...args) => logs.push(args), error: (...args) => logs.push(args) } },
    )
    assert.equal(result.status, 'failed')
    assert.equal(JSON.stringify(logs).includes('+919876543210'), false)
  })
})
