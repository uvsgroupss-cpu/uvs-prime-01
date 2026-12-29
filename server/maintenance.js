import { prisma } from './db.js'
import { runInBackground } from './background.js'
import { dispatchOrderNotifications } from './order-notifications.js'
import { safeErrorMetadata } from './safe-log-metadata.js'
import { releaseOrderItemStock } from './product-inventory.js'
import { randomUUID } from 'node:crypto'

const protectedAttempts = ['creating', 'unknown', 'authorized', 'paid']
const expirableStatuses = ['pending', 'processing', 'failed']

export async function releaseExpiredOnlineOrders({
  client = prisma,
  dispatchNotifications = dispatchOrderNotifications,
  logger = console,
  failOnError = false,
} = {}) {
  if (!client) return
  let failedOrders = 0
  const expired = await client.order.findMany({
    where: {
      paymentMethod: 'online',
      paymentStatus: { in: expirableStatuses },
      status: { not: 'cancelled' },
      paymentExpiresAt: { lte: new Date() },
      paymentAttempts: { none: { status: { in: protectedAttempts } } },
      OR: [{ stockReserved: true }, { couponUsageCounted: true }, { paymentStatus: { in: ['pending', 'processing'] } }],
    },
    select: { id: true },
    take: 100,
  })
  for (const candidate of expired) {
    try {
      const cancelled = await client.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${candidate.id} FOR UPDATE`
        const order = await tx.order.findUnique({ where: { id: candidate.id }, include: { items: true } })
        if (!order || order.paymentMethod !== 'online'
          || !expirableStatuses.includes(order.paymentStatus) || order.status === 'cancelled'
          || !order.paymentExpiresAt || order.paymentExpiresAt > new Date()) return false
        const protectedAttempt = await tx.paymentAttempt.findFirst({
          where: { orderId: order.id, status: { in: protectedAttempts } },
          select: { id: true },
        })
        if (protectedAttempt) return false
        if (order.stockReserved) {
          const reservationId = order.stockReservationId || randomUUID()
          for (const item of order.items) {
            await releaseOrderItemStock(tx, item, { reservationId })
          }
        }
        if (order.couponUsageCounted && order.couponCode) {
          await tx.coupon.updateMany({
            where: { code: order.couponCode, usageCount: { gt: 0 } },
            data: { usageCount: { decrement: 1 } },
          })
        }
        await tx.paymentAttempt.updateMany({
          where: { orderId: order.id, status: { in: ['created', 'processing'] } },
          data: { status: 'cancelled', failureReason: 'The payment session expired.' },
        })
        await tx.order.update({
          where: { id: order.id },
          data: {
            paymentStatus: 'cancelled',
            status: 'cancelled',
            paymentUpdatedAt: new Date(),
            stockReserved: false,
            stockReservationId: null,
            couponUsageCounted: false,
          },
        })
        return true
      }, { isolationLevel: 'Serializable' })
      if (cancelled) {
        try {
          await dispatchNotifications({ orderId: candidate.id, event: 'cancellation' })
        } catch (error) {
          logger.error('Expired order cancellation notification failed safely.', safeErrorMetadata(error))
        }
      }
    } catch (error) {
      failedOrders += 1
      logger.error('Unable to release expired online order reservation.', safeErrorMetadata(error))
    }
  }
  if (failOnError && failedOrders > 0) {
    throw new Error(`${failedOrders} expired online order reservation(s) could not be released.`)
  }
}

export function createThrottledExpiredOrderCleanup({
  intervalMs = 60_000,
  cleanup = releaseExpiredOnlineOrders,
  scheduleBackground = runInBackground,
  now = () => Date.now(),
} = {}) {
  if (!Number.isSafeInteger(intervalMs) || intervalMs <= 0) {
    throw new Error('Expired order cleanup throttle interval must be a positive integer.')
  }
  let lastStartedAt = -Infinity
  let active = false
  return () => {
    const currentTime = now()
    if (active || currentTime - lastStartedAt < intervalMs) return false
    lastStartedAt = currentTime
    active = true
    scheduleBackground('orders.expired-cleanup', async () => {
      try {
        await cleanup()
      } finally {
        active = false
      }
    })
    return true
  }
}
