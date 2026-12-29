import { createHash, timingSafeEqual } from 'node:crypto'
import { prisma } from './db.js'
import { dispatchOrderNotifications } from './order-notifications.js'
import { shippingMode } from './shipping.js'
import { nextOrderStatusFromShipmentEvent, isShipmentCancellationEvent, normalizeShipmentStatus } from './shipping-status.js'
import { confirmShipmentCancellation, cancellationEligibility } from './order-lifecycle.js'
import { razorpayWebhook } from './razorpay-webhook.js'
import { providerStatusTimestamp, trackingEventsFromPayload } from './tracking-events.js'
import { synchronizeVendorOrderDelivery } from './vendor-order-routing.js'
import { synchronizeParentOrderShipmentStatus } from './vendor-shipment-status.js'

export { razorpayWebhook }

function secureEqual(left, right) {
  const a = Buffer.from(String(left || ''))
  const b = Buffer.from(String(right || ''))
  return a.length === b.length && timingSafeEqual(a, b)
}

function normalizeVendorShipmentStatus(providerStatus, currentStatus) {
  const normalized = normalizeShipmentStatus(providerStatus)
  const statuses = new Map([
    ['created', 'created'],
    ['pickup scheduled', 'created'],
    ['pickup generated', 'created'],
    ['ready to ship', 'created'],
    ['shipped', 'in_transit'],
    ['picked up', 'in_transit'],
    ['pickup completed', 'in_transit'],
    ['in transit', 'in_transit'],
    ['out for delivery', 'out_for_delivery'],
    ['delivered', 'delivered'],
    ['delivered successfully', 'delivered'],
    ['cancelled', 'cancelled'],
    ['canceled', 'cancelled'],
    ['shipment cancelled', 'cancelled'],
    ['shipment canceled', 'cancelled'],
    ['returned', 'returned'],
    ['rto', 'returned'],
    ['rto delivered', 'returned'],
    ['failed', 'failed'],
    ['delivery failed', 'failed'],
    ['undelivered', 'failed'],
  ])
  const nextStatus = statuses.get(normalized)
  if (!nextStatus) return currentStatus
  if (['cancelled', 'returned'].includes(currentStatus)) return currentStatus
  if (currentStatus === 'delivered' && nextStatus !== 'returned') return currentStatus
  const rank = { pending_dispatch: 0, created: 1, failed: 1, in_transit: 2, out_for_delivery: 3, delivered: 4 }
  if (rank[nextStatus] < rank[currentStatus] && !['failed', 'cancelled', 'returned'].includes(nextStatus)) {
    return currentStatus
  }
  return nextStatus
}

export async function shiprocketWebhook(request, response) {
  if (shippingMode() !== 'shiprocket') {
    return response.status(404).json({ error: { message: 'Shipping webhook is unavailable.' } })
  }
  const configuredToken = process.env.SHIPROCKET_WEBHOOK_TOKEN
  const suppliedToken = request.get('x-api-key') || request.get('x-shiprocket-token')
  if (!configuredToken || !secureEqual(configuredToken, suppliedToken)) {
    return response.status(401).json({ error: { message: 'Invalid shipping webhook credentials.' } })
  }
  const payload = request.body
  const orderNumber = payload?.order_id || payload?.orderId
  const shipmentId = payload?.shipment_id || payload?.shipmentId
  const status = payload?.current_status || payload?.status
  if (!status || (!orderNumber && !shipmentId)) {
    return response.status(400).json({ error: { message: 'Shipping update is missing order or shipment information.' } })
  }
  const eventId = request.get('x-shiprocket-event-id')
    || createHash('sha256').update(JSON.stringify(payload)).digest('hex')
  const receivedAt = new Date()
  try {
    const { updatedOrder, appliedOrderStatus } = await prisma.$transaction(async (tx) => {
      await tx.webhookEvent.create({
        data: {
          provider: 'shiprocket',
          providerEnvironment: 'not_applicable',
          eventId,
          eventType: String(status),
        },
      })
      const trackingReference = payload?.awb || payload?.awb_code
      const vendorShipment = await tx.vendorShipment.findFirst({
        where: {
          method: 'shiprocket',
          OR: [
            ...(shipmentId ? [{ shipmentId: String(shipmentId) }] : []),
            ...(trackingReference ? [{ trackingNumber: String(trackingReference) }] : []),
            ...(orderNumber ? [{ providerOrderReference: String(orderNumber) }] : []),
          ],
        },
        include: {
          vendorOrder: {
            include: {
              order: {
                select: {
                  id: true,
                  status: true,
                  shippedAt: true,
                },
              },
            },
          },
        },
      })
      if (vendorShipment) {
        const priorOrderStatus = vendorShipment.vendorOrder.order.status
        const receivedAt = new Date()
        const shipmentStatus = normalizeVendorShipmentStatus(status, vendorShipment.status)
        const trackingEvents = trackingEventsFromPayload(payload, String(status), receivedAt)
        await tx.vendorShipmentTrackingEvent.createMany({
          data: trackingEvents.map((event) => ({
            shipmentId: vendorShipment.id,
            provider: 'shiprocket',
            eventKey: `shiprocket:${createHash('sha256').update([
              vendorShipment.id,
              event.status,
              event.description || '',
              event.location || '',
              event.occurredAt.toISOString(),
            ].join('|')).digest('hex')}`,
            ...event,
          })),
          skipDuplicates: true,
        })
        const providerDate = providerStatusTimestamp(payload, status)
        const isDelivered = shipmentStatus === 'delivered'
        const updatedShipment = await tx.vendorShipment.update({
          where: { id: vendorShipment.id },
          data: {
            status: shipmentStatus,
            ...(trackingReference ? { trackingNumber: String(trackingReference).slice(0, 120) } : {}),
            ...(shipmentId ? { shipmentId: String(shipmentId).slice(0, 191) } : {}),
            ...(['in_transit', 'out_for_delivery'].includes(shipmentStatus) && providerDate && !vendorShipment.dispatchDate
              ? { dispatchDate: providerDate }
              : {}),
            ...(isDelivered && providerDate && !vendorShipment.deliveredAt
              ? {
                  deliveredAt: providerDate,
                  deliveredAtSource: 'SHIPROCKET_WEBHOOK',
                  deliveryProviderEventId: eventId,
                }
              : {}),
          },
          select: { id: true, orderId: true, vendorOrderId: true },
        })
        if (['in_transit', 'out_for_delivery'].includes(shipmentStatus)) {
          await tx.vendorOrder.updateMany({
            where: { id: updatedShipment.vendorOrderId, status: { in: ['PENDING', 'PROCESSING'] } },
            data: { status: 'SHIPPED' },
          })
        } else if (isDelivered) {
          await tx.vendorOrder.updateMany({
            where: { id: updatedShipment.vendorOrderId, status: { notIn: ['CANCELLED', 'RETURNED', 'REFUNDED'] } },
            data: { status: 'DELIVERED' },
          })
        }
        await synchronizeParentOrderShipmentStatus(tx, updatedShipment.orderId)
        const currentOrder = await tx.order.findUnique({
          where: { id: updatedShipment.orderId },
          select: { id: true, status: true, deliveredAt: true, deliveredAtSource: true, deliveryProviderEventId: true },
        })
        if (isDelivered
          && currentOrder?.status === 'delivered'
          && currentOrder.deliveredAtSource === 'SHIPROCKET_WEBHOOK'
          && currentOrder.deliveryProviderEventId) {
          await synchronizeVendorOrderDelivery(tx, currentOrder)
        }
        return {
          updatedOrder: currentOrder,
          appliedOrderStatus: currentOrder?.status !== priorOrderStatus
            && (currentOrder?.status === 'delivered' || currentOrder?.status === 'shipped')
            ? currentOrder.status
            : null,
        }
      }
      const order = await tx.order.findFirst({
        where: {
          OR: [
            ...(orderNumber ? [{ orderNumber: String(orderNumber) }] : []),
            ...(shipmentId ? [{ shipmentId: String(shipmentId) }] : []),
            ...((payload?.awb || payload?.awb_code) ? [{ awbCode: String(payload.awb || payload.awb_code) }] : []),
          ],
        },
        include: {
          items: true,
          cancellationRequest: true,
          returnRequest: { select: { status: true } },
          refundReviews: { select: { status: true } },
        },
      })
      if (!order) return { updatedOrder: null, appliedOrderStatus: null }
      const shipmentStatus = String(status).slice(0, 100)
      const trackingEvents = trackingEventsFromPayload(payload, shipmentStatus, receivedAt)
      await tx.orderTrackingEvent.createMany({
        data: trackingEvents.map((event) => ({
          orderId: order.id,
          provider: 'shiprocket',
          eventKey: `shiprocket:${createHash('sha256').update([
            order.id,
            event.status,
            event.description || '',
            event.location || '',
            event.occurredAt.toISOString(),
          ].join('|')).digest('hex')}`,
          ...event,
        })),
        skipDuplicates: true,
      })
      const shipmentCancellationEvent = isShipmentCancellationEvent(status)
      if (shipmentCancellationEvent) {
        await tx.order.update({
          where: { id: order.id },
          data: {
            shipmentStatus,
            ...((payload?.awb || payload?.awb_code) ? { awbCode: String(payload.awb || payload.awb_code).slice(0, 100) } : {}),
          },
        })
        if (['shipment_cancellation_pending', 'shipment_cancellation_failed'].includes(order.cancellationRequest?.status)) {
          if (cancellationEligibility(order)) {
            const result = await confirmShipmentCancellation(tx, {
              orderId: order.id,
              actorId: null,
              confirmed: true,
              reference: String(payload?.awb || payload?.awb_code || shipmentId || status).slice(0, 160),
              note: 'Shipment cancellation confirmed by the shipping provider webhook.',
            })
            return { updatedOrder: result.order, appliedOrderStatus: 'cancelled' }
          }
          await tx.orderCancellationRequest.update({
            where: { id: order.cancellationRequest.id },
            data: {
              status: 'shipment_cancellation_failed',
              shipmentCancellationStatus: 'failed',
              shipmentCancellationReference: String(payload?.awb || payload?.awb_code || shipmentId || status).slice(0, 160),
              shipmentCancellationNote: 'The shipment progressed before cancellation could be confirmed.',
            },
          })
          await tx.orderLifecycleEvent.create({
            data: {
              orderId: order.id,
              eventType: 'shipment_cancellation_failed',
              details: { reason: 'shipment_progressed_before_confirmation', providerStatus: shipmentStatus },
            },
          })
        }
        return {
          updatedOrder: { id: order.id, status: order.status },
          appliedOrderStatus: null,
        }
      }
      const orderStatus = nextOrderStatusFromShipmentEvent(order.status, status)
      const normalizedStatus = normalizeShipmentStatus(status)
      const currentTrackingEvent = trackingEvents.find(
        (event) => normalizeShipmentStatus(event.status) === normalizedStatus,
      ) || trackingEvents[trackingEvents.length - 1]
      const providerDate = providerStatusTimestamp(payload, status)
      const statusOccurredAt = providerDate || currentTrackingEvent.occurredAt
      const orderTrackingReference = payload?.awb || payload?.awb_code
      const isDeliveryEvent = normalizedStatus === 'delivered'
      const hasVerifiedDeliveryTime = isDeliveryEvent && providerDate !== null
      const alreadyVerifiedDelivery = order.deliveredAtSource === 'SHIPROCKET_WEBHOOK'
        && order.deliveredAt && order.deliveryProviderEventId
      const deliveredAt = alreadyVerifiedDelivery
        ? order.deliveredAt
        : hasVerifiedDeliveryTime ? providerDate : order.deliveredAt
      const deliveredAtSource = alreadyVerifiedDelivery
        ? order.deliveredAtSource
        : hasVerifiedDeliveryTime ? 'SHIPROCKET_WEBHOOK' : order.deliveredAtSource
      const deliveryProviderEventId = alreadyVerifiedDelivery
        ? order.deliveryProviderEventId
        : hasVerifiedDeliveryTime ? eventId : order.deliveryProviderEventId
      const updatedOrder = await tx.order.update({
        where: { id: order.id },
        data: {
          shipmentStatus,
          ...(orderStatus ? { status: orderStatus } : {}),
          ...(hasVerifiedDeliveryTime && !alreadyVerifiedDelivery
            ? {
                deliveredAt: providerDate,
                deliveredAtSource: 'SHIPROCKET_WEBHOOK',
                deliveryProviderEventId: eventId,
              }
            : {}),
          ...(orderStatus === 'shipped' && !order.shippedAt && normalizedStatus !== 'out for delivery'
            ? { shippedAt: statusOccurredAt } : {}),
          ...(orderTrackingReference ? { awbCode: String(orderTrackingReference).slice(0, 100) } : {}),
        },
        select: { id: true, status: true },
      })
      if (normalizedStatus === 'delivered' && (orderStatus === 'delivered' || order.status === 'delivered')) {
        await synchronizeVendorOrderDelivery(tx, {
          ...order,
          deliveredAt,
          deliveredAtSource,
          deliveryProviderEventId,
        })
      }
      return { updatedOrder, appliedOrderStatus: orderStatus }
    }, { isolationLevel: 'Serializable' })
    if (appliedOrderStatus === 'delivered') {
      await dispatchOrderNotifications({ orderId: updatedOrder.id, event: 'delivery' })
    } else if (appliedOrderStatus === 'cancelled') {
      await dispatchOrderNotifications({ orderId: updatedOrder.id, event: 'cancellation' })
    } else if (appliedOrderStatus === 'shipped') {
      await dispatchOrderNotifications({ orderId: updatedOrder.id, event: 'shipment' })
    }
    response.status(200).json({ data: { received: true } })
  } catch (error) {
    if (error.code === 'P2002') return response.status(200).json({ data: { received: true, duplicate: true } })
    console.error('Shiprocket webhook processing failed.', {
      eventId,
      errorCode: typeof error.code === 'string' ? error.code : undefined,
    })
    response.status(500).json({ error: { message: 'Shipping event could not be processed. The provider may retry.' } })
  }
}
