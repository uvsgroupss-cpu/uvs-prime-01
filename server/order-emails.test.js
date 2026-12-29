import assert from 'node:assert/strict'
import test from 'node:test'
import { dispatchOrderEmail } from './order-emails.js'
import { PROVIDER_OUTCOMES } from './provider-outcomes.js'

function createFakeClient(order) {
  const events = new Map()
  return {
    events,
    order: {
      findUnique: async () => order,
    },
    webhookEvent: {
      create: async ({ data }) => {
        const key = `${data.provider}:${data.eventId}`
        if (events.has(key)) {
          const error = new Error('Unique constraint failed.')
          error.code = 'P2002'
          throw error
        }
        events.set(key, data)
        return data
      },
      deleteMany: async ({ where }) => ({
        count: events.delete(`${where.provider}:${where.eventId}`) ? 1 : 0,
      }),
    },
  }
}

function orderWith(overrides = {}) {
  return {
    id: 'order-id',
    orderNumber: 'UVS-EMAIL-TEST',
    contactEmail: 'buyer@example.test',
    paymentMethod: 'online',
    paymentStatus: 'processing',
    status: 'pending',
    paymentUpdatedAt: new Date('2026-10-08T10:00:00.000Z'),
    shipmentId: null,
    shipmentStatus: null,
    awbCode: null,
    shippingAddress: { fullName: 'Test Buyer' },
    items: [],
    user: { name: 'Test Buyer' },
    ...overrides,
  }
}

test('email dispatcher claims events idempotently and only sends applicable COD/payment states', async () => {
  const client = createFakeClient(orderWith({ paymentMethod: 'cod' }))
  const calls = []
  const senders = {
    cod_confirmation: async (message) => {
      calls.push(message)
      return { delivered: true }
    },
    payment_success: async (message) => {
      calls.push(message)
      return { delivered: true }
    },
  }

  assert.deepEqual(await dispatchOrderEmail(
    { orderId: 'order-id', event: 'cod_confirmation' },
    { client, senders },
  ), { sent: true, outcome: PROVIDER_OUTCOMES.CONFIRMED_SUCCESS })
  assert.deepEqual(await dispatchOrderEmail(
    { orderId: 'order-id', event: 'cod_confirmation' },
    { client, senders },
  ), { sent: false, reason: 'duplicate', outcome: PROVIDER_OUTCOMES.UNKNOWN })
  assert.deepEqual(await dispatchOrderEmail(
    { orderId: 'order-id', event: 'payment_success' },
    { client, senders },
  ), { sent: false, reason: 'event-not-applicable' })
  assert.equal(calls.length, 1)
  assert.equal(calls[0].to, 'buyer@example.test')
  assert.equal(calls[0].customerName, 'Test Buyer')
  assert.equal(calls[0].attachments[0].filename, 'UVS-Prime-Invoice-UVS-EMAIL-TEST.pdf')
  assert.equal(calls[0].attachments[0].content.subarray(0, 5).toString('ascii'), '%PDF-')
  assert.equal(JSON.stringify(calls[0]).includes('passwordHash'), false)
  assert.equal(client.events.size, 1)
})

test('repeated payment failures are deduplicated per payment attempt', async () => {
  const client = createFakeClient(orderWith({ paymentStatus: 'failed' }))
  const calls = []
  const senders = {
    payment_failure: async (message) => {
      calls.push(message)
      return { delivered: true }
    },
  }

  await dispatchOrderEmail(
    { orderId: 'order-id', event: 'payment_failure', attemptId: 'attempt-1' },
    { client, senders },
  )
  const repeated = await dispatchOrderEmail(
    { orderId: 'order-id', event: 'payment_failure', attemptId: 'attempt-1' },
    { client, senders },
  )
  const retried = await dispatchOrderEmail(
    { orderId: 'order-id', event: 'payment_failure', attemptId: 'attempt-2' },
    { client, senders },
  )
  assert.deepEqual(repeated, {
    sent: false,
    reason: 'duplicate',
    outcome: PROVIDER_OUTCOMES.UNKNOWN,
  })
  assert.deepEqual(retried, { sent: true, outcome: PROVIDER_OUTCOMES.CONFIRMED_SUCCESS })
  assert.equal(calls.length, 2)
})

test('email provider failures are caught and do not escape to the business operation', async () => {
  const client = createFakeClient(orderWith())
  const previousError = console.error
  const logged = []
  let calls = 0
  console.error = (...args) => logged.push(args)
  try {
    const event = { orderId: 'order-id', event: 'order_confirmation' }
    const options = {
      client,
      senders: {
        order_confirmation: async () => {
          calls += 1
          if (calls === 1) throw new Error('private message and secret')
          return { delivered: true }
        },
      },
    }
    assert.deepEqual(await dispatchOrderEmail(event, options), {
      sent: false,
      reason: 'delivery-unknown',
      outcome: PROVIDER_OUTCOMES.UNKNOWN,
    })
    assert.equal(client.events.size, 1)
    assert.deepEqual(await dispatchOrderEmail(event, options), {
      sent: false,
      reason: 'duplicate',
      outcome: PROVIDER_OUTCOMES.UNKNOWN,
    })
    assert.equal(calls, 1)
    assert.equal(logged.length, 1)
    assert.deepEqual(logged[0][1], { event: 'order_confirmation', errorCode: undefined, status: undefined })
    assert.equal(JSON.stringify(logged).includes('private message'), false)
  } finally {
    console.error = previousError
  }
})

test('invoice generation failure does not prevent order confirmation email dispatch', async () => {
  const client = createFakeClient(orderWith())
  let sentMessage
  const previousError = console.error
  const logged = []
  console.error = (...args) => logged.push(args)
  try {
    const result = await dispatchOrderEmail(
      { orderId: 'order-id', event: 'order_confirmation' },
      {
        client,
        createInvoice: async () => { throw new Error('private PDF data and credentials') },
        senders: { order_confirmation: async (message) => { sentMessage = message; return { delivered: true } } },
      },
    )
    assert.deepEqual(result, { sent: true, outcome: PROVIDER_OUTCOMES.CONFIRMED_SUCCESS })
    assert.equal(sentMessage.to, 'buyer@example.test')
    assert.equal(sentMessage.attachments, undefined)
    assert.equal(logged.length, 1)
    assert.equal(JSON.stringify(logged).includes('private PDF data'), false)
    assert.equal(client.events.size, 1)
  } finally {
    console.error = previousError
  }
})

test('delivery, cancellation, and refund events require their persisted lifecycle states', async () => {
  const client = createFakeClient(orderWith({ status: 'delivered', paymentStatus: 'refunded', shipmentId: 'ship-1', shipmentStatus: 'delivered' }))
  const events = []
  const senders = {
    delivery: async () => { events.push('delivery'); return { delivered: true } },
    cancellation: async () => { events.push('cancellation'); return { delivered: true } },
    refund: async () => { events.push('refund'); return { delivered: true } },
    shipment: async () => { events.push('shipment'); return { delivered: true } },
  }
  await dispatchOrderEmail({ orderId: 'order-id', event: 'delivery' }, { client, senders })
  await dispatchOrderEmail({ orderId: 'order-id', event: 'cancellation' }, { client, senders })
  await dispatchOrderEmail({ orderId: 'order-id', event: 'refund' }, { client, senders })
  await dispatchOrderEmail({ orderId: 'order-id', event: 'shipment' }, { client, senders })
  assert.deepEqual(events, ['delivery', 'refund', 'shipment'])
})

test('confirmed email rejection releases its claim for at-least-once retry', async () => {
  const client = createFakeClient(orderWith())
  const previousError = console.error
  console.error = () => {}
  try {
    const result = await dispatchOrderEmail(
      { orderId: 'order-id', event: 'order_confirmation' },
      {
        client,
        senders: {
          order_confirmation: async () => ({
            outcome: PROVIDER_OUTCOMES.CONFIRMED_UNSUCCESSFUL,
          }),
        },
      },
    )
    assert.deepEqual(result, {
      sent: false,
      reason: 'delivery-failed',
      outcome: PROVIDER_OUTCOMES.CONFIRMED_UNSUCCESSFUL,
    })
    assert.equal(client.events.size, 0)
  } finally {
    console.error = previousError
  }
})

test('unknown email result retains its idempotency claim and is not resent', async () => {
  const client = createFakeClient(orderWith())
  let calls = 0
  const result = await dispatchOrderEmail(
    { orderId: 'order-id', event: 'order_confirmation' },
    {
      client,
      senders: {
        order_confirmation: async () => {
          calls += 1
          return { outcome: PROVIDER_OUTCOMES.UNKNOWN }
        },
      },
    },
  )
  const duplicate = await dispatchOrderEmail(
    { orderId: 'order-id', event: 'order_confirmation' },
    {
      client,
      senders: { order_confirmation: async () => { calls += 1; return { delivered: true } } },
    },
  )
  assert.deepEqual(result, {
    sent: false,
    reason: 'delivery-unknown',
    outcome: PROVIDER_OUTCOMES.UNKNOWN,
  })
  assert.deepEqual(duplicate, {
    sent: false,
    reason: 'duplicate',
    outcome: PROVIDER_OUTCOMES.UNKNOWN,
  })
  assert.equal(calls, 1)
})
