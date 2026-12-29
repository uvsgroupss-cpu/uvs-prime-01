import assert from 'node:assert/strict'
import test, { afterEach, beforeEach } from 'node:test'
import { releaseExpiredOnlineOrders } from './maintenance.js'

let originalNodeEnv
let originalBackgroundJobsEnabled
let originalProcessRole

beforeEach(() => {
  originalNodeEnv = process.env.NODE_ENV
  originalBackgroundJobsEnabled = process.env.BACKGROUND_JOBS_ENABLED
  originalProcessRole = process.env.UVS_PROCESS_ROLE
  process.env.NODE_ENV = 'development'
  process.env.UVS_PROCESS_ROLE = 'api'
  process.env.BACKGROUND_JOBS_ENABLED = 'false'
})

afterEach(() => {
  if (originalNodeEnv === undefined) delete process.env.NODE_ENV
  else process.env.NODE_ENV = originalNodeEnv
  if (originalBackgroundJobsEnabled === undefined) delete process.env.BACKGROUND_JOBS_ENABLED
  else process.env.BACKGROUND_JOBS_ENABLED = originalBackgroundJobsEnabled
  if (originalProcessRole === undefined) delete process.env.UVS_PROCESS_ROLE
  else process.env.UVS_PROCESS_ROLE = originalProcessRole
})

function createMaintenanceClient(order, attempts = []) {
  const writes = []
  const locks = []
  const queries = []
  const product = { id: 'product-1', stock: 5 }
  const movements = new Map()
  let transactionTail = Promise.resolve()
  const client = {
    order: {
      findMany: async (query) => {
        queries.push(query)
        return [{ id: order.id }]
      },
      findUnique: async () => order,
      update: async ({ data }) => {
        Object.assign(order, data)
        writes.push({ type: 'order', data })
      },
    },
    paymentAttempt: {
      findFirst: async ({ where }) => attempts.find((attempt) => (
        attempt.orderId === where.orderId
        && (where.status === attempt.status || where.status?.in?.includes(attempt.status))
      )) || null,
      updateMany: async (input) => { writes.push({ type: 'paymentAttempt', input }) },
    },
    $transaction: async (callback) => {
      const previous = transactionTail
      let release
      transactionTail = new Promise((resolve) => { release = resolve })
      await previous
      try {
        return await callback({
          $queryRaw: async (_query, id) => {
            locks.push(id)
            return [{ id }]
          },
          order: client.order,
          product: {
            findUnique: async () => ({ stock: product.stock }),
            updateMany: async ({ where, data }) => {
              if (where.stock !== product.stock) return { count: 0 }
              product.stock = data.stock
              writes.push({ type: 'product', input: { data } })
              return { count: 1 }
            },
            update: async ({ data }) => { product.stock = data.stock },
          },
          productVariant: {},
          stockMovement: {
            findUnique: async ({ where }) => movements.get(where.idempotencyKey) || null,
            create: async ({ data }) => {
              const movement = { id: `movement-${movements.size + 1}`, ...data }
              movements.set(data.idempotencyKey, movement)
              writes.push({ type: 'movement', data: movement })
              return movement
            },
          },
          coupon: { updateMany: async (input) => { writes.push({ type: 'coupon', input }) } },
          paymentAttempt: client.paymentAttempt,
        })
      } finally {
        release()
      }
    },
  }
  return { client, writes, product, movements, locks, queries }
}

function expiredOrder(overrides = {}) {
  return {
    id: 'expired-order',
    paymentMethod: 'online',
    paymentStatus: 'processing',
    paymentExpiresAt: new Date(Date.now() - 60_000),
    stockReserved: true,
    stockReservationId: 'reservation-expired',
    couponUsageCounted: true,
    couponCode: 'SAVE10',
    items: [{ id: 'item-1', orderId: 'expired-order', productId: 'product-1', quantity: 2 }],
    ...overrides,
  }
}

test('API role keeps request-triggered expiry cleanup functional when periodic scheduling is disabled', async () => {
  process.env.BACKGROUND_JOBS_ENABLED = 'false'
  process.env.UVS_PROCESS_ROLE = 'api'
  let queries = 0
  const { client, writes } = createMaintenanceClient(expiredOrder())
  client.order.findMany = async () => {
    queries += 1
    return [{ id: 'expired-order' }]
  }
  const notifications = []

  await releaseExpiredOnlineOrders({
    client,
    dispatchNotifications: async (event) => notifications.push(event),
    logger: { error: assert.fail },
  })

  assert.equal(queries, 1)
  assert.equal(writes.find(({ type }) => type === 'order').data.status, 'cancelled')
  assert.deepEqual(notifications, [{ orderId: 'expired-order', event: 'cancellation' }])
})

test('expiry cleanup returns when no database client is available', async () => {
  await assert.doesNotReject(releaseExpiredOnlineOrders({ client: null }))
})

test('expired online order cancellation records reservation release and dispatches notifications', async () => {
  const { client, writes, product, locks } = createMaintenanceClient(expiredOrder())
  const dispatched = []

  await releaseExpiredOnlineOrders({
    client,
    dispatchNotifications: async (event) => dispatched.push(event),
    logger: { error: assert.fail },
  })

  assert.equal(writes.find(({ type }) => type === 'order').data.status, 'cancelled')
  assert.equal(product.stock, 7)
  assert.equal(writes.find(({ type }) => type === 'movement').data.quantityDelta, 2)
  assert.equal(writes.find(({ type }) => type === 'movement').data.reason, 'reservation_release')
  assert.deepEqual(locks, ['expired-order'])
  assert.deepEqual(dispatched, [{ orderId: 'expired-order', event: 'cancellation' }])
})

test('concurrent expiry cleanup performs one effective cancellation under the order lock', async () => {
  const { client, writes, product, locks } = createMaintenanceClient(expiredOrder())
  const dispatched = []
  const options = {
    client,
    dispatchNotifications: async (event) => dispatched.push(event),
    logger: { error: assert.fail },
  }

  await Promise.all([
    releaseExpiredOnlineOrders(options),
    releaseExpiredOnlineOrders(options),
  ])

  assert.equal(writes.filter(({ type }) => type === 'order').length, 1)
  assert.equal(writes.filter(({ type }) => type === 'coupon').length, 1)
  assert.equal(writes.filter(({ type }) => type === 'paymentAttempt').length, 1)
  assert.equal(writes.filter(({ type }) => type === 'movement').length, 1)
  assert.equal(product.stock, 7)
  assert.equal(dispatched.length, 1)
  assert.deepEqual(locks, ['expired-order', 'expired-order'])
})

test('notification failure does not fail expired-order cancellation', async () => {
  const { client, writes } = createMaintenanceClient(expiredOrder())
  const errors = []

  await assert.doesNotReject(releaseExpiredOnlineOrders({
    client,
    dispatchNotifications: async () => { throw Object.assign(new Error('provider unavailable'), { code: 'PROVIDER_DOWN' }) },
    logger: { error: (...args) => errors.push(args) },
  }))

  assert.equal(writes.find(({ type }) => type === 'order').data.paymentStatus, 'cancelled')
  assert.equal(errors.length, 1)
  assert.deepEqual(errors[0][1], { errorCode: 'PROVIDER_DOWN' })
})

test('scheduled cleanup reports per-order processing failures after checking all candidates', async () => {
  const order = expiredOrder()
  const { client } = createMaintenanceClient(order)
  client.$transaction = async () => { throw new Error('database write failed') }

  await assert.rejects(
    releaseExpiredOnlineOrders({
      client,
      dispatchNotifications: async () => {},
      logger: { error() {} },
      failOnError: true,
    }),
    /could not be released/,
  )
})

test('stale paid order is not changed or notified during expiry cleanup', async () => {
  const { client, writes } = createMaintenanceClient(expiredOrder({ paymentStatus: 'paid' }))
  const dispatched = []

  await releaseExpiredOnlineOrders({
    client,
    dispatchNotifications: async (event) => dispatched.push(event),
    logger: { error: assert.fail },
  })

  assert.equal(writes.length, 0)
  assert.deepEqual(dispatched, [])
})

for (const status of ['creating', 'unknown', 'authorized', 'paid']) {
  test(`${status} attempts block cancellation even if they appear after the expiry scan`, async () => {
    const { client, writes, queries } = createMaintenanceClient(expiredOrder(), [{ orderId: 'expired-order', status }])
    await releaseExpiredOnlineOrders({
      client, failOnError: true,
      dispatchNotifications: async () => assert.fail('Unexpected cancellation'),
    })
    assert.ok(queries[0].where.paymentAttempts.none.status.in.includes(status))
    assert.deepEqual(writes, [])
  })
}

test('expiry cleanup leaves a payment moved to review after the initial scan untouched', async () => {
  const { client, writes } = createMaintenanceClient(expiredOrder({ paymentStatus: 'review_required' }))

  await releaseExpiredOnlineOrders({
    client,
    dispatchNotifications: async () => assert.fail('Orders under review must not be cancelled or notified.'),
    logger: { error: assert.fail },
  })

  assert.equal(writes.length, 0)
})


test('throttled expired order cleanup runs in background, prevents overlap, and respects interval', async () => {
  const { createThrottledExpiredOrderCleanup } = await import('./maintenance.js')
  let currentTime = 1_000_000
  let cleanupCalls = 0
  let finishRun
  const scheduled = []
  const trigger = createThrottledExpiredOrderCleanup({
    intervalMs: 60_000,
    now: () => currentTime,
    cleanup: () => {
      cleanupCalls += 1
      return new Promise((resolve) => { finishRun = resolve })
    },
    scheduleBackground: (_op, task) => {
      scheduled.push(task())
    },
  })

  assert.equal(trigger(), true)
  assert.equal(trigger(), false)
  currentTime += 61_000
  assert.equal(trigger(), false)
  await Promise.resolve()
  assert.equal(cleanupCalls, 1)

  finishRun()
  await Promise.all(scheduled)
  assert.equal(trigger(), true)
  finishRun()
  await Promise.all(scheduled)
  assert.equal(cleanupCalls, 2)
})
