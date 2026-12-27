import { z } from 'zod'

const couponCodeField = z.string().trim().toUpperCase().min(3).max(50).regex(/^[A-Z0-9][A-Z0-9_-]*$/, 'Use letters, numbers, hyphens, or underscores.')
const couponFields = {
  code: couponCodeField,
  type: z.enum(['percentage', 'fixed']),
  value: z.number().finite().positive().max(99999999.99),
  minOrderAmount: z.number().finite().min(0).max(99999999.99),
  maxDiscount: z.number().finite().min(0).max(99999999.99).nullable(),
  expiresAt: z.string().datetime().nullable(),
  usageLimit: z.number().int().positive().max(2147483647).nullable(),
  isActive: z.boolean(),
}
const invalidCouponValueMessage = 'Percentage discount cannot exceed 100.'
const validateCouponFields = (coupon) => coupon.type !== 'percentage' || coupon.value <= 100
const createCouponSchema = z.object({
  ...couponFields,
  minOrderAmount: couponFields.minOrderAmount.default(0),
  maxDiscount: couponFields.maxDiscount.default(null),
  expiresAt: couponFields.expiresAt.default(null),
  usageLimit: couponFields.usageLimit.default(null),
  isActive: couponFields.isActive.default(true),
}).strict().refine(validateCouponFields, {
  path: ['value'],
  message: invalidCouponValueMessage,
})
const updateCouponSchema = z.object(couponFields).partial().strict().refine(
  (coupon) => Object.keys(coupon).length > 0,
  'Provide at least one coupon field to update.',
)
const couponListQuerySchema = z.object({
  page: z.string().regex(/^[1-9]\d{0,5}$/).optional().transform((value) => Number(value || 1)),
  limit: z.string().regex(/^[1-9]\d{0,2}$/).optional().transform((value) => Math.min(Number(value || 20), 100)),
  q: z.string().trim().max(120).optional(),
  status: z.enum(['active', 'inactive']).optional(),
})

function couponData(coupon) {
  return {
    id: coupon.id,
    code: coupon.code,
    type: coupon.type,
    value: Number(coupon.value),
    minOrderAmount: Number(coupon.minOrderAmount),
    maxDiscount: coupon.maxDiscount === null ? null : Number(coupon.maxDiscount),
    expiresAt: coupon.expiresAt,
    usageLimit: coupon.usageLimit,
    usageCount: coupon.usageCount,
    isActive: coupon.isActive,
    createdAt: coupon.createdAt,
    updatedAt: coupon.updatedAt,
  }
}

function handleDuplicateCoupon(error) {
  if (error.code === 'P2002') {
    error.status = 409
    error.message = 'A coupon with this code already exists.'
  }
  throw error
}

export function createAdminCouponController({ prisma }) {
  return {
    listCoupons: async (request, response) => {
      const input = couponListQuerySchema.parse(request.query)
      const where = {
        ...(input.q ? { code: { contains: input.q.trim().toUpperCase() } } : {}),
        ...(input.status ? { isActive: input.status === 'active' } : {}),
      }
      const [coupons, total] = await Promise.all([
        prisma.coupon.findMany({
          where,
          orderBy: [{ createdAt: 'desc' }, { code: 'asc' }],
          skip: (input.page - 1) * input.limit,
          take: input.limit,
        }),
        prisma.coupon.count({ where }),
      ])
      response.json({
        data: {
          items: coupons.map(couponData),
          pagination: { page: input.page, limit: input.limit, total, pages: Math.ceil(total / input.limit) },
        },
      })
    },

    createCoupon: async (request, response) => {
      try {
        const input = createCouponSchema.parse(request.body)
        if (!validateCouponFields(input)) {
          const error = new Error(invalidCouponValueMessage)
          error.status = 400
          throw error
        }
        const normalized = { ...input, expiresAt: input.expiresAt ? new Date(input.expiresAt) : null }
        const created = await prisma.coupon.create({ data: normalized })
        response.status(201).json({ data: couponData(created) })
      } catch (error) {
        handleDuplicateCoupon(error)
      }
    },

    getCoupon: async (request, response) => {
      const coupon = await prisma.coupon.findUnique({ where: { id: request.params.id } })
      if (!coupon) return response.status(404).json({ error: { message: 'Coupon not found.' } })
      response.json({ data: couponData(coupon) })
    },

    updateCoupon: async (request, response) => {
      try {
        const input = updateCouponSchema.parse(request.body)
        const existing = await prisma.coupon.findUnique({ where: { id: request.params.id } })
        if (!existing) return response.status(404).json({ error: { message: 'Coupon not found.' } })
        const type = input.type ?? existing.type
        const value = input.value ?? Number(existing.value)
        if (!validateCouponFields({ type, value })) {
          const error = new Error(invalidCouponValueMessage)
          error.status = 400
          throw error
        }
        const data = {
          ...input,
          ...(Object.hasOwn(input, 'expiresAt') ? { expiresAt: input.expiresAt ? new Date(input.expiresAt) : null } : {}),
        }
        const updated = await prisma.coupon.update({ where: { id: existing.id }, data })
        response.json({ data: couponData(updated) })
      } catch (error) {
        handleDuplicateCoupon(error)
      }
    },

    deactivateCoupon: async (request, response) => {
      const existing = await prisma.coupon.findUnique({ where: { id: request.params.id } })
      if (!existing) return response.status(404).json({ error: { message: 'Coupon not found.' } })
      const updated = await prisma.coupon.update({ where: { id: existing.id }, data: { isActive: false } })
      response.json({ data: couponData(updated) })
    },
  }
}
