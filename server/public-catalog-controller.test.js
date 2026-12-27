import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { createProductController } from './controllers/product.controller.js'
import { createStoreController } from './controllers/store.controller.js'
import { invalidatePublicCatalogCache } from './public-catalog-cache.js'

afterEach(() => {
  invalidatePublicCatalogCache()
})

function createResponse() {
  return {
    body: null,
    statusCode: 200,
    setHeader() {
      return this
    },
    json(body) {
      this.body = body
      return this
    },
    status(statusCode) {
      this.statusCode = statusCode
      return this
    },
  }
}

test('public category listing keeps its tree shape without exposing commission rates', async () => {
  let queries = 0
  let query
  const controller = createStoreController({
    prisma: {
      category: {
        async findMany(args) {
          queries += 1
          query = args
          return [{
            id: 'category-a',
            name: 'Home',
            slug: 'home',
            description: 'Home products',
            image: '/home.webp',
            displayType: 'default',
            commissionRate: '27.50',
            isActive: true,
            sortOrder: 1,
            parentId: null,
            createdAt: new Date('2026-01-01T00:00:00Z'),
            updatedAt: new Date('2026-01-02T00:00:00Z'),
          }]
        },
      },
    },
  })

  const firstResponse = createResponse()
  await controller.listCategories({}, firstResponse)
  assert.equal(firstResponse.body.data[0].name, 'Home')
  assert.deepEqual(firstResponse.body.data[0].children, [])
  assert.equal(Object.hasOwn(firstResponse.body.data[0], 'commissionRate'), false)
  assert.equal(query.select.commissionRate, undefined)
  assert.equal(queries, 1)
})

test('public product listing rechecks vendor visibility on every request and preserves its response shape', async () => {
  const queryCounts = { count: 0, aggregate: 0, categories: 0, products: 0 }
  const productWheres = []
  const controller = createProductController({
    prisma: {
      product: {
        async count() {
          queryCounts.count += 1
          return 0
        },
        async aggregate() {
          queryCounts.aggregate += 1
          return { _min: { price: null }, _max: { price: null } }
        },
        async findMany({ where }) {
          queryCounts.products += 1
          productWheres.push(where)
          return []
        },
      },
      category: {
        async findMany() {
          queryCounts.categories += 1
          return []
        },
      },
    },
  })
  const request = {
    path: '/products',
    originalUrl: '/products?limit=12',
    query: { limit: '12' },
  }

  const firstResponse = createResponse()
  await controller.listProducts(request, firstResponse)
  const secondResponse = createResponse()
  await controller.listProducts(request, secondResponse)

  assert.deepEqual(firstResponse.body, {
    data: [],
    meta: { page: 1, limit: 12, total: 0, pages: 0 },
    filters: { minPrice: 0, maxPrice: 0, categories: [], stockAvailable: true },
  })
  assert.deepEqual(secondResponse.body, firstResponse.body)
  assert.deepEqual(queryCounts, { count: 2, aggregate: 2, categories: 2, products: 2 })
  assert.ok(productWheres.every((where) => where.AND.some((clause) =>
    clause.OR?.some((owner) => owner.AND?.some((part) => part.vendor?.is?.status === 'ACTIVE')))))

  await controller.listProducts(request, createResponse())
  assert.deepEqual(queryCounts, { count: 3, aggregate: 3, categories: 3, products: 3 })
})

test('public detail, related, and category product queries require active vendor ownership', async () => {
  const productWheres = []
  let detailCalls = 0
  const controller = createProductController({
    prisma: {
      product: {
        async findFirst({ where }) {
          productWheres.push(where)
          detailCalls += 1
          return detailCalls === 1 ? null : { id: 'product-a', categoryId: 'category-a' }
        },
        async findMany({ where }) {
          productWheres.push(where)
          return []
        },
        async count({ where }) {
          productWheres.push(where)
          return 0
        },
      },
      category: {
        async findUnique() { return { id: 'category-a', isActive: true } },
        async findMany() { return [{ id: 'category-a', parentId: null }] },
      },
    },
  })

  const detailResponse = createResponse()
  await controller.getProduct({ params: { slug: 'product-a' } }, detailResponse)
  assert.equal(detailResponse.statusCode, 404)

  await controller.getRelatedProducts({ params: { slug: 'product-a' } }, createResponse())
  await controller.listCategoryProducts({
    params: { slug: 'category-a' },
    query: {},
  }, createResponse())

  assert.ok(productWheres.every((where) => {
    const ownershipClause = where.AND?.find((clause) =>
      clause.OR?.some((owner) => owner.AND?.some((part) => part.vendor?.is?.status === 'ACTIVE')))
      || where.OR?.find((owner) => owner.AND?.some((part) => part.vendor?.is?.status === 'ACTIVE'))
    return Boolean(ownershipClause)
  }))
})
