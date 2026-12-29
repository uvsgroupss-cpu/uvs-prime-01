import assert from 'node:assert/strict'
import test from 'node:test'
import { createVendorProductController } from './controllers/vendor-product.controller.js'
import { createVendorAuthorization } from './middleware/vendor.js'

function createResponse() {
  return {
    body: null,
    statusCode: 200,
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

test('vendor authorization attaches only an active owner membership vendor id', async () => {
  let where
  const authorizeVendor = createVendorAuthorization({
    vendorMembership: {
      async findMany(query) {
        where = query.where
        return [{ vendorId: 'vendor-a' }]
      },
    },
  })
  const request = { user: { id: 'user-a' } }
  let nextError

  await authorizeVendor(request, {}, (error) => { nextError = error })

  assert.equal(nextError, undefined)
  assert.equal(request.vendorId, 'vendor-a')
  assert.deepEqual(where, {
    userId: 'user-a',
    role: 'OWNER',
    status: 'ACTIVE',
    revokedAt: null,
    vendor: { is: { status: 'ACTIVE' } },
  })
})

test('vendor authorization rejects users without an active membership', async () => {
  const authorizeVendor = createVendorAuthorization({
    vendorMembership: { async findMany() { return [] } },
  })
  let nextError

  await authorizeVendor({ user: { id: 'user-a' } }, {}, (error) => { nextError = error })

  assert.equal(nextError.status, 403)
  assert.match(nextError.message, /active vendor owner membership/)
})

test('vendor authorization fails closed when a user has multiple active memberships', async () => {
  const authorizeVendor = createVendorAuthorization({
    vendorMembership: {
      async findMany({ take }) {
        assert.equal(take, 2)
        return [{ vendorId: 'vendor-a' }, { vendorId: 'vendor-b' }]
      },
    },
  })
  const request = { user: { id: 'user-a' } }
  let nextError

  await authorizeVendor(request, {}, (error) => { nextError = error })

  assert.equal(nextError.status, 403)
  assert.equal(request.vendorId, undefined)
})

test('vendor product creation binds vendor ownership and keeps new products in draft', async () => {
  const saved = []
  const tx = {
    category: {
      async findFirst({ where }) {
        return where.id === 'category-a' && where.isActive ? { id: 'category-a' } : null
      },
    },
    product: {
      async create({ data }) {
        const product = {
          id: 'product-a',
          ...data,
          createdAt: new Date('2026-11-16T00:00:00Z'),
          updatedAt: new Date('2026-11-16T00:00:00Z'),
        }
        saved.push(product)
        return product
      },
      async findFirst({ where }) {
        return saved.find((product) => product.id === where.id && product.vendorId === where.vendorId) || null
      },
      async findUnique({ where }) {
        return saved.find((product) => product.id === where.id) || null
      },
      async updateMany({ where, data }) {
        const product = saved.find((item) => item.id === where.id && item.stock === where.stock)
        if (!product) return { count: 0 }
        Object.assign(product, data)
        return { count: 1 }
      },
    },
    productPriceHistory: { async create() {} },
    stockMovement: {
      async findUnique() { return null },
      async create() {},
    },
  }
  const controller = createVendorProductController({
    prisma: { async $transaction(operation) { return operation(tx) } },
  })
  const response = createResponse()

  await controller.createProduct({
    vendorId: 'vendor-a',
    user: { id: 'user-a' },
    body: {
      name: 'Vendor Lamp',
      description: 'A practical lamp made for a quiet reading corner.',
      image: '/images/vendor-lamp.webp',
      price: 1200,
      originalPrice: null,
      stock: 3,
      brand: 'UVS',
      categoryId: 'category-a',
      gallery: ['https://images.example.test/lamp-side.webp'],
      variantImages: [{ label: 'Color: Black', image: 'https://images.example.test/lamp-black.webp' }],
    },
    get() { return null },
  }, response)

  assert.equal(response.statusCode, 201)
  assert.equal(saved[0].vendorId, 'vendor-a')
  assert.equal(saved[0].status, 'draft')
  assert.equal(saved[0].isActive, false)
  assert.equal(saved[0].stock, 3)
  assert.equal(response.body.data.id, 'product-a')
  assert.equal(response.body.data.categoryId, 'category-a')
  assert.deepEqual(saved[0].gallery, ['https://images.example.test/lamp-side.webp'])
  assert.deepEqual(saved[0].vendorVariantImages, [{ label: 'Color: Black', image: 'https://images.example.test/lamp-black.webp' }])
  assert.deepEqual(response.body.data.variantImages, [{ label: 'Color: Black', image: 'https://images.example.test/lamp-black.webp' }])
})

test('vendor product creation rejects a client-supplied vendor id', async () => {
  let transactionCalled = false
  const controller = createVendorProductController({
    prisma: {
      async $transaction() {
        transactionCalled = true
      },
    },
  })

  await assert.rejects(controller.createProduct({
    vendorId: 'vendor-a',
    user: { id: 'user-a' },
    body: {
      vendorId: 'vendor-b',
      name: 'Vendor Lamp',
      description: 'A practical lamp made for a quiet reading corner.',
      image: '/images/vendor-lamp.webp',
      price: 1200,
      stock: 0,
      categoryId: 'category-a',
    },
    get() { return null },
  }, createResponse()), { name: 'ZodError' })
  assert.equal(transactionCalled, false)
})

test('vendor product creation requires an active category', async () => {
  let createCalled = false
  const controller = createVendorProductController({
    prisma: {
      async $transaction(operation) {
        return operation({
          category: { async findFirst() { return null } },
          product: { async create() { createCalled = true } },
        })
      },
    },
  })

  await assert.rejects(controller.createProduct({
    vendorId: 'vendor-a',
    user: { id: 'user-a' },
    body: {
      name: 'Vendor Lamp',
      description: 'A practical lamp made for a quiet reading corner.',
      image: '/images/vendor-lamp.webp',
      price: 1200,
      stock: 0,
      categoryId: 'inactive-category',
    },
    get() { return null },
  }, createResponse()), { status: 400, message: 'Select an existing active category.' })
  assert.equal(createCalled, false)
})

test('vendor product updates scope lookup and writes to the authenticated vendor', async () => {
  let updateWhere
  const product = {
    id: 'product-a',
    vendorId: 'vendor-a',
    slug: 'vendor-lamp',
    name: 'Vendor Lamp',
    description: 'A practical lamp made for a quiet reading corner.',
    image: '/images/vendor-lamp.webp',
    price: 1200,
    originalPrice: null,
    stock: 3,
    brand: 'UVS',
    categoryId: 'old-category',
    status: 'published',
    isActive: true,
    createdAt: new Date('2026-11-16T00:00:00Z'),
    updatedAt: new Date('2026-11-16T00:00:00Z'),
  }
  const tx = {
    category: {
      async findFirst({ where }) {
        return where.id === 'category-a' && where.isActive ? { id: 'category-a' } : null
      },
    },
    product: {
      async findFirst({ where }) {
        return where.vendorId === 'vendor-a' ? product : null
      },
      async updateMany({ where, data }) {
        updateWhere = where
        product.updatedFields = data
        Object.assign(product, data)
        return { count: 1 }
      },
    },
  }
  const controller = createVendorProductController({
    prisma: { async $transaction(operation) { return operation(tx) } },
  })
  const response = createResponse()

  await controller.updateProduct({
    vendorId: 'vendor-a',
    user: { id: 'user-a' },
    params: { productId: 'product-a' },
    body: {
      name: 'Updated Vendor Lamp',
      categoryId: 'category-a',
      gallery: ['https://images.example.test/lamp-detail.webp'],
      variantImages: [{ label: 'Size: Large', image: 'https://images.example.test/lamp-large.webp' }],
    },
    get() { return null },
  }, response)

  assert.deepEqual(updateWhere, { id: 'product-a', vendorId: 'vendor-a' })
  assert.equal(response.body.data.name, 'Updated Vendor Lamp')
  assert.equal(response.body.data.status, 'published')
  assert.equal(response.body.data.isActive, true)
  assert.equal(product.updatedFields.categoryId, 'category-a')
  assert.deepEqual(product.updatedFields.gallery, ['https://images.example.test/lamp-detail.webp'])
  assert.deepEqual(product.updatedFields.vendorVariantImages, [{ label: 'Size: Large', image: 'https://images.example.test/lamp-large.webp' }])
})

test('vendor product update does not find or modify another vendor product', async () => {
  let updateCalled = false
  const controller = createVendorProductController({
    prisma: {
      async $transaction(operation) {
        return operation({
          product: {
            async findFirst() { return null },
            async updateMany() {
              updateCalled = true
              return { count: 1 }
            },
          },
        })
      },
    },
  })
  const response = createResponse()

  await controller.updateProduct({
    vendorId: 'vendor-a',
    user: { id: 'user-a' },
    params: { productId: 'product-b' },
    body: { name: 'Attempted cross-vendor update' },
    get() { return null },
  }, response)

  assert.equal(response.statusCode, 404)
  assert.equal(updateCalled, false)
  assert.equal(response.body.error.message, 'Product not found.')
})

test('vendor product lists are filtered to the authenticated vendor', async () => {
  let where
  const controller = createVendorProductController({
    prisma: {
      product: {
        async findMany(query) {
          where = query.where
          return []
        },
        async count(query) {
          assert.deepEqual(query.where, where)
          return 0
        },
      },
    },
  })
  const response = createResponse()

  await controller.listProducts({ vendorId: 'vendor-a', query: { page: '1', limit: '20' } }, response)

  assert.deepEqual(where, { vendorId: 'vendor-a' })
  assert.deepEqual(response.body.data.pagination, { page: 1, limit: 20, total: 0, pages: 0 })
})
