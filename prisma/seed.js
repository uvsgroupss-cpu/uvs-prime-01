import 'dotenv/config'
import { PrismaClient } from '@prisma/client'
import { products } from './seed-data/products.js'
import { createScriptPrismaClient } from '../server/database-target.js'
import { recordStockMovement } from '../server/product-inventory.js'

let prisma

function slugify(value) {
  return value.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '')
}

function numericPrice(value) {
  const amount = Number(String(value).replace(/[^\d.]/g, ''))
  return Number.isFinite(amount) ? amount : null
}

async function seed() {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Database seeding is disabled in production.')
  }
  prisma = createScriptPrismaClient({
    createClient: () => new PrismaClient(),
  })
  const categories = new Map()
  for (const [sortOrder, product] of [...products].entries()) {
    const categorySlug = slugify(product.category)
    if (!categories.has(categorySlug)) {
      const category = await prisma.category.upsert({
        where: { slug: categorySlug },
        create: { name: product.category, slug: categorySlug, sortOrder },
        update: { name: product.category },
      })
      categories.set(categorySlug, category.id)
    }
  }

  for (const product of products) {
    const categoryId = categories.get(slugify(product.category))
    const originalPrice = numericPrice(product.original)
    await prisma.$transaction(async (tx) => {
      const slug = slugify(product.name)
      const existing = await tx.product.findUnique({ where: { slug }, select: { id: true } })
      const saved = await tx.product.upsert({
        where: { slug },
        create: {
          slug,
          name: product.name,
          description: product.description,
          image: product.image,
          badge: product.badge || null,
          badgeClass: product.badgeClass || null,
          price: product.numericPrice,
          originalPrice: originalPrice && originalPrice > product.numericPrice ? originalPrice : null,
          rating: Number(product.rating),
          reviewCount: Number(String(product.reviews).replace(/[^\d]/g, '')) || 0,
          stock: 0,
          isActive: true,
          isFeatured: Boolean(product.badgeClass === 'bestseller' || product.badgeClass === 'top-pick'),
          isTrending: Boolean(product.badgeClass === 'trending'),
          isNewArrival: Boolean(product.badgeClass === 'new'),
          categoryId,
        },
        update: {
          name: product.name,
          description: product.description,
          image: product.image,
          price: product.numericPrice,
          categoryId,
        },
      })
      if (!existing && product.numericPrice >= 0) {
        await recordStockMovement(tx, {
          productId: saved.id,
          quantityDelta: 25,
          reason: 'initial_stock',
          idempotencyKey: `seed:initial-stock:${slug}`,
          note: 'Seeded initial catalogue quantity.',
        })
      }
    })
  }

  await prisma.shippingConfig.upsert({
    where: { id: 'default' },
    create: {
      id: 'default',
      standardFee: Number(process.env.STANDARD_SHIPPING_FEE) || 99,
      expressFee: Number(process.env.EXPRESS_SHIPPING_FEE) || 199,
    },
    update: {},
  })
  await prisma.coupon.upsert({
    where: { code: 'WELCOME10' },
    create: { code: 'WELCOME10', type: 'percentage', value: 10, minOrderAmount: 0, maxDiscount: 500, isActive: true },
    update: {},
  })
  console.log(`Seeded ${categories.size} categories and ${products.length} products without resetting existing stock, users, or orders.`)
}

seed()
  .catch((error) => {
    console.error('Database seed failed.', error)
    process.exitCode = 1
  })
  .finally(async () => {
    if (prisma) await prisma.$disconnect()
  })
