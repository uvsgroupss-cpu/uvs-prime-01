import { z } from 'zod'

const reportQuerySchema = z.object({
  from: z.string().date(),
  to: z.string().date(),
  page: z.coerce.number().int().min(1).max(100000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
}).strict().refine((query) => query.from <= query.to, {
  message: 'Start date must be on or before end date.',
  path: ['from'],
}).refine((query) => {
  const start = Date.parse(`${query.from}T00:00:00.000Z`)
  const end = Date.parse(`${query.to}T00:00:00.000Z`)
  return end - start <= 366 * 24 * 60 * 60 * 1000
}, {
  message: 'Report date ranges cannot exceed 366 days.',
  path: ['to'],
})

function serializeOrder(order) {
  const items = order.items.map((item) => ({
    productName: item.productName,
    quantity: item.quantity,
    lineTotal: Number(item.lineTotal),
  }))
  return {
    id: order.id,
    orderNumber: order.order.orderNumber,
    orderCreatedAt: order.order.createdAt,
    fulfillmentStatus: order.status,
    itemCount: items.reduce((total, item) => total + item.quantity, 0),
    vendorItemSales: items.reduce((total, item) => total + item.lineTotal, 0),
    items,
  }
}

export function createVendorReportController({ prisma }) {
  return {
    getSalesReport: async (request, response) => {
      const input = reportQuerySchema.parse(request.query)
      const from = new Date(`${input.from}T00:00:00.000Z`)
      const toExclusive = new Date(`${input.to}T00:00:00.000Z`)
      toExclusive.setUTCDate(toExclusive.getUTCDate() + 1)
      const orderWhere = {
        vendorId: request.vendorId,
        createdAt: { gte: from, lt: toExclusive },
      }
      const itemWhere = {
        vendorId: request.vendorId,
        vendorOrder: {
          is: {
            vendorId: request.vendorId,
            createdAt: { gte: from, lt: toExclusive },
          },
        },
      }
      const [orderCount, statusGroups, itemAggregate, orders] = await Promise.all([
        prisma.vendorOrder.count({ where: orderWhere }),
        prisma.vendorOrder.groupBy({
          by: ['status'],
          where: orderWhere,
          _count: { _all: true },
        }),
        prisma.orderItem.aggregate({
          where: itemWhere,
          _sum: { quantity: true, lineTotal: true },
          _count: { _all: true },
        }),
        prisma.vendorOrder.findMany({
          where: orderWhere,
          orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
          skip: (input.page - 1) * input.limit,
          take: input.limit,
          select: {
            id: true,
            status: true,
            order: { select: { orderNumber: true, createdAt: true } },
            items: { select: { productName: true, quantity: true, lineTotal: true } },
          },
        }),
      ])
      const statusCounts = Object.fromEntries(statusGroups.map((entry) => [entry.status, entry._count._all]))
      const total = Number(itemAggregate._count?._all || 0)
      response.json({
        data: {
          summary: {
            orderCount,
            itemCount: total,
            unitCount: Number(itemAggregate._sum?.quantity || 0),
            vendorItemSales: Number(itemAggregate._sum?.lineTotal || 0),
            statusCounts,
          },
          items: orders.map(serializeOrder),
          pagination: {
            page: input.page,
            limit: input.limit,
            total: orderCount,
            pages: Math.ceil(orderCount / input.limit),
          },
          period: { from: input.from, to: input.to },
        },
      })
    },
  }
}
