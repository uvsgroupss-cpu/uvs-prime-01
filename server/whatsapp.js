import { prisma } from './db.js'
import { canSendOrderEvent, orderNotificationEventKey } from './order-emails.js'
import { buildWhatsAppMessage } from './whatsapp-templates.js'
import { getWhatsAppProvider } from './whatsapp-provider.js'

export { maskWhatsAppPhone } from './whatsapp-provider.js'

function customerPhone(order) {
  const candidates = [order.contactPhone, order.shippingAddress?.phone, order.user?.phone]
  return candidates.find((phone) => typeof phone === 'string' && /^\+?[0-9]{10,15}$/.test(phone.trim()))?.trim() || ''
}

export async function sendWhatsAppNotification(
  { event, order },
  { logger = console, provider } = {},
) {
  try {
    const to = customerPhone(order)
    if (!to) return { provider: 'mock', status: 'skipped', channel: 'whatsapp', brand: 'UVS Prime', reason: 'missing-recipient' }
    const message = buildWhatsAppMessage(event, order)
    const activeProvider = provider || getWhatsAppProvider({ logger })
    return await activeProvider.send({ to, message, event, orderNumber: order.orderNumber })
  } catch (error) {
    logger.error('WhatsApp notification could not be simulated.', {
      event,
      orderNumber: typeof order?.orderNumber === 'string' ? order.orderNumber : undefined,
      errorCode: typeof error.code === 'string' ? error.code : undefined,
    })
    return { provider: 'mock', status: 'failed', channel: 'whatsapp', brand: 'UVS Prime' }
  }
}

const WHATSAPP_ORDER_SELECT = {
  id: true,
  orderNumber: true,
  total: true,
  paymentMethod: true,
  paymentStatus: true,
  status: true,
  paymentUpdatedAt: true,
  shipmentId: true,
  shipmentStatus: true,
  courierName: true,
  awbCode: true,
  trackingUrl: true,
  contactPhone: true,
  shippingAddress: true,
  user: { select: { phone: true } },
}

export async function dispatchOrderWhatsAppNotification(
  { orderId, event, attemptId },
  { client = prisma, sender = sendWhatsAppNotification, beforeSend } = {},
) {
  try {
    const order = await client.order.findUnique({
      where: { id: orderId },
      select: WHATSAPP_ORDER_SELECT,
    })
    if (!order || !canSendOrderEvent(order, event)) return { sent: false, reason: 'event-not-applicable' }
    if (!customerPhone(order)) return { sent: false, reason: 'missing-recipient' }

    await client.webhookEvent.create({
      data: {
        provider: 'customer-whatsapp',
        eventId: orderNotificationEventKey(order, event, attemptId),
        eventType: event,
      },
    })
    await beforeSend?.()
    const result = await sender({ event, order })
    return { sent: result.status === 'simulated', status: result.status, provider: result.provider }
  } catch (error) {
    if (error.code === 'OUTBOX_LEASE_UNCERTAIN') {
      return { sent: false, reason: 'lease-uncertain' }
    }
    if (error.code === 'P2002') return { sent: false, reason: 'duplicate' }
    console.error('WhatsApp notification dispatch failed safely.', {
      event,
      errorCode: typeof error.code === 'string' ? error.code : undefined,
      status: Number.isInteger(error.status) ? error.status : undefined,
    })
    return { sent: false, reason: 'delivery-failed' }
  }
}
