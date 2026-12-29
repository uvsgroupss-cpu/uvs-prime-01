import { z } from 'zod'

const priceSchema = z.string().regex(/^\d{1,9}(?:\.\d{1,2})?$/).refine((value) => Number(value) <= 1_000_000_000)

export const productQuerySchema = z.object({
  page: z.string().regex(/^[1-9]\d*$/).refine((value) => Number.isSafeInteger(Number(value)) && Number(value) <= 999999).optional(),
  limit: z.string().regex(/^[1-9]\d*$/).refine((value) => Number.isSafeInteger(Number(value)) && Number(value) <= 1000).optional(),
  q: z.string().trim().max(120).optional(),
  search: z.string().trim().max(120).optional(),
  category: z.string().trim().max(160).optional(),
  minPrice: priceSchema.optional(),
  maxPrice: priceSchema.optional(),
  rating: z.string().regex(/^\d(?:\.\d)?$/).optional(),
  availability: z.string().transform((value) => ['in-stock', 'out-of-stock'].includes(value) ? value : undefined).optional(),
  sort: z.string().transform((value) => ['relevance', 'newest', 'price-asc', 'price-desc', 'rating', 'popular'].includes(value) ? value : 'newest').optional(),
  kind: z.enum(['featured', 'trending', 'new']).optional(),
})

export function searchTerms(value) {
  const normalized = value.toLowerCase().replace(/\bt[\s-]?shirts?\b/g, 'shirt')
  return [...new Set(normalized.split(/[^\p{L}\p{N}]+/u).filter(Boolean))].slice(0, 8)
}

export function availableProductOwnershipWhere() {
  return {
    OR: [
      { vendorId: null },
      {
        AND: [
          { vendorId: { not: null } },
          { vendor: { is: { status: 'ACTIVE' } } },
          { categoryId: { not: null } },
          { category: { is: { isActive: true } } },
        ],
      },
    ],
  }
}

function searchVariants(term) {
  return term === 'shirt' ? ['shirt', 'tshirt', 't-shirt', 't shirt'] : [term]
}

export function buildProductWhere(input, categoryIds) {
  const query = input.search ?? input.q ?? ''
  const terms = searchTerms(query)
  const minPrice = input.minPrice === undefined ? undefined : Number(input.minPrice)
  const maxPrice = input.maxPrice === undefined ? undefined : Number(input.maxPrice)
  const minRating = input.rating === undefined ? undefined : Number(input.rating)
  if (minPrice !== undefined && maxPrice !== undefined && minPrice > maxPrice) {
    const error = new Error('Minimum price cannot be greater than maximum price.')
    error.status = 400
    throw error
  }
  if (minRating !== undefined && minRating > 5) {
    const error = new Error('Rating must be between 0 and 5.')
    error.status = 400
    throw error
  }
  return {
    isActive: true,
    status: 'published',
    AND: [
      { OR: [{ categoryId: null }, { category: { is: { isActive: true } } }] },
      availableProductOwnershipWhere(),
      ...terms.map((term) => ({
        OR: [
          ...searchVariants(term).flatMap((variant) => [
            { name: { contains: variant, mode: 'insensitive' } },
            { description: { contains: variant, mode: 'insensitive' } },
            { category: { is: { isActive: true, name: { contains: variant, mode: 'insensitive' } } } },
          ]),
        ],
      })),
    ],
    ...(categoryIds ? { categoryId: { in: [...categoryIds] } } : {}),
    ...(minPrice !== undefined || maxPrice !== undefined
      ? { price: { ...(minPrice !== undefined ? { gte: minPrice } : {}), ...(maxPrice !== undefined ? { lte: maxPrice } : {}) } }
      : {}),
    ...(minRating !== undefined && minRating > 0 ? { rating: { gte: minRating } } : {}),
    ...(input.availability === 'in-stock' ? { stock: { gt: 0 } } : {}),
    ...(input.availability === 'out-of-stock' ? { stock: 0 } : {}),
    ...(input.kind === 'featured' ? { isFeatured: true } : {}),
    ...(input.kind === 'trending' ? { isTrending: true } : {}),
    ...(input.kind === 'new' ? { isNewArrival: true } : {}),
  }
}

export function productOrderBy(sort) {
  if (sort === 'price-asc') return [{ price: 'asc' }, { id: 'asc' }]
  if (sort === 'price-desc') return [{ price: 'desc' }, { id: 'asc' }]
  if (sort === 'rating') return [{ rating: 'desc' }, { reviewCount: 'desc' }, { id: 'asc' }]
  if (sort === 'popular') return [{ isTrending: 'desc' }, { reviewCount: 'desc' }, { id: 'asc' }]
  return [{ createdAt: 'desc' }, { id: 'desc' }]
}

export async function getActiveCategoryIds(client, slug) {
  if (!slug) return undefined
  const root = await client.category.findUnique({
    where: { slug },
    select: { id: true, isActive: true },
  })
  if (!root?.isActive) {
    const error = new Error('Category not found.')
    error.status = 404
    throw error
  }
  const categories = await client.category.findMany({
    where: { isActive: true },
    select: { id: true, parentId: true },
  })
  const ids = new Set([root.id])
  let frontier = [root.id]
  while (frontier.length) {
    const children = categories.filter((row) => row.parentId && frontier.includes(row.parentId) && !ids.has(row.id))
    frontier = children.map((row) => row.id)
    frontier.forEach((id) => ids.add(id))
  }
  return ids
}
