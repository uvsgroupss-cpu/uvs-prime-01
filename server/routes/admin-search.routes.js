import { Router } from 'express'
import { z } from 'zod'

const SEARCH_RESULT_LIMIT = 5
const searchQuerySchema = z.object({
  q: z.string().trim().min(2).max(80),
})

function contains(query) {
  return { contains: query, mode: 'insensitive' }
}

function applicationContactEmail(applicationData) {
  if (!applicationData || typeof applicationData !== 'object' || Array.isArray(applicationData)) return null
  const contactDetails = applicationData.contactDetails
  if (!contactDetails || typeof contactDetails !== 'object' || Array.isArray(contactDetails)) return null
  const email = contactDetails.email
  return typeof email === 'string' && email.length <= 254 ? email : null
}

function asyncRoute(handler) {
  return (request, response, next) => Promise.resolve(handler(request, response, next)).catch(next)
}

export function createAdminSearchRouter({ prisma, canSearchMarketplace }) {
  const router = Router()

  router.get('/global-search', asyncRoute(async (request, response) => {
    const { q } = searchQuerySchema.parse(request.query)
    const search = contains(q)
    const skuMatch = { sku: search }
    const applicationEmailMatch = {
      applicationData: {
        path: ['contactDetails', 'email'],
        string_contains: q,
        mode: 'insensitive',
      },
    }
    const marketplaceSearchAllowed = await canSearchMarketplace(request)
    const [products, orders, customers, vendors, categories] = await Promise.all([
      prisma.product.findMany({
        where: { OR: [{ name: search }, { variants: { some: skuMatch } }] },
        select: {
          id: true,
          name: true,
          variants: { where: skuMatch, select: { sku: true }, take: 1 },
        },
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        take: SEARCH_RESULT_LIMIT,
      }),
      prisma.order.findMany({
        where: { OR: [{ id: search }, { orderNumber: search }] },
        select: {
          id: true,
          orderNumber: true,
          status: true,
          user: { select: { name: true } },
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        take: SEARCH_RESULT_LIMIT,
      }),
      prisma.user.findMany({
        where: {
          role: 'customer',
          OR: [{ name: search }, { email: search }, { phone: search }],
        },
        select: { id: true, name: true, email: true, phone: true },
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        take: SEARCH_RESULT_LIMIT,
      }),
      marketplaceSearchAllowed ? prisma.vendor.findMany({
        where: {
          OR: [
            { displayName: search },
            { memberships: { some: { user: { email: search } } } },
            { applications: { some: { applicant: { is: { email: search } } } } },
            { applications: { some: applicationEmailMatch } },
          ],
        },
        select: {
          id: true,
          displayName: true,
          status: true,
          memberships: {
            take: 1,
            select: { user: { select: { email: true } } },
          },
          applications: {
            where: applicationEmailMatch,
            take: 1,
            orderBy: { createdAt: 'desc' },
            select: {
              applicationData: true,
              applicant: { select: { email: true } },
            },
          },
        },
        orderBy: [{ displayName: 'asc' }, { id: 'asc' }],
        take: SEARCH_RESULT_LIMIT,
      }) : Promise.resolve([]),
      prisma.category.findMany({
        where: { name: search },
        select: { id: true, name: true },
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        take: SEARCH_RESULT_LIMIT,
      }),
    ])

    response.json({
      data: {
        products: products.slice(0, SEARCH_RESULT_LIMIT).map((product) => ({
          id: product.id,
          name: product.name,
          sku: product.variants[0]?.sku || null,
        })),
        orders: orders.slice(0, SEARCH_RESULT_LIMIT).map((order) => ({
          id: order.id,
          orderNumber: order.orderNumber,
          status: order.status,
          customerName: order.user?.name || null,
        })),
        customers: customers.slice(0, SEARCH_RESULT_LIMIT).map((customer) => ({
          id: customer.id,
          name: customer.name,
          email: customer.email,
          phone: customer.phone,
        })),
        vendors: vendors.slice(0, SEARCH_RESULT_LIMIT).map((vendor) => ({
          id: vendor.id,
          name: vendor.displayName,
          email: applicationContactEmail(vendor.applications[0]?.applicationData)
            || vendor.memberships[0]?.user?.email
            || vendor.applications[0]?.applicant?.email
            || null,
          status: vendor.status,
        })),
        categories: categories.slice(0, SEARCH_RESULT_LIMIT).map((category) => ({
          id: category.id,
          name: category.name,
        })),
      },
    })
  }))

  return router
}
