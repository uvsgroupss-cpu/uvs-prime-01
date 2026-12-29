import { resolveSupabaseProjectReference } from '../server/database-url.js'
import { STAGING_PROJECT_REFERENCE } from '../server/database-target.js'

export { STAGING_PROJECT_REFERENCE } from '../server/database-target.js'

export const PHASE_ONE_CUTOFF = '20261116152200_vendor_payout'
export const PHASE_TWO_FIRST = '20261117100000_marketplace_safety_foundation'
export const PHASE_THREE_MIGRATION = '20261201160000_vendor_shipments_and_provider_controls'
export const PHASE_FOUR_MIGRATION = '20261201180000_order_item_free_delivery_snapshot'
export const PHASE_FIVE_MIGRATION = '20261226161500_enable_public_tables_rls'
export const PHASE_SIX_MIGRATION = '20261226162000_revoke_public_table_privileges'
export const PHASE_SEVEN_MIGRATION = '20261227110500_enforce_marketplace_grant_sod'

export const EXPECTED_MIGRATION_NAMES = Object.freeze([
  '20261006200000_init',
  '20261006220000_payments_shipping',
  '20261007110000_auth_sessions_password_resets',
  '20261007120000_enable_auth_token_rls',
  '20261007220000_add_admin_role',
  '20261008100000_add_product_reviews',
  '20261008160000_homepage_hero_slides',
  '20261008180000_browser_notifications',
  '20261008210000_add_gst_invoice_snapshots',
  '20261009100000_product_badges_price_history',
  '20261010100000_product_variations',
  '20261010130000_product_wizard_foundation',
  '20261010140000_hero_slide_video',
  '20261010150000_store_config',
  '20261010190000_woo_catalog_metadata',
  '20261010193000_attribute_terms_and_taxonomy_description',
  '20261010194500_catalog_thumbnail_fields',
  '20261010200000_storefront_site_content',
  '20261013170000_stock_movement_history',
  '20261029170000_order_lifecycle_requests',
  '20261101130000_payment_lifecycle_durability',
  '20261110170200_payment_outbox_worker_leases',
  '20261112140000_cod_fee_settings',
  '20261114110000_order_tracking_timeline',
  '20261114120000_product_compliance_licenses',
  '20261114121500_catalog_performance_indexes',
  '20261116124200_add_marketplace_foundation',
  '20261116125700_vendor_application_data',
  '20261116142906_add_vendor_ledger_fields',
  '20261116150700_category_commission_rate',
  PHASE_ONE_CUTOFF,
  PHASE_TWO_FIRST,
  '20261117110000_add_vendor_payout_approved_status',
  '20261117110100_enforce_vendor_payout_workflow',
  '20261117120000_vendor_product_images',
  '20261117130000_vendor_commission_ceiling',
  '20261117140000_vendor_payout_eligibility_policy',
  '20261117150000_vendor_payout_reconciliation',
  '20261117160000_vendor_application_workflow',
  '20261117170000_preserve_payout_history',
])
export const PHASE_THREE_MIGRATION_NAMES = Object.freeze([
  ...EXPECTED_MIGRATION_NAMES,
  PHASE_THREE_MIGRATION,
])
export const PHASE_FOUR_MIGRATION_NAMES = Object.freeze([
  ...PHASE_THREE_MIGRATION_NAMES,
  PHASE_FOUR_MIGRATION,
])
export const PHASE_FIVE_MIGRATION_NAMES = Object.freeze([
  ...PHASE_FOUR_MIGRATION_NAMES,
  PHASE_FIVE_MIGRATION,
])
export const PHASE_SIX_MIGRATION_NAMES = Object.freeze([
  ...PHASE_FIVE_MIGRATION_NAMES,
  PHASE_SIX_MIGRATION,
])
export const CURRENT_MIGRATION_NAMES = Object.freeze([
  ...PHASE_SIX_MIGRATION_NAMES,
  PHASE_SEVEN_MIGRATION,
])

export function resolveStagingTarget(rawUrl) {
  let projectReference
  try {
    projectReference = resolveSupabaseProjectReference(rawUrl)
  } catch (error) {
    if (error.code === 'SUPABASE_URL_INVALID_PROTOCOL') {
      throw new Error('DIRECT_URL must be a PostgreSQL URL; no migration was run.')
    }
    if (error.code === 'SUPABASE_URL_CONFLICTING_PROJECTS') {
      throw new Error('DIRECT_URL identifies conflicting Supabase projects; no migration was run.')
    }
    if (error.code === 'SUPABASE_URL_INVALID_IDENTITY') {
      throw new Error('DIRECT_URL is invalid; no migration was run.')
    }
    if (error.code === 'SUPABASE_URL_UNIDENTIFIABLE_PROJECT') {
      throw new Error('DIRECT_URL does not identify the approved staging project; no migration was run.')
    }
    throw new Error('DIRECT_URL is missing or invalid; no migration was run.')
  }
  if (projectReference !== STAGING_PROJECT_REFERENCE) {
    throw new Error('DIRECT_URL does not identify the approved staging project; no migration was run.')
  }

  return { projectReference }
}

export function validateMigrationNames(names) {
  const matches = (expected) => names.length === expected.length
    && names.every((name, index) => name === expected[index])
  if ((!matches(EXPECTED_MIGRATION_NAMES)
    && !matches(PHASE_THREE_MIGRATION_NAMES)
    && !matches(PHASE_FOUR_MIGRATION_NAMES)
    && !matches(PHASE_FIVE_MIGRATION_NAMES)
    && !matches(PHASE_SIX_MIGRATION_NAMES)
    && !matches(CURRENT_MIGRATION_NAMES))
    || names[30] !== PHASE_ONE_CUTOFF
    || names[31] !== PHASE_TWO_FIRST) {
    throw new Error('The local migration sequence differs from the reviewed staging plan; no migration was run.')
  }
  return names
}

function assertLedgerRowsAreClean(rows) {
  const seen = new Set()
  for (const row of rows) {
    if (seen.has(row.migration_name)
      || !row.finished_at
      || row.rolled_back_at
      || Number(row.applied_steps_count) < 1) {
      throw new Error('The Prisma migration ledger has incomplete or manually resolved entries; stop for operator review.')
    }
    seen.add(row.migration_name)
  }
  return seen
}

function assertExactNames(actual, expected, message) {
  if (actual.length !== expected.length || actual.some((name, index) => name !== expected[index])) {
    throw new Error(message)
  }
}

export function assertPhaseOneMayRun(rows, names = EXPECTED_MIGRATION_NAMES) {
  const applied = assertLedgerRowsAreClean(rows)
  const prefix = names.slice(0, 31)
  const actual = names.filter((name) => applied.has(name))
  if (applied.size !== actual.length || actual.some((name, index) => name !== prefix[index])) {
    throw new Error('The migration ledger is not a clean prefix through migration 31; stop for operator review.')
  }
}

export function assertPhaseOneComplete(rows, names = EXPECTED_MIGRATION_NAMES) {
  const applied = assertLedgerRowsAreClean(rows)
  const actual = names.filter((name) => applied.has(name))
  if (applied.size !== names.slice(0, 31).length) {
    throw new Error('Phase 1 did not leave exactly migrations 1–31 applied; Phase 2 is blocked.')
  }
  assertExactNames(actual, names.slice(0, 31), 'Phase 1 did not leave the expected migration prefix; Phase 2 is blocked.')
}

export function assertPhaseTwoMayRun(rows, names = EXPECTED_MIGRATION_NAMES) {
  assertPhaseOneComplete(rows, names)
}

export function assertPhaseTwoComplete(rows, names = EXPECTED_MIGRATION_NAMES) {
  const applied = assertLedgerRowsAreClean(rows)
  const actual = names.filter((name) => applied.has(name))
  if (applied.size !== names.length) {
    throw new Error('Phase 2 did not leave all 40 migrations applied; inspect the ledger before retrying.')
  }
  assertExactNames(actual, names, 'Phase 2 did not leave the expected migration sequence applied.')
}

export function assertPhaseThreeMayRun(rows, names = PHASE_THREE_MIGRATION_NAMES) {
  const applied = assertLedgerRowsAreClean(rows)
  const precedingMigrations = names.slice(0, EXPECTED_MIGRATION_NAMES.length)
  const actual = names.filter((name) => applied.has(name))
  if (applied.size !== precedingMigrations.length) {
    throw new Error('Phase 3 requires exactly migrations 1–40 applied; stop for operator review.')
  }
  assertExactNames(
    actual,
    precedingMigrations,
    'Phase 3 requires the complete reviewed migration sequence 1–40 applied.',
  )
}

export function assertPhaseThreeComplete(rows, names = PHASE_THREE_MIGRATION_NAMES) {
  const applied = assertLedgerRowsAreClean(rows)
  const actual = names.filter((name) => applied.has(name))
  const expected = names.slice(0, EXPECTED_MIGRATION_NAMES.length + 1)
  if (applied.size !== expected.length) {
    throw new Error('Phase 3 did not leave all 41 migrations applied; inspect the ledger before retrying.')
  }
  assertExactNames(actual, expected, 'Phase 3 did not leave the expected migration sequence applied.')
}

export function assertPhaseFourMayRun(rows, names = PHASE_FOUR_MIGRATION_NAMES) {
  const applied = assertLedgerRowsAreClean(rows)
  const precedingMigrations = names.slice(0, PHASE_THREE_MIGRATION_NAMES.length)
  const actual = names.filter((name) => applied.has(name))
  if (names.length < PHASE_FOUR_MIGRATION_NAMES.length
    || names[PHASE_THREE_MIGRATION_NAMES.length] !== PHASE_FOUR_MIGRATION
    || applied.size !== precedingMigrations.length) {
    throw new Error('Phase 4 requires exactly migrations 1–41 applied; stop for operator review.')
  }
  assertExactNames(
    actual,
    precedingMigrations,
    'Phase 4 requires the complete reviewed migration sequence 1–41 applied.',
  )
}

export function assertPhaseFourComplete(rows, names = PHASE_FOUR_MIGRATION_NAMES) {
  const applied = assertLedgerRowsAreClean(rows)
  const actual = names.filter((name) => applied.has(name))
  const expected = names.slice(0, PHASE_FOUR_MIGRATION_NAMES.length)
  if (names.length < PHASE_FOUR_MIGRATION_NAMES.length
    || names[PHASE_THREE_MIGRATION_NAMES.length] !== PHASE_FOUR_MIGRATION
    || applied.size !== expected.length) {
    throw new Error('Phase 4 did not leave all 42 migrations applied; inspect the ledger before retrying.')
  }
  assertExactNames(actual, expected, 'Phase 4 did not leave the expected migration sequence applied.')
}

export function assertPhaseFiveMayRun(rows, names = PHASE_FIVE_MIGRATION_NAMES) {
  const applied = assertLedgerRowsAreClean(rows)
  const precedingMigrations = names.slice(0, PHASE_FOUR_MIGRATION_NAMES.length)
  const actual = names.filter((name) => applied.has(name))
  if (names.length < PHASE_FIVE_MIGRATION_NAMES.length
    || names[PHASE_FOUR_MIGRATION_NAMES.length] !== PHASE_FIVE_MIGRATION
    || applied.size !== precedingMigrations.length) {
    throw new Error('Phase 5 requires exactly migrations 1–42 applied; stop for operator review.')
  }
  assertExactNames(
    actual,
    precedingMigrations,
    'Phase 5 requires the complete reviewed migration sequence 1–42 applied.',
  )
}

export function assertPhaseFiveComplete(rows, names = PHASE_FIVE_MIGRATION_NAMES) {
  const applied = assertLedgerRowsAreClean(rows)
  const actual = names.filter((name) => applied.has(name))
  const expected = names.slice(0, PHASE_FIVE_MIGRATION_NAMES.length)
  if (names.length < PHASE_FIVE_MIGRATION_NAMES.length
    || names[PHASE_FOUR_MIGRATION_NAMES.length] !== PHASE_FIVE_MIGRATION
    || applied.size !== expected.length) {
    throw new Error('Phase 5 did not leave all 43 migrations applied; inspect the ledger before retrying.')
  }
  assertExactNames(actual, expected, 'Phase 5 did not leave the expected migration sequence applied.')
}

export function assertPhaseSixMayRun(rows, names = PHASE_SIX_MIGRATION_NAMES) {
  const applied = assertLedgerRowsAreClean(rows)
  const precedingMigrations = names.slice(0, PHASE_FIVE_MIGRATION_NAMES.length)
  const actual = names.filter((name) => applied.has(name))
  if (names.length < PHASE_SIX_MIGRATION_NAMES.length
    || names[PHASE_FIVE_MIGRATION_NAMES.length] !== PHASE_SIX_MIGRATION
    || applied.size !== precedingMigrations.length) {
    throw new Error('Phase 6 requires exactly migrations 1–43 applied; stop for operator review.')
  }
  assertExactNames(
    actual,
    precedingMigrations,
    'Phase 6 requires the complete reviewed migration sequence 1–43 applied.',
  )
}

export function assertPhaseSixComplete(rows, names = PHASE_SIX_MIGRATION_NAMES) {
  const applied = assertLedgerRowsAreClean(rows)
  const actual = names.filter((name) => applied.has(name))
  const expected = names.slice(0, PHASE_SIX_MIGRATION_NAMES.length)
  if (names.length < PHASE_SIX_MIGRATION_NAMES.length
    || names[PHASE_FIVE_MIGRATION_NAMES.length] !== PHASE_SIX_MIGRATION
    || applied.size !== expected.length) {
    throw new Error('Phase 6 did not leave all 44 migrations applied; inspect the ledger before retrying.')
  }
  assertExactNames(actual, expected, 'Phase 6 did not leave the expected migration sequence applied.')
}

export function assertPhaseSevenMayRun(rows, names = CURRENT_MIGRATION_NAMES) {
  const applied = assertLedgerRowsAreClean(rows)
  const precedingMigrations = names.slice(0, -1)
  const actual = names.filter((name) => applied.has(name))
  if (names.length !== PHASE_SIX_MIGRATION_NAMES.length + 1
    || names.at(-1) !== PHASE_SEVEN_MIGRATION
    || applied.size !== precedingMigrations.length) {
    throw new Error('Phase 7 requires exactly migrations 1–44 applied; stop for operator review.')
  }
  assertExactNames(
    actual,
    precedingMigrations,
    'Phase 7 requires the complete reviewed migration sequence 1–44 applied.',
  )
}

export function assertPhaseSevenComplete(rows, names = CURRENT_MIGRATION_NAMES) {
  const applied = assertLedgerRowsAreClean(rows)
  const actual = names.filter((name) => applied.has(name))
  if (names.length !== PHASE_SIX_MIGRATION_NAMES.length + 1
    || names.at(-1) !== PHASE_SEVEN_MIGRATION
    || applied.size !== names.length) {
    throw new Error('Phase 7 did not leave all 45 migrations applied; inspect the ledger before retrying.')
  }
  assertExactNames(actual, names, 'Phase 7 did not leave the expected migration sequence applied.')
}

export async function runMigrationPhase({
  phase,
  names,
  ledger,
  readLedger,
  deploy,
  targetConfirmed,
  phaseConfirmed,
  preflightConfirmed = false,
}) {
  validateMigrationNames(names)
  if (!targetConfirmed) throw new Error('Staging project confirmation is required.')
  if (!phaseConfirmed) throw new Error('Explicit migration phase approval is required.')

  if (phase === 'phase1') {
    assertPhaseOneMayRun(ledger)
    await deploy(names.slice(0, 31))
    assertPhaseOneComplete(await readLedger(), names)
    return { paused: true, appliedThrough: PHASE_ONE_CUTOFF }
  }

  if (phase === 'phase2') {
    if (!preflightConfirmed) throw new Error('Migration 32 preflight review confirmation is required.')
    const phaseTwoNames = names.slice(0, EXPECTED_MIGRATION_NAMES.length)
    assertPhaseTwoMayRun(ledger, phaseTwoNames)
    await deploy(phaseTwoNames)
    assertPhaseTwoComplete(await readLedger(), phaseTwoNames)
    return { paused: false, appliedThrough: phaseTwoNames.at(-1) }
  }

  if (phase === 'phase3') {
    if (names.length < PHASE_THREE_MIGRATION_NAMES.length
      || names[EXPECTED_MIGRATION_NAMES.length] !== PHASE_THREE_MIGRATION) {
      throw new Error('Phase 3 only supports the reviewed vendor shipment migration.')
    }
    assertPhaseThreeMayRun(ledger, names)
    await deploy([PHASE_THREE_MIGRATION])
    assertPhaseThreeComplete(await readLedger(), names)
    return { paused: false, appliedThrough: PHASE_THREE_MIGRATION }
  }

  if (phase === 'phase4') {
    if (names.length < PHASE_FOUR_MIGRATION_NAMES.length
      || names[PHASE_THREE_MIGRATION_NAMES.length] !== PHASE_FOUR_MIGRATION) {
      throw new Error('Phase 4 only supports the reviewed free-delivery snapshot migration.')
    }
    assertPhaseFourMayRun(ledger, names)
    await deploy([PHASE_FOUR_MIGRATION])
    assertPhaseFourComplete(await readLedger(), names)
    return { paused: false, appliedThrough: PHASE_FOUR_MIGRATION }
  }

  if (phase === 'phase5') {
    if (names.length < PHASE_FIVE_MIGRATION_NAMES.length
      || names[PHASE_FOUR_MIGRATION_NAMES.length] !== PHASE_FIVE_MIGRATION) {
      throw new Error('Phase 5 only supports the reviewed public tables RLS migration.')
    }
    assertPhaseFiveMayRun(ledger, names)
    await deploy([PHASE_FIVE_MIGRATION])
    assertPhaseFiveComplete(await readLedger(), names)
    return { paused: false, appliedThrough: PHASE_FIVE_MIGRATION }
  }

  if (phase === 'phase6') {
    if (names.length < PHASE_SIX_MIGRATION_NAMES.length
      || names[PHASE_FIVE_MIGRATION_NAMES.length] !== PHASE_SIX_MIGRATION) {
      throw new Error('Phase 6 only supports the reviewed public table privilege revocation migration.')
    }
    assertPhaseSixMayRun(ledger, names)
    await deploy([PHASE_SIX_MIGRATION])
    assertPhaseSixComplete(await readLedger(), names)
    return { paused: false, appliedThrough: PHASE_SIX_MIGRATION }
  }

  if (phase === 'phase7') {
    if (names.length !== CURRENT_MIGRATION_NAMES.length
      || names.at(-1) !== PHASE_SEVEN_MIGRATION) {
      throw new Error('Phase 7 only supports the reviewed marketplace grant SoD migration.')
    }
    assertPhaseSevenMayRun(ledger, names)
    await deploy([PHASE_SEVEN_MIGRATION])
    assertPhaseSevenComplete(await readLedger(), names)
    return { paused: false, appliedThrough: PHASE_SEVEN_MIGRATION }
  }

  throw new Error('Choose phase1, phase2, phase3, phase4, phase5, phase6, or phase7.')
}
