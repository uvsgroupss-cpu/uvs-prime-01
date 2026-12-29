import { z } from 'zod'
import { buildGstReport, generateGstWorkbook } from '../gst-report.js'
import { LOW_STOCK_THRESHOLD } from '../product-constants.js'
import { RECENT_ORDER_LIMIT, RECOGNIZED_REVENUE_WHERE, utcDayStart } from '../admin-metrics.js'
import { safeDashboardQueryErrorMetadata } from '../safe-log-metadata.js'

async function runDashboardQuery(operation, requestId, query) {
  try {
    return await query()
  } catch (error) {
    console.error('Admin dashboard query failed.', safeDashboardQueryErrorMetadata(error, { operation, requestId }))
    throw error
  }
}

const ORDER_STATUSES = ['pending', 'confirmed', 'processing', 'shipped', 'delivered', 'cancelled']
const PAYMENT_STATUSES = ['pending', 'processing', 'paid', 'failed', 'cancelled', 'refunded']

const analyticsDateQuerySchema = z.object({
  range: z.enum(['today', '7d', '30d', 'month', 'custom']).default('7d'),
  from: z.string().date().optional(),
  to: z.string().date().optional(),
}).strict().superRefine((query, context) => {
  if (query.range === 'custom') {
    if (!query.from) context.addIssue({ code: 'custom', path: ['from'], message: 'A start date is required for a custom range.' })
    if (!query.to) context.addIssue({ code: 'custom', path: ['to'], message: 'An end date is required for a custom range.' })
  } else if (query.from || query.to) {
    context.addIssue({ code: 'custom', path: ['range'], message: 'Custom dates can only be used with the custom range.' })
  }
})

const gstReportQuerySchema = z.object({
  range: z.enum(['month', 'lastMonth', 'custom']).default('month'),
  from: z.string().date().optional(),
  to: z.string().date().optional(),
  gstRate: z.enum(['0', '5', '12', '18', '28']).optional().transform((value) => value ? Number(value) : undefined),
  paymentStatus: z.enum(PAYMENT_STATUSES).optional(),
  orderStatus: z.enum(ORDER_STATUSES).optional(),
}).strict().superRefine((query, context) => {
  if (query.range === 'custom') {
    if (!query.from) context.addIssue({ code: 'custom', path: ['from'], message: 'A start date is required for a custom range.' })
    if (!query.to) context.addIssue({ code: 'custom', path: ['to'], message: 'An end date is required for a custom range.' })
  } else if (query.from || query.to) {
    context.addIssue({ code: 'custom', path: ['range'], message: 'Custom dates can only be used with the custom range.' })
  }
})

function analyticsRange(query, now = new Date()) {
  const today = utcDayStart(now)
  let start = new Date(today)
  let end = new Date(today)
  if (query.range === '7d') start.setUTCDate(start.getUTCDate() - 6)
  if (query.range === '30d') start.setUTCDate(start.getUTCDate() - 29)
  if (query.range === 'month') start.setUTCDate(1)
  if (query.range === 'custom') {
    start = new Date(`${query.from}T00:00:00.000Z`)
    end = new Date(`${query.to}T00:00:00.000Z`)
  }
  if (start > end) {
    const error = new Error('The start date must be on or before the end date.')
    error.status = 400
    throw error
  }
  if (end > today) {
    const error = new Error('The end date cannot be in the future.')
    error.status = 400
    throw error
  }
  const days = Math.floor((end - start) / 86400000) + 1
  if (days > 366) {
    const error = new Error('The selected date range cannot exceed 366 days.')
    error.status = 400
    throw error
  }
  const endExclusive = new Date(end)
  endExclusive.setUTCDate(endExclusive.getUTCDate() + 1)
  return {
    range: query.range,
    start,
    end,
    endExclusive,
    days,
    startDate: start.toISOString().slice(0, 10),
    endDate: end.toISOString().slice(0, 10),
  }
}

function gstReportRange(query, now = new Date()) {
  const today = utcDayStart(now)
  let start
  let end
  if (query.range === 'custom') {
    start = new Date(`${query.from}T00:00:00.000Z`)
    end = new Date(`${query.to}T00:00:00.000Z`)
  } else if (query.range === 'lastMonth') {
    start = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 1, 1))
    end = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 0))
  } else {
    start = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1))
    end = today
  }
  if (start > end) {
    const error = new Error('The start date must be on or before the end date.')
    error.status = 400
    throw error
  }
  if (end > today) {
    const error = new Error('The end date cannot be in the future.')
    error.status = 400
    throw error
  }
  const days = Math.floor((end - start) / 86400000) + 1
  if (days > 366) {
    const error = new Error('The selected date range cannot exceed 366 days.')
    error.status = 400
    throw error
  }
  const endExclusive = new Date(end)
  endExclusive.setUTCDate(endExclusive.getUTCDate() + 1)
  return {
    range: query.range,
    start,
    end,
    endExclusive,
    startDate: start.toISOString().slice(0, 10),
    endDate: end.toISOString().slice(0, 10),
  }
}

async function loadGstReport(prisma, query) {
  const range = gstReportRange(query)
  const where = {
    createdAt: { gte: range.start, lt: range.endExclusive },
    ...(query.paymentStatus ? { paymentStatus: query.paymentStatus } : {}),
    ...(query.orderStatus ? { status: query.orderStatus } : {}),
    ...(query.gstRate === undefined ? {} : { items: { some: { gstRate: query.gstRate } } }),
  }
  const orders = await prisma.order.findMany({
    where,
    select: {
      id: true,
      orderNumber: true,
      createdAt: true,
      total: true,
      discount: true,
      shipping: true,
      paymentStatus: true,
      status: true,
      shippingAddress: true,
      user: { select: { name: true } },
      items: {
        select: {
          productName: true,
          quantity: true,
          unitPrice: true,
          lineTotal: true,
          gstRate: true,
          taxableValue: true,
          gstAmount: true,
        },
      },
    },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  })
  const period = {
    range: query.range,
    startDate: range.startDate,
    endDate: range.endDate,
  }
  const filters = {
    gstRate: query.gstRate ?? null,
    paymentStatus: query.paymentStatus ?? null,
    orderStatus: query.orderStatus ?? null,
  }
  return buildGstReport(orders, period, filters)
}

function analyticsRevenueOrder(order) {
  return order.status !== 'cancelled'
    && (order.paymentStatus === 'paid' || (order.paymentMethod === 'cod' && order.status === 'delivered'))
}

async function loadAnalytics(prisma, range) {
  const dateWhere = { createdAt: { gte: range.start, lt: range.endExclusive } }
  const [
    orderGroups,
    statusGroups,
    newCustomers,
    repeatCustomerRows,
    trendRows,
    productRows,
    couponSummary,
    mostUsedCouponGroups,
    activeProducts,
    inStockProducts,
    lowStockProducts,
    outOfStockProducts,
  ] = await Promise.all([
    prisma.order.groupBy({
      by: ['paymentMethod', 'paymentStatus', 'status'],
      where: dateWhere,
      _count: { _all: true },
      _sum: { total: true, subtotal: true, discount: true },
    }),
    prisma.order.groupBy({
      by: ['status'],
      where: dateWhere,
      _count: { _all: true },
    }),
    prisma.user.count({
      where: { role: 'customer', createdAt: { gte: range.start, lt: range.endExclusive } },
    }),
    prisma.$queryRaw`
      SELECT COUNT(*) FILTER (WHERE order_count > 0)::int AS "customersWithOrders",
             COUNT(*) FILTER (WHERE order_count > 1)::int AS "repeatCustomers"
      FROM (
        SELECT "userId", COUNT(*) AS order_count
        FROM "Order"
        WHERE "createdAt" >= ${range.start} AND "createdAt" < ${range.endExclusive}
        GROUP BY "userId"
      ) AS customer_orders
    `,
    prisma.$queryRaw`
      SELECT DATE_TRUNC('day', "createdAt") AS date,
             COUNT(*)::int AS orders,
             COALESCE(SUM(CASE
               WHEN "status" <> 'cancelled'
                 AND ("paymentStatus" = 'paid' OR ("paymentMethod" = 'cod' AND "status" = 'delivered'))
               THEN total ELSE 0 END), 0) AS revenue
      FROM "Order"
      WHERE "createdAt" >= ${range.start} AND "createdAt" < ${range.endExclusive}
      GROUP BY DATE_TRUNC('day', "createdAt")
      ORDER BY date ASC
    `,
    prisma.$queryRaw`
      WITH product_sales AS (
        SELECT item."productId" AS "productId",
               (ARRAY_AGG(item."productName" ORDER BY orders."createdAt" DESC))[1] AS "productName",
               SUM(item.quantity)::int AS units,
               SUM(item."lineTotal") AS revenue
        FROM "OrderItem" AS item
        INNER JOIN "Order" AS orders ON orders.id = item."orderId"
        WHERE orders."createdAt" >= ${range.start} AND orders."createdAt" < ${range.endExclusive}
          AND orders."status" <> 'cancelled'
          AND (orders."paymentStatus" = 'paid' OR (orders."paymentMethod" = 'cod' AND orders."status" = 'delivered'))
        GROUP BY item."productId"
      )
      SELECT "productId", "productName", units, revenue,
             (SELECT COALESCE(SUM(units), 0)::int FROM product_sales) AS "totalUnits"
      FROM product_sales
      ORDER BY revenue DESC, "productId" ASC
      LIMIT 10
    `,
    prisma.order.aggregate({
      where: {
        ...dateWhere,
        status: { not: 'cancelled' },
        couponCode: { not: null },
      },
      _count: { _all: true },
      _sum: { discount: true },
    }),
    prisma.order.groupBy({
      by: ['couponCode'],
      where: {
        ...dateWhere,
        status: { not: 'cancelled' },
        couponCode: { not: null },
      },
      _count: { _all: true },
      _sum: { discount: true },
      orderBy: { _count: { couponCode: 'desc' } },
      take: 1,
    }),
    prisma.product.count({ where: { isActive: true } }),
    prisma.product.count({ where: { isActive: true, stock: { gt: LOW_STOCK_THRESHOLD } } }),
    prisma.product.count({ where: { isActive: true, stock: { gt: 0, lte: LOW_STOCK_THRESHOLD } } }),
    prisma.product.count({ where: { isActive: true, stock: 0 } }),
  ])

  let totalOrders = 0
  let revenue = 0
  let grossSales = 0
  let revenueOrders = 0
  let paidOrders = 0
  let codOrders = 0
  let cancelledOrders = 0
  let failedPayments = 0
  let onlineOrders = 0
  let paidAmount = 0
  let pendingAmount = 0
  for (const group of orderGroups) {
    const count = group._count._all
    const amount = Number(group._sum.total || 0)
    const subtotal = Number(group._sum.subtotal || 0)
    totalOrders += count
    if (group.status === 'cancelled') cancelledOrders += count
    if (group.paymentStatus === 'failed') failedPayments += count
    if (group.paymentMethod === 'online' && group.status !== 'cancelled') onlineOrders += count
    if (group.paymentMethod === 'cod' && group.status !== 'cancelled') codOrders += count
    if (group.paymentStatus === 'paid' && group.status !== 'cancelled') {
      paidOrders += count
      paidAmount += amount
    }
    if (['pending', 'processing'].includes(group.paymentStatus)
      && group.status !== 'cancelled'
      && !(group.paymentMethod === 'cod' && group.status === 'delivered')) {
      pendingAmount += amount
    }
    if (analyticsRevenueOrder(group)) {
      revenue += amount
      grossSales += subtotal
      revenueOrders += count
    }
  }
  const couponOrders = couponSummary._count._all
  const couponDiscount = Number(couponSummary._sum.discount || 0)
  const trendByDate = new Map(trendRows.map((row) => [
    new Date(row.date).toISOString().slice(0, 10),
    { orders: Number(row.orders), revenue: Number(row.revenue) },
  ]))
  const trend = []
  for (let day = new Date(range.start); day < range.endExclusive; day.setUTCDate(day.getUTCDate() + 1)) {
    const date = day.toISOString().slice(0, 10)
    trend.push({ date, ...(trendByDate.get(date) || { orders: 0, revenue: 0 }) })
  }
  const customers = repeatCustomerRows[0] || { customersWithOrders: 0, repeatCustomers: 0 }

  return {
    period: { range: range.range, startDate: range.startDate, endDate: range.endDate },
    summary: {
      revenue,
      grossSales,
      totalOrders,
      averageOrderValue: revenueOrders ? revenue / revenueOrders : 0,
      revenueOrders,
      paidOrders,
      codOrders,
      cancelledOrders,
      failedPayments,
      onlineOrders,
      paidAmount,
      pendingAmount,
      newCustomers,
      customersWithOrders: Number(customers.customersWithOrders || 0),
      repeatCustomers: Number(customers.repeatCustomers || 0),
      productsSold: Number(productRows[0]?.totalUnits || 0),
      couponOrders,
      couponDiscount,
      mostUsedCoupon: mostUsedCouponGroups[0] ? {
        code: mostUsedCouponGroups[0].couponCode,
        orders: mostUsedCouponGroups[0]._count._all,
        discount: Number(mostUsedCouponGroups[0]._sum.discount || 0),
      } : null,
    },
    trend,
    products: productRows.map((product) => ({
      id: product.productId,
      name: product.productName,
      units: Number(product.units),
      revenue: Number(product.revenue),
    })),
    orderStatuses: statusGroups.map((group) => ({ status: group.status, count: group._count._all })),
    inventory: {
      activeProducts,
      inStockProducts,
      lowStockProducts,
      outOfStockProducts,
      lowStockThreshold: LOW_STOCK_THRESHOLD,
    },
    categories: {
      available: false,
      reason: 'Order items do not store the product category at the time of purchase.',
    },
  }
}

export function createAdminAnalyticsController({ prisma }) {
  return {
    getDashboard: async (request, response) => {
      const today = utcDayStart(new Date())
      const tomorrow = new Date(today)
      tomorrow.setUTCDate(tomorrow.getUTCDate() + 1)
      const dashboardQueries = [
        () => runDashboardQuery('dashboard.products.total', request.correlationId, () => prisma.product.count()),
        () => runDashboardQuery('dashboard.products.active', request.correlationId, () => prisma.product.count({ where: { isActive: true } })),
        () => runDashboardQuery('dashboard.orders.total', request.correlationId, () => prisma.order.count()),
        () => runDashboardQuery('dashboard.orders.pending', request.correlationId, () => prisma.order.count({ where: { status: 'pending' } })),
        () => runDashboardQuery('dashboard.customers.total', request.correlationId, () => prisma.user.count({ where: { role: 'customer' } })),
        () => runDashboardQuery('dashboard.products.low-stock-count', request.correlationId, () => prisma.product.count({ where: { stock: { lte: LOW_STOCK_THRESHOLD } } })),
        () => runDashboardQuery('dashboard.revenue.total', request.correlationId, () => prisma.order.aggregate({ where: RECOGNIZED_REVENUE_WHERE, _sum: { total: true } })),
        () => runDashboardQuery('dashboard.revenue.today', request.correlationId, () => prisma.order.aggregate({
          where: {
            ...RECOGNIZED_REVENUE_WHERE,
            createdAt: { gte: today, lt: tomorrow },
          },
          _sum: { subtotal: true },
        })),
        () => runDashboardQuery('dashboard.orders.today', request.correlationId, () => prisma.order.count({ where: { createdAt: { gte: today, lt: tomorrow } } })),
        () => runDashboardQuery('dashboard.orders.recent', request.correlationId, () => prisma.order.findMany({
          take: RECENT_ORDER_LIMIT,
          orderBy: { createdAt: 'desc' },
          select: {
            id: true,
            orderNumber: true,
            createdAt: true,
            total: true,
            paymentStatus: true,
            status: true,
            user: { select: { name: true } },
          },
        })),
        () => runDashboardQuery('dashboard.products.low-stock-list', request.correlationId, () => prisma.product.findMany({
          where: { stock: { lte: LOW_STOCK_THRESHOLD } },
          orderBy: [{ stock: 'asc' }, { name: 'asc' }],
          take: RECENT_ORDER_LIMIT,
          select: { id: true, name: true, stock: true },
        })),
      ]
      const dashboardResults = []
      for (const query of dashboardQueries) {
        dashboardResults.push(await query())
      }
      const [
        totalProducts,
        activeProducts,
        totalOrders,
        pendingOrders,
        totalCustomers,
        lowStockCount,
        revenue,
        todaysGrossSales,
        todaysOrders,
        recentOrders,
        lowStockProducts,
      ] = dashboardResults
      response.json({
        data: {
          summary: {
            totalProducts,
            activeProducts,
            totalOrders,
            pendingOrders,
            totalCustomers,
            lowStockProducts: lowStockCount,
            totalRevenue: Number(revenue._sum.total || 0),
            todaysGrossSales: Number(todaysGrossSales._sum.subtotal || 0),
            todaysOrders,
          },
          recentOrders: recentOrders.map((order) => ({
            id: order.id,
            orderNumber: order.orderNumber,
            customerName: order.user.name,
            createdAt: order.createdAt,
            total: Number(order.total),
            paymentStatus: order.paymentStatus,
            status: order.status,
          })),
          lowStockProducts: lowStockProducts.map((product) => ({
            id: product.id,
            name: product.name,
            stock: product.stock,
            status: product.stock === 0 ? 'out-of-stock' : 'low-stock',
          })),
        },
      })
    },

    getAnalytics: async (request, response) => {
      const query = analyticsDateQuerySchema.parse(request.query)
      const range = analyticsRange(query)
      response.json({ data: await loadAnalytics(prisma, range) })
    },

    getGstReportWorkbook: async (request, response) => {
      const query = gstReportQuerySchema.parse(request.query)
      const report = await loadGstReport(prisma, query)
      const workbook = await generateGstWorkbook(report)
      response.set({
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="UVS-Prime-GST-Report-${report.period.startDate}-${report.period.endDate}.xlsx"`,
        'Content-Length': String(workbook.length),
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
      })
      response.send(workbook)
    },

    getGstReport: async (request, response) => {
      const query = gstReportQuerySchema.parse(request.query)
      response.json({ data: await loadGstReport(prisma, query) })
    },
  }
}
