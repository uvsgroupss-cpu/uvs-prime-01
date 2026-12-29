import { z } from 'zod'

const listQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(100000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: z.enum(['PENDING', 'PROCESSING', 'SHIPPED', 'DELIVERED']).optional(),
  q: z.string().trim().max(120).optional(),
}).strict()

const updateStatusSchema = z.object({
  status: z.enum(['PROCESSING', 'SHIPPED']),
}).strict()

const CANCELLATION_IN_REVIEW = new Set([
  'requested',
  'shipment_cancellation_pending',
  'shipment_cancellation_failed',
])

function requestError(message, status) {
  const error = new Error(message)
  error.status = status
  return error
}

function vendorAfterSalesSelect(vendorId) {
  const vendorReturnItems = { orderItem: { is: { vendorId } } }
  return {
    cancellationRequest: { select: { status: true, shipmentCancellationStatus: true } },
    returnRequest: {
      select: {
        status: true,
        items: {
          where: vendorReturnItems,
          select: { id: true },
        },
      },
    },
    refundReviews: {
      where: {
        OR: [
          { source: 'cancellation' },
          {
            source: 'return',
            returnRequest: { is: { items: { some: vendorReturnItems } } },
          },
        ],
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 5,
      select: { source: true, status: true, createdAt: true },
    },
  }
}

function serializedAfterSales(order) {
  const hasVendorReturn = Boolean(order.returnRequest?.items?.length)
  return {
    cancellationStatus: order.cancellationRequest?.status || null,
    shipmentCancellationStatus: order.cancellationRequest?.shipmentCancellationStatus || null,
    returnStatus: hasVendorReturn ? order.returnRequest.status : null,
    refunds: (order.refundReviews || [])
      .filter((refund) => refund.source === 'cancellation' || (refund.source === 'return' && hasVendorReturn))
      .map((refund) => ({
        source: refund.source,
        status: refund.status,
        createdAt: refund.createdAt,
      })),
  }
}

function serializedItems(items) {
  return items.map((item) => ({
    id: item.id,
    productName: item.productName,
    productSlug: item.productSlug,
    image: item.image,
    sku: item.sku,
    variantAttributes: item.variantAttributes,
    unitPrice: Number(item.unitPrice),
    quantity: item.quantity,
    lineTotal: Number(item.lineTotal),
    freeDelivery: item.freeDelivery ?? null,
  }))
}

function serializedOrderSummary(vendorOrder) {
  const items = serializedItems(vendorOrder.items)
  return {
    id: vendorOrder.id,
    status: vendorOrder.status,
    createdAt: vendorOrder.createdAt,
    updatedAt: vendorOrder.updatedAt,
    orderNumber: vendorOrder.order.orderNumber,
    orderCreatedAt: vendorOrder.order.createdAt,
    orderStatus: vendorOrder.order.status,
    paymentMethod: vendorOrder.order.paymentMethod,
    paymentStatus: vendorOrder.order.paymentStatus,
    afterSales: serializedAfterSales(vendorOrder.order),
    itemCount: items.reduce((count, item) => count + item.quantity, 0),
    vendorTotal: items.reduce((total, item) => total + item.lineTotal, 0),
    shipment: serializedVendorShipment(vendorOrder.shipment),
    items,
  }
}

function serializedVendorShipment(shipment) {
  if (!shipment) return null
  return {
    method: shipment.method,
    status: shipment.status,
    courierName: shipment.courierName,
    trackingNumber: shipment.trackingNumber,
    trackingUrl: shipment.trackingUrl,
    dispatchDate: shipment.dispatchDate,
    deliveredAt: shipment.deliveredAt,
    events: shipment.trackingEvents || [],
  }
}

function serializedShippingAddress(address) {
  if (!address || typeof address !== 'object' || Array.isArray(address)) return null
  return Object.fromEntries(
    ['fullName', 'phone', 'line1', 'locality', 'city', 'state', 'pincode', 'landmark']
      .filter((field) => address[field] !== undefined && address[field] !== null)
      .map((field) => [field, address[field]]),
  )
}

function orderAllowsFulfillment(order) {
  if (order.status === 'cancelled' || CANCELLATION_IN_REVIEW.has(order.cancellationRequest?.status)) return false
  if (order.paymentMethod === 'cod') return ['pending', 'paid'].includes(order.paymentStatus)
  return order.paymentStatus === 'paid'
}

function statusTransitionAllowed(currentStatus, nextStatus) {
  return (currentStatus === 'PENDING' && nextStatus === 'PROCESSING')
    || (currentStatus === 'PROCESSING' && nextStatus === 'SHIPPED')
}

export function createVendorOrderController({ prisma }) {
  return {
    listOrders: async (request, response) => {
      const input = listQuerySchema.parse(request.query)
      const where = {
        vendorId: request.vendorId,
        ...(input.status ? { status: input.status } : {}),
        ...(input.q ? {
          order: { is: { orderNumber: { contains: input.q, mode: 'insensitive' } } },
        } : {}),
      }
      const [orders, total] = await Promise.all([
        prisma.vendorOrder.findMany({
          where,
          orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
          skip: (input.page - 1) * input.limit,
          take: input.limit,
          select: {
            id: true,
            status: true,
            createdAt: true,
            updatedAt: true,
            order: {
              select: {
                orderNumber: true,
                createdAt: true,
                status: true,
                paymentMethod: true,
                paymentStatus: true,
                ...vendorAfterSalesSelect(request.vendorId),
              },
            },
            shipment: {
              select: {
                method: true,
                status: true,
                courierName: true,
                trackingNumber: true,
                trackingUrl: true,
                dispatchDate: true,
                deliveredAt: true,
              },
            },
            items: {
              select: {
                id: true,
                productName: true,
                productSlug: true,
                image: true,
                sku: true,
                variantAttributes: true,
                unitPrice: true,
                quantity: true,
                lineTotal: true,
                freeDelivery: true,
              },
            },
          },
        }),
        prisma.vendorOrder.count({ where }),
      ])
      response.json({
        data: {
          items: orders.map(serializedOrderSummary),
          pagination: {
            page: input.page,
            limit: input.limit,
            total,
            pages: Math.ceil(total / input.limit),
          },
        },
      })
    },

    getOrder: async (request, response) => {
      const vendorOrderId = z.string().trim().min(1).max(191).parse(request.params.id)
      const vendorOrder = await prisma.vendorOrder.findFirst({
        where: { id: vendorOrderId, vendorId: request.vendorId },
        select: {
          id: true,
          orderId: true,
          vendorId: true,
          status: true,
          createdAt: true,
          updatedAt: true,
          shipment: {
            include: {
              trackingEvents: {
                orderBy: [{ occurredAt: 'asc' }, { receivedAt: 'asc' }],
              },
            },
          },
          order: {
            select: {
              orderNumber: true,
              createdAt: true,
              status: true,
              paymentMethod: true,
              paymentStatus: true,
              shippingAddress: true,
              contactPhone: true,
              ...vendorAfterSalesSelect(request.vendorId),
            },
          },
          items: {
            select: {
              id: true,
              productName: true,
              productSlug: true,
              image: true,
              sku: true,
              variantAttributes: true,
              unitPrice: true,
              quantity: true,
              lineTotal: true,
              freeDelivery: true,
            },
          },
        },
      })
      if (!vendorOrder) return response.status(404).json({ error: { message: 'Vendor order not found.' } })

      const items = serializedItems(vendorOrder.items)
      const order = vendorOrder.order
      const shippingAddress = serializedShippingAddress(order.shippingAddress)
      response.json({
        data: {
          id: vendorOrder.id,
          orderNumber: order.orderNumber,
          status: vendorOrder.status,
          orderStatus: order.status,
          paymentMethod: order.paymentMethod,
          paymentStatus: order.paymentStatus,
          createdAt: vendorOrder.createdAt,
          orderCreatedAt: order.createdAt,
          shippingAddress,
          ...(!shippingAddress?.phone && order.contactPhone != null
            ? { contactPhone: order.contactPhone }
            : {}),
          fulfillmentAvailable: orderAllowsFulfillment(order),
          afterSales: serializedAfterSales(order),
          shipment: serializedVendorShipment(vendorOrder.shipment),
          items,
          itemCount: items.reduce((count, item) => count + item.quantity, 0),
          vendorTotal: items.reduce((total, item) => total + item.lineTotal, 0),
        },
      })
    },

    updateStatus: async (request, response) => {
      const vendorOrderId = z.string().trim().min(1).max(191).parse(request.params.id)
      const input = updateStatusSchema.parse(request.body)
      const updated = await prisma.$transaction(async (tx) => {
        const vendorOrder = await tx.vendorOrder.findFirst({
          where: { id: vendorOrderId, vendorId: request.vendorId },
          select: {
            id: true,
            vendorId: true,
            status: true,
            order: {
              select: {
                status: true,
                paymentMethod: true,
                paymentStatus: true,
                cancellationRequest: { select: { status: true } },
              },
            },
          },
        })
        if (!vendorOrder) return null
        if (!orderAllowsFulfillment(vendorOrder.order)) {
          throw requestError('This order is not eligible for vendor fulfillment yet.', 409)
        }
        if (input.status === vendorOrder.status) return vendorOrder
        if (!statusTransitionAllowed(vendorOrder.status, input.status)) {
          throw requestError('The vendor order status transition is not allowed.', 409)
        }

        const result = await tx.vendorOrder.updateMany({
          where: {
            id: vendorOrder.id,
            vendorId: request.vendorId,
            status: vendorOrder.status,
          },
          data: { status: input.status },
        })
        if (result.count !== 1) {
          throw requestError('The vendor order changed while you were updating it. Refresh and try again.', 409)
        }
        return tx.vendorOrder.findFirst({
          where: { id: vendorOrder.id, vendorId: request.vendorId },
          select: { id: true, status: true, updatedAt: true },
        })
      })
      if (!updated) return response.status(404).json({ error: { message: 'Vendor order not found.' } })
      response.json({ data: updated })
    },
  }
}
