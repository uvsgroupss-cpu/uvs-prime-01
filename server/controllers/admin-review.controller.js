import { z } from 'zod'

const reviewStatuses = ['pending', 'approved', 'rejected']
const reviewListQuerySchema = z.object({
  page: z.string().regex(/^[1-9]\d{0,5}$/).optional().transform((value) => Number(value || 1)),
  limit: z.string().regex(/^[1-9]\d{0,2}$/).optional().transform((value) => Math.min(Number(value || 20), 100)),
  q: z.string().trim().max(120).optional(),
  productId: z.string().trim().max(191).optional(),
  rating: z.enum(['1', '2', '3', '4', '5']).optional().transform((value) => value ? Number(value) : undefined),
  status: z.enum(reviewStatuses).optional(),
})
const updateReviewStatusSchema = z.object({
  status: z.enum(reviewStatuses),
}).strict()

function reviewData(review) {
  return {
    id: review.id,
    rating: review.rating,
    title: review.title,
    body: review.body,
    status: review.status,
    createdAt: review.createdAt,
    updatedAt: review.updatedAt,
    product: { id: review.product.id, name: review.product.name, slug: review.product.slug },
    customer: { id: review.user.id, name: review.user.name },
  }
}

export function createAdminReviewController({ prisma }) {
  return {
    listProducts: async (_request, response) => {
      const products = await prisma.product.findMany({
        where: { reviews: { some: {} } },
        select: { id: true, name: true, slug: true },
        orderBy: { name: 'asc' },
      })
      response.json({ data: products })
    },

    listReviews: async (request, response) => {
      const input = reviewListQuerySchema.parse(request.query)
      const where = {
        ...(input.productId ? { productId: input.productId } : {}),
        ...(input.rating ? { rating: input.rating } : {}),
        ...(input.status ? { status: input.status } : {}),
        ...(input.q ? {
          OR: [
            { title: { contains: input.q, mode: 'insensitive' } },
            { body: { contains: input.q, mode: 'insensitive' } },
            { product: { name: { contains: input.q, mode: 'insensitive' } } },
            { user: { name: { contains: input.q, mode: 'insensitive' } } },
          ],
        } : {}),
      }
      const [reviews, total] = await Promise.all([
        prisma.review.findMany({
          where,
          select: {
            id: true,
            rating: true,
            title: true,
            body: true,
            status: true,
            createdAt: true,
            updatedAt: true,
            product: { select: { id: true, name: true, slug: true } },
            user: { select: { id: true, name: true } },
          },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          skip: (input.page - 1) * input.limit,
          take: input.limit,
        }),
        prisma.review.count({ where }),
      ])
      response.json({
        data: {
          items: reviews.map(reviewData),
          pagination: { page: input.page, limit: input.limit, total, pages: Math.ceil(total / input.limit) },
        },
      })
    },

    getReview: async (request, response) => {
      const reviewId = z.string().trim().min(1).max(191).parse(request.params.id)
      const review = await prisma.review.findUnique({
        where: { id: reviewId },
        select: {
          id: true,
          rating: true,
          title: true,
          body: true,
          status: true,
          createdAt: true,
          updatedAt: true,
          product: { select: { id: true, name: true, slug: true } },
          user: { select: { id: true, name: true } },
        },
      })
      if (!review) return response.status(404).json({ error: { message: 'Review not found.' } })
      response.json({ data: reviewData(review) })
    },

    updateReviewStatus: async (request, response) => {
      const reviewId = z.string().trim().min(1).max(191).parse(request.params.id)
      const input = updateReviewStatusSchema.parse(request.body)
      const updated = await prisma.review.updateMany({
        where: { id: reviewId },
        data: { status: input.status },
      })
      if (updated.count !== 1) return response.status(404).json({ error: { message: 'Review not found.' } })
      const review = await prisma.review.findUnique({
        where: { id: reviewId },
        select: {
          id: true,
          rating: true,
          title: true,
          body: true,
          status: true,
          createdAt: true,
          updatedAt: true,
          product: { select: { id: true, name: true, slug: true } },
          user: { select: { id: true, name: true } },
        },
      })
      response.json({ data: reviewData(review) })
    },
  }
}
