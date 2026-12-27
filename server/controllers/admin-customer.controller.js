import { z } from 'zod'
import { orderValue, RECOGNIZED_REVENUE_WHERE } from '../admin-metrics.js'

const customerListQuerySchema = z.object({
  page: z.string().regex(/^[1-9]\d{0,5}$/).optional().transform((value) => Number(value || 1)),
  limit: z.string().regex(/^[1-9]\d{0,2}$/).optional().transform((value) => Math.min(Number(value || 20), 100)),
  q: z.string().trim().max(120).optional(),
})

function customerListData(customer, spent = 0) {
  const lastOrder = customer.orders?.[0] || null
  return {
    id: customer.id,
    name: customer.name,
    email: customer.email,
    phone: customer.phone,
    registeredAt: customer.createdAt,
    accountStatus: 'registered',
    orderCount: customer._count.orders,
    totalSpent: spent,
    lastOrderAt: lastOrder?.createdAt || null,
  }
}

function customerDetailData(customer, orderCount, totalSpent, orders) {
  return {
    id: customer.id,
    name: customer.name,
    email: customer.email,
    phone: customer.phone,
    registeredAt: customer.createdAt,
    accountStatus: 'registered',
    orderCount,
    totalSpent,
    lastOrderAt: orders[0]?.createdAt || null,
    addresses: customer.addresses.map((address) => ({
      id: address.id,
      fullName: address.fullName,
      phone: address.phone,
      line1: address.line1,
      locality: address.locality,
      city: address.city,
      state: address.state,
      pincode: address.pincode,
      landmark: address.landmark,
      isDefault: address.isDefault,
    })),
    orders: orders.map((order) => ({
      id: order.id,
      orderNumber: order.orderNumber,
      createdAt: order.createdAt,
      total: Number(order.total),
      paymentMethod: order.paymentMethod,
      paymentStatus: order.paymentStatus,
      status: order.status,
    })),
  }
}

export function createAdminCustomerController({ prisma }) {
  return {
    listCustomers: async (request, response) => {
      const input = customerListQuerySchema.parse(request.query)
      const where = {
        role: 'customer',
        ...(input.q ? {
          OR: [
            { name: { contains: input.q, mode: 'insensitive' } },
            { email: { contains: input.q, mode: 'insensitive' } },
          ],
        } : {}),
      }
      const [customers, total] = await Promise.all([
        prisma.user.findMany({
          where,
          select: {
            id: true,
            name: true,
            email: true,
            phone: true,
            createdAt: true,
            _count: { select: { orders: true } },
            orders: {
              take: 1,
              orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
              select: { createdAt: true },
            },
          },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          skip: (input.page - 1) * input.limit,
          take: input.limit,
        }),
        prisma.user.count({ where }),
      ])
      const customerIds = customers.map((customer) => customer.id)
      const revenue = customerIds.length
        ? await prisma.order.groupBy({
          by: ['userId'],
          where: { ...RECOGNIZED_REVENUE_WHERE, userId: { in: customerIds } },
          _sum: { total: true },
        })
        : []
      const spentByCustomer = new Map(revenue.map((entry) => [entry.userId, orderValue(entry)]))
      response.json({
        data: {
          items: customers.map((customer) => customerListData(customer, spentByCustomer.get(customer.id) || 0)),
          pagination: { page: input.page, limit: input.limit, total, pages: Math.ceil(total / input.limit) },
        },
      })
    },

    getCustomer: async (request, response) => {
      const customerId = request.params.id
      const [customer, orderCount, revenue, orders] = await Promise.all([
        prisma.user.findFirst({
          where: { id: customerId, role: 'customer' },
          select: {
            id: true,
            name: true,
            email: true,
            phone: true,
            createdAt: true,
            addresses: {
              select: {
                id: true,
                fullName: true,
                phone: true,
                line1: true,
                locality: true,
                city: true,
                state: true,
                pincode: true,
                landmark: true,
                isDefault: true,
              },
              orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }],
            },
          },
        }),
        prisma.order.count({ where: { userId: customerId } }),
        prisma.order.aggregate({
          where: { ...RECOGNIZED_REVENUE_WHERE, userId: customerId },
          _sum: { total: true },
        }),
        prisma.order.findMany({
          where: { userId: customerId },
          select: {
            id: true,
            orderNumber: true,
            createdAt: true,
            total: true,
            paymentMethod: true,
            paymentStatus: true,
            status: true,
          },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          take: 10,
        }),
      ])
      if (!customer) return response.status(404).json({ error: { message: 'Customer not found.' } })
      response.json({ data: customerDetailData(customer, orderCount, orderValue(revenue), orders) })
    },
  }
}
