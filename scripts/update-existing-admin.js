import { PrismaClient } from '@prisma/client'
import { createInterface } from 'node:readline/promises'
import {
  createValidatedRecoveryClient,
  validateAdminRecoveryTarget,
} from '../server/admin-recovery.js'
import {
  updateExistingAdminAccount,
  validateAdminAccountUpdate,
  validateAdminAccountUpdateOwnerConfirmation,
} from '../server/admin-account-update.js'

let passwordFromParent = process.env.ADMIN_ACCOUNT_UPDATE_PASSWORD
await import('dotenv/config')

const targetConfig = {
  nodeEnv: process.env.NODE_ENV,
  databaseUrl: process.env.DATABASE_URL,
  directUrl: process.env.DIRECT_URL,
}

async function main() {
  let password = passwordFromParent
  passwordFromParent = undefined
  delete process.env.ADMIN_ACCOUNT_UPDATE_PASSWORD

  let prisma
  const prompt = createInterface({ input: process.stdin, output: process.stdout })
  try {
    const target = validateAdminRecoveryTarget(targetConfig)
    const ownerConfirmation = await prompt.question(
      'Type the owner authorization confirmation after independently verifying your authority: ',
    )
    validateAdminAccountUpdateOwnerConfirmation(ownerConfirmation)

    if (!password) {
      throw new Error('Set ADMIN_ACCOUNT_UPDATE_PASSWORD using the documented hidden PowerShell prompt.')
    }
    const input = validateAdminAccountUpdate({
      userId: process.env.ADMIN_ACCOUNT_UPDATE_USER_ID,
      name: process.env.ADMIN_ACCOUNT_UPDATE_NAME,
      email: process.env.ADMIN_ACCOUNT_UPDATE_EMAIL,
      password,
    })

    const databaseConfirmation = await prompt.question(`Type the database name (${target.databaseName}): `)
    if (databaseConfirmation !== target.databaseName) {
      throw new Error('Database confirmation did not match; no account was changed.')
    }

    const userIdConfirmation = await prompt.question('Type the verified admin user ID to confirm: ')
    if (userIdConfirmation !== input.userId) {
      throw new Error('Admin user ID confirmation did not match; no account was changed.')
    }

    prisma = createValidatedRecoveryClient(targetConfig, () => new PrismaClient())
    await updateExistingAdminAccount(prisma, input)
    console.log('Existing admin account updated. Its active sessions and outstanding reset links were invalidated.')
  } finally {
    password = undefined
    delete process.env.ADMIN_ACCOUNT_UPDATE_PASSWORD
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
    'Admin recovery requires matching local Development database targets.',
    'Owner authorization confirmation did not match; no account was changed.',
    'Set ADMIN_ACCOUNT_UPDATE_PASSWORD using the documented hidden PowerShell prompt.',
    'Database name confirmation did not match; no account was changed.',
    'Admin user ID confirmation did not match; no account was changed.',
    'The verified user ID does not belong to an existing admin; no account was changed.',
    'The verified user ID is no longer an admin; no account was changed.',
    'The new email is already used by another account; no account was changed.',
    'Admin data changed concurrently; no account was changed.',
  ])
  console.error(safeMessages.has(error.message)
    ? `Admin account update stopped: ${error.message}`
    : 'Admin account update failed; no account details or secrets were printed.')
  process.exitCode = 1
})
