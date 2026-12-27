import { z } from 'zod'
import { LOW_STOCK_THRESHOLD } from '../product-constants.js'
import { setStockLevel, stockIdempotencyKey } from '../product-inventory.js'

const listQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(100000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  q: z.string().trim().max(120).optional(),
  stockStatus: z.enum(['in-stock', 'low-stock', 'out-of-stock']).optional(),
}).strict()

const movementQuerySchema = listQuerySchema.extend({
  reason: z.enum([
    'opening_balance',
    'initial_stock',
    'order_reservation',
    'reservation_release',
    'manual_adjustment',
  ]).optional(),
  productId: z.string().trim().min(1).max(191).optional(),
  variantId: z.string().trim().min(1).max(191).optional(),
  from: z.string().date().optional(),
  to: z.string().date().optional(),
}).strict().refine((query) => !query.from || !query.to || query.from <= query.to, {
  message: 'Start date must be on or before end date.',
  path: ['from'],
})

const stockAdjustmentSchema = z.object({
  stock: z.number().int().min(0).max(2147483647),
  note: z.string().trim().min(1).max(500),
}).strict()

function requestError(message, status) {
  const error = new Error(message)
  error.status = status
  return error
}

function stockStatus(stock) {
  if (stock === 0) return 'out-of-stock'
  return stock <= LOW_STOCK_THRESHOLD ? 'low-stock' : 'in-stock'
}

function inventoryData(product) {
  return {
    id: product.id,
    name: product.name,
    slug: product.slug,
    image: product.image,
    stock: product.stock,
    productType: product.productType,
    status: product.status,
    isActive: product.isActive,
    category: product.category ? { id: product.category.id, name: product.category.name } : null,
    stockStatus: stockStatus(product.stock),
    variants: (product.variants || []).map((variant) => ({
      id: variant.id,
      sku: variant.sku,
      attributes: variant.attributes,
      stock: variant.stock,
      isActive: variant.isActive,
      stockStatus: stockStatus(variant.stock),
    })),
  }
}

function pagination(page, limit, total) {
  return { page, limit, total, pages: Math.ceil(total / limit) }
}

export function createVendorInventoryController({ prisma }) {
  return {
    listInventory: async (request, response) => {
      const input = listQuerySchema.parse(request.query)
      const where = {
        vendorId: request.vendorId,
        ...(input.q ? {
          OR: [
            { name: { contains: input.q, mode: 'insensitive' } },
            { slug: { contains: input.q, mode: 'insensitive' } },
          ],
        } : {}),
        ...(input.stockStatus === 'in-stock' ? { stock: { gt: LOW_STOCK_THRESHOLD } } : {}),
        ...(input.stockStatus === 'low-stock' ? { stock: { gt: 0, lte: LOW_STOCK_THRESHOLD } } : {}),
        ...(input.stockStatus === 'out-of-stock' ? { stock: 0 } : {}),
      }
      const [products, total] = await Promise.all([
        prisma.product.findMany({
          where,
          orderBy: [{ stock: 'asc' }, { name: 'asc' }, { id: 'asc' }],
          skip: (input.page - 1) * input.limit,
          take: input.limit,
          select: {
            id: true,
            name: true,
            slug: true,
            image: true,
            stock: true,
            productType: true,
            status: true,
            isActive: true,
            category: { select: { id: true, name: true } },
            variants: {
              orderBy: [{ sku: 'asc' }, { id: 'asc' }],
              select: { id: true, sku: true, attributes: true, stock: true, isActive: true },
            },
          },
        }),
        prisma.product.count({ where }),
      ])
      response.json({
        data: {
          items: products.map(inventoryData),
          lowStockThreshold: LOW_STOCK_THRESHOLD,
          pagination: pagination(input.page, input.limit, total),
        },
      })
    },

    listMovements: async (request, response) => {
      const input = movementQuerySchema.parse(request.query)
      const toExclusive = input.to ? new Date(`${input.to}T00:00:00.000Z`) : null
      if (toExclusive) toExclusive.setUTCDate(toExclusive.getUTCDate() + 1)
      const where = {
        product: { is: { vendorId: request.vendorId } },
        ...(input.reason ? { reason: input.reason } : {}),
        ...(input.productId ? { productId: input.productId } : {}),
        ...(input.variantId ? { variantId: input.variantId } : {}),
        ...(input.from || input.to ? {
          createdAt: {
            ...(input.from ? { gte: new Date(`${input.from}T00:00:00.000Z`) } : {}),
            ...(toExclusive ? { lt: toExclusive } : {}),
          },
        } : {}),
        ...(input.q ? {
          OR: [
            { product: { is: { name: { contains: input.q, mode: 'insensitive' }, vendorId: request.vendorId } } },
            { variant: { is: { sku: { contains: input.q, mode: 'insensitive' } } } },
            { order: { is: { orderNumber: { contains: input.q, mode: 'insensitive' } } } },
          ],
        } : {}),
      }
      const [items, total] = await Promise.all([
        prisma.stockMovement.findMany({
          where,
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          skip: (input.page - 1) * input.limit,
          take: input.limit,
          select: {
            id: true,
            productId: true,
            variantId: true,
            quantityBefore: true,
            quantityDelta: true,
            quantityAfter: true,
            reason: true,
            note: true,
            createdAt: true,
            product: { select: { id: true, name: true } },
            variant: { select: { id: true, sku: true, attributes: true } },
            order: { select: { id: true, orderNumber: true } },
            actor: { select: { id: true } },
          },
        }),
        prisma.stockMovement.count({ where }),
      ])
      response.json({
        data: {
          items: items.map(({ actor, ...movement }) => ({
            ...movement,
            responsible: !actor ? 'System' : actor.id === request.user.id ? 'You' : 'System / platform',
          })),
          pagination: pagination(input.page, input.limit, total),
        },
      })
    },

    adjustStock: async (request, response) => {
      const productId = z.string().trim().min(1).max(191).parse(request.params.productId)
      const variantId = request.params.variantId
        ? z.string().trim().min(1).max(191).parse(request.params.variantId)
        : null
      const input = stockAdjustmentSchema.parse(request.body)
      const idempotencyKey = stockIdempotencyKey(request)
      const product = await prisma.$transaction(async (tx) => {
        const existing = await tx.product.findFirst({
          where: { id: productId, vendorId: request.vendorId },
          select: { id: true, productType: true },
        })
        if (!existing) return null
        if (variantId && existing.productType !== 'variable') {
          throw requestError('Stock variations are only available for variable products.', 409)
        }
        if (!variantId && existing.productType === 'variable') {
          throw requestError('Select a product variation; total stock is calculated from its variations.', 409)
        }

        await setStockLevel(tx, {
          productId,
          variantId: variantId || undefined,
          quantity: input.stock,
          reason: 'manual_adjustment',
          idempotencyKey,
          actorId: request.user.id,
          note: input.note,
          guard: variantId
            ? { product: { is: { vendorId: request.vendorId } } }
            : { vendorId: request.vendorId },
        })
        return tx.product.findFirst({
          where: { id: productId, vendorId: request.vendorId },
          select: {
            id: true,
            name: true,
            slug: true,
            image: true,
            stock: true,
            productType: true,
            status: true,
            isActive: true,
            category: { select: { id: true, name: true } },
            variants: {
              orderBy: [{ sku: 'asc' }, { id: 'asc' }],
              select: { id: true, sku: true, attributes: true, stock: true, isActive: true },
            },
          },
        })
      }, { isolationLevel: 'Serializable' })
      if (!product) return response.status(404).json({ error: { message: 'Vendor product not found.' } })
      response.json({ data: inventoryData(product) })
    },
  }
}
