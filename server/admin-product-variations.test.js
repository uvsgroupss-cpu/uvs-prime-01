import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import express from 'express'
import test from 'node:test'
import { createAdminRouter } from './admin-routes.js'
import { createAdminProductRouter } from './routes/admin-product.routes.js'

async function startApi(t) {
  const products = []
  const variants = []
  let nextId = 1
  const prisma = {
    $transaction: async (callback) => callback(prisma),
    category: { findFirst: async () => null },
    product: {
      create: async ({ data }) => {
        const product = { id: `parent-${nextId++}`, ...data, category: null }
        products.push(product)
        return product
      },
      update: async ({ where, data }) => {
        const product = products.find((item) => item.id === where.id)
        Object.assign(product, data)
        return product
      },
      findUnique: async ({ where, include }) => {
        const product = products.find((item) => item.id === where.id)
        if (!product) return null
        return {
          ...product,
          ...(include?.variants ? { variants: variants.filter((variant) => variant.productId === product.id) } : {}),
        }
      },
    },
    productVariant: {
      findMany: async ({ where }) => variants.filter((variant) =>
        variant.productId === where.productId && (where.isActive === undefined || variant.isActive === where.isActive)),
      findFirst: async ({ where }) => variants.find((variant) =>
        where.id
          ? variant.id === where.id && variant.productId === where.productId
          : where.sku.in.includes(variant.sku) && variant.productId !== where.productId.not) || null,
      create: async ({ data }) => {
        const variant = { id: `variant-${nextId++}`, ...data }
        variants.push(variant)
        return variant
      },
      update: async ({ where, data }) => {
        const variant = variants.find((item) => item.id === where.id)
        Object.assign(variant, data)
        return variant
      },
      updateMany: async ({ where, data }) => {
        const variant = variants.find((item) => item.id === where.id
          && item.productId === where.productId
          && item.stock === where.stock)
        if (!variant) return { count: 0 }
        Object.assign(variant, data)
        return { count: 1 }
      },
      aggregate: async ({ where }) => ({
        _sum: { stock: variants
          .filter((variant) => variant.productId === where.productId && variant.isActive === where.isActive)
          .reduce((total, variant) => total + variant.stock, 0) },
      }),
    },
    stockMovement: {
      findUnique: async () => null,
      create: async ({ data }) => ({ id: `movement-${nextId++}`, ...data }),
    },
  }
  const app = express()
  app.use(express.json())
  app.use((request, _response, next) => {
    request.user = { id: 'admin-variations' }
    next()
  })
  app.use('/api/admin', createAdminRouter({ prisma }), createAdminProductRouter({ prisma }))
  app.use((error, _request, response, _next) => response.status(error.status || (error.name === 'ZodError' ? 400 : 500)).json({ error: { message: error.message } }))
  const server = createServer(app)
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())))
  return { url: `http://127.0.0.1:${server.address().port}/api/admin/products`, products, variants }
}

function variableProduct(slug, variants) {
  return {
    name: 'Everyday Shirt',
    slug,
    description: 'A comfortable everyday shirt with considered construction.',
    image: '/images/shirt.webp',
    badge: null,
    badgeClass: null,
    badgeEnabled: true,
    price: 0,
    originalPrice: null,
    gstRate: 5,
    rating: 0,
    reviewCount: 0,
    stock: 0,
    isActive: false,
    isFeatured: false,
    isTrending: false,
    isNewArrival: false,
    categoryId: null,
    productType: 'variable',
    status: 'draft',
    variationAttributes: [
      { name: 'Color', values: ['Black', 'White'], variation: true },
      { name: 'Size', values: ['S', 'M'], variation: true },
    ],
    variants,
  }
}

const blackSmall = {
  sku: 'SHIRT-BLACK-S',
  attributes: { Color: 'Black', Size: 'S' },
  price: 1299,
  originalPrice: 1499,
  stock: 3,
  image: '/images/shirt-black.webp',
  isActive: true,
}

test('Admin product API persists variant combinations and rejects duplicate SKU or combinations', async (t) => {
  const api = await startApi(t)
  const duplicateCombination = await fetch(api.url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(variableProduct('shirt-duplicate-combo', [blackSmall, { ...blackSmall, sku: 'OTHER-SKU' }])),
  })
  assert.equal(duplicateCombination.status, 400)
  assert.equal(api.products.length, 0)

  const duplicateSku = await fetch(api.url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(variableProduct('shirt-duplicate-sku', [blackSmall, { ...blackSmall, attributes: { Color: 'White', Size: 'S' } }])),
  })
  assert.equal(duplicateSku.status, 400)

  const createdResponse = await fetch(api.url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(variableProduct('shirt-variable', [blackSmall])),
  })
  assert.equal(createdResponse.status, 201, await createdResponse.clone().text())
  const created = (await createdResponse.json()).data
  assert.equal(created.productType, 'variable')
  assert.equal(created.price, 1299)
  assert.equal(created.stock, 3)
  assert.equal(created.variants[0].sku, 'SHIRT-BLACK-S')

  const duplicateGlobalSku = await fetch(api.url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(variableProduct('another-shirt', [blackSmall])),
  })
  assert.equal(duplicateGlobalSku.status, 409)
})
