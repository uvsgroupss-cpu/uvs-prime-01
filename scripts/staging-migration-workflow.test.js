import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { access, readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { createMigrationSnapshot, deployWithPrisma } from './staging-migrate.js'
import {
  assertPhaseOneComplete,
  assertPhaseOneMayRun,
  assertPhaseThreeMayRun,
  assertPhaseThreeComplete,
  assertPhaseFourMayRun,
  assertPhaseFourComplete,
  assertPhaseFiveMayRun,
  assertPhaseFiveComplete,
  assertPhaseSixMayRun,
  assertPhaseSixComplete,
  assertPhaseSevenMayRun,
  assertPhaseSevenComplete,
  assertPhaseTwoMayRun,
  CURRENT_MIGRATION_NAMES,
  EXPECTED_MIGRATION_NAMES,
  PHASE_ONE_CUTOFF,
  PHASE_THREE_MIGRATION,
  PHASE_THREE_MIGRATION_NAMES,
  PHASE_FOUR_MIGRATION,
  PHASE_FOUR_MIGRATION_NAMES,
  PHASE_FIVE_MIGRATION,
  PHASE_FIVE_MIGRATION_NAMES,
  PHASE_SIX_MIGRATION,
  PHASE_SIX_MIGRATION_NAMES,
  PHASE_SEVEN_MIGRATION,
  PHASE_TWO_FIRST,
  resolveStagingTarget,
  runMigrationPhase,
  STAGING_PROJECT_REFERENCE,
  validateMigrationNames,
} from './staging-migration-workflow.js'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const MIGRATIONS_ROOT = path.join(ROOT, 'prisma', 'migrations')

function appliedRows(names) {
  return names.map((migration_name) => ({
    migration_name,
    finished_at: new Date('2026-01-01T00:00:00.000Z'),
    rolled_back_at: null,
    applied_steps_count: 1,
  }))
}

test('phase boundary is the actual ordered migration 31/32 pair', async () => {
  const entries = await readdir(MIGRATIONS_ROOT, { withFileTypes: true })
  const names = entries
    .filter((entry) => entry.isDirectory() && /^\d{14}_.+/.test(entry.name))
    .map((entry) => entry.name)
    .sort()

  assert.deepEqual(names, CURRENT_MIGRATION_NAMES)
  assert.equal(names.length, 45)
  assert.equal(names[25], '20261114121500_catalog_performance_indexes')
  assert.equal(names[30], PHASE_ONE_CUTOFF)
  assert.equal(names[31], PHASE_TWO_FIRST)
  assert.equal(names[40], PHASE_THREE_MIGRATION)
  assert.equal(names[41], PHASE_FOUR_MIGRATION)
  assert.equal(names[42], PHASE_FIVE_MIGRATION)
  assert.equal(names[43], PHASE_SIX_MIGRATION)
  assert.equal(names[44], PHASE_SEVEN_MIGRATION)
  assert.equal(PHASE_ONE_CUTOFF, '20261116152200_vendor_payout')
})

test('staging target accepts only the confirmed direct or Supabase pooler reference', () => {
  const direct = resolveStagingTarget(
    `postgresql://postgres:private@db.${STAGING_PROJECT_REFERENCE}.supabase.co:5432/postgres`,
  )
  const pooler = resolveStagingTarget(
    `postgresql://postgres.${STAGING_PROJECT_REFERENCE}:private@aws-0-ap-southeast-1.pooler.supabase.com:5432/postgres`,
  )

  assert.deepEqual(direct, { projectReference: STAGING_PROJECT_REFERENCE })
  assert.deepEqual(pooler, { projectReference: STAGING_PROJECT_REFERENCE })
  assert.throws(
    () => resolveStagingTarget('postgresql://postgres:private@db.awsmydslvxuujzetlptc.supabase.co:5432/postgres'),
    /does not identify the approved staging project/,
  )
  assert.throws(
    () => resolveStagingTarget(`postgresql://postgres.awsmydslvxuujzetlptc@db.${STAGING_PROJECT_REFERENCE}.supabase.co:5432/postgres`),
    /conflicting Supabase projects/,
  )
  assert.throws(() => resolveStagingTarget('not-a-database-url'), /missing or invalid/)
})

test('migration plan fails closed if the ordered local migration set changes', () => {
  assert.deepEqual(validateMigrationNames(EXPECTED_MIGRATION_NAMES), EXPECTED_MIGRATION_NAMES)
  assert.deepEqual(validateMigrationNames(PHASE_FOUR_MIGRATION_NAMES), PHASE_FOUR_MIGRATION_NAMES)
  assert.deepEqual(validateMigrationNames(PHASE_FIVE_MIGRATION_NAMES), PHASE_FIVE_MIGRATION_NAMES)
  assert.deepEqual(validateMigrationNames(PHASE_SIX_MIGRATION_NAMES), PHASE_SIX_MIGRATION_NAMES)
  assert.deepEqual(validateMigrationNames(CURRENT_MIGRATION_NAMES), CURRENT_MIGRATION_NAMES)
  assert.throws(
    () => validateMigrationNames([...CURRENT_MIGRATION_NAMES.slice(0, -1), 'unreviewed_migration']),
    /differs from the reviewed staging plan/,
  )
})

test('phase one accepts only a clean contiguous prefix and rejects later or failed entries', () => {
  assert.doesNotThrow(() => assertPhaseOneMayRun(appliedRows(EXPECTED_MIGRATION_NAMES.slice(0, 10))))
  assert.throws(
    () => assertPhaseOneMayRun(appliedRows([
      ...EXPECTED_MIGRATION_NAMES.slice(0, 30),
      EXPECTED_MIGRATION_NAMES[31],
    ])),
    /clean prefix through migration 31/,
  )
  assert.throws(
    () => assertPhaseOneMayRun([{
      ...appliedRows([EXPECTED_MIGRATION_NAMES[0]])[0],
      finished_at: null,
    }]),
    /incomplete or manually resolved/,
  )
})

test('phase one deploys only migrations 1-31 and returns at the mandatory pause', async () => {
  let ledger = []
  const deployCalls = []
  const result = await runMigrationPhase({
    phase: 'phase1',
    names: [...EXPECTED_MIGRATION_NAMES],
    ledger,
    readLedger: async () => ledger,
    deploy: async (selected) => {
      deployCalls.push(selected)
      ledger = appliedRows(selected)
    },
    targetConfirmed: true,
    phaseConfirmed: true,
  })

  assert.equal(deployCalls.length, 1)
  assert.equal(deployCalls[0].length, 31)
  assert.equal(deployCalls[0].at(-1), PHASE_ONE_CUTOFF)
  assert.equal(result.paused, true)
  assert.equal(result.appliedThrough, PHASE_ONE_CUTOFF)
  assert.doesNotThrow(() => assertPhaseOneComplete(ledger))
})

test('phase two requires fresh target, phase, preflight, and exact phase-one ledger confirmations', async () => {
  let deployCalls = 0
  const base = {
    phase: 'phase2',
    names: [...EXPECTED_MIGRATION_NAMES],
    ledger: appliedRows(EXPECTED_MIGRATION_NAMES.slice(0, 31)),
    readLedger: async () => appliedRows(EXPECTED_MIGRATION_NAMES),
    deploy: async () => { deployCalls += 1 },
    targetConfirmed: true,
    phaseConfirmed: true,
  }

  await assert.rejects(
    runMigrationPhase({ ...base, preflightConfirmed: false }),
    /preflight review confirmation is required/,
  )
  await assert.rejects(
    runMigrationPhase({ ...base, targetConfirmed: false, preflightConfirmed: true }),
    /project confirmation is required/,
  )
  await assert.rejects(
    runMigrationPhase({
      ...base,
      ledger: appliedRows(EXPECTED_MIGRATION_NAMES.slice(0, 30)),
      preflightConfirmed: true,
    }),
    /exactly migrations 1–31 applied/,
  )
  assert.equal(deployCalls, 0)
})

test('approved phase two deploys only after the preflight pause and confirms all 40 rows', async () => {
  const phaseOneLedger = appliedRows(EXPECTED_MIGRATION_NAMES.slice(0, 31))
  const allRows = appliedRows(EXPECTED_MIGRATION_NAMES)
  let deployArgument
  const result = await runMigrationPhase({
    phase: 'phase2',
    names: [...CURRENT_MIGRATION_NAMES],
    ledger: phaseOneLedger,
    readLedger: async () => allRows,
    deploy: async (selected) => { deployArgument = selected },
    targetConfirmed: true,
    phaseConfirmed: true,
    preflightConfirmed: true,
  })

  assert.deepEqual(deployArgument, EXPECTED_MIGRATION_NAMES)
  assert.equal(result.paused, false)
  assert.equal(result.appliedThrough, EXPECTED_MIGRATION_NAMES.at(-1))
  assert.doesNotThrow(() => assertPhaseTwoMayRun(phaseOneLedger))
})

test('phase three requires a clean 40-migration ledger and both confirmations', async () => {
  let deployCalls = 0
  const base = {
    phase: 'phase3',
    names: [...CURRENT_MIGRATION_NAMES],
    ledger: appliedRows(EXPECTED_MIGRATION_NAMES),
    readLedger: async () => appliedRows(CURRENT_MIGRATION_NAMES),
    deploy: async () => { deployCalls += 1 },
    targetConfirmed: true,
    phaseConfirmed: true,
  }

  assert.throws(
    () => assertPhaseThreeMayRun(appliedRows(EXPECTED_MIGRATION_NAMES.slice(0, 39))),
    /exactly migrations 1–40 applied/,
  )
  await assert.rejects(
    runMigrationPhase({ ...base, targetConfirmed: false }),
    /project confirmation is required/,
  )
  await assert.rejects(
    runMigrationPhase({ ...base, phaseConfirmed: false }),
    /Explicit migration phase approval is required/,
  )
  assert.equal(deployCalls, 0)
})

test('phase three deploys only the vendor shipment migration after an exact 40-row ledger', async () => {
  let ledger = appliedRows(EXPECTED_MIGRATION_NAMES)
  let deployArgument
  const result = await runMigrationPhase({
    phase: 'phase3',
    names: [...PHASE_THREE_MIGRATION_NAMES],
    ledger,
    readLedger: async () => ledger,
    deploy: async (selected) => {
      deployArgument = selected
      ledger = appliedRows(PHASE_THREE_MIGRATION_NAMES)
    },
    targetConfirmed: true,
    phaseConfirmed: true,
  })

  assert.deepEqual(deployArgument, [PHASE_THREE_MIGRATION])
  assert.equal(result.paused, false)
  assert.equal(result.appliedThrough, PHASE_THREE_MIGRATION)
  assert.doesNotThrow(() => assertPhaseThreeComplete(ledger))
})

test('phase four requires the exact clean 41-migration Staging ledger', async () => {
  let deployCalls = 0
  const base = {
    phase: 'phase4',
    names: [...PHASE_FOUR_MIGRATION_NAMES],
    ledger: appliedRows(PHASE_THREE_MIGRATION_NAMES),
    readLedger: async () => appliedRows(PHASE_FOUR_MIGRATION_NAMES),
    deploy: async () => { deployCalls += 1 },
    targetConfirmed: true,
    phaseConfirmed: true,
  }

  assert.throws(
    () => assertPhaseFourMayRun(appliedRows(EXPECTED_MIGRATION_NAMES), PHASE_FOUR_MIGRATION_NAMES),
    /exactly migrations 1–41 applied/,
  )
  await assert.rejects(
    runMigrationPhase({ ...base, targetConfirmed: false }),
    /project confirmation is required/,
  )
  await assert.rejects(
    runMigrationPhase({ ...base, phaseConfirmed: false }),
    /Explicit migration phase approval is required/,
  )
  await assert.rejects(
    runMigrationPhase({ ...base, ledger: appliedRows(PHASE_FOUR_MIGRATION_NAMES) }),
    /exactly migrations 1–41 applied/,
  )
  assert.equal(deployCalls, 0)
})

test('phase four deploys only the free-delivery snapshot migration and verifies all 42 ledger rows', async () => {
  let ledger = appliedRows(PHASE_THREE_MIGRATION_NAMES)
  let deployArgument
  const result = await runMigrationPhase({
    phase: 'phase4',
    names: [...PHASE_FOUR_MIGRATION_NAMES],
    ledger,
    readLedger: async () => ledger,
    deploy: async (selected) => {
      deployArgument = selected
      ledger = appliedRows(PHASE_FOUR_MIGRATION_NAMES)
    },
    targetConfirmed: true,
    phaseConfirmed: true,
  })

  assert.deepEqual(deployArgument, [PHASE_FOUR_MIGRATION])
  assert.equal(result.paused, false)
  assert.equal(result.appliedThrough, PHASE_FOUR_MIGRATION)
  assert.doesNotThrow(() => assertPhaseFourComplete(ledger))
})

test('phase five requires the exact clean 42-migration Staging ledger and deploys only RLS migration', async () => {
  let deployCalls = 0
  const base = {
    phase: 'phase5',
    names: [...CURRENT_MIGRATION_NAMES],
    ledger: appliedRows(PHASE_FOUR_MIGRATION_NAMES),
    readLedger: async () => appliedRows(PHASE_FIVE_MIGRATION_NAMES),
    deploy: async () => { deployCalls += 1 },
    targetConfirmed: true,
    phaseConfirmed: true,
  }

  assert.throws(
    () => assertPhaseFiveMayRun(appliedRows(PHASE_THREE_MIGRATION_NAMES), CURRENT_MIGRATION_NAMES),
    /exactly migrations 1–42 applied/,
  )
  await assert.rejects(
    runMigrationPhase({ ...base, targetConfirmed: false }),
    /project confirmation is required/,
  )
  await assert.rejects(
    runMigrationPhase({ ...base, phaseConfirmed: false }),
    /Explicit migration phase approval is required/,
  )
  assert.equal(deployCalls, 0)

  let ledger = appliedRows(PHASE_FOUR_MIGRATION_NAMES)
  let deployArgument
  const result = await runMigrationPhase({
    phase: 'phase5',
    names: [...CURRENT_MIGRATION_NAMES],
    ledger,
    readLedger: async () => ledger,
    deploy: async (selected) => {
      deployArgument = selected
      ledger = appliedRows(PHASE_FIVE_MIGRATION_NAMES)
    },
    targetConfirmed: true,
    phaseConfirmed: true,
  })

  assert.deepEqual(deployArgument, [PHASE_FIVE_MIGRATION])
  assert.equal(result.paused, false)
  assert.equal(result.appliedThrough, PHASE_FIVE_MIGRATION)
  assert.doesNotThrow(() => assertPhaseFiveComplete(ledger))
})

test('phase six requires the exact clean 43-migration Staging ledger and deploys only privilege revocation migration', async () => {
  let deployCalls = 0
  const base = {
    phase: 'phase6',
    names: [...CURRENT_MIGRATION_NAMES],
    ledger: appliedRows(PHASE_FIVE_MIGRATION_NAMES),
    readLedger: async () => appliedRows(PHASE_SIX_MIGRATION_NAMES),
    deploy: async () => { deployCalls += 1 },
    targetConfirmed: true,
    phaseConfirmed: true,
  }

  assert.throws(
    () => assertPhaseSixMayRun(appliedRows(PHASE_FOUR_MIGRATION_NAMES), CURRENT_MIGRATION_NAMES),
    /exactly migrations 1–43 applied/,
  )
  await assert.rejects(
    runMigrationPhase({ ...base, targetConfirmed: false }),
    /project confirmation is required/,
  )
  await assert.rejects(
    runMigrationPhase({ ...base, phaseConfirmed: false }),
    /Explicit migration phase approval is required/,
  )
  await assert.rejects(
    runMigrationPhase({ ...base, ledger: appliedRows(PHASE_SIX_MIGRATION_NAMES) }),
    /exactly migrations 1–43 applied/,
  )
  assert.equal(deployCalls, 0)

  let ledger = appliedRows(PHASE_FIVE_MIGRATION_NAMES)
  let deployArgument
  const result = await runMigrationPhase({
    phase: 'phase6',
    names: [...CURRENT_MIGRATION_NAMES],
    ledger,
    readLedger: async () => ledger,
    deploy: async (selected) => {
      deployArgument = selected
      ledger = appliedRows(PHASE_SIX_MIGRATION_NAMES)
    },
    targetConfirmed: true,
    phaseConfirmed: true,
  })

  assert.deepEqual(deployArgument, [PHASE_SIX_MIGRATION])
  assert.equal(result.paused, false)
  assert.equal(result.appliedThrough, PHASE_SIX_MIGRATION)
  assert.doesNotThrow(() => assertPhaseSixComplete(ledger))
})

test('phase seven requires the exact clean 44-migration Staging ledger and deploys only marketplace grant SoD migration', async () => {
  let deployCalls = 0
  const base = {
    phase: 'phase7',
    names: [...CURRENT_MIGRATION_NAMES],
    ledger: appliedRows(PHASE_SIX_MIGRATION_NAMES),
    readLedger: async () => appliedRows(CURRENT_MIGRATION_NAMES),
    deploy: async () => { deployCalls += 1 },
    targetConfirmed: true,
    phaseConfirmed: true,
  }

  assert.throws(
    () => assertPhaseSevenMayRun(appliedRows(PHASE_FIVE_MIGRATION_NAMES), CURRENT_MIGRATION_NAMES),
    /exactly migrations 1–44 applied/,
  )
  await assert.rejects(
    runMigrationPhase({ ...base, targetConfirmed: false }),
    /project confirmation is required/,
  )
  await assert.rejects(
    runMigrationPhase({ ...base, phaseConfirmed: false }),
    /Explicit migration phase approval is required/,
  )
  await assert.rejects(
    runMigrationPhase({ ...base, ledger: appliedRows(CURRENT_MIGRATION_NAMES) }),
    /exactly migrations 1–44 applied/,
  )
  assert.equal(deployCalls, 0)

  let ledger = appliedRows(PHASE_SIX_MIGRATION_NAMES)
  let deployArgument
  const result = await runMigrationPhase({
    phase: 'phase7',
    names: [...CURRENT_MIGRATION_NAMES],
    ledger,
    readLedger: async () => ledger,
    deploy: async (selected) => {
      deployArgument = selected
      ledger = appliedRows(CURRENT_MIGRATION_NAMES)
    },
    targetConfirmed: true,
    phaseConfirmed: true,
  })

  assert.deepEqual(deployArgument, [PHASE_SEVEN_MIGRATION])
  assert.equal(result.paused, false)
  assert.equal(result.appliedThrough, PHASE_SEVEN_MIGRATION)
  assert.doesNotThrow(() => assertPhaseSevenComplete(ledger))
})

async function sha256File(filePath) {
  return createHash('sha256').update(await readFile(filePath)).digest('hex')
}

test('deployWithPrisma creates an isolated exact snapshot with matching checksums for every phase', async () => {
  const cases = [
    { label: 'phase1', selected: CURRENT_MIGRATION_NAMES.slice(0, 31) },
    { label: 'phase2', selected: CURRENT_MIGRATION_NAMES.slice(0, 40) },
    { label: 'phase3', selected: [PHASE_THREE_MIGRATION] },
    { label: 'phase4', selected: [PHASE_FOUR_MIGRATION] },
    { label: 'phase5', selected: [PHASE_FIVE_MIGRATION] },
    { label: 'phase6', selected: [PHASE_SIX_MIGRATION] },
    { label: 'phase7', selected: [PHASE_SEVEN_MIGRATION] },
  ]

  for (const { label, selected } of cases) {
    let seenMigrationPath
    let seenConfigPath
    let seenEntries = []

    await deployWithPrisma(selected, {
      runPrisma: async ({ configPath, migrationPath }) => {
        seenConfigPath = configPath
        seenMigrationPath = migrationPath
        assert.notEqual(migrationPath, MIGRATIONS_ROOT, `${label} must never point Prisma at prisma/migrations directly`)
        const configText = await readFile(configPath, 'utf8')
        assert.ok(configText.includes(JSON.stringify(migrationPath)))

        const entries = await readdir(migrationPath, { withFileTypes: true })
        assert.ok(entries.some((e) => e.isFile() && e.name === 'migration_lock.toml'))
        seenEntries = entries.filter((e) => e.isDirectory()).map((e) => e.name).sort()
        assert.deepEqual(seenEntries, [...selected].sort(), `${label} snapshot must contain only its requested migrations`)

        for (const name of selected) {
          const expectedHash = await sha256File(path.join(MIGRATIONS_ROOT, name, 'migration.sql'))
          const actualHash = await sha256File(path.join(migrationPath, name, 'migration.sql'))
          assert.equal(actualHash, expectedHash, `${label} migration ${name} checksum mismatch`)
        }
      },
    })

    // Ensure Phase 2 never exposes migrations 41–45.
    if (label === 'phase2') {
      assert.equal(seenEntries.includes(PHASE_THREE_MIGRATION), false)
      assert.equal(seenEntries.includes(PHASE_FOUR_MIGRATION), false)
      assert.equal(seenEntries.includes(PHASE_FIVE_MIGRATION), false)
      assert.equal(seenEntries.includes(PHASE_SIX_MIGRATION), false)
      assert.equal(seenEntries.includes(PHASE_SEVEN_MIGRATION), false)
    }

    await assert.rejects(() => access(seenMigrationPath))
    await assert.rejects(() => access(seenConfigPath))
  }
})

test('deployWithPrisma cleans up snapshot and temp config when Prisma fails and rejects invalid names', async () => {
  let seenMigrationPath
  let seenConfigPath
  await assert.rejects(
    () => deployWithPrisma([PHASE_FOUR_MIGRATION], {
      runPrisma: async ({ configPath, migrationPath }) => {
        seenConfigPath = configPath
        seenMigrationPath = migrationPath
        throw new Error('simulated failure')
      },
    }),
    /simulated failure/,
  )
  await assert.rejects(() => access(seenMigrationPath))
  await assert.rejects(() => access(seenConfigPath))

  await assert.rejects(() => createMigrationSnapshot([]), /At least one migration name/)
  await assert.rejects(() => createMigrationSnapshot([PHASE_FOUR_MIGRATION, PHASE_FOUR_MIGRATION]), /Invalid or duplicate/)
  await assert.rejects(() => createMigrationSnapshot(['../outside']), /Invalid or duplicate/)
})
