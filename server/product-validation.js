import { z } from 'zod'

export function isSafeProductImage(value) {
  if (/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(value)) {
    return value.length <= 3_000_000
  }
  if (value.length > 2048) return false
  if (value.includes('\\') || value.split('').some((character) => {
    const code = character.charCodeAt(0)
    return code < 32 || code === 127
  })) return false
  if (value.startsWith('/')) {
    if (value.startsWith('//')) return false
    let decodedPath
    try {
      decodedPath = decodeURIComponent(value.split(/[?#]/, 1)[0])
    } catch {
      return false
    }
    if (decodedPath.includes('\\') || decodedPath.split('').some((character) => {
      const code = character.charCodeAt(0)
      return code < 32 || code === 127
    }) || /%(?:2e|2f|5c)/i.test(decodedPath)) return false
    return !/^\/[a-z]:/i.test(decodedPath)
      && decodedPath.split('/').every((segment) => segment !== '.' && segment !== '..')
  }
  try {
    const url = new URL(value)
    return ['http:', 'https:'].includes(url.protocol)
      && Boolean(url.hostname)
      && !url.username
      && !url.password
  } catch {
    return false
  }
}

export const productImageSchema = z.string().trim().min(1).max(3_000_000)
  .refine(isSafeProductImage, 'Image must be a safe uploaded URL, image data URL, or site-relative path.')

export const nullableProductImageSchema = z.string().trim().max(3_000_000).nullable()
  .refine((value) => value === null || isSafeProductImage(value), 'Image must be a safe uploaded URL, image data URL, or site-relative path.')

function optionalComplianceField(pattern, message) {
  return z.preprocess(
    (value) => value === '' ? null : value,
    z.string().regex(pattern, message).nullable().default(null),
  )
}

const productFields = {
  name: z.string().trim().min(2).max(160),
  slug: z.string().trim().min(2).max(180).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  description: z.string().trim().min(10).max(12000),
  image: productImageSchema,
  badge: z.string().trim().max(60).nullable(),
  badgeClass: z.enum(['discount', 'bestseller', 'new', 'top-pick', 'trending']).nullable(),
  badgeEnabled: z.boolean(),
  price: z.number().finite().min(0).max(99999999.99),
  originalPrice: z.number().finite().min(0).max(99999999.99).nullable(),
  gstRate: z.union([z.literal(0), z.literal(5), z.literal(12), z.literal(18), z.literal(28)]).nullable().default(null),
  rating: z.number().finite().min(0).max(5),
  reviewCount: z.number().int().min(0).max(2147483647),
  stock: z.number().int().min(0).max(2147483647),
  isActive: z.boolean(),
  isFeatured: z.boolean(),
  isTrending: z.boolean(),
  isNewArrival: z.boolean(),
  categoryId: z.string().trim().min(1).max(191).nullable(),
  categoryIds: z.array(z.string().trim().min(1).max(191)).max(20).optional(),
  fssaiLicense: optionalComplianceField(/^\d{14}$/, 'FSSAI License must be exactly 14 digits.'),
  cosmeticLicense: optionalComplianceField(/^[A-Za-z0-9]+$/, 'Cosmetics license must contain only letters and numbers.'),
  bisRegistration: optionalComplianceField(/^R-\d{8}$/, "BIS must be 'R-' followed by 8 digits."),
  brand: z.string().trim().max(120).nullable().default(null),
  skuPrefix: z.string().trim().max(40).nullable().default(null),
  shortDescription: z.string().trim().max(500).nullable().default(null),
  gallery: z.array(z.string().trim().min(1).max(3_000_000).refine(isSafeProductImage, 'Gallery images must be safe HTTP(S) URLs, image data URLs, or site-relative paths.')).max(20).default([]),
  videoUrl: z.string().trim().max(2048).nullable().default(null).refine((value) => value === null || isSafeProductImage(value), 'Video must use a safe HTTP(S) URL or site-relative path.'),
  sizeChartImage: z.string().trim().max(2048).nullable().default(null).refine((value) => value === null || isSafeProductImage(value), 'Size chart must use a safe HTTP(S) URL or site-relative path.'),
  tags: z.array(z.string().trim().min(1).max(40)).max(30).default([]),
  seoTitle: z.string().trim().max(180).nullable().default(null),
  seoDescription: z.string().trim().max(320).nullable().default(null),
  productType: z.enum(['simple', 'variable']).default('simple'),
  status: z.enum(['draft', 'published', 'archived']).optional(),
  variationAttributes: z.array(z.unknown()).max(8).default([]),
  commerceMetadata: z.object({
    taxStatus: z.enum(['taxable', 'none']).default('taxable'),
    returnPolicy: z.enum([
      'none',
      '10_days_service_replacement',
      '10_days_return', '7_days_return', '5_days_return', '2_days_return',
      '10_days_replacement', '7_days_replacement', '5_days_replacement', '2_days_replacement',
      'non_returnable',
      '7_day_return', '7_day_replacement', '10_day_return_replacement',
    ]).default('none'),
    returnPolicyDetails: z.string().max(4000).default(''),
    returnPolicyDesc: z.string().max(4000).default(''),
    warrantyPolicy: z.enum(['none', 'no_warranty', '6_months', '1_year', '2_years', '3_years', '5_years', 'brand_warranty']).default('none'),
    warrantyPolicyDetails: z.string().max(4000).default(''),
    warrantyPolicyDesc: z.string().max(4000).default(''),
    secureTransaction: z.boolean().default(false),
    showSecureBadge: z.union([z.boolean(), z.enum(['yes', 'no'])]).default('yes'),
    isReturnable: z.boolean().default(true),
    sku: z.string().trim().max(80).default(''),
    gtin: z.string().trim().max(32).default(''),
    manageStock: z.boolean().default(true),
    stockStatus: z.enum(['in_stock', 'out_of_stock', 'on_backorder']).default('in_stock'),
    soldIndividually: z.boolean().default(false),
    supplierEmail: z.union([z.string().trim().email().max(254), z.literal('')]).default(''),
    weight: z.number().finite().min(0).max(100000).nullable().default(null),
    dimensions: z.object({
      length: z.number().finite().min(0).max(100000).nullable().default(null),
      width: z.number().finite().min(0).max(100000).nullable().default(null),
      height: z.number().finite().min(0).max(100000).nullable().default(null),
    }).strict().default({}),
    shippingClass: z.string().max(80).default(''),
    freeDelivery: z.boolean().default(false),
    upsells: z.array(z.string().trim().min(1).max(191)).max(20).default([]),
    crossSells: z.array(z.string().trim().min(1).max(191)).max(20).default([]),
    virtual: z.boolean().default(false),
    downloadable: z.boolean().default(false),
    purchaseNote: z.string().max(2000).default(''),
    menuOrder: z.number().int().min(-2147483648).max(2147483647).default(0),
    enableReviews: z.boolean().default(true),
    focusKeyword: z.string().max(120).default(''),
  }).strict().default({}),
}

export const createProductSchema = z.object({
  ...productFields,
  badgeEnabled: z.boolean().default(true),
  variants: z.array(z.unknown()).max(100).optional(),
}).strict().superRefine((product, context) => {
  if (product.categoryIds && new Set(product.categoryIds).size !== product.categoryIds.length) {
    context.addIssue({ code: 'custom', path: ['categoryIds'], message: 'Select each category only once.' })
  }
  if (product.categoryIds && product.categoryId && !product.categoryIds.includes(product.categoryId)) {
    context.addIssue({ code: 'custom', path: ['categoryId'], message: 'The primary category must also be selected.' })
  }
  if (product.originalPrice !== null && product.originalPrice < product.price) {
    context.addIssue({ code: 'custom', path: ['originalPrice'], message: 'Original price must be at least the current price.' })
  }
  if (product.productType === 'variable' && !product.variants?.length) {
    context.addIssue({ code: 'custom', path: ['variants'], message: 'Add at least one purchasable variation.' })
  }
})

export const updateProductWithVariantsSchema = z.object({
  ...Object.fromEntries(Object.entries(productFields).map(([key, value]) => [key, value.optional()])),
  variants: z.array(z.unknown()).max(100).optional(),
}).strict().superRefine((product, context) => {
  if (Object.hasOwn(product, 'categoryIds') && new Set(product.categoryIds).size !== product.categoryIds.length) {
    context.addIssue({ code: 'custom', path: ['categoryIds'], message: 'Select each category only once.' })
  }
  if (product.categoryIds && product.categoryId && !product.categoryIds.includes(product.categoryId)) {
    context.addIssue({ code: 'custom', path: ['categoryId'], message: 'The primary category must also be selected.' })
  }
  if (Object.keys(product).length === 0) context.addIssue({ code: 'custom', message: 'Provide at least one product field to update.' })
})

export const productListQuerySchema = z.object({
  page: z.string().regex(/^[1-9]\d{0,5}$/).optional().transform((value) => Number(value || 1)),
  limit: z.string().regex(/^[1-9]\d{0,2}$/).optional().transform((value) => Math.min(Number(value || 20), 100)),
  q: z.string().trim().max(120).optional(),
  categoryId: z.string().trim().max(191).optional(),
  brand: z.string().trim().max(120).optional(),
  productType: z.enum(['simple', 'variable']).optional(),
  status: z.enum(['active', 'inactive', 'draft', 'published', 'archived']).optional(),
  stockStatus: z.enum(['in-stock', 'low-stock', 'out-of-stock']).optional(),
})
