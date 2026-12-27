import assert from 'node:assert/strict'
import test from 'node:test'
import { parseDiscoveryUrl, serializeDiscoveryUrl } from '../src/discovery-url.js'
import { productRouteSlug, productSlug } from '../src/data/storeUtils.js'
import {
  buildProductWhere,
  availableProductOwnershipWhere,
  getActiveCategoryIds,
  productOrderBy,
  productQuerySchema,
  searchTerms,
} from './product-search.js'

test('search builds case-insensitive AND terms across product description and active category', () => {
  const where = buildProductWhere({ search: 'SHIRT blue' })

  assert.equal(where.isActive, true)
  assert.equal(where.AND.length, 4)
  assert.deepEqual(where.AND[2].OR[0].name, { contains: 'shirt', mode: 'insensitive' })
  assert.deepEqual(where.AND[2].OR[1].description, { contains: 'shirt', mode: 'insensitive' })
  assert.deepEqual(where.AND[2].OR[2].category.is, {
    isActive: true,
    name: { contains: 'shirt', mode: 'insensitive' },
  })
  assert.deepEqual(where.AND[1], availableProductOwnershipWhere())
  assert.equal(searchTerms('t-shirt').join(' '), 'shirt')
})

test('product search validates numeric filters and falls back safely for unknown sort values', () => {
  assert.equal(productQuerySchema.safeParse({ minPrice: '-1' }).success, false)
  assert.equal(productQuerySchema.safeParse({ maxPrice: '1000000001' }).success, false)
  assert.equal(productQuerySchema.safeParse({ page: '0' }).success, false)
  assert.equal(productQuerySchema.safeParse({ limit: '999999999' }).success, false)
  assert.equal(productQuerySchema.parse({ sort: 'unknown' }).sort, 'newest')
  assert.equal(productQuerySchema.parse({ availability: 'unknown' }).availability, undefined)
  assert.throws(() => buildProductWhere({ minPrice: '120', maxPrice: '100' }), { status: 400 })
  assert.throws(() => buildProductWhere({ rating: '5.1' }), { status: 400 })
})

test('product listing filters, pagination and data-backed sort modes use safe fields', () => {
  const where = buildProductWhere({
    search: 'desk lamp',
    minPrice: '500',
    maxPrice: '3000',
    rating: '4',
    availability: 'in-stock',
  }, new Set(['category-a', 'category-b']))

  assert.equal(where.AND.length, 4)
  assert.deepEqual(where.categoryId, { in: ['category-a', 'category-b'] })
  assert.deepEqual(where.price, { gte: 500, lte: 3000 })
  assert.deepEqual(where.rating, { gte: 4 })
  assert.deepEqual(where.stock, { gt: 0 })
  assert.deepEqual(productOrderBy('price-asc'), [{ price: 'asc' }, { id: 'asc' }])
  assert.deepEqual(productOrderBy('rating'), [{ rating: 'desc' }, { reviewCount: 'desc' }, { id: 'asc' }])
  assert.deepEqual(productOrderBy('popular'), [{ isTrending: 'desc' }, { reviewCount: 'desc' }, { id: 'asc' }])
  assert.deepEqual(productOrderBy('newest'), [{ createdAt: 'desc' }, { id: 'desc' }])
})

test('category filtering includes active descendants and rejects inactive categories', async () => {
  const rows = [
    { id: 'root', parentId: null, isActive: true },
    { id: 'child', parentId: 'root', isActive: true },
    { id: 'leaf', parentId: 'child', isActive: true },
    { id: 'inactive-child', parentId: 'root', isActive: false },
  ]
  const client = {
    category: {
      findUnique: async () => ({ id: 'root', isActive: true }),
      findMany: async ({ where }) => rows.filter((row) => row.isActive === where.isActive),
    },
  }
  assert.deepEqual([...await getActiveCategoryIds(client, 'root')], ['root', 'child', 'leaf'])

  await assert.rejects(getActiveCategoryIds({
    category: { findUnique: async () => ({ id: 'inactive', isActive: false }) },
  }, 'inactive'), { status: 404 })
})

test('discovery URL state is shareable, sanitized, and round-trips through browser history URLs', () => {
  const params = serializeDiscoveryUrl({
    search: '  blue shirt ',
    category: 'home-living',
    minPrice: 500,
    maxPrice: 2000,
    sort: 'price-asc',
    availability: 'in-stock',
    rating: 4.5,
    page: 3,
  })

  assert.equal(params.toString(), 'search=blue+shirt&category=home-living&minPrice=500&maxPrice=2000&sort=price-asc&availability=in-stock&rating=4.5&page=3')
  assert.deepEqual(parseDiscoveryUrl(`?${params}`), {
    search: 'blue shirt',
    category: 'home-living',
    minPrice: 500,
    maxPrice: 2000,
    sort: 'price-asc',
    availability: 'in-stock',
    rating: 4.5,
    page: 3,
  })
  assert.deepEqual(parseDiscoveryUrl('?search=%20shirt%20&sort=random&category=not%2Fsafe&minPrice=4000&maxPrice=1&page=0'), {
    search: 'shirt',
    category: '',
    minPrice: undefined,
    maxPrice: undefined,
    sort: 'newest',
    availability: '',
    rating: 0,
    page: 1,
  })
})

test('product navigation prefers its stored slug without changing name-based cart matching', () => {
  const product = { name: 'Reading Lamp', slug: 'warm-reading-lamp' }
  assert.equal(productRouteSlug(product), 'warm-reading-lamp')
  assert.equal(productSlug(product), 'reading-lamp')
})
