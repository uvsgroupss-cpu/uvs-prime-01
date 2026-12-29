import {
  sendCodOrderConfirmationEmail,
  sendDeliveryEmail,
  sendOrderCancellationEmail,
  sendOrderConfirmationEmail,
  sendPaymentFailureEmail,
  sendPaymentSuccessEmail,
  sendRefundEmail,
  sendShipmentEmail,
} from './email.js'
import { prisma } from './db.js'
import { generateInvoicePdf, getInvoiceFilename } from './invoice.js'
import { normalizeProviderOutcome, PROVIDER_OUTCOMES } from './provider-outcomes.js'

const ORDER_EMAIL_SENDERS = {
  order_confirmation: sendOrderConfirmationEmail,
  cod_confirmation: sendCodOrderConfirmationEmail,
  payment_success: sendPaymentSuccessEmail,
  payment_failure: sendPaymentFailureEmail,
  shipment: sendShipmentEmail,
  delivery: sendDeliveryEmail,
  cancellation: sendOrderCancellationEmail,
  refund: sendRefundEmail,
}

const ORDER_EMAIL_SELECT = {
  id: true,
  orderNumber: true,
  subtotal: true,
  discount: true,
  shipping: true,
  codFee: true,
  total: true,
  couponCode: true,
  shippingAddress: true,
  contactEmail: true,
  contactPhone: true,
  paymentMethod: true,
  paymentStatus: true,
  paymentUpdatedAt: true,
  razorpayPaymentId: true,
  status: true,
  createdAt: true,
  shipmentId: true,
  shipmentStatus: true,
  courierName: true,
  awbCode: true,
  trackingUrl: true,
  user: { select: { name: true } },
  items: {
    select: {
      productName: true,
      quantity: true,
      unitPrice: true,
      lineTotal: true,
      image: true,
      gstRate: true,
      taxableValue: true,
      gstAmount: true,
    },
  },
}

export function orderNotificationEventKey(order, event, attemptId) {
  if (event === 'payment_failure') {
    const attempt = attemptId || order.paymentAttempts?.[0]?.id || order.paymentUpdatedAt?.toISOString() || 'unknown'
    return `${order.id}:payment_failure:${attempt}`
  }
  if (event === 'shipment') {
    return `${order.id}:shipment:${order.shipmentId || 'unknown'}:${order.shipmentStatus || 'unknown'}:${order.awbCode || 'none'}`
  }
  return `${order.id}:${event}`
}

export function canSendOrderEvent(order, event) {
  if (event === 'order_confirmation') return true
  if (event === 'cod_confirmation') return order.paymentMethod === 'cod'
  if (event === 'payment_success') return order.paymentMethod === 'online' && order.paymentStatus === 'paid'
  if (event === 'payment_failure') return order.paymentMethod === 'online' && ['failed', 'cancelled'].includes(order.paymentStatus)
  if (event === 'shipment') return Boolean(order.shipmentId && order.shipmentStatus && order.shipmentStatus !== 'creating')
  if (event === 'delivery') return order.status === 'delivered' || order.shipmentStatus === 'delivered'
  if (event === 'cancellation') return order.status === 'cancelled'
  if (event === 'refund') return order.paymentStatus === 'refunded'
  return false
}

export async function dispatchOrderEmail(
  { orderId, event, attemptId },
  { client = prisma, senders = ORDER_EMAIL_SENDERS, createInvoice = generateInvoicePdf, beforeSend } = {},
) {
  const sender = senders[event]
  if (!sender || !orderId) return { sent: false, reason: 'unsupported-event' }

  let order
  let claimedEvent
  let senderStarted = false
  try {
    order = await client.order.findUnique({
      where: { id: orderId },
      select: ORDER_EMAIL_SELECT,
    })
    if (!order || !canSendOrderEvent(order, event)) return { sent: false, reason: 'event-not-applicable' }

    const id = orderNotificationEventKey(order, event, attemptId)
    await client.webhookEvent.create({
      data: { provider: 'customer-email', eventId: id, eventType: event },
    })
    claimedEvent = { provider: 'customer-email', eventId: id }

    let attachments
    if (event === 'order_confirmation' || event === 'cod_confirmation') {
      try {
        attachments = [{
          filename: getInvoiceFilename(order),
          content: await createInvoice(order),
        }]
      } catch (error) {
        console.error('Order invoice attachment could not be generated.', {
          event,
          errorCode: typeof error.code === 'string' ? error.code : undefined,
        })
      }
    }

    await beforeSend?.()
    senderStarted = true
    const result = await sender({
      order,
      customerName: order.user?.name || order.shippingAddress?.fullName,
      to: order.contactEmail,
      ...(attachments ? { attachments } : {}),
    })
    const { outcome } = normalizeProviderOutcome(result)
    if (result?.preview === true) {
      await releaseEmailClaim(client, claimedEvent, event)
      claimedEvent = null
      return { sent: false, reason: 'preview', preview: true, outcome }
    }
    if (outcome === PROVIDER_OUTCOMES.CONFIRMED_SUCCESS) {
      return { sent: true, outcome }
    }
    if (outcome === PROVIDER_OUTCOMES.CONFIRMED_UNSUCCESSFUL) {
      await releaseEmailClaim(client, claimedEvent, event)
      claimedEvent = null
      return { sent: false, reason: 'delivery-failed', outcome }
    }
    return { sent: false, reason: 'delivery-unknown', outcome: PROVIDER_OUTCOMES.UNKNOWN }
  } catch (error) {
    if (error.code === 'OUTBOX_LEASE_UNCERTAIN') {
      await releaseEmailClaim(client, claimedEvent, event)
      claimedEvent = null
      return { sent: false, reason: 'lease-uncertain', outcome: PROVIDER_OUTCOMES.UNKNOWN }
    }
    if (error.code === 'P2002') {
      return { sent: false, reason: 'duplicate', outcome: PROVIDER_OUTCOMES.UNKNOWN }
    }
    const outcome = senderStarted
      ? normalizeProviderOutcome(error.outcome ? { outcome: error.outcome } : error).outcome
      : PROVIDER_OUTCOMES.CONFIRMED_UNSUCCESSFUL
    if (outcome === PROVIDER_OUTCOMES.CONFIRMED_UNSUCCESSFUL) {
      await releaseEmailClaim(client, claimedEvent, event)
      claimedEvent = null
    }
    console.error('Customer email event could not be delivered.', {
      event,
      errorCode: typeof error.code === 'string' ? error.code : undefined,
      status: Number.isInteger(error.status) ? error.status : undefined,
    })
    return {
      sent: false,
      reason: outcome === PROVIDER_OUTCOMES.UNKNOWN ? 'delivery-unknown' : 'delivery-failed',
      outcome,
    }
  }
}

async function releaseEmailClaim(client, claimedEvent, event) {
  if (!claimedEvent) return
  try {
    await client.webhookEvent.deleteMany({ where: claimedEvent })
  } catch {
    console.error('Failed order email claim could not be released.', { event })
  }
}
