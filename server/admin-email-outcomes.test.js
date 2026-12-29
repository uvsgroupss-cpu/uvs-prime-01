import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import express from 'express'
import test from 'node:test'
import { createAdminMiddleware, createAuthMiddleware, hashToken } from './auth.js'
import { createAdminRouter } from './admin-routes.js'
import { razorpayEnvironment } from './payment.js'

const bearer = (token) => ({ Authorization: `Bearer ${token}` })

async function startReviewApi(t) {
  const users = [
    { id: 'review-admin', role: 'admin', paymentReconciliationEnabled: true },
    { id: 'restricted-admin', role: 'admin', paymentReconciliationEnabled: false },
    { id: 'review-customer', role: 'customer', paymentReconciliationEnabled: false },
  ]
  const tokens = new Map(users.map((user) => {
    const token = `${user.id}-token`
    return [hashToken(token), {
      id: `session-${user.id}`,
      userId: user.id,
      expiresAt: new Date(Date.now() + 60_000),
      revokedAt: null,
      user,
    }]
  }))
  const calls = { findMany: [], count: [], access: [], paymentAttempts: [], webhooks: [], conflicts: [] }
  const prisma = {
    paymentDataEnvironment: {
      findUnique: async () => ({ id: 'primary', environment: razorpayEnvironment() || 'test' }),
    },
    authSession: { findUnique: async ({ where }) => tokens.get(where.tokenHash) || null },
    user: {
      findFirst: async (options) => {
        calls.access.push(options)
        return users.find((user) => user.id === options.where.id
          && user.role === options.where.role
          && user.paymentReconciliationEnabled === options.where.paymentReconciliationEnabled) || null
      },
    },
    paymentOutboxEvent: {
      findMany: async (options) => {
        calls.findMany.push(options)
      if (!options.select?.order) {
        const reviewRows = [
          {
            id: 'outbox-email-review',
            eventType: 'payment_success_notification',
            status: 'unknown',
            lastErrorCode: 'UNTRUSTED error with provider body and secret',
            createdAt: new Date('2026-10-01T10:00:00.000Z'),
            lockedAt: null,
            order: { id: 'private-order-id', orderNumber: 'UVS-REVIEW-001', contactEmail: 'private@example.test' },
          },
          {
            id: 'outbox-shipment-review',
            eventType: 'payment_success_shipment',
            status: 'side_effect_started',
            lastErrorCode: null,
            createdAt: new Date('2026-10-02T10:00:00.000Z'),
            lockedAt: new Date(Date.now() - 6 * 60 * 1000),
            order: { id: 'private-order-id', orderNumber: 'UVS-REVIEW-002', contactEmail: 'private@example.test' },
          },
        ]
        return reviewRows.slice(options.skip, options.skip + options.take)
      }
      return [{
          id: 'outbox-safe-id',
          orderId: 'private-order-id',
          eventKey: 'private-event-key',
          eventType: 'payment_success_notification',
          status: 'unknown',
          attempts: 2,
          lastErrorCode: 'UNTRUSTED error with provider body and secret',
          createdAt: new Date('2026-10-01T10:00:00.000Z'),
          updatedAt: new Date('2026-10-02T10:00:00.000Z'),
          order: { id: 'private-order-id', orderNumber: 'UVS-REVIEW-001', contactEmail: 'private@example.test' },
          email: 'private@example.test',
          messageBody: 'private message body',
          providerResponseBody: 'private provider body',
          exceptionMessage: 'private exception message',
          stack: 'private stack trace',
        }]
      },
      count: async (options) => {
        calls.count.push(options)
        return 3
      },
    },
    paymentAttempt: {
      findMany: async (options) => {
        calls.paymentAttempts.push(options)
        return [{
          id: 'attempt-authorized',
          provider: 'razorpay',
          providerEnvironment: 'test',
          captureMode: 'automatic',
          status: 'authorized',
          amount: 12500,
          currency: 'INR',
          createdAt: new Date('2026-10-03T10:00:00.000Z'),
          updatedAt: new Date('2026-10-03T10:01:00.000Z'),
          order: { orderNumber: 'UVS-AUTH-001' },
        }]
      },
    },
    webhookEvent: { findMany: async (options) => { calls.webhooks.push(options); return [] } },
    orderLifecycleEvent: { findMany: async (options) => { calls.conflicts.push(options); return [] } },
  }
  const app = express()
  app.use('/admin', createAuthMiddleware(prisma), createAdminMiddleware(), createAdminRouter({ prisma }))
  app.use((error, _request, response, _next) => {
    response.status(error.status || (error.name === 'ZodError' ? 400 : 500)).json({ error: { message: error.message } })
  })
  const server = createServer(app)
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())))
  return {
    url: `http://127.0.0.1:${address.port}/admin/email-outcome-review`,
    manualReviewUrl: `http://127.0.0.1:${address.port}/admin/outbox-manual-review`,
    paymentReconciliationUrl: `http://127.0.0.1:${address.port}/admin/payment-reconciliation`,
    attachProviderOrderUrl: `http://127.0.0.1:${address.port}/admin/payment-reconciliation/attempts/attempt-id/attach-provider-order`,
    calls,
    tokens: Object.fromEntries(users.map((user) => [user.id, `${user.id}-token`])),
  }
}

test('email outcome review requires admin reconciliation access and returns only safe paginated unknown email outcomes', async (t) => {
  const api = await startReviewApi(t)
  assert.equal((await fetch(api.url)).status, 401)
  assert.equal((await fetch(api.url, { headers: bearer(api.tokens['review-customer']) })).status, 403)
  assert.equal((await fetch(api.url, { headers: bearer(api.tokens['restricted-admin']) })).status, 403)
  assert.equal(api.calls.findMany.length, 0)

  const response = await fetch(`${api.url}?page=2&limit=1`, {
    headers: bearer(api.tokens['review-admin']),
  })
  assert.equal(response.status, 200)
  const { data } = await response.json()
  assert.deepEqual(data, {
    items: [{
      id: 'outbox-safe-id',
      orderNumber: 'UVS-REVIEW-001',
      eventType: 'payment_success_notification',
      status: 'unknown',
      attempts: 2,
      outcomeCode: 'UNKNOWN',
      createdAt: '2026-10-01T10:00:00.000Z',
      updatedAt: '2026-10-02T10:00:00.000Z',
    }],
    pagination: { page: 2, limit: 1, total: 3, pages: 3 },
  })
  const serialized = JSON.stringify(data)
  for (const privateValue of [
    'private-order-id',
    'private-event-key',
    'private@example.test',
    'private message body',
    'private provider body',
    'private exception message',
    'private stack trace',
    'UNTRUSTED error',
  ]) {
    assert.equal(serialized.includes(privateValue), false)
  }

  const [query] = api.calls.findMany
  assert.deepEqual(query.where.status, 'unknown')
  assert.deepEqual(query.where.eventType.in, ['payment_success_notification', 'payment_failure_notification'])
  assert.ok(query.where.createdAt.gte instanceof Date)
  assert.ok(Math.abs((Date.now() - query.where.createdAt.gte.getTime()) - 90 * 24 * 60 * 60 * 1000) < 1000)
  assert.deepEqual(query.orderBy, [{ createdAt: 'desc' }, { id: 'desc' }])
  assert.equal(query.skip, 1)
  assert.equal(query.take, 1)
  assert.equal(query.select.lastErrorCode, true)
  assert.deepEqual(api.calls.count[0].where, query.where)
})

test('payment reconciliation exposes authorized attempts only to permitted admins without private evidence', async (t) => {
  const api = await startReviewApi(t)
  assert.equal((await fetch(api.paymentReconciliationUrl)).status, 401)
  assert.equal((await fetch(api.paymentReconciliationUrl, {
    headers: bearer(api.tokens['review-customer']),
  })).status, 403)
  assert.equal((await fetch(api.paymentReconciliationUrl, {
    headers: bearer(api.tokens['restricted-admin']),
  })).status, 403)
  assert.equal(api.calls.paymentAttempts.length, 0)

  const response = await fetch(api.paymentReconciliationUrl, {
    headers: bearer(api.tokens['review-admin']),
  })
  assert.equal(response.status, 200)
  const { data } = await response.json()
  assert.equal(data.attempts.length, 1)
  assert.equal(data.attempts[0].status, 'authorized')
  assert.equal(data.attempts[0].order.orderNumber, 'UVS-AUTH-001')
  assert.equal(data.attempts[0].amount, 125)
  const serialized = JSON.stringify(data)
  for (const privateValue of [
    'private-payment-id',
    'private provider detail',
    'private@example.test',
    'private-order-id',
  ]) {
    assert.equal(serialized.includes(privateValue), false)
  }
  assert.deepEqual(api.calls.paymentAttempts[0].where.OR[0].status.in, [
    'creating', 'created', 'processing', 'unknown', 'authorized',
  ])
  assert.deepEqual(api.calls.paymentAttempts[0].orderBy, { createdAt: 'asc' })
  assert.equal(api.calls.paymentAttempts[0].take, 100)
  assert.deepEqual(Object.keys(api.calls.paymentAttempts[0].select).sort(), [
    'amount', 'captureMode', 'createdAt', 'currency', 'id', 'order', 'provider',
    'providerEnvironment', 'status', 'updatedAt',
  ])
  assert.deepEqual(api.calls.paymentAttempts[0].select.order, { select: { orderNumber: true } })
  assert.equal(Object.hasOwn(api.calls.paymentAttempts[0].select, 'gatewayPaymentId'), false)
  assert.equal(Object.hasOwn(api.calls.paymentAttempts[0].select, 'failureReason'), false)
  assert.equal(api.calls.webhooks.length, 1)
  assert.equal(api.calls.conflicts.length, 1)
  const paymentAttemptQueryCount = api.calls.paymentAttempts.length

  for (const token of [api.tokens['review-customer'], api.tokens['restricted-admin']]) {
    const unauthorizedMutation = await fetch(api.attachProviderOrderUrl, {
      method: 'POST',
      headers: { ...bearer(token), 'Content-Type': 'application/json' },
      body: JSON.stringify({ providerOrderId: 'order_synthetic', operatorConfirmed: true }),
    })
    assert.equal(unauthorizedMutation.status, 403)
  }
  assert.equal(api.calls.paymentAttempts.length, paymentAttemptQueryCount)

  const mutation = await fetch(api.paymentReconciliationUrl, {
    method: 'POST',
    headers: { ...bearer(api.tokens['review-admin']), 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'capture' }),
  })
  assert.equal(mutation.status, 404)
  assert.equal(api.calls.paymentAttempts.length, paymentAttemptQueryCount)
})

test('email outcome review validates bounded pagination before querying events', async (t) => {
  const api = await startReviewApi(t)
  const response = await fetch(`${api.url}?limit=0`, {
    headers: bearer(api.tokens['review-admin']),
  })
  assert.equal(response.status, 400)
  assert.equal(api.calls.findMany.length, 0)
})

test('outbox manual review includes only safe notification and shipment fields for authorized admins', async (t) => {
  const api = await startReviewApi(t)
  assert.equal((await fetch(api.manualReviewUrl)).status, 401)
  assert.equal((await fetch(api.manualReviewUrl, {
    headers: bearer(api.tokens['restricted-admin']),
  })).status, 403)
  assert.equal(api.calls.findMany.length, 0)

  const response = await fetch(`${api.manualReviewUrl}?page=1&limit=1`, {
    headers: bearer(api.tokens['review-admin']),
  })
  assert.equal(response.status, 200)
  const { data } = await response.json()
  assert.deepEqual(data, {
    items: [{
      id: 'outbox-email-review',
      category: 'notification',
      eventType: 'payment_success_notification',
      createdAt: '2026-10-01T10:00:00.000Z',
      lastErrorCode: 'EMAIL_OUTCOME_UNKNOWN',
      manualReviewStatus: 'Manual review required',
    }],
    pagination: { page: 1, limit: 1, total: 3, pages: 3 },
  })
  const query = api.calls.findMany[0]
  assert.ok(query.where.createdAt.gte instanceof Date)
  assert.ok(Math.abs((Date.now() - query.where.createdAt.gte.getTime()) - 90 * 24 * 60 * 60 * 1000) < 1000)
  assert.deepEqual(query.where.OR[0], {
    status: 'unknown',
    eventType: {
      in: [
        'payment_success_notification',
        'payment_failure_notification',
        'payment_success_shipment',
      ],
    },
  })
  assert.deepEqual(query.where.OR[1].eventType.in, [
    'payment_success_notification',
    'payment_failure_notification',
    'payment_success_shipment',
  ])
  assert.ok(query.where.OR[1].lockedAt.lt instanceof Date)
  assert.deepEqual(query.orderBy, [{ createdAt: 'desc' }, { id: 'desc' }])
  assert.equal(query.skip, 0)
  assert.equal(query.take, 1)
  assert.deepEqual(Object.keys(query.select).sort(), ['createdAt', 'eventType', 'id', 'lastErrorCode', 'status'])

  const secondPage = await fetch(`${api.manualReviewUrl}?page=2&limit=1`, {
    headers: bearer(api.tokens['review-admin']),
  })
  const secondData = await secondPage.json()
  assert.deepEqual(secondData.data.items[0], {
    id: 'outbox-shipment-review',
    category: 'shipment',
    eventType: 'payment_success_shipment',
    createdAt: '2026-10-02T10:00:00.000Z',
    lastErrorCode: 'SHIPMENT_OUTCOME_UNKNOWN',
    manualReviewStatus: 'Manual review required',
  })
  const serialized = JSON.stringify(data) + JSON.stringify(secondData.data)
  for (const privateValue of [
    'private-order-id',
    'private-event-key',
    'private@example.test',
    'private message body',
    'private provider body',
    'private exception message',
    'private stack trace',
    'UNTRUSTED error',
  ]) {
    assert.equal(serialized.includes(privateValue), false)
  }

  const mutation = await fetch(api.manualReviewUrl, {
    method: 'POST',
    headers: { ...bearer(api.tokens['review-admin']), 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'retry' }),
  })
  assert.equal(mutation.status, 404)
  assert.equal(api.calls.findMany.length, 2)

  await fetch(`${api.manualReviewUrl}?limit=101`, {
    headers: bearer(api.tokens['review-admin']),
  })
  assert.equal(api.calls.findMany[2].take, 100)

  await fetch(api.manualReviewUrl, {
    headers: bearer(api.tokens['review-admin']),
  })
  assert.equal(api.calls.findMany[3].skip, 0)
  assert.equal(api.calls.findMany[3].take, 20)
})
