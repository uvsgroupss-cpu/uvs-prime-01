import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { products } from '../prisma/seed-data/products.js'
import { STAGING_PROJECT_REFERENCE } from '../server/database-target.js'
import {
  seedStagingCatalog,
  validateCatalogSource,
} from './seed-staging-catalog.js'

const OTHER_PROJECT_REFERENCE = 'bbbbbbbbbbbbbbbbbbbb'
const STAGING_DATABASE_URL = `postgresql://postgres.${STAGING_PROJECT_REFERENCE}:synthetic-password@aws-0-region.pooler.supabase.com:6543/postgres`
const STAGING_DIRECT_URL = `postgresql://postgres:synthetic-password@db.${STAGING_PROJECT_REFERENCE}.supabase.co:5432/postgres`
const OTHER_DATABASE_URL = `postgresql://postgres.${OTHER_PROJECT_REFERENCE}:synthetic-password@aws-0-region.pooler.supabase.com:6543/postgres`
const OTHER_DIRECT_URL = `postgresql://postgres:synthetic-password@db.${OTHER_PROJECT_REFERENCE}.supabase.co:5432/postgres`
const LOCAL_DATABASE_URL = 'postgresql://localhost:5432/catalog_test'

function stagingEnvironment(overrides = {}) {
  return {
    NODE_ENV: 'test',
    DATABASE_URL: STAGING_DATABASE_URL,
    DIRECT_URL: STAGING_DIRECT_URL,
    ...overrides,
  }
}

function makePrisma({
  existingProductSlug,
  conflictingProductName,
  conflictingCategoryName,
  transactionError,
} = {}) {
  const calls = { categories: [], products: [], transactions: 0, disconnects: 0 }
  const categoryIds = new Map()
  const existingProductSource = products.find(({ name }) => (
    existingProductSlug && name.toLowerCase().replace(/[^a-z0-9]+/g, '-') === existingProductSlug
  ))
  const existingProduct = existingProductSlug
    ? {
      name: conflictingProductName || existingProductSource?.name,
      isActive: false,
      status: 'draft',
      vendorId: 'existing-vendor',
    }
    : null
  const tx = {
    category: {
      async upsert(args) {
        calls.categories.push(args)
        const name = args.create.name === conflictingCategoryName
          ? 'Unexpected existing category name'
          : args.create.name
        const id = `category-${args.create.slug}`
        categoryIds.set(args.create.name, id)
        return { id, name }
      },
    },
    product: {
      async upsert(args) {
        calls.products.push(args)
        if (args.where.slug === existingProductSlug) {
          return existingProduct
        }
        if (transactionError) throw transactionError
        return { name: args.create.name }
      },
    },
  }
  const prisma = {
    async $transaction(callback) {
      calls.transactions += 1
      return callback(tx)
    },
    async $disconnect() {
      calls.disconnects += 1
    },
  }
  return { calls, prisma, existingProduct }
}

test('source has exactly eight products and three distinct safe slugs', () => {
  const categories = validateCatalogSource()
  assert.equal(products.length, 8)
  assert.equal(categories.length, 3)
  assert.equal(new Set(products.map(({ name }) => name)).size, 8)
})

test('source rejects category and product slug collisions', () => {
  const categoryCollision = products.map((product) => ({ ...product }))
  categoryCollision[6].category = 'Home Kitchen'
  assert.throws(() => validateCatalogSource(categoryCollision), /colliding slug/)

  const productCollision = products.map((product) => ({ ...product }))
  productCollision[1].name = productCollision[0].name
  assert.throws(() => validateCatalogSource(productCollision), /colliding slug/)
})

test('only three categories and eight additive products are upserted', async () => {
  const { calls, prisma } = makePrisma()
  let factoryCalls = 0

  await seedStagingCatalog({
    env: stagingEnvironment(),
    createClient: () => {
      factoryCalls += 1
      return prisma
    },
  })

  assert.equal(factoryCalls, 1)
  assert.equal(calls.transactions, 1)
  assert.equal(calls.categories.length, 3)
  assert.equal(calls.products.length, 8)
  assert.equal(calls.disconnects, 1)
  assert.ok(calls.categories.every(({ update }) => Object.keys(update).length === 0))
  assert.ok(calls.products.every(({ update }) => Object.keys(update).length === 0))
  assert.ok(calls.products.every(({ create }) => (
    !Object.hasOwn(create, 'stock') && !Object.hasOwn(create, 'vendorId')
  )))
})

test('all bundled product fields map correctly without writing stock', async () => {
  const { calls, prisma } = makePrisma()
  await seedStagingCatalog({ env: stagingEnvironment(), createClient: () => prisma })

  const keyboard = calls.products.find(({ where }) => where.slug === 'apex-pro-wireless-keyboard').create
  assert.equal(keyboard.price, 9749)
  assert.equal(keyboard.originalPrice, 14999)
  assert.equal(keyboard.rating, 4.9)
  assert.equal(keyboard.reviewCount, 1420)
  assert.equal(keyboard.image, products[0].image)
  assert.equal(keyboard.badge, '35% OFF')
  assert.equal(keyboard.badgeClass, 'discount')
  assert.equal(keyboard.categoryId, 'category-electronics')

  const noOriginalPrice = calls.products.find(({ where }) => (
    where.slug === 'barista-elite-espresso-machine'
  )).create
  assert.equal(noOriginalPrice.originalPrice, null)
})

test('matching inactive, unpublished, or vendor-owned product remains unchanged', async () => {
  const existingSlug = 'apex-pro-wireless-keyboard'
  const { calls, prisma, existingProduct } = makePrisma({ existingProductSlug: existingSlug })
  const before = { ...existingProduct }
  await seedStagingCatalog({ env: stagingEnvironment(), createClient: () => prisma })

  const existingUpsert = calls.products.find(({ where }) => where.slug === existingSlug)
  assert.deepEqual(existingUpsert.update, {})
  assert.equal(existingUpsert.create.name, products[0].name)
  assert.deepEqual(existingProduct, before)
})

test('existing slug/name collisions reject and disconnect', async (t) => {
  await t.test('category collision', async () => {
    const { calls, prisma } = makePrisma({ conflictingCategoryName: 'Electronics' })
    await assert.rejects(seedStagingCatalog({
      env: stagingEnvironment(),
      createClient: () => prisma,
    }), /category slug conflicts/)
    assert.equal(calls.products.length, 0)
    assert.equal(calls.disconnects, 1)
  })

  await t.test('product collision', async () => {
    const { calls, prisma } = makePrisma({
      existingProductSlug: 'apex-pro-wireless-keyboard',
      conflictingProductName: 'Different existing product',
    })
    await assert.rejects(seedStagingCatalog({
      env: stagingEnvironment(),
      createClient: () => prisma,
    }), /product slug conflicts/)
    assert.equal(calls.disconnects, 1)
  })
})

test('database target and execution-context failures happen before Prisma factory', async () => {
  const invalidEnvironments = [
    stagingEnvironment({ NODE_ENV: 'production' }),
    stagingEnvironment({ VERCEL_ENV: 'preview' }),
    stagingEnvironment({ VERCEL_ENV: 'production' }),
    stagingEnvironment({
      DATABASE_URL: LOCAL_DATABASE_URL,
      DIRECT_URL: LOCAL_DATABASE_URL,
    }),
    stagingEnvironment({ DIRECT_URL: undefined }),
    stagingEnvironment({ DATABASE_URL: undefined }),
    stagingEnvironment({
      DATABASE_URL: OTHER_DATABASE_URL,
      DIRECT_URL: OTHER_DIRECT_URL,
    }),
    stagingEnvironment({ DIRECT_URL: OTHER_DIRECT_URL }),
  ]

  for (const env of invalidEnvironments) {
    let factoryCalls = 0
    await assert.rejects(seedStagingCatalog({
      env,
      createClient: () => {
        factoryCalls += 1
        throw new Error('Factory must not run for rejected targets.')
      },
    }))
    assert.equal(factoryCalls, 0)
  }
})

test('transaction failure rejects and disconnects', async () => {
  const { calls, prisma } = makePrisma({ transactionError: new Error('synthetic database detail') })
  await assert.rejects(seedStagingCatalog({
    env: stagingEnvironment(),
    createClient: () => prisma,
  }), /synthetic database detail/)
  assert.equal(calls.disconnects, 1)
})

test('script does not implicitly load dotenv', () => {
  const scriptPath = fileURLToPath(new URL('./seed-staging-catalog.js', import.meta.url))
  const source = readFileSync(scriptPath, 'utf8')
  assert.doesNotMatch(source, /dotenv(?:\/config|\.config)/)
})
