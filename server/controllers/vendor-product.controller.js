import { randomBytes } from 'node:crypto'
import { z } from 'zod'
import { invalidatePublicCatalogCache } from '../public-catalog-cache.js'
import { recordStockMovement, setStockLevel, stockIdempotencyKey } from '../product-inventory.js'
import { productImageSchema } from '../product-validation.js'

const productFields = {
  name: z.string().trim().min(2).max(160),
  description: z.string().trim().min(10).max(12000),
  image: productImageSchema,
  gallery: z.array(productImageSchema).max(20).default([]),
  variantImages: z.array(z.object({
    label: z.string().trim().min(1).max(100),
    image: productImageSchema,
  }).strict()).max(20).default([]),
  price: z.number().finite().min(0).max(99999999.99),
  originalPrice: z.number().finite().min(0).max(99999999.99).nullable(),
  stock: z.number().int().min(0).max(2147483647),
  brand: z.string().trim().max(120).nullable(),
  categoryId: z.string().trim().min(1).max(191),
}

const createProductSchema = z.object({
  ...productFields,
  originalPrice: productFields.originalPrice.default(null),
  stock: productFields.stock.default(0),
  brand: productFields.brand.default(null),
}).strict().superRefine((product, context) => {
  if (product.originalPrice !== null && product.originalPrice < product.price) {
    context.addIssue({
      code: 'custom',
      path: ['originalPrice'],
      message: 'Original price must be at least the current price.',
    })
  }
})

const updateProductSchema = z.object(
  Object.fromEntries(Object.entries(productFields).map(([field, schema]) => [field, schema.optional()])),
).strict().superRefine((product, context) => {
  if (Object.keys(product).length === 0) {
    context.addIssue({ code: 'custom', message: 'Provide at least one product field to update.' })
  }
})

const listQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(100000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
}).strict()

function requestError(message, status) {
  const error = new Error(message)
  error.status = status
  return error
}

function productSlug(name) {
  const base = name.normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')
    .slice(0, 160)
    .replace(/-+$/g, '') || 'vendor-product'
  return `${base}-${randomBytes(6).toString('hex')}`
}

function serializeVendorProduct(product) {
  return {
    id: product.id,
    slug: product.slug,
    name: product.name,
    description: product.description,
    image: product.image,
    gallery: Array.isArray(product.gallery) ? product.gallery : [],
    variantImages: Array.isArray(product.vendorVariantImages) ? product.vendorVariantImages : [],
    price: Number(product.price),
    originalPrice: product.originalPrice === null ? null : Number(product.originalPrice),
    stock: product.stock,
    brand: product.brand || '',
    categoryId: product.categoryId,
    category: product.category ? { id: product.category.id, name: product.category.name } : null,
    status: product.status,
    isActive: product.isActive,
    createdAt: product.createdAt,
    updatedAt: product.updatedAt,
  }
}

function sendNotFound(response) {
  response.status(404).json({ error: { message: 'Product not found.' } })
}

export function createVendorProductController({ prisma }) {
  return {
    listProducts: async (request, response) => {
      const input = listQuerySchema.parse(request.query)
      const where = { vendorId: request.vendorId }
      const [products, total] = await Promise.all([
        prisma.product.findMany({
          where,
          orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
          skip: (input.page - 1) * input.limit,
          take: input.limit,
          select: {
            id: true,
            slug: true,
            name: true,
            description: true,
            image: true,
            gallery: true,
            vendorVariantImages: true,
            price: true,
            originalPrice: true,
            stock: true,
            brand: true,
            categoryId: true,
            category: { select: { id: true, name: true } },
            status: true,
            isActive: true,
            createdAt: true,
            updatedAt: true,
          },
        }),
        prisma.product.count({ where }),
      ])
      response.json({
        data: {
          items: products.map(serializeVendorProduct),
          pagination: {
            page: input.page,
            limit: input.limit,
            total,
            pages: Math.ceil(total / input.limit),
          },
        },
      })
    },

    createProduct: async (request, response) => {
      const input = createProductSchema.parse(request.body)
      const idempotencyKey = stockIdempotencyKey(request)
      let product
      try {
        product = await prisma.$transaction(async (tx) => {
          const category = await tx.category.findFirst({
            where: { id: input.categoryId, isActive: true },
            select: { id: true },
          })
          if (!category) throw requestError('Select an existing active category.', 400)
          const created = await tx.product.create({
            data: {
              slug: productSlug(input.name),
              name: input.name,
              description: input.description,
              image: input.image,
              gallery: input.gallery,
              vendorVariantImages: input.variantImages,
              price: input.price,
              originalPrice: input.originalPrice,
              stock: 0,
              brand: input.brand,
              categoryId: category.id,
              vendorId: request.vendorId,
              status: 'draft',
              isActive: false,
              isFeatured: false,
              isTrending: false,
              isNewArrival: false,
              rating: 0,
              reviewCount: 0,
              productType: 'simple',
            },
          })
          if (input.stock > 0) {
            await recordStockMovement(tx, {
              productId: created.id,
              quantityDelta: input.stock,
              reason: 'initial_stock',
              idempotencyKey: `${idempotencyKey}:product:${created.id}:initial`,
              actorId: request.user.id,
            })
          }
          await tx.productPriceHistory.create({
            data: { productId: created.id, price: input.price },
          })
          return tx.product.findFirst({
            where: { id: created.id, vendorId: request.vendorId },
            include: { category: { select: { id: true, name: true } } },
          })
        }, { isolationLevel: 'Serializable' })
      } catch (error) {
        if (error.code === 'P2002') {
          throw requestError('A product with this URL already exists. Please try again.', 409)
        }
        throw error
      }

      invalidatePublicCatalogCache()
      response.status(201).json({ data: serializeVendorProduct(product) })
    },

    updateProduct: async (request, response) => {
      const productId = z.string().trim().min(1).max(191).parse(request.params.productId)
      const input = updateProductSchema.parse(request.body)
      const idempotencyKey = stockIdempotencyKey(request)
      const product = await prisma.$transaction(async (tx) => {
        const existing = await tx.product.findFirst({
          where: { id: productId, vendorId: request.vendorId },
          select: { id: true, price: true, originalPrice: true, stock: true, categoryId: true },
        })
        if (!existing) return null

        if (input.categoryId !== undefined) {
          const category = await tx.category.findFirst({
            where: { id: input.categoryId, isActive: true },
            select: { id: true },
          })
          if (!category) throw requestError('Select an existing active category.', 400)
        }

        const effectivePrice = input.price ?? Number(existing.price)
        const effectiveOriginalPrice = Object.hasOwn(input, 'originalPrice')
          ? input.originalPrice
          : existing.originalPrice === null ? null : Number(existing.originalPrice)
        if (effectiveOriginalPrice !== null && effectiveOriginalPrice < effectivePrice) {
          throw requestError('Original price must be at least the current price.', 400)
        }

        const { stock, variantImages, ...fields } = input
        if (variantImages !== undefined) fields.vendorVariantImages = variantImages
        if (Object.keys(fields).length) {
          const updated = await tx.product.updateMany({
            where: { id: productId, vendorId: request.vendorId },
            data: fields,
          })
          if (updated.count !== 1) return null
        }
        if (stock !== undefined && stock !== existing.stock) {
          await setStockLevel(tx, {
            productId,
            quantity: stock,
            reason: 'manual_adjustment',
            idempotencyKey: `${idempotencyKey}:product:${productId}`,
            actorId: request.user.id,
            note: 'Stock quantity changed in the vendor product editor.',
            guard: { vendorId: request.vendorId },
          })
        }
        if (input.price !== undefined && input.price !== Number(existing.price)) {
          await tx.productPriceHistory.create({
            data: { productId, price: input.price },
          })
        }
        return tx.product.findFirst({
          where: { id: productId, vendorId: request.vendorId },
          include: { category: { select: { id: true, name: true } } },
        })
      }, { isolationLevel: 'Serializable' })

      if (!product) return sendNotFound(response)
      invalidatePublicCatalogCache()
      response.json({ data: serializeVendorProduct(product) })
    },
  }
}
