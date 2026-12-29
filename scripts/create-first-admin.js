import 'dotenv/config'
import { PrismaClient } from '@prisma/client'
import { createInterface } from 'node:readline/promises'
import {
  provisionFirstAdmin,
  validateAdminSetupTarget,
  validateDevelopmentDatabaseConfirmation,
} from '../server/admin-provisioning.js'
import { passwordSchema } from '../server/password.js'

async function main() {
  const databaseTarget = validateAdminSetupTarget({
    nodeEnv: process.env.NODE_ENV,
    databaseUrl: process.env.DATABASE_URL,
    directUrl: process.env.DIRECT_URL,
  })
  const password = process.env.ADMIN_SETUP_PASSWORD
  delete process.env.ADMIN_SETUP_PASSWORD
  if (!password) throw new Error('Set ADMIN_SETUP_PASSWORD using a secure prompt before running admin setup.')
  passwordSchema.parse(password)

  const prompt = createInterface({ input: process.stdin, output: process.stdout })
  let prisma
  try {
    console.log(`Development database: ${databaseTarget.databaseName}`)
    const confirmation = await prompt.question('Type the database name to confirm: ')
    validateDevelopmentDatabaseConfirmation(databaseTarget.databaseName, confirmation)
    const name = await prompt.question('Admin name: ')
    const email = await prompt.question('Admin email: ')

    prisma = new PrismaClient()
    const result = await provisionFirstAdmin(prisma, { name, email, password })
    if (result.created) {
      console.log(`First admin account created for ${result.user.email}. Sign in through the existing customer login, then open /admin.`)
    } else {
      console.log('An admin account already exists. No account or password was changed.')
    }
  } finally {
    prompt.close()
    await prisma?.$disconnect()
  }
}

main().catch((error) => {
  const safeMessages = new Set([
    'Admin setup is available only when NODE_ENV=development.',
    'DATABASE_URL is required for admin setup.',
    'DATABASE_URL is not a valid PostgreSQL connection URL.',
    'DATABASE_URL must use PostgreSQL.',
    'Development Admin setup is local-only and requires a loopback PostgreSQL URL.',
    'DATABASE_URL must not override the local database connection target.',
    'DATABASE_URL must include a valid database name.',
    'Database name confirmation did not match; no account was changed.',
    'Set ADMIN_SETUP_PASSWORD using a secure prompt before running admin setup.',
    'Another admin setup changed the database concurrently; rerun setup to verify its result.',
    'The account could not be created because that email is already in use.',
    'That email already belongs to an account; no account was changed.',
  ])
  console.error(safeMessages.has(error.message)
    ? `Admin setup failed: ${error.message}`
    : 'Admin setup failed. Check the local database connection and supplied account details; no password was printed.')
  process.exitCode = 1
})
