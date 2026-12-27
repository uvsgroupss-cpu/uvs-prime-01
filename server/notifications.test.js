import assert from 'node:assert/strict'
import test from 'node:test'
import {
  createOrderBrowserNotification,
  listCustomerNotifications,
  markAllCustomerNotificationsRead,
  markCustomerNotificationRead,
} from './notifications.js'
import { dispatchOrderNotifications } from './order-notifications.js'

function notificationOrder(overrides = {}) {
  return {
    id: 'order-notification-1',
    userId: 'customer-1',
    orderNumber: 'UVS-NOTIFY-001',
    total: '500.00',
    status: 'confirmed',
    paymentMethod: 'cod',
    paymentStatus: 'pending',
    paymentUpdatedAt: new Date('2026-10-08T10:00:00.000Z'),
    shipmentId: 'shipment-1',
    shipmentStatus: 'created',
    awbCode: 'AWB-123',
    ...overrides,
  }
}

function fakeClient(order) {
  const events = new Map()
  const rows = []
  return {
    events,
    rows,
    order: { findUnique: async () => order },
    webhookEvent: {
      create: async ({ data }) => {
        const key = `${data.provider}:${data.eventId}`
        if (events.has(key)) {
          const error = new Error('Duplicate event')
          error.code = 'P2002'
          throw error
        }
        events.set(key, data)
        return data
      },
      deleteMany: async ({ where }) => ({ count: events.delete(`${where.provider}:${where.eventId}`) ? 1 : 0 }),
    },
    browserNotification: {
      create: async ({ data }) => {
        const row = { id: `notification-${rows.length + 1}`, ...data, readAt: null, createdAt: new Date() }
        rows.push(row)
        return row
      },
      findMany: async ({ where }) => rows.filter((row) => row.userId === where.userId)
        .filter((row) => where.readAt === undefined || row.readAt === where.readAt)
        .sort((left, right) => right.createdAt - left.createdAt)
        .slice(0, 50),
      count: async ({ where }) => rows.filter((row) => row.userId === where.userId && (where.readAt === undefined || row.readAt === where.readAt)).length,
      updateMany: async ({ where }) => {
        const matches = rows.filter((row) => (where.id === undefined || row.id === where.id)
          && row.userId === where.userId
          && (where.readAt === undefined || row.readAt === where.readAt))
        for (const row of matches) row.readAt = new Date()
        return { count: matches.length }
      },
      findFirst: async ({ where }) => rows.find((row) => row.id === where.id && row.userId === where.userId) || null,
    },
    $transaction: async (operation) => operation({
      webhookEvent: {
        create: (input) => {
          const key = `${input.data.provider}:${input.data.eventId}`
          if (events.has(key)) {
            const error = new Error('Duplicate event')
            error.code = 'P2002'
            throw error
          }
          events.set(key, input.data)
          return input.data
        },
      },
      browserNotification: {
        create: async ({ data }) => {
          const row = { id: `notification-${rows.length + 1}`, ...data, readAt: null, createdAt: new Date() }
          rows.push(row)
          return row
        },
      },
    }),
  }
}

test('mock notification mode creates branded unread records without provider credentials', async () => {
  const originalMode = process.env.BROWSER_NOTIFICATION_MODE
  const originalProvider = process.env.BROWSER_NOTIFICATION_PROVIDER
  const originalFetch = globalThis.fetch
  delete process.env.BROWSER_NOTIFICATION_MODE
  delete process.env.BROWSER_NOTIFICATION_PROVIDER
  globalThis.fetch = async () => { throw new Error('Mock notifications must never make network requests.') }
  const client = fakeClient(notificationOrder())
  const logs = []
  try {
    const result = await createOrderBrowserNotification(
      { orderId: 'order-notification-1', event: 'cod_confirmation' },
      { client, logger: { info: (...args) => logs.push(args), error: (...args) => logs.push(args) } },
    )
    assert.equal(result.created, true)
    assert.equal(result.status, 'simulated')
    assert.equal(result.notification.type, 'COD_CONFIRMED')
    assert.equal(result.notification.title, 'Cash on Delivery confirmed')
    assert.match(result.notification.message, /UVS Prime.*UVS-NOTIFY-001/)
    assert.equal(result.notification.readAt, null)
    assert.equal(logs[0][1].provider, 'mock')
    assert.equal(JSON.stringify(logs).includes('accessToken'), false)
  } finally {
    globalThis.fetch = originalFetch
    if (originalMode === undefined) delete process.env.BROWSER_NOTIFICATION_MODE
    else process.env.BROWSER_NOTIFICATION_MODE = originalMode
    if (originalProvider === undefined) delete process.env.BROWSER_NOTIFICATION_PROVIDER
    else process.env.BROWSER_NOTIFICATION_PROVIDER = originalProvider
  }
})

test('notifications cover supported lifecycle copy without adding refunds or invented data', async () => {
  const fixtures = [
    ['order_confirmation', 'ORDER_CONFIRMED', /confirmed/],
    ['cod_confirmation', 'COD_CONFIRMED', /Cash on Delivery/],
    ['payment_success', 'PAYMENT_SUCCESS', /received successfully/],
    ['payment_failure', 'PAYMENT_FAILED', /was not completed/],
    ['shipment', 'SHIPMENT_CREATED', /shipping update: created/],
    ['delivery', 'ORDER_DELIVERED', /has been delivered/],
    ['cancellation', 'ORDER_CANCELLED', /has been cancelled/],
  ]
  for (const [event, type, messagePattern] of fixtures) {
    const order = notificationOrder({
      paymentMethod: event === 'cod_confirmation' ? 'cod' : 'online',
      paymentStatus: event === 'payment_success' ? 'paid' : event === 'payment_failure' ? 'failed' : 'pending',
      status: event === 'delivery' ? 'delivered' : event === 'cancellation' ? 'cancelled' : 'confirmed',
      shipmentStatus: event === 'delivery' ? 'delivered' : 'created',
    })
    const client = fakeClient(order)
    const result = await createOrderBrowserNotification(
      { orderId: order.id, event, attemptId: 'attempt-1' },
      { client, provider: { send: async (notification) => ({ status: 'simulated', notification }) } },
    )
    assert.equal(result.notification.type, type)
    assert.match(result.notification.message, messagePattern)
  }
})

test('notification event idempotency uses its own webhook provider and prevents duplicate rows', async () => {
  const client = fakeClient(notificationOrder())
  const options = { client, provider: { send: async () => ({ status: 'simulated' }) } }
  const event = { orderId: 'order-notification-1', event: 'cod_confirmation' }
  assert.equal((await createOrderBrowserNotification(event, options)).created, true)
  assert.deepEqual(await createOrderBrowserNotification(event, options), { created: false, reason: 'duplicate' })
  assert.equal(client.rows.length, 1)
  assert.deepEqual([...client.events.values()].map((entry) => entry.provider), ['customer-browser-notification'])
})

test('notification failure does not fail lifecycle notification orchestration or existing email', async () => {
  const emailEvents = []
  const logs = []
  const order = notificationOrder({ paymentMethod: 'online', paymentStatus: 'paid' })
  const client = fakeClient(order)
  const result = await dispatchOrderNotifications(
    { orderId: order.id, event: 'payment_success' },
    {
      email: {
        client,
        senders: {
          payment_success: async () => {
            emailEvents.push('payment_success')
            return { delivered: true }
          },
        },
      },
      whatsapp: { client, sender: async () => ({ status: 'simulated', provider: 'mock' }) },
      browser: {
        client: {
          ...client,
          $transaction: async () => { throw new Error('sensitive database details') },
        },
        logger: { info: (...args) => logs.push(args), error: (...args) => logs.push(args) },
      },
    },
  )
  assert.deepEqual(emailEvents, ['payment_success'])
  assert.equal(result.email.sent, true)
  assert.deepEqual(result.browser, { created: false, reason: 'creation-failed' })
  assert.equal(JSON.stringify(logs).includes('sensitive database details'), false)
})

test('notification fan-out does not start channel side effects after lease uncertainty', async () => {
  const order = notificationOrder({
    paymentMethod: 'online',
    paymentStatus: 'paid',
    contactPhone: '+919876543210',
  })
  const client = fakeClient(order)
  let providerCalls = 0
  const result = await dispatchOrderNotifications(
    { orderId: order.id, event: 'payment_success' },
    {
      beforeSideEffect: async () => {
        throw Object.assign(new Error('lease uncertain'), { code: 'OUTBOX_LEASE_UNCERTAIN' })
      },
      email: {
        client,
        senders: { payment_success: async () => { providerCalls += 1; return { delivered: true } } },
      },
      whatsapp: {
        client,
        sender: async () => { providerCalls += 1; return { status: 'simulated', provider: 'mock' } },
      },
      browser: {
        client,
        provider: { send: async () => { providerCalls += 1; return { status: 'simulated' } } },
        logger: { error: () => {} },
      },
    },
  )

  assert.equal(providerCalls, 0)
  assert.equal(result.email.sent, false)
  assert.equal(result.whatsapp.sent, false)
  assert.equal(result.browser.created, false)
  assert.equal(client.rows.length, 0)
})

test('provider failure does not roll back the persisted inbox notification', async () => {
  const client = fakeClient(notificationOrder())
  const result = await createOrderBrowserNotification(
    { orderId: 'order-notification-1', event: 'cod_confirmation' },
    {
      client,
      provider: { send: async () => { throw new Error('provider credentials must not be logged') } },
      logger: { info: () => {}, error: () => {} },
    },
  )
  assert.equal(result.created, true)
  assert.equal(result.status, 'provider-failed')
  assert.equal(client.rows.length, 1)
})

test('notification inbox operations are user-scoped and repeated reads are safe', async () => {
  const client = fakeClient(notificationOrder())
  await createOrderBrowserNotification(
    { orderId: 'order-notification-1', event: 'cod_confirmation' },
    { client, provider: { send: async () => ({ status: 'simulated' }) } },
  )
  const ownerList = await listCustomerNotifications(client, 'customer-1')
  const otherList = await listCustomerNotifications(client, 'customer-2')
  assert.equal(ownerList.items.length, 1)
  assert.equal(ownerList.unreadCount, 1)
  assert.equal(otherList.items.length, 0)
  assert.equal(otherList.unreadCount, 0)
  const firstRead = await markCustomerNotificationRead(client, 'customer-1', ownerList.items[0].id)
  const repeatRead = await markCustomerNotificationRead(client, 'customer-1', ownerList.items[0].id)
  assert.equal(firstRead.readAt.getTime(), repeatRead.readAt.getTime())
  assert.equal(await markCustomerNotificationRead(client, 'customer-2', ownerList.items[0].id), null)
  assert.equal((await listCustomerNotifications(client, 'customer-1')).unreadCount, 0)
  client.order.findUnique = async () => notificationOrder({
    paymentMethod: 'online',
    paymentStatus: 'paid',
    status: 'confirmed',
  })
  await createOrderBrowserNotification(
    { orderId: 'order-notification-1', event: 'payment_success' },
    { client, provider: { send: async () => ({ status: 'simulated' }) } },
  )
  assert.equal(await markAllCustomerNotificationsRead(client, 'customer-1'), 1)
  assert.equal(await markAllCustomerNotificationsRead(client, 'customer-1'), 0)
  assert.equal((await listCustomerNotifications(client, 'customer-1')).unreadCount, 0)
})
