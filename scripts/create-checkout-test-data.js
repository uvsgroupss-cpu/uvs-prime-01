import 'dotenv/config'
import { randomUUID } from 'node:crypto'
import { createInterface } from 'node:readline/promises'
import { PrismaClient } from '@prisma/client'
import {
  assertScriptDatabaseTarget,
  createScriptPrismaClient,
} from '../server/database-target.js'
import { setStockLevel } from '../server/product-inventory.js'
import { hashPassword, passwordSchema } from '../server/password.js'

const TEST_EMAIL = 'checkout-test@example.test'
const PRODUCT_SLUG = 'shoulder-massager-checkout-test'
const PRODUCT_NAME = 'Shoulder Massager'
const PRODUCT_PRICE = '1300.00'
const PRODUCT_STOCK = 10
const PRODUCT_DESCRIPTION = 'Checkout test product. Not for sale.'
const PRODUCT_IMAGE = '/images/product-placeholder.svg'

async function main() {
  assertScriptDatabaseTarget(process.env)
  let password = process.env.CHECKOUT_TEST_PASSWORD
  delete process.env.CHECKOUT_TEST_PASSWORD
  if (!password) throw new Error('Set CHECKOUT_TEST_PASSWORD using a secure prompt before running this script.')
  if (!passwordSchema.safeParse(password).success) {
    throw new Error('CHECKOUT_TEST_PASSWORD must be 8–72 UTF-8 bytes.')
  }
  const passwordHash = await hashPassword(password)
  password = undefined

  const prompt = createInterface({ input: process.stdin, output: process.stdout })
  let prisma
  try {
    const applyConfirmation = await prompt.question('Type CREATE CHECKOUT TEST DATA to continue: ')
    if (applyConfirmation !== 'CREATE CHECKOUT TEST DATA') {
      throw new Error('Test-data confirmation did not match; no data was changed.')
    }

    prisma = createScriptPrismaClient({
      createClient: () => new PrismaClient(),
    })
    const result = await prisma.$transaction(async (tx) => {
      const existingUser = await tx.user.findUnique({ where: { email: TEST_EMAIL } })
      if (existingUser && existingUser.role !== 'customer') {
        throw new Error('The checkout test email is already assigned to a non-customer account.')
      }
      const user = existingUser
        ? await tx.user.update({
          where: { id: existingUser.id },
          data: { name: 'Checkout Test Customer', passwordHash },
          select: { id: true, email: true },
        })
        : await tx.user.create({
          data: {
            name: 'Checkout Test Customer',
            email: TEST_EMAIL,
            passwordHash,
            role: 'customer',
          },
          select: { id: true, email: true },
        })

      const existingProduct = await tx.product.findUnique({ where: { slug: PRODUCT_SLUG } })
      if (existingProduct && (
        existingProduct.name !== PRODUCT_NAME
        || existingProduct.vendorId
        || existingProduct.productType !== 'simple'
      )) {
        throw new Error('A non-test product already uses the checkout test product slug.')
      }
      const productData = {
        name: PRODUCT_NAME,
        description: PRODUCT_DESCRIPTION,
        image: PRODUCT_IMAGE,
        price: PRODUCT_PRICE,
        isActive: true,
        isFeatured: false,
        isTrending: false,
        isNewArrival: false,
        productType: 'simple',
        status: 'published',
      }
      const product = existingProduct
        ? await tx.product.update({ where: { id: existingProduct.id }, data: productData })
        : await tx.product.create({
          data: {
            ...productData,
            slug: PRODUCT_SLUG,
            stock: 0,
          },
        })

      await setStockLevel(tx, {
        productId: product.id,
        quantity: PRODUCT_STOCK,
        reason: existingProduct ? 'manual_adjustment' : 'initial_stock',
        idempotencyKey: `checkout-test-seed:${product.id}:${randomUUID()}`,
        actorId: user.id,
        note: 'Checkout test seed data.',
      })

      if (!existingProduct || Number(existingProduct.price) !== Number(PRODUCT_PRICE)) {
        await tx.productPriceHistory.create({
          data: { productId: product.id, price: PRODUCT_PRICE },
        })
      }
      return { user, product }
    }, { isolationLevel: 'Serializable' })

    console.log(`Checkout test customer ready: ${result.user.email}`)
    console.log(`Checkout test product ready: ${PRODUCT_NAME} (${PRODUCT_SLUG}), price ${PRODUCT_PRICE}, stock ${PRODUCT_STOCK}.`)
    console.log('The account password is the one entered for CHECKOUT_TEST_PASSWORD.')
  } finally {
    prompt.close()
    delete process.env.CHECKOUT_TEST_PASSWORD
    await prisma?.$disconnect()
  }
}

main().catch((error) => {
  const safeMessages = new Map([
    ['Test-data confirmation did not match; no data was changed.', 'Test-data confirmation did not match; no data was changed.'],
    ['Set CHECKOUT_TEST_PASSWORD using a secure prompt before running this script.', 'Set CHECKOUT_TEST_PASSWORD using a secure prompt before running this script.'],
    ['CHECKOUT_TEST_PASSWORD must be 8–72 UTF-8 bytes.', 'CHECKOUT_TEST_PASSWORD must be 8–72 UTF-8 bytes.'],
    ['The checkout test email is already assigned to a non-customer account.', 'The checkout test email is already assigned to a non-customer account.'],
    ['A non-test product already uses the checkout test product slug.', 'A non-test product already uses the checkout test product slug.'],
    ['Stock changes are temporarily paused for an inventory ledger operation.', 'Stock changes are paused; no data was changed.'],
  ])
  const safeMessage = safeMessages.get(error.message)
  console.error(safeMessage
    ? `Checkout test data setup stopped: ${safeMessage}`
    : 'Checkout test data setup failed; no credentials or database details were printed.')
  process.exitCode = 1
})
