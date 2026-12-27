import 'dotenv/config'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import test from 'node:test'
import { configureDisposableIntegrationDatabase } from './integration-test-safety.js'

test('public product discovery searches, filters, sorts, paginates, and hides inactive catalog data', async (t) => {
  const safety = await configureDisposableIntegrationDatabase()
  if (safety.skipReason) return t.skip(safety.skipReason)
  const [{ default: express }, { prisma }, { router }] = await Promise.all([
    import('express'),
    import('./db.js'),
    import('./routes.js'),
  ])
  const suffix = `discovery-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  const categoryIds = []
  const productIds = []
  const app = express()
  app.use('/api', router)
  app.use((error, _request, response, _next) => {
    if (error?.name === 'ZodError') return response.status(400).json({ error: { message: 'Please check the information you entered.' } })
    response.status(error.status || 500).json({ error: { message: error.status ? error.message : 'Something went wrong. Please try again.' } })
  })
  const server = createServer(app)
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const baseUrl = `http://127.0.0.1:${server.address().port}/api`

  t.after(async () => {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()))
    if (productIds.length) await prisma.product.deleteMany({ where: { id: { in: productIds } } })
    if (categoryIds.length) await prisma.category.deleteMany({ where: { id: { in: categoryIds } } })
  })

    const root = await prisma.category.create({ data: { name: `Fashion Discovery ${suffix}`, slug: `${suffix}-fashion` } })
    categoryIds.push(root.id)
    const child = await prisma.category.create({ data: { name: `Discovery ${suffix} Men`, slug: `${suffix}-men`, parentId: root.id } })
    categoryIds.push(child.id)
    const inactive = await prisma.category.create({
      data: { name: `Hidden ${suffix}`, slug: `${suffix}-hidden`, isActive: false },
    })
    categoryIds.push(inactive.id)
    const emptyCategory = await prisma.category.create({
      data: { name: `Empty Discovery ${suffix}`, slug: `${suffix}-empty` },
    })
    categoryIds.push(emptyCategory.id)
    async function createProduct({ name, description, price, stock, rating, categoryId, isActive = true }) {
      const product = await prisma.product.create({
        data: {
          name,
          slug: `${suffix}-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
          description,
          image: '/images/discovery-test.webp',
          price,
          originalPrice: null,
          rating,
          reviewCount: 3,
          stock,
          isActive,
          categoryId,
        },
      })
      productIds.push(product.id)
      return product
    }
    const primaryProduct = await createProduct({ name: `Everyday Tshirt ${suffix}`, description: 'Soft cotton in blue.', price: 800, stock: 4, rating: 4.2, categoryId: child.id })
    await prisma.productPriceHistory.create({
      data: { productId: primaryProduct.id, price: 800, recordedAt: new Date('2026-01-01T00:00:00.000Z') },
    })
    await prisma.productPriceHistory.create({
      data: { productId: primaryProduct.id, price: 750, recordedAt: new Date('2026-02-01T00:00:00.000Z') },
    })
    await prisma.productPriceHistory.createMany({
      data: Array.from({ length: 55 }, (_, index) => ({
        productId: primaryProduct.id,
        price: 751 + index,
        recordedAt: new Date(Date.UTC(2026, 2, 1 + index)),
      })),
    })
    const relatedProduct = await createProduct({ name: `Everyday top ${suffix}`, description: 'A related category item.', price: 950, stock: 3, rating: 4.1, categoryId: child.id })
    const outOfStockProduct = await createProduct({ name: `Linen Shirt ${suffix}`, description: 'Lightweight summer wear.', price: 1500, stock: 0, rating: 4.9, categoryId: root.id })
    const inactiveProduct = await createProduct({ name: `Hidden Shirt ${suffix}`, description: 'Inactive product.', price: 600, stock: 9, rating: 5, categoryId: root.id, isActive: false })
    const hiddenCategoryProduct = await createProduct({ name: `Inactive Category Shirt ${suffix}`, description: 'Category is inactive.', price: 700, stock: 9, rating: 5, categoryId: inactive.id })

    const get = (query) => fetch(`${baseUrl}/products/discovery?${query}`)
    const detailResponse = await fetch(`${baseUrl}/products/${encodeURIComponent(primaryProduct.slug)}`)
    assert.equal(detailResponse.status, 200)
    const detail = (await detailResponse.json()).data
    assert.equal(detail.id, primaryProduct.id)
    assert.equal(detail.inStock, true)
    assert.equal(detail.badgeEnabled, true)
    assert.equal(detail.priceHistory.length, 57)
    assert.deepEqual(detail.priceHistory.slice(0, 2).map(({ price }) => price), [800, 750])
    assert.deepEqual(detail.priceHistory.map(({ recordedAt }) => recordedAt), [
      '2026-01-01T00:00:00.000Z',
      '2026-02-01T00:00:00.000Z',
      ...Array.from({ length: 55 }, (_, index) => new Date(Date.UTC(2026, 2, 1 + index)).toISOString()),
    ])
    assert.equal('stock' in detail, false)
    assert.equal(detail.maxOrderQuantity, 4)
    assert.equal('isActive' in detail, false)
    assert.equal('categoryId' in detail, false)
    const outOfStockDetail = await fetch(`${baseUrl}/products/${encodeURIComponent(outOfStockProduct.slug)}`)
    const outOfStockDetailData = (await outOfStockDetail.json()).data
    assert.equal(outOfStockDetailData.inStock, false)
    assert.equal(outOfStockDetailData.maxOrderQuantity, 0)
    assert.deepEqual(outOfStockDetailData.priceHistory, [])
    const relatedResponse = await fetch(`${baseUrl}/products/${encodeURIComponent(primaryProduct.slug)}/related`)
    assert.equal(relatedResponse.status, 200)
    assert.deepEqual((await relatedResponse.json()).data.map((item) => item.id), [relatedProduct.id])
    assert.equal((await fetch(`${baseUrl}/products/${encodeURIComponent(inactiveProduct.slug)}`)).status, 404)
    assert.equal((await fetch(`${baseUrl}/products/${encodeURIComponent(hiddenCategoryProduct.slug)}`)).status, 404)
    assert.equal((await fetch(`${baseUrl}/products/${encodeURIComponent(hiddenCategoryProduct.slug)}/related`)).status, 404)
    const search = await get(`search=${encodeURIComponent(suffix)}+ShIrT&sort=price-asc&limit=1`)
    assert.equal(search.status, 200)
    const firstPage = (await search.json()).data
    assert.equal(firstPage.total, 2)
    assert.equal(firstPage.pageSize, 1)
    assert.equal(firstPage.totalPages, 2)
    assert.equal(firstPage.items[0].name, `Everyday Tshirt ${suffix}`)
    assert.deepEqual(Object.keys(firstPage.items[0]).sort(), [
      'badge', 'badgeClass', 'badgeEnabled', 'category', 'categorySlug', 'description', 'id', 'image', 'name',
      'inStock', 'numericPrice', 'original', 'price', 'rating', 'reviews', 'slug',
    ].sort())
    assert.equal(firstPage.items[0].inStock, true)

    const secondPage = (await (await get(`q=${encodeURIComponent(suffix)}+shirt&sort=price-asc&limit=1&page=2`)).json()).data
    assert.equal(secondPage.items[0].name, `Linen Shirt ${suffix}`)
    const clampedPage = (await (await get(`search=${encodeURIComponent(suffix)}+shirt&sort=price-asc&limit=1&page=99`)).json()).data
    assert.equal(clampedPage.page, 2)
    assert.equal(clampedPage.items[0].name, `Linen Shirt ${suffix}`)

    const categoryResults = (await (await get(`category=${root.slug}&search=${encodeURIComponent(suffix)}+shirt`)).json()).data
    assert.equal(categoryResults.total, 2)
    const subcategoryResults = (await (await get(`category=${child.slug}&search=${encodeURIComponent(suffix)}+shirt`)).json()).data
    assert.equal(subcategoryResults.total, 1)
    assert.equal((await get(`category=${inactive.slug}`)).status, 404)
    const emptyCategoryResults = (await (await get(`category=${emptyCategory.slug}`)).json()).data
    assert.equal(emptyCategoryResults.total, 0)
    assert.deepEqual(emptyCategoryResults.items, [])
    const categoryNameSearch = (await (await get(`search=${encodeURIComponent(`Fashion ${suffix}`)}`)).json()).data
    assert.equal(categoryNameSearch.items.some((item) => item.categorySlug === root.slug), true)

    const stockResults = (await (await get(`search=${encodeURIComponent(suffix)}+shirt&availability=in-stock`)).json()).data
    assert.equal(stockResults.total, 1)
    const priceResults = (await (await get(`search=${encodeURIComponent(suffix)}+shirt&minPrice=1000&maxPrice=2000`)).json()).data
    assert.equal(priceResults.total, 1)
    const ratingResults = (await (await get(`search=${encodeURIComponent(suffix)}+shirt&sort=rating`)).json()).data
    assert.equal(ratingResults.items[0].name, `Linen Shirt ${suffix}`)
    const empty = (await (await get(`search=${encodeURIComponent(`${suffix} missing`)}`)).json()).data
    assert.equal(empty.total, 0)
    assert.deepEqual(empty.items, [])

    assert.equal((await get('minPrice=-1')).status, 400)
    assert.equal((await get('page=0')).status, 400)
    const safeSort = await get(`search=${encodeURIComponent(suffix)}+shirt&sort=not-a-sort`)
    assert.equal(safeSort.status, 200)
    assert.equal((await safeSort.json()).data.page, 1)
})
