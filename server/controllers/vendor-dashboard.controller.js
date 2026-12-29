import { LOW_STOCK_THRESHOLD } from '../product-constants.js'

export function createVendorDashboardController({ prisma }) {
  return {
    getSummary: async (request, response) => {
      const vendorId = request.vendorId
      const [productCount, lowStockCount, outOfStockCount, orderStatuses, recentOrders] = await Promise.all([
        prisma.product.count({ where: { vendorId } }),
        prisma.product.count({
          where: {
            vendorId,
            status: 'published',
            isActive: true,
            stock: { gt: 0, lte: LOW_STOCK_THRESHOLD },
          },
        }),
        prisma.product.count({
          where: { vendorId, status: 'published', isActive: true, stock: 0 },
        }),
        prisma.vendorOrder.groupBy({
          by: ['status'],
          where: { vendorId },
          _count: { _all: true },
        }),
        prisma.vendorOrder.findMany({
          where: { vendorId },
          orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
          take: 5,
          select: {
            id: true,
            status: true,
            createdAt: true,
            order: { select: { orderNumber: true, createdAt: true } },
            items: { select: { quantity: true, lineTotal: true } },
          },
        }),
      ])
      const orderCounts = Object.fromEntries(orderStatuses.map((entry) => [entry.status, entry._count._all]))
      response.json({
        data: {
          productCount,
          lowStockCount,
          outOfStockCount,
          lowStockThreshold: LOW_STOCK_THRESHOLD,
          orderCounts,
          pendingOrderCount: orderCounts.PENDING || 0,
          recentOrders: recentOrders.map((order) => ({
            id: order.id,
            orderNumber: order.order.orderNumber,
            orderCreatedAt: order.order.createdAt,
            status: order.status,
            itemCount: order.items.reduce((total, item) => total + item.quantity, 0),
            vendorTotal: order.items.reduce((total, item) => total + Number(item.lineTotal), 0),
          })),
        },
      })
    },
  }
}
