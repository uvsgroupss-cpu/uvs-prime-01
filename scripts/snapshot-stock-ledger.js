import 'dotenv/config'
import { PrismaClient } from '@prisma/client'
import { recordOpeningStockBalance } from '../server/product-inventory.js'

function databaseIdentity(connectionString) {
  const url = new URL(connectionString)
  return `${url.hostname}/${decodeURIComponent(url.pathname.replace(/^\//, ''))}`
}

function requireCutoverAuthorization() {
  if (process.env.STOCK_WRITES_PAUSED !== 'true') {
    throw new Error('Set STOCK_WRITES_PAUSED=true on every application instance and stop stock-writing workers first.')
  }
  if (process.env.STOCK_LEDGER_APPLY !== 'YES') {
    throw new Error('Set STOCK_LEDGER_APPLY=YES only after the maintenance fence and backup are verified.')
  }
  if (!process.env.DATABASE_URL || !process.env.STOCK_LEDGER_DATABASE_HOST || !process.env.STOCK_LEDGER_DATABASE_NAME) {
    throw new Error('DATABASE_URL and the separately verified stock-ledger database host and name are required.')
  }
  const actualIdentity = databaseIdentity(process.env.DATABASE_URL)
  const expectedIdentity = `${process.env.STOCK_LEDGER_DATABASE_HOST}/${process.env.STOCK_LEDGER_DATABASE_NAME}`
  if (actualIdentity !== expectedIdentity) {
    throw new Error('DATABASE_URL does not match the separately confirmed stock-ledger database identity.')
  }
  if (!/^[A-Za-z0-9._:-]{8,120}$/.test(process.env.STOCK_LEDGER_RUN_ID || '')) {
    throw new Error('STOCK_LEDGER_RUN_ID must be a unique, documented cutover identifier.')
  }
}

async function snapshotStock() {
  requireCutoverAuthorization()
  const prisma = new PrismaClient()
  try {
    const result = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`LOCK TABLE "Product", "ProductVariant" IN SHARE ROW EXCLUSIVE MODE`
      const existingOpeningBalances = await tx.stockMovement.count({ where: { reason: 'opening_balance' } })
      if (existingOpeningBalances > 0) {
        throw new Error('Opening balances already exist. This script will not create a second baseline.')
      }
      const products = await tx.product.findMany({
        where: { productType: 'simple' },
        select: { id: true, stock: true },
      })
      const variants = await tx.productVariant.findMany({
        select: { id: true, productId: true, stock: true },
      })
      for (const product of products) {
        await recordOpeningStockBalance(tx, {
          productId: product.id,
          note: `Cutover snapshot ${process.env.STOCK_LEDGER_RUN_ID}`,
        })
      }
      for (const variant of variants) {
        await recordOpeningStockBalance(tx, {
          productId: variant.productId,
          variantId: variant.id,
          note: `Cutover snapshot ${process.env.STOCK_LEDGER_RUN_ID}`,
        })
      }
      return { products: products.length, variants: variants.length }
    }, { isolationLevel: 'Serializable', timeout: 120_000 })
    console.info('Stock opening-balance snapshot committed.', result)
  } finally {
    await prisma.$disconnect()
  }
}

snapshotStock().catch((error) => {
  console.error('Stock opening-balance snapshot failed.', error.message)
  process.exitCode = 1
})
