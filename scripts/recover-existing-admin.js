import { PrismaClient } from '@prisma/client'
import { createInterface } from 'node:readline/promises'
import {
  captureRecoveryPassword,
  createValidatedRecoveryClient,
  recoverExistingAdminPassword,
  validateAdminRecoveryTarget,
  verifySingleAdminExists,
} from '../server/admin-recovery.js'
import { passwordSchema } from '../server/password.js'

const recoveryPasswordFromParent = captureRecoveryPassword()
await import('dotenv/config')

const OWNER_AUTHORIZATION_CONFIRMATION = 'I CONFIRM I AM AUTHORIZED TO RECOVER THIS ADMIN'
const APPLY_CONFIRMATION = 'RESET THE EXISTING ADMIN PASSWORD'
const targetConfig = {
  nodeEnv: process.env.NODE_ENV,
  databaseUrl: process.env.DATABASE_URL,
  directUrl: process.env.DIRECT_URL,
}

function getMode(args) {
  if (args.length === 0) return 'dry-run'
  if (args.length === 1 && args[0] === '--apply') return 'apply'
  throw new Error('Use no arguments for dry-run or --apply to request password recovery.')
}

async function main() {
  const mode = getMode(process.argv.slice(2))
  const target = validateAdminRecoveryTarget(targetConfig)
  const prompt = createInterface({ input: process.stdin, output: process.stdout })
  let prisma
  let password

  try {
    const ownerConfirmation = await prompt.question(
      'Type the owner authorization confirmation after independently verifying your authority: ',
    )
    if (ownerConfirmation !== OWNER_AUTHORIZATION_CONFIRMATION) {
      throw new Error('Owner authorization confirmation did not match; no account was changed.')
    }

    const databaseConfirmation = await prompt.question(`Type the database name (${target.databaseName}): `)
    if (databaseConfirmation !== target.databaseName) {
      throw new Error('Database confirmation did not match; no account was changed.')
    }

    prisma = createValidatedRecoveryClient(targetConfig, () => new PrismaClient())
    await verifySingleAdminExists(prisma)

    if (mode === 'dry-run') {
      console.log('Dry run passed: exactly one admin exists. No account was changed.')
      return
    }

    const applyConfirmation = await prompt.question(
      `Type "${APPLY_CONFIRMATION}" to proceed: `,
    )
    if (applyConfirmation !== APPLY_CONFIRMATION) {
      throw new Error('Apply confirmation did not match; no account was changed.')
    }

    password = recoveryPasswordFromParent
    delete process.env.ADMIN_RECOVERY_PASSWORD
    if (!password) {
      throw new Error('Set ADMIN_RECOVERY_PASSWORD using the documented hidden PowerShell prompt.')
    }
    passwordSchema.parse(password)

    await recoverExistingAdminPassword(prisma, password)
    console.log('Admin password recovery completed. Existing sessions and reset links were invalidated.')
  } finally {
    password = undefined
    delete process.env.ADMIN_RECOVERY_PASSWORD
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
    'Database confirmation did not match; no account was changed.',
    'Admin recovery requires exactly one existing admin; no account was changed.',
    'Apply confirmation did not match; no account was changed.',
    'Set ADMIN_RECOVERY_PASSWORD using the documented hidden PowerShell prompt.',
    'Admin data changed concurrently; no recovery was completed.',
    'Use no arguments for dry-run or --apply to request password recovery.',
  ])
  console.error(safeMessages.has(error.message)
    ? `Admin recovery stopped: ${error.message}`
    : 'Admin recovery failed; no account details or secrets were printed.')
  process.exitCode = 1
})
