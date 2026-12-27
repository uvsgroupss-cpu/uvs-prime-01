import 'dotenv/config'
import { createInterface } from 'node:readline/promises'
import { PrismaClient } from '@prisma/client'
import {
  assertScriptDatabaseTarget,
  createScriptPrismaClient,
} from '../server/database-target.js'
import { razorpayEnabled, razorpayEnvironment } from '../server/payment.js'

const CONFIRMATION = 'I CONFIRM THIS IS A NON-PRODUCTION DEVELOPMENT DATABASE'

async function main() {
  if (process.env.NODE_ENV !== 'development') {
    throw new Error('Set NODE_ENV=development before verifying a Razorpay test database.')
  }
  if (process.env.PAYMENT_MODE !== 'razorpay') {
    throw new Error('Set PAYMENT_MODE=razorpay before verifying a Razorpay test database.')
  }
  if (razorpayEnvironment() !== 'test' || !razorpayEnabled()) {
    throw new Error('Configure valid Razorpay test credentials and remove live or legacy Razorpay credentials.')
  }

  const target = assertScriptDatabaseTarget(process.env)
  const prompt = createInterface({ input: process.stdin, output: process.stdout })
  let prisma
  try {
    if (target.projectReference) {
      const projectConfirmation = await prompt.question(`Type the Supabase project reference (${target.projectReference}): `)
      if (projectConfirmation !== target.projectReference) {
        throw new Error('Supabase project confirmation did not match; the database marker was not changed.')
      }
    }
    const databaseConfirmation = await prompt.question(`Type the database name (${target.databaseName}): `)
    if (databaseConfirmation !== target.databaseName) {
      throw new Error('Database name confirmation did not match; the database marker was not changed.')
    }
    const applyConfirmation = await prompt.question(`Type "${CONFIRMATION}" to continue: `)
    if (applyConfirmation !== CONFIRMATION) {
      throw new Error('Development database confirmation did not match; the database marker was not changed.')
    }

    prisma = createScriptPrismaClient({
      createClient: () => new PrismaClient(),
    })
    const result = await prisma.$transaction(async (tx) => {
      const marker = await tx.paymentDataEnvironment.findUnique({ where: { id: 'primary' } })
      if (marker?.environment === 'test') return 'already verified'
      if (marker?.environment && marker.environment !== 'test') {
        throw new Error('The database is already marked for a different payment environment.')
      }

      const [liveAttempts, liveWebhooks] = await Promise.all([
        tx.paymentAttempt.count({ where: { providerEnvironment: 'live' } }),
        tx.webhookEvent.count({ where: { provider: 'razorpay', providerEnvironment: 'live' } }),
      ])
      if (liveAttempts > 0 || liveWebhooks > 0) {
        throw new Error('Live payment records exist; this database cannot be marked as a test environment.')
      }

      await tx.paymentDataEnvironment.upsert({
        where: { id: 'primary' },
        create: { id: 'primary', environment: 'test' },
        update: { environment: 'test' },
      })
      return 'verified'
    }, { isolationLevel: 'Serializable' })

    console.log(result === 'already verified'
      ? 'This database is already marked for Razorpay test payments.'
      : 'Database marked for Razorpay test payments. The payment environment guard remains enabled.')
  } finally {
    prompt.close()
    await prisma?.$disconnect()
  }
}

main().catch((error) => {
  const safeMessages = new Set([
    'Set NODE_ENV=development before verifying a Razorpay test database.',
    'Set PAYMENT_MODE=razorpay before verifying a Razorpay test database.',
    'Configure valid Razorpay test credentials and remove live or legacy Razorpay credentials.',
    'DATABASE_URL is required.',
    'DATABASE_URL must be a valid PostgreSQL connection URL.',
    'DATABASE_URL must use PostgreSQL.',
    'DATABASE_URL must include a database name.',
    'Supabase project confirmation did not match; the database marker was not changed.',
    'Database name confirmation did not match; the database marker was not changed.',
    'Development database confirmation did not match; the database marker was not changed.',
    'The database is already marked for a different payment environment.',
    'Live payment records exist; this database cannot be marked as a test environment.',
  ])
  console.error(safeMessages.has(error.message)
    ? `Test payment database verification stopped: ${error.message}`
    : 'Test payment database verification failed; database details were not printed.')
  process.exitCode = 1
})
