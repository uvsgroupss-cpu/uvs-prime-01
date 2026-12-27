import { z } from 'zod'
import { synchronizeParentOrderShipmentStatus } from '../vendor-shipment-status.js'

const shipmentStatuses = [
  'pending_dispatch',
  'created',
  'in_transit',
  'out_for_delivery',
  'delivered',
  'failed',
  'cancelled',
  'returned',
]
const listQuerySchema = z.object({
  page: z.string().regex(/^[1-9]\d{0,5}$/).optional().transform((value) => Number(value || 1)),
  limit: z.string().regex(/^[1-9]\d{0,2}$/).optional().transform((value) => Math.min(Number(value || 20), 100)),
  status: z.enum(shipmentStatuses).optional(),
  q: z.string().trim().max(120).optional(),
}).strict()
const trackingUrlSchema = z.string().trim().max(2048).nullable().optional().refine((value) => {
  if (value === null || value === undefined || value === '') return true
  try {
    const url = new URL(value)
    return ['http:', 'https:'].includes(url.protocol) && Boolean(url.hostname) && !url.username && !url.password
  } catch {
    return false
  }
})
const updateSchema = z.object({
  status: z.enum(shipmentStatuses).optional(),
  courierName: z.string().trim().min(1).max(120).nullable().optional(),
  trackingNumber: z.string().trim().min(1).max(120).nullable().optional(),
  trackingUrl: trackingUrlSchema,
  dispatchDate: z.string().date().optional(),
  deliveryConfirmed: z.boolean().optional(),
}).strict().refine((input) => Object.keys(input).length > 0, 'Provide at least one shipment field to update.')

function requestError(message, status = 400) {
  return Object.assign(new Error(message), { status })
}

function shipmentDto(shipment) {
  const vendorOrder = shipment.vendorOrder
  const order = vendorOrder.order
  return {
    id: shipment.id,
    method: shipment.method,
    status: shipment.status,
    courierName: shipment.courierName,
    trackingNumber: shipment.trackingNumber,
    trackingUrl: shipment.trackingUrl,
    dispatchDate: shipment.dispatchDate,
    deliveredAt: shipment.deliveredAt,
    shipmentError: shipment.shipmentError,
    updatedAt: shipment.updatedAt,
    vendor: { id: vendorOrder.vendorId, name: vendorOrder.vendor.displayName },
    order: {
      id: order.id,
      orderNumber: order.orderNumber,
      status: order.status,
      customerName: order.user.name,
      address: order.shippingAddress,
    },
  }
}

function statusTransitionAllowed(current, next) {
  if (current === next) return true
  const allowed = {
    pending_dispatch: ['created', 'in_transit', 'failed', 'cancelled'],
    created: ['in_transit', 'failed', 'cancelled'],
    in_transit: ['out_for_delivery', 'delivered', 'failed', 'returned'],
    out_for_delivery: ['delivered', 'failed', 'returned'],
    delivered: ['returned'],
    failed: ['created', 'in_transit', 'cancelled'],
    cancelled: [],
    returned: [],
  }
  return allowed[current]?.includes(next) === true
}

export function createAdminVendorShipmentController({ prisma }) {
  return {
    list: async (request, response) => {
      const input = listQuerySchema.parse(request.query)
      const where = {
        ...(input.status ? { status: input.status } : {}),
        ...(input.q ? {
          vendorOrder: {
            is: {
              order: {
                is: { orderNumber: { contains: input.q, mode: 'insensitive' } },
              },
            },
          },
        } : {}),
      }
      const [shipments, total] = await Promise.all([
        prisma.vendorShipment.findMany({
          where,
          orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
          skip: (input.page - 1) * input.limit,
          take: input.limit,
          include: {
            vendorOrder: {
              include: {
                vendor: { select: { displayName: true } },
                order: { select: { id: true, orderNumber: true, status: true, shippingAddress: true, user: { select: { name: true } } } },
              },
            },
          },
        }),
        prisma.vendorShipment.count({ where }),
      ])
      response.json({
        data: {
          items: shipments.map(shipmentDto),
          pagination: { page: input.page, limit: input.limit, total, pages: Math.ceil(total / input.limit) },
        },
      })
    },

    update: async (request, response) => {
      const id = z.string().trim().min(1).max(191).parse(request.params.id)
      const input = updateSchema.parse(request.body)
      if (input.deliveryConfirmed && input.status && input.status !== 'delivered') {
        throw requestError('Delivery confirmation can only accompany the delivered status.')
      }
      if (input.status === 'delivered' && input.deliveryConfirmed !== true) {
        throw requestError('Explicit delivery confirmation is required to mark a shipment delivered.')
      }
      const updated = await prisma.$transaction(async (tx) => {
        const current = await tx.vendorShipment.findUnique({
          where: { id },
          include: {
            vendorOrder: {
              include: {
                order: {
                  select: {
                    id: true,
                    status: true,
                    shippedAt: true,
                    cancellationRequest: { select: { status: true } },
                  },
                },
              },
            },
          },
        })
        if (!current) return null
        if (current.method !== 'manual') {
          throw requestError('Shiprocket tracking is updated from verified provider webhooks.', 409)
        }
        if (['requested', 'shipment_cancellation_pending', 'shipment_cancellation_failed'].includes(current.vendorOrder.order.cancellationRequest?.status)) {
          throw requestError('Shipment tracking cannot change while the order cancellation is being reviewed.', 409)
        }
        const nextStatus = input.deliveryConfirmed ? 'delivered' : input.status || current.status
        if (!statusTransitionAllowed(current.status, nextStatus)) {
          throw requestError('This manual shipment status transition is not allowed.', 409)
        }
        const courierName = input.courierName !== undefined ? input.courierName : current.courierName
        const trackingNumber = input.trackingNumber !== undefined ? input.trackingNumber : current.trackingNumber
        const requiresTracking = ['in_transit', 'out_for_delivery', 'delivered', 'returned'].includes(nextStatus)
        if (requiresTracking && (!courierName || !trackingNumber)) {
          throw requestError('Enter the courier company and tracking number before dispatch or delivery confirmation.')
        }
        const now = new Date()
        const dispatchDate = input.dispatchDate
          ? new Date(`${input.dispatchDate}T00:00:00.000Z`)
          : current.dispatchDate || (['in_transit', 'out_for_delivery', 'delivered'].includes(nextStatus) ? now : null)
        if (dispatchDate && dispatchDate > now) {
          throw requestError('Dispatch date cannot be in the future.')
        }
        const changed = await tx.vendorShipment.updateMany({
          where: { id, updatedAt: current.updatedAt },
          data: {
            status: nextStatus,
            ...(input.courierName !== undefined ? { courierName: input.courierName || null } : {}),
            ...(input.trackingNumber !== undefined ? { trackingNumber: input.trackingNumber || null } : {}),
            ...(input.trackingUrl !== undefined ? { trackingUrl: input.trackingUrl || null } : {}),
            ...(dispatchDate ? { dispatchDate } : {}),
            ...(input.deliveryConfirmed && !current.deliveredAt ? {
              deliveredAt: now,
              deliveredAtSource: 'ADMIN_CONFIRMED',
              deliveryProviderEventId: null,
            } : {}),
          },
        })
        if (changed.count !== 1) throw requestError('The shipment changed during this update. Reload and try again.', 409)
        if (nextStatus === 'in_transit' || nextStatus === 'out_for_delivery') {
          await tx.vendorOrder.updateMany({
            where: { id: current.vendorOrderId, status: { in: ['PENDING', 'PROCESSING'] } },
            data: { status: 'SHIPPED' },
          })
        } else if (nextStatus === 'delivered') {
          await tx.vendorOrder.updateMany({
            where: { id: current.vendorOrderId, status: { notIn: ['CANCELLED', 'RETURNED', 'REFUNDED'] } },
            data: { status: 'DELIVERED' },
          })
        }
        if (['in_transit', 'out_for_delivery', 'delivered'].includes(nextStatus)) {
          await synchronizeParentOrderShipmentStatus(tx, current.orderId)
        }
        if (nextStatus !== current.status) {
          await tx.vendorShipmentTrackingEvent.create({
            data: {
              shipmentId: current.id,
              provider: 'manual',
              eventKey: `manual:${current.id}:${current.updatedAt.toISOString()}:${nextStatus}`,
              status: nextStatus,
              description: input.deliveryConfirmed ? 'Delivery confirmed by Admin.' : null,
              occurredAt: now,
            },
          })
        }
        return tx.vendorShipment.findUnique({
          where: { id },
          include: {
            vendorOrder: {
              include: {
                vendor: { select: { displayName: true } },
                order: { select: { id: true, orderNumber: true, status: true, shippingAddress: true, user: { select: { name: true } } } },
              },
            },
          },
        })
      }, { isolationLevel: 'Serializable' })
      if (!updated) return response.status(404).json({ error: { message: 'Vendor shipment not found.' } })
      response.json({ data: shipmentDto(updated) })
    },
  }
}
