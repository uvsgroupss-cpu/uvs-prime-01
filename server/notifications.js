import { prisma } from './db.js'
import { canSendOrderEvent, orderNotificationEventKey } from './order-emails.js'
import { getBrowserNotificationProvider } from './notification-provider.js'

const EVENT_TYPES = Object.freeze({
  order_confirmation: 'ORDER_CONFIRMED',
  cod_confirmation: 'COD_CONFIRMED',
  payment_success: 'PAYMENT_SUCCESS',
  payment_failure: 'PAYMENT_FAILED',
  shipment: 'SHIPMENT_CREATED',
  delivery: 'ORDER_DELIVERED',
  cancellation: 'ORDER_CANCELLED',
})

function orderNumber(order) {
  return typeof order.orderNumber === 'string' ? order.orderNumber : ''
}

function notificationContent(event, order) {
  const number = orderNumber(order)
  const messages = {
    order_confirmation: ['Order confirmed', `Your UVS Prime order #${number} has been confirmed.`],
    cod_confirmation: ['Cash on Delivery confirmed', `Your UVS Prime Cash on Delivery order #${number} has been confirmed.`],
    payment_success: ['Payment successful', `Payment for UVS Prime order #${number} was received successfully.`],
    payment_failure: ['Payment not completed', `Payment for UVS Prime order #${number} was not completed. Review your payment options in your UVS Prime account.`],
    shipment: [
      'Shipment update',
      `Your UVS Prime order #${number} has a shipping update${order.shipmentStatus ? `: ${order.shipmentStatus}` : '.'}`,
    ],
    delivery: ['Order delivered', `Your UVS Prime order #${number} has been delivered.`],
    cancellation: ['Order cancelled', `Your UVS Prime order #${number} has been cancelled.`],
  }
  const [title, message] = messages[event] || []
  if (!title) throw new TypeError('Unsupported browser notification event.')
  return { type: EVENT_TYPES[event], title, message }
}

export async function createOrderBrowserNotification(
  { orderId, event, attemptId },
  { client = prisma, provider, logger = console, beforeSideEffect } = {},
) {
  try {
    const activeProvider = provider || getBrowserNotificationProvider({ logger })
    const order = await client.order.findUnique({
      where: { id: orderId },
      select: {
        id: true,
        userId: true,
        orderNumber: true,
        status: true,
        paymentMethod: true,
        paymentStatus: true,
        paymentUpdatedAt: true,
        shipmentId: true,
        shipmentStatus: true,
        awbCode: true,
      },
    })
    if (!order || !canSendOrderEvent(order, event)) return { created: false, reason: 'event-not-applicable' }
    const content = notificationContent(event, order)
    await beforeSideEffect?.()
    const notification = await client.$transaction(async (transaction) => {
      await transaction.webhookEvent.create({
        data: {
          provider: 'customer-browser-notification',
          eventId: orderNotificationEventKey(order, event, attemptId),
          eventType: event,
        },
      })
      return transaction.browserNotification.create({
        data: {
          userId: order.userId,
          orderId: order.id,
          actionUrl: '/account',
          ...content,
        },
        select: {
          id: true,
          type: true,
          title: true,
          message: true,
          orderId: true,
          actionUrl: true,
          readAt: true,
          createdAt: true,
        },
      })
    })
    try {
      await beforeSideEffect?.()
      const delivery = await activeProvider.send(notification)
      return { created: true, status: delivery.status, notification }
    } catch (error) {
      logger.error('Browser notification provider failed safely.', {
        event,
        errorCode: typeof error.code === 'string' ? error.code : undefined,
      })
      return { created: true, status: 'provider-failed', notification }
    }
  } catch (error) {
    if (error.code === 'P2002') return { created: false, reason: 'duplicate' }
    logger.error('Browser notification creation failed safely.', {
      event,
      errorCode: typeof error.code === 'string' ? error.code : undefined,
    })
    return { created: false, reason: 'creation-failed' }
  }
}

export async function listCustomerNotifications(client, userId) {
  const [notifications, unreadCount] = await Promise.all([
    client.browserNotification.findMany({
      where: { userId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 50,
      select: {
        id: true,
        type: true,
        title: true,
        message: true,
        orderId: true,
        actionUrl: true,
        readAt: true,
        createdAt: true,
      },
    }),
    client.browserNotification.count({ where: { userId, readAt: null } }),
  ])
  return { items: notifications, unreadCount }
}

export async function markCustomerNotificationRead(client, userId, notificationId) {
  const result = await client.browserNotification.updateMany({
    where: { id: notificationId, userId, readAt: null },
    data: { readAt: new Date() },
  })
  if (result.count) {
    return client.browserNotification.findFirst({
      where: { id: notificationId, userId },
      select: { id: true, readAt: true },
    })
  }
  return client.browserNotification.findFirst({
    where: { id: notificationId, userId },
    select: { id: true, readAt: true },
  })
}

export async function markAllCustomerNotificationsRead(client, userId) {
  const result = await client.browserNotification.updateMany({
    where: { userId, readAt: null },
    data: { readAt: new Date() },
  })
  return result.count
}
