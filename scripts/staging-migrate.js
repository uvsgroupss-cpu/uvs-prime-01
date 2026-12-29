import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline/promises'
import { createRequire } from 'node:module'
import { copyFile, mkdir, mkdtemp, readdir, rm, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { normalizeDatabaseUrl } from '../server/database-url.js'
import {
  PHASE_ONE_CUTOFF,
  PHASE_TWO_FIRST,
  PHASE_THREE_MIGRATION,
  PHASE_FOUR_MIGRATION,
  PHASE_FIVE_MIGRATION,
  PHASE_SIX_MIGRATION,
  resolveStagingTarget,
  runMigrationPhase,
  STAGING_PROJECT_REFERENCE,
  validateMigrationNames,
} from './staging-migration-workflow.js'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const MIGRATIONS_ROOT = path.join(ROOT, 'prisma', 'migrations')
const require = createRequire(import.meta.url)
const PRISMA_CLI = require.resolve('prisma/build/index.js')
const PHASE_ONE_CONFIRMATION = 'APPLY STAGING MIGRATIONS 1-31'
const PREFLIGHT_CONFIRMATION = `I REVIEWED THE READ-ONLY MIGRATION 32 PREFLIGHT FOR ${STAGING_PROJECT_REFERENCE}`
const PHASE_TWO_CONFIRMATION = 'APPLY STAGING MIGRATIONS 32-40'
const PHASE_THREE_CONFIRMATION = `APPLY ONLY STAGING MIGRATION 41: ${PHASE_THREE_MIGRATION}`
const PHASE_FOUR_CONFIRMATION = `APPLY ONLY STAGING MIGRATION 42: ${PHASE_FOUR_MIGRATION}`
const PHASE_FIVE_CONFIRMATION = `APPLY ONLY STAGING MIGRATION 43: ${PHASE_FIVE_MIGRATION}`
const PHASE_SIX_CONFIRMATION = `APPLY ONLY STAGING MIGRATION 44: ${PHASE_SIX_MIGRATION}`

export async function readMigrationNames(migrationsRoot = MIGRATIONS_ROOT) {
  const entries = await readdir(migrationsRoot, { withFileTypes: true })
  return entries
    .filter((entry) => entry.isDirectory() && /^\d{14}_.+/.test(entry.name))
    .map((entry) => entry.name)
    .sort()
}

const SAFE_MIGRATION_NAME = /^\d{14}_[A-Za-z0-9_-]+$/

export async function createMigrationSnapshot(names, migrationsRoot = MIGRATIONS_ROOT) {
  if (!Array.isArray(names) || names.length === 0) {
    throw new Error('At least one migration name is required for a staging snapshot.')
  }
  const seen = new Set()
  for (const name of names) {
    if (typeof name !== 'string' || !SAFE_MIGRATION_NAME.test(name) || seen.has(name)) {
      throw new Error('Invalid or duplicate migration name in staging snapshot.')
    }
    seen.add(name)
  }

  const snapshot = await mkdtemp(path.join(tmpdir(), 'uvs-staging-migrations-'))
  try {
    await copyFile(
      path.join(migrationsRoot, 'migration_lock.toml'),
      path.join(snapshot, 'migration_lock.toml'),
    )
    for (const name of names) {
      const source = path.join(migrationsRoot, name, 'migration.sql')
      const destinationDirectory = path.join(snapshot, name)
      await mkdir(destinationDirectory)
      await copyFile(source, path.join(destinationDirectory, 'migration.sql'))
    }
    return snapshot
  } catch (error) {
    await rm(snapshot, { recursive: true, force: true })
    throw error
  }
}

export async function deployWithPrisma(names, {
  migrationsRoot = MIGRATIONS_ROOT,
  runPrisma,
} = {}) {
  const migrationPath = await createMigrationSnapshot(names, migrationsRoot)
  const configPath = path.join(ROOT, `.prisma-staging-${process.pid}-${Date.now()}.config.ts`)
  const config = [
    "import { defineConfig } from 'prisma/config'",
    'export default defineConfig({',
    `  schema: ${JSON.stringify(path.join(ROOT, 'prisma', 'schema.prisma'))},`,
    `  migrations: { path: ${JSON.stringify(migrationPath)} },`,
    '})',
    '',
  ].join('\n')
  let configCreated = false

  try {
    await writeFile(configPath, config, { flag: 'wx' })
    configCreated = true
    if (typeof runPrisma === 'function') {
      await runPrisma({ configPath, migrationPath, names })
      return
    }
    const childEnvironment = { ...process.env }
    childEnvironment.DATABASE_URL = normalizeDatabaseUrl(process.env.DIRECT_URL)
    await new Promise((resolve, reject) => {
      const child = spawn(
        process.execPath,
        [PRISMA_CLI, 'migrate', 'deploy', '--config', configPath],
        {
          cwd: ROOT,
          env: childEnvironment,
          stdio: ['inherit', 'ignore', 'ignore'],
        },
      )
      child.once('error', () => reject(new Error('Prisma migration process could not start.')))
      child.once('exit', (code) => {
        if (code === 0) resolve()
        else reject(new Error(`Prisma migration process failed with exit code ${code}.`))
      })
    })
  } finally {
    if (configCreated) await unlink(configPath)
    await rm(migrationPath, { recursive: true, force: true })
  }
}

async function readMigrationLedger(client) {
  const [ledger] = await client.$queryRaw`
    SELECT to_regclass('public."_prisma_migrations"') IS NOT NULL AS "exists"
  `
  if (!ledger?.exists) return []
  return client.$queryRaw`
    SELECT "migration_name", "finished_at", "rolled_back_at", "applied_steps_count"
    FROM public."_prisma_migrations"
    ORDER BY "migration_name"
  `
}

async function createPrismaClient() {
  const { PrismaClient } = await import('@prisma/client')
  return new PrismaClient()
}

async function askForConfirmation(prompt, message, expected) {
  return (await prompt.question(message)) === expected
}

function assertNonProductionRuntime() {
  if (process.env.VERCEL_ENV === 'production') {
    throw new Error('Production runtime markers are not allowed for staging migrations.')
  }
}

function printPhaseOnePause() {
  console.log(`Phase 1 complete through ${PHASE_ONE_CUTOFF}. Phase 2 was not run.`)
  console.log('STOP and review the read-only Migration 32 preflight in the confirmed staging project:')
  console.log('1. Open that project in Supabase SQL Editor and review the pasted contents of scripts/marketplace-backfill-preflight.sql.')
  console.log('2. Also run:')
  console.log('   SELECT COUNT(*) AS orphan_vendor_orders')
  console.log('   FROM "VendorOrder" vo LEFT JOIN "Order" o ON o."id" = vo."orderId"')
  console.log('   WHERE o."id" IS NULL;')
  console.log('3. Review all nonzero counts and reserved-vendor details; resolve unexpected results before separately approving Phase 2.')
  console.log('4. Phase 2 is a separate command and requires fresh staging and preflight confirmations.')
}

export async function runStagingMigration(phase) {
  if (!['phase1', 'phase2', 'phase3', 'phase4', 'phase5', 'phase6'].includes(phase)) {
    throw new Error('Choose phase1, phase2, phase3, phase4, phase5, or phase6.')
  }
  assertNonProductionRuntime()

  let target
  try {
    target = resolveStagingTarget(process.env.DIRECT_URL)
  } catch {
    throw new Error('DIRECT_URL must identify only the approved UVS-Prime-Staging project; no migration was run.')
  }
  const databaseUrl = normalizeDatabaseUrl(process.env.DIRECT_URL)
  if (!databaseUrl) throw new Error('DIRECT_URL is invalid; no migration was run.')
  process.env.DATABASE_URL = databaseUrl

  const names = validateMigrationNames(await readMigrationNames())
  const prompt = createInterface({ input: process.stdin, output: process.stdout })
  let client
  try {
    const targetConfirmed = await askForConfirmation(
      prompt,
      `Type "${STAGING_PROJECT_REFERENCE}" to confirm the staging project: `,
      STAGING_PROJECT_REFERENCE,
    )
    const expectedPhaseConfirmation = phase === 'phase1'
      ? PHASE_ONE_CONFIRMATION
      : phase === 'phase2'
        ? PHASE_TWO_CONFIRMATION
        : phase === 'phase3'
          ? PHASE_THREE_CONFIRMATION
          : phase === 'phase4'
            ? PHASE_FOUR_CONFIRMATION
            : phase === 'phase5'
              ? PHASE_FIVE_CONFIRMATION
              : PHASE_SIX_CONFIRMATION
    const phaseConfirmed = await askForConfirmation(
      prompt,
      `Type "${expectedPhaseConfirmation}" to authorize this phase: `,
      expectedPhaseConfirmation,
    )
    const preflightConfirmed = phase === 'phase2'
      ? await askForConfirmation(
        prompt,
        `Type "${PREFLIGHT_CONFIRMATION}" after reviewing the SQL results: `,
        PREFLIGHT_CONFIRMATION,
      )
      : false

    if (!targetConfirmed || target.projectReference !== STAGING_PROJECT_REFERENCE) {
      throw new Error('Staging project confirmation is required.')
    }
    if (!phaseConfirmed) throw new Error('Explicit migration phase approval is required.')
    if (phase === 'phase2' && !preflightConfirmed) {
      throw new Error('Migration 32 preflight review confirmation is required.')
    }

    client = await createPrismaClient()
    const ledger = await readMigrationLedger(client)
    const result = await runMigrationPhase({
      phase,
      names,
      ledger,
      readLedger: () => readMigrationLedger(client),
      deploy: deployWithPrisma,
      targetConfirmed: targetConfirmed && target.projectReference === STAGING_PROJECT_REFERENCE,
      phaseConfirmed,
      preflightConfirmed,
    })

    if (result.paused) printPhaseOnePause()
    else console.log(`Phase ${phase.slice(-1)} complete through ${result.appliedThrough}.`)
  } finally {
    prompt.close()
    await client?.$disconnect()
  }
}

async function main() {
  try {
    await runStagingMigration(process.argv[2])
  } catch (error) {
    const message = typeof error?.message === 'string'
      && (/^(DIRECT_URL|Production runtime|Staging project|Explicit migration|Migration 32|The local migration|The migration ledger|Phase 1|Phase 2|Phase 3|Phase 4|Phase 5|Phase 6|Choose phase)/.test(error.message)
        || /^Prisma migration process (could not start|failed with exit code \d+\.)$/.test(error.message))
      ? error.message
      : 'An unexpected error occurred; connection details were not printed. Inspect the migration ledger read-only before retrying.'
    console.error(`Staging migration stopped safely: ${message}`)
    process.exitCode = 1
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  void main()
}

export { PHASE_ONE_CUTOFF, PHASE_TWO_FIRST }
