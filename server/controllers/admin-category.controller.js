import { z } from 'zod'
import { isSafeProductImage } from '../product-validation.js'
import { invalidatePublicCatalogCache } from '../public-catalog-cache.js'
import { dispatchCommissionUpdateNotification } from '../email.js'
import { MAX_CATEGORY_COMMISSION_RATE } from '../vendor-commission.js'

const categoryFields = {
  name: z.string().trim().min(2).max(120),
  slug: z.string().trim().min(2).max(140).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  description: z.string().trim().max(4000).nullable().default(null),
  image: z.string().trim().max(3_000_000).nullable().refine(
    (value) => value === null || isSafeProductImage(value),
    'Image must be a safe uploaded URL, image data URL, or site-relative path.',
  ),
  displayType: z.enum(['default', 'products', 'subcategories', 'both']).default('default'),
  commissionRate: z.number().finite().min(0).max(
    MAX_CATEGORY_COMMISSION_RATE,
    `Commission rate must not exceed ${MAX_CATEGORY_COMMISSION_RATE}%.`,
  ).refine(
    (value) => Math.abs(value * 100 - Math.round(value * 100)) < 1e-8,
    'Commission rate must have no more than two decimal places.',
  ).default(10),
  isActive: z.boolean(),
  sortOrder: z.number().int().min(-2147483648).max(2147483647),
  parentId: z.string().trim().min(1).max(191).nullable(),
}
const createCategorySchema = z.object(categoryFields).strict()
const updateCategorySchema = z.object(categoryFields).partial().strict().refine(
  (category) => Object.keys(category).length > 0,
  'Provide at least one category field to update.',
)
const categoryListQuerySchema = z.object({
  page: z.string().regex(/^[1-9]\d{0,5}$/).optional().transform((value) => Number(value || 1)),
  limit: z.string().regex(/^[1-9]\d{0,2}$/).optional().transform((value) => Math.min(Number(value || 50), 100)),
  q: z.string().trim().max(120).optional(),
  status: z.enum(['active', 'inactive']).optional(),
  parentId: z.string().trim().max(191).optional(),
})

function categoryData(category) {
  return {
    id: category.id,
    name: category.name,
    slug: category.slug,
    description: category.description || '',
    image: category.image,
    displayType: category.displayType || 'default',
    commissionRate: Number(category.commissionRate ?? 10),
    isActive: category.isActive,
    sortOrder: category.sortOrder,
    parentId: category.parentId,
    parent: category.parent ? { id: category.parent.id, name: category.parent.name, slug: category.parent.slug } : null,
    childrenCount: category._count?.children ?? 0,
    productCount: Math.max(category._count?.productAssignments || 0, category._count?.products || 0),
    createdAt: category.createdAt,
    updatedAt: category.updatedAt,
  }
}

function categoryRelationInclude() {
  return {
    parent: { select: { id: true, name: true, slug: true } },
    _count: { select: { children: true, products: true, productAssignments: true } },
  }
}

async function validateCategoryParent(prisma, parentId, categoryId = null) {
  if (!parentId) return
  if (parentId === categoryId) {
    const error = new Error('A category cannot be its own parent.')
    error.status = 400
    throw error
  }
  let parent = await prisma.category.findFirst({
    where: { id: parentId, isActive: true },
    select: { id: true, parentId: true },
  })
  if (!parent) {
    const error = new Error('Select an existing active parent category.')
    error.status = 400
    throw error
  }
  const visited = new Set([categoryId].filter(Boolean))
  while (parent) {
    if (visited.has(parent.id)) {
      const error = new Error('This parent would create a circular category hierarchy.')
      error.status = 400
      throw error
    }
    visited.add(parent.id)
    if (!parent.parentId) break
    parent = await prisma.category.findUnique({
      where: { id: parent.parentId },
      select: { id: true, parentId: true },
    })
  }
}

async function validateUniqueCategoryName(prisma, name, parentId, categoryId = null) {
  const duplicate = await prisma.category.findFirst({
    where: {
      parentId,
      name: { equals: name.trim(), mode: 'insensitive' },
      ...(categoryId ? { id: { not: categoryId } } : {}),
    },
    select: { id: true },
  })
  if (duplicate) {
    const error = new Error('A category with this name already exists at this level.')
    error.status = 409
    throw error
  }
}

export function createAdminCategoryController({
  prisma,
  dispatchCommissionNotification = dispatchCommissionUpdateNotification,
}) {
  return {
    listProductCategories: async (_request, response) => {
      const categories = await prisma.category.findMany({
        where: { isActive: true },
        select: { id: true, name: true, slug: true, parentId: true, sortOrder: true },
        orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      })
      response.json({ data: categories })
    },

    listCategories: async (request, response) => {
      const input = categoryListQuerySchema.parse(request.query)
      const where = {
        ...(input.q ? {
          OR: [
            { name: { contains: input.q, mode: 'insensitive' } },
            { slug: { contains: input.q, mode: 'insensitive' } },
          ],
        } : {}),
        ...(input.status ? { isActive: input.status === 'active' } : {}),
        ...(input.parentId === 'root' ? { parentId: null } : input.parentId ? { parentId: input.parentId } : {}),
      }
      const [rows, total] = await Promise.all([
        prisma.category.findMany({
          where,
          include: categoryRelationInclude(),
          orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
          skip: (input.page - 1) * input.limit,
          take: input.limit,
        }),
        prisma.category.count({ where }),
      ])
      response.json({
        data: {
          items: rows.map(categoryData),
          pagination: { page: input.page, limit: input.limit, total, pages: Math.ceil(total / input.limit) },
        },
      })
    },

    listCategoryOptions: async (_request, response) => {
      const categories = await prisma.category.findMany({
        where: { isActive: true },
        select: { id: true, name: true, slug: true, parentId: true, sortOrder: true },
        orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      })
      response.json({ data: categories })
    },

    getCategory: async (request, response) => {
      const category = await prisma.category.findUnique({
        where: { id: request.params.id },
        include: categoryRelationInclude(),
      })
      if (!category) return response.status(404).json({ error: { message: 'Category not found.' } })
      response.json({ data: categoryData(category) })
    },

    createCategory: async (request, response) => {
      const input = createCategorySchema.parse(request.body)
      const category = await prisma.$transaction(async (tx) => {
        await validateCategoryParent(tx, input.parentId)
        await validateUniqueCategoryName(tx, input.name, input.parentId)
        return tx.category.create({
          data: input,
          include: categoryRelationInclude(),
        })
      }, { isolationLevel: 'Serializable' })
      invalidatePublicCatalogCache()
      response.status(201).json({ data: categoryData(category) })
    },

    updateCategory: async (request, response) => {
      const input = updateCategorySchema.parse(request.body)
      const result = await prisma.$transaction(async (tx) => {
        const existing = await tx.category.findUnique({
          where: { id: request.params.id },
          select: { id: true, name: true, parentId: true, commissionRate: true },
        })
        if (!existing) return { category: null, commissionRateChanged: false }
        const name = input.name ?? existing.name
        const parentId = Object.hasOwn(input, 'parentId') ? input.parentId : existing.parentId
        if (Object.hasOwn(input, 'parentId')) await validateCategoryParent(tx, parentId, existing.id)
        await validateUniqueCategoryName(tx, name, parentId, existing.id)
        const category = await tx.category.update({
          where: { id: existing.id },
          data: input,
          include: categoryRelationInclude(),
        })
        return {
          category,
          commissionRateChanged: Object.hasOwn(input, 'commissionRate')
            && Number(input.commissionRate) !== Number(existing.commissionRate),
        }
      }, { isolationLevel: 'Serializable' })
      if (!result.category) return response.status(404).json({ error: { message: 'Category not found.' } })
      const { category } = result
      invalidatePublicCatalogCache()
      if (result.commissionRateChanged) {
        await dispatchCommissionNotification(category.name, category.commissionRate, { prisma })
      }
      response.json({ data: categoryData(category) })
    },

    deactivateCategory: async (request, response) => {
      const existing = await prisma.category.findUnique({
        where: { id: request.params.id },
        include: { _count: { select: { children: true } } },
      })
      if (!existing) return response.status(404).json({ error: { message: 'Category not found.' } })
      if (existing._count.children > 0) {
        const error = new Error('Move or deactivate this category’s child categories before deactivating it.')
        error.status = 409
        throw error
      }
      const category = await prisma.category.update({
        where: { id: existing.id },
        data: { isActive: false },
        include: categoryRelationInclude(),
      })
      invalidatePublicCatalogCache()
      response.json({ data: categoryData(category) })
    },
  }
}
