import { PrismaClient } from '@prisma/client'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { products } from '../prisma/seed-data/products.js'
import { createScriptPrismaClient } from '../server/database-target.js'

function slugify(value) {
  return value.toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')
}

function parsePrice(value) {
  if (typeof value !== 'string') return null
  const numericValue = value.replace(/[^\d.]/g, '')
  if (!numericValue) return null
  const amount = Number(numericValue)
  return Number.isFinite(amount) ? amount : null
}

function assertUniqueSlugs(values) {
  const seen = new Set()
  for (const value of values) {
    const slug = slugify(value)
    if (!slug || seen.has(slug)) {
      throw new Error('Catalog source contains a missing or colliding slug.')
    }
    seen.add(slug)
  }
}

export function validateCatalogSource(catalogProducts = products) {
  const categoryNames = [...new Set(catalogProducts.map(({ category }) => category))]
  if (catalogProducts.length !== 8 || categoryNames.length !== 3) {
    throw new Error('Catalog source must contain exactly 8 products and 3 categories.')
  }

  assertUniqueSlugs(categoryNames)
  assertUniqueSlugs(catalogProducts.map(({ name }) => name))

  for (const product of catalogProducts) {
    const price = product.numericPrice
    const rating = Number(product.rating)
    const reviews = Number(String(product.reviews).replace(/[^\d]/g, ''))

    if (!product.category || !Number.isFinite(price) || price <= 0
      || !Number.isFinite(rating) || rating < 0 || rating > 5
      || !Number.isSafeInteger(reviews) || reviews < 0) {
      throw new Error('Catalog source contains invalid product data.')
    }
  }

  return categoryNames
}

function assertStagingOperatorContext(env) {
  if (env.NODE_ENV === 'production' || env.VERCEL_ENV !== undefined) {
    throw new Error('Run this Staging-only seed outside production and Vercel.')
  }
  if (!env.DATABASE_URL || !env.DIRECT_URL) {
    throw new Error('Both database URLs are required; values are not displayed.')
  }
}

export async function seedStagingCatalog({
  env = process.env,
  createClient = () => new PrismaClient(),
} = {}) {
  assertStagingOperatorContext(env)
  const categoryNames = validateCatalogSource()
  const prisma = createScriptPrismaClient({
    env,
    createClient,
    allowLocal: false,
    allowStaging: true,
  })

  try {
    await prisma.$transaction(async (tx) => {
      const categoryIds = new Map()

      for (const [sortOrder, name] of categoryNames.entries()) {
        const slug = slugify(name)
        const category = await tx.category.upsert({
          where: { slug },
          create: { name, slug, sortOrder },
          update: {},
        })

        if (category.name !== name) {
          throw new Error('Catalog category slug conflicts with an existing category.')
        }
        categoryIds.set(name, category.id)
      }

      for (const product of products) {
        const slug = slugify(product.name)
        const price = product.numericPrice
        const originalPrice = parsePrice(product.original)
        const categoryId = categoryIds.get(product.category)

        if (!categoryId) {
          throw new Error('Catalog product refers to an unknown source category.')
        }

        const saved = await tx.product.upsert({
          where: { slug },
          create: {
            slug,
            name: product.name,
            description: product.description,
            image: product.image,
            badge: product.badge || null,
            badgeClass: product.badgeClass || null,
            price,
            originalPrice: originalPrice !== null && originalPrice > price
              ? originalPrice
              : null,
            rating: Number(product.rating),
            reviewCount: Number(String(product.reviews).replace(/[^\d]/g, '')) || 0,
            isActive: true,
            isFeatured: ['bestseller', 'top-pick'].includes(product.badgeClass),
            isTrending: product.badgeClass === 'trending',
            isNewArrival: product.badgeClass === 'new',
            categoryId,
          },
          update: {},
        })

        if (saved.name !== product.name) {
          throw new Error('Catalog product slug conflicts with an existing product.')
        }
      }
    })
  } finally {
    await prisma.$disconnect()
  }
}

const invokedPath = process.argv[1] ? resolve(process.argv[1]) : ''
if (invokedPath === fileURLToPath(import.meta.url)) {
  seedStagingCatalog().then(
    () => console.log('Staging catalog upsert completed.'),
    () => {
      console.error('Staging catalog seed failed; details withheld.')
      process.exitCode = 1
    },
  )
}
