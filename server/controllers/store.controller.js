import { Prisma } from '@prisma/client'
import { z } from 'zod'
import { buildPublicProductWhere } from './product.controller.js'
import { pagination } from './order.controller.js'
import { getStoreBrand } from '../store-brand.js'
import { getSiteContent } from '../site-content.js'
import { getPublicCatalog } from '../public-catalog-cache.js'

const HERO_VIDEO_ENABLED = process.env.HERO_VIDEO_ENABLED === 'true'
  && Prisma.dmmf.datamodel.models.find((model) => model.name === 'HeroSlide')?.fields.some((field) => field.name === 'videoUrl')

function setPublicStoreCache(response) {
  response.setHeader('Cache-Control', 'public, max-age=60, s-maxage=300, stale-while-revalidate=300')
}

function publicCategoryData(category) {
  return {
    id: category.id,
    name: category.name,
    slug: category.slug,
    description: category.description,
    image: category.image,
    displayType: category.displayType,
    isActive: category.isActive,
    sortOrder: category.sortOrder,
    parentId: category.parentId,
    createdAt: category.createdAt,
    updatedAt: category.updatedAt,
  }
}

export function createStoreController({ prisma }) {
  return {
    getBrand: async (_request, response) => {
      const brand = await getStoreBrand(prisma)
      setPublicStoreCache(response)
      response.json({ data: brand })
    },

    getSiteContent: async (_request, response) => {
      const content = await getSiteContent(prisma)
      setPublicStoreCache(response)
      response.json({ data: content })
    },

    getHeroSlides: async (_request, response) => {
      const slides = await prisma.heroSlide.findMany({
        where: { isActive: true },
        orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
        select: {
          id: true,
          eyebrow: true,
          title: true,
          description: true,
          image: true,
          ...(HERO_VIDEO_ENABLED ? { videoUrl: true } : {}),
          alt: true,
          note: true,
          subnote: true,
          ctaLabel: true,
          ctaHref: true,
        },
      })
      setPublicStoreCache(response)
      response.json({ data: slides })
    },

    listCategories: async (_request, response) => {
      const roots = await getPublicCatalog('categories', 60_000, async () => {
        const categories = await prisma.category.findMany({
          where: { isActive: true },
          orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
          select: {
            id: true,
            name: true,
            slug: true,
            description: true,
            image: true,
            displayType: true,
            isActive: true,
            sortOrder: true,
            parentId: true,
            createdAt: true,
            updatedAt: true,
          },
        })
        const nodes = new Map(categories.map((category) => [category.id, { ...publicCategoryData(category), children: [] }]))
        const categoryRoots = []
        categories.forEach((category) => {
          let parentId = category.parentId
          const visited = new Set([category.id])
          let cyclic = false
          while (parentId && nodes.has(parentId)) {
            if (visited.has(parentId)) {
              cyclic = true
              break
            }
            visited.add(parentId)
            parentId = nodes.get(parentId).parentId
          }
          if (!cyclic && category.parentId && nodes.has(category.parentId)) nodes.get(category.parentId).children.push(nodes.get(category.id))
          else categoryRoots.push(nodes.get(category.id))
        })
        return categoryRoots
      })
      setPublicStoreCache(response)
      response.json({ data: roots })
    },

    listProductReviews: async (request, response) => {
      const product = await prisma.product.findFirst({
        where: buildPublicProductWhere(request.params.slug),
        select: { id: true },
      })
      if (!product) return response.status(404).json({ error: { message: 'Product not found.' } })
      const { page, limit, skip } = pagination(request)
      const where = { productId: product.id, status: 'approved' }
      const [reviews, total] = await Promise.all([
        prisma.review.findMany({
          where,
          select: {
            id: true,
            rating: true,
            title: true,
            body: true,
            createdAt: true,
            user: { select: { name: true } },
          },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          skip,
          take: limit,
        }),
        prisma.review.count({ where }),
      ])
      response.json({
        data: reviews.map((review) => ({
          id: review.id,
          rating: review.rating,
          title: review.title,
          body: review.body,
          customerName: review.user.name,
          createdAt: review.createdAt,
        })),
        meta: { page, limit, total, pages: Math.ceil(total / limit) },
      })
    },

    createProductReview: async (request, response) => {
      if (request.user.role !== 'customer') {
        const error = new Error('Only customer accounts can submit product reviews.')
        error.status = 403
        throw error
      }
      const input = z.object({
        rating: z.number().int().min(1).max(5),
        title: z.string().trim().max(160).optional().nullable(),
        body: z.string().trim().min(1).max(5000),
      }).strict().parse(request.body)
      const product = await prisma.product.findFirst({
        where: buildPublicProductWhere(request.params.slug),
        select: { id: true },
      })
      if (!product) return response.status(404).json({ error: { message: 'Product not found.' } })
      const review = await prisma.review.create({
        data: {
          productId: product.id,
          userId: request.user.id,
          rating: input.rating,
          title: input.title?.trim() || null,
          body: input.body,
          status: 'pending',
        },
        select: { id: true, rating: true, title: true, body: true, status: true, createdAt: true },
      })
      response.status(201).json({ data: review })
    },
  }
}
