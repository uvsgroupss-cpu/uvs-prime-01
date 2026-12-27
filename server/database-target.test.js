import assert from 'node:assert/strict'
import test from 'node:test'
import {
  assertRuntimeDatabaseTarget,
  assertGenericPrismaMigrationTarget,
  assertScriptDatabaseTarget,
  createScriptPrismaClient,
  createRuntimeDatabaseClient,
  preparePrismaCliDatabaseUrl,
  PRODUCTION_PROJECT_REFERENCE_VARIABLE,
  STAGING_PROJECT_REFERENCE,
} from './database-target.js'

const PRODUCTION_REFERENCE = 'awsmydslvxuujzetlptc'
const STAGING_DATABASE_URL = `postgresql://postgres.${STAGING_PROJECT_REFERENCE}:synthetic-password@aws-0-region.pooler.supabase.com:6543/postgres`
const STAGING_DIRECT_URL = `postgresql://postgres:synthetic-password@db.${STAGING_PROJECT_REFERENCE}.supabase.co:5432/postgres`
const PRODUCTION_DATABASE_URL = `postgresql://postgres.${PRODUCTION_REFERENCE}:synthetic-password@aws-0-region.pooler.supabase.com:6543/postgres`
const PRODUCTION_DIRECT_URL = `postgresql://postgres:synthetic-password@db.${PRODUCTION_REFERENCE}.supabase.co:5432/postgres`

function previewEnvironment(overrides = {}) {
  return {
    NODE_ENV: 'production',
    VERCEL_ENV: 'preview',
    DATABASE_URL: STAGING_DATABASE_URL,
    ...overrides,
  }
}

function productionEnvironment(overrides = {}) {
  return {
    NODE_ENV: 'production',
    VERCEL_ENV: 'production',
    DATABASE_URL: PRODUCTION_DATABASE_URL,
    [PRODUCTION_PROJECT_REFERENCE_VARIABLE]: PRODUCTION_REFERENCE,
    ...overrides,
  }
}

test('Preview accepts only the Staging target for DATABASE_URL and configured DIRECT_URL', () => {
  assert.equal(assertRuntimeDatabaseTarget(previewEnvironment()), STAGING_PROJECT_REFERENCE)
  assert.equal(assertRuntimeDatabaseTarget(previewEnvironment({
    DIRECT_URL: STAGING_DIRECT_URL,
  })), STAGING_PROJECT_REFERENCE)
})

test('Production requires an independent non-Staging approved project reference', () => {
  assert.equal(assertRuntimeDatabaseTarget(productionEnvironment()), PRODUCTION_REFERENCE)

  for (const approvedReference of [undefined, '', 'not-a-project-reference', STAGING_PROJECT_REFERENCE]) {
    assert.throws(
      () => assertRuntimeDatabaseTarget(productionEnvironment({
        [PRODUCTION_PROJECT_REFERENCE_VARIABLE]: approvedReference,
      })),
    )
  }
})

test('Vercel database URLs must match their approved target', () => {
  const invalidPreviewEnvironments = [
    { DATABASE_URL: PRODUCTION_DATABASE_URL },
    { DIRECT_URL: PRODUCTION_DIRECT_URL },
    { DATABASE_URL: undefined },
    { DATABASE_URL: '' },
    { DIRECT_URL: '' },
  ]
  for (const overrides of invalidPreviewEnvironments) {
    assert.throws(() => assertRuntimeDatabaseTarget(previewEnvironment(overrides)))
  }

  assert.throws(() => assertRuntimeDatabaseTarget(productionEnvironment({
    DATABASE_URL: STAGING_DATABASE_URL,
  })))
  assert.throws(() => assertRuntimeDatabaseTarget(productionEnvironment({
    DIRECT_URL: STAGING_DIRECT_URL,
  })))
})

test('Vercel environment and NODE_ENV mismatches fail closed', () => {
  for (const env of [
    { NODE_ENV: 'production' },
    { NODE_ENV: 'staging' },
    { NODE_ENV: 'production', VERCEL_ENV: '' },
    { NODE_ENV: 'production', VERCEL_ENV: 'preview-deploy' },
    { NODE_ENV: 'development', VERCEL_ENV: 'preview', DATABASE_URL: STAGING_DATABASE_URL },
    { NODE_ENV: 'development', VERCEL_ENV: 'production', DATABASE_URL: PRODUCTION_DATABASE_URL },
    { NODE_ENV: 'production', VERCEL_ENV: 'development' },
  ]) {
    assert.throws(() => assertRuntimeDatabaseTarget(env))
  }

  assert.throws(() => assertRuntimeDatabaseTarget(previewEnvironment({
    [PRODUCTION_PROJECT_REFERENCE_VARIABLE]: PRODUCTION_REFERENCE,
  })))
})

test('local development startup accepts only loopback database URLs and preserves optional configuration', () => {
  assert.equal(assertRuntimeDatabaseTarget({ NODE_ENV: 'development' }), null)
  assert.equal(assertRuntimeDatabaseTarget({
    NODE_ENV: 'development',
    VERCEL_ENV: 'development',
    DATABASE_URL: 'postgresql://127.0.0.1:5432/uvs_dev',
  }), null)
  assert.equal(assertRuntimeDatabaseTarget({
    NODE_ENV: 'development',
    DATABASE_URL: 'postgresql://[::1]:5432/uvs_dev',
  }), null)
  assert.equal(assertRuntimeDatabaseTarget({ NODE_ENV: 'test' }), null)

  for (const env of [
    { NODE_ENV: 'development', DATABASE_URL: PRODUCTION_DATABASE_URL },
    { NODE_ENV: 'development', DIRECT_URL: PRODUCTION_DIRECT_URL },
    { NODE_ENV: 'development', VERCEL_ENV: 'development', DATABASE_URL: PRODUCTION_DATABASE_URL },
    { NODE_ENV: 'development', DATABASE_URL: STAGING_DATABASE_URL },
    { NODE_ENV: 'development', DATABASE_URL: 'postgresql://db.example.test/postgres' },
    { NODE_ENV: 'development', DATABASE_URL: 'postgresql://localhost:5432/uvs_dev' },
    { NODE_ENV: 'development', DATABASE_URL: 'postgresql://127.0.0.1:5432/uvs_dev?host=db.example.test' },
    {
      NODE_ENV: 'development',
      DATABASE_URL: 'postgresql://127.0.0.1:5432/uvs_dev',
      DIRECT_URL: 'postgresql://[::1]:5432/uvs_dev',
    },
    {
      NODE_ENV: 'development',
      DATABASE_URL: 'postgresql://127.0.0.1:5432/uvs_dev',
      DIRECT_URL: 'postgresql://127.0.0.1:5433/uvs_dev',
    },
  ]) {
    assert.throws(() => assertRuntimeDatabaseTarget(env))
  }

  let constructed = 0
  assert.equal(createRuntimeDatabaseClient({
    env: { NODE_ENV: 'development' },
    createClient: () => { constructed += 1 },
  }), null)
  assert.equal(constructed, 0)
  assert.equal(createRuntimeDatabaseClient({
    env: { NODE_ENV: 'development', DATABASE_URL: 'postgresql://127.0.0.1:5432/uvs_dev' },
    createClient: () => { constructed += 1; return { ready: true } },
  }).ready, true)
  assert.equal(constructed, 1)

  assert.throws(
    () => createRuntimeDatabaseClient({
      env: { NODE_ENV: 'development', DATABASE_URL: PRODUCTION_DATABASE_URL },
      createClient: () => { constructed += 1 },
    }),
    (error) => !error.message.includes(PRODUCTION_DATABASE_URL)
      && !error.message.includes('synthetic-password'),
  )
  assert.equal(constructed, 1)
})

test('Development rejects the documented Production target before constructing PrismaClient', () => {
  let constructed = false
  for (const env of [
    { NODE_ENV: 'development', DATABASE_URL: PRODUCTION_DATABASE_URL },
    { NODE_ENV: 'development', DIRECT_URL: PRODUCTION_DIRECT_URL },
  ]) {
    assert.throws(() => createRuntimeDatabaseClient({
      env,
      createClient: () => {
        constructed = true
        return {}
      },
    }))
  }
  assert.equal(constructed, false)
})

test('rejected deployment targets never construct PrismaClient and errors do not reveal URLs', () => {
  let constructed = 0
  const rawUrl = `postgresql://postgres:synthetic-secret@db.${PRODUCTION_REFERENCE}.supabase.co:5432/postgres`
  assert.throws(
    () => createRuntimeDatabaseClient({
      env: previewEnvironment({ DATABASE_URL: rawUrl }),
      createClient: () => { constructed += 1 },
    }),
    (error) => !error.message.includes(rawUrl) && !error.message.includes('synthetic-secret'),
  )
  assert.equal(constructed, 0)
})

test('script targets allow only the approved Staging project or a loopback development database', () => {
  assert.deepEqual(assertScriptDatabaseTarget({
    NODE_ENV: 'development',
    DATABASE_URL: STAGING_DATABASE_URL,
    DIRECT_URL: STAGING_DIRECT_URL,
  }), {
    kind: 'supabase',
    databaseName: 'postgres',
    projectReference: STAGING_PROJECT_REFERENCE,
  })

  assert.deepEqual(assertScriptDatabaseTarget({
    NODE_ENV: 'development',
    DATABASE_URL: 'postgresql://localhost:5432/uvs_dev',
    DIRECT_URL: 'postgresql://localhost:5432/uvs_dev',
  }), {
    kind: 'local',
    databaseName: 'uvs_dev',
    host: 'localhost',
    port: '5432',
  })
})

test('script target validation rejects unknown, malformed, contradictory, and Production targets', () => {
  const invalidEnvironments = [
    { NODE_ENV: 'development', DATABASE_URL: PRODUCTION_DATABASE_URL },
    { NODE_ENV: 'development', DATABASE_URL: 'postgresql://db.example.test/postgres' },
    { NODE_ENV: 'development', DATABASE_URL: STAGING_DATABASE_URL, DIRECT_URL: PRODUCTION_DIRECT_URL },
    { NODE_ENV: 'development', DATABASE_URL: STAGING_DATABASE_URL, DIRECT_URL: '' },
    { NODE_ENV: 'development', VERCEL_ENV: '', DATABASE_URL: STAGING_DATABASE_URL },
    { NODE_ENV: 'development', VERCEL_ENV: 'production', DATABASE_URL: STAGING_DATABASE_URL },
    { NODE_ENV: 'production', DATABASE_URL: 'postgresql://localhost:5432/uvs_dev' },
    { NODE_ENV: 'development', VERCEL_ENV: 'preview', DATABASE_URL: STAGING_DATABASE_URL },
    {
      NODE_ENV: 'development',
      DATABASE_URL: `postgresql://postgres.${PRODUCTION_REFERENCE}:synthetic-password@db.${STAGING_PROJECT_REFERENCE}.supabase.co:5432/postgres`,
    },
  ]

  for (const env of invalidEnvironments) {
    assert.throws(() => assertScriptDatabaseTarget(env))
  }
})

test('generic Prisma migration guard blocks remote writes but leaves generation unguarded', () => {
  assert.throws(() => assertGenericPrismaMigrationTarget({
    NODE_ENV: 'development',
    DIRECT_URL: STAGING_DIRECT_URL,
  }, ['node', 'prisma.js', 'migrate', 'deploy']))

  assert.deepEqual(assertGenericPrismaMigrationTarget({
    NODE_ENV: 'development',
    DIRECT_URL: 'postgresql://localhost:5432/uvs_dev',
  }, ['node', 'prisma.js', 'migrate', 'deploy']), {
    kind: 'local',
    databaseName: 'uvs_dev',
    host: 'localhost',
    port: '5432',
  })

  assert.equal(assertGenericPrismaMigrationTarget({
    NODE_ENV: 'production',
    DIRECT_URL: STAGING_DIRECT_URL,
  }, ['node', 'prisma.js', 'generate']), null)
})

test('Prisma Client generation config does not require DIRECT_URL', () => {
  const env = {
    NODE_ENV: 'production',
    DATABASE_URL: STAGING_DATABASE_URL,
  }

  assert.equal(preparePrismaCliDatabaseUrl(env, ['node', 'prisma.js', 'generate']), false)
  assert.equal(env.DATABASE_URL, STAGING_DATABASE_URL)
  assert.equal(Object.hasOwn(env, 'DIRECT_URL'), false)
})

test('Prisma migrations fail safely when DIRECT_URL is missing', () => {
  const env = { NODE_ENV: 'development' }

  assert.throws(
    () => preparePrismaCliDatabaseUrl(env, ['node', 'prisma.js', 'migrate', 'deploy']),
    { message: 'DIRECT_URL is required for Prisma CLI migration commands.' },
  )
})

test('rejected script targets never construct PrismaClient or write', () => {
  let constructed = 0
  let writes = 0
  const rawUrl = `postgresql://postgres:synthetic-secret@db.${PRODUCTION_REFERENCE}.supabase.co:5432/postgres`

  assert.throws(
    () => createScriptPrismaClient({
      env: { NODE_ENV: 'development', DATABASE_URL: rawUrl },
      createClient: () => {
        constructed += 1
        writes += 1
      },
    }),
    (error) => !error.message.includes(rawUrl) && !error.message.includes('synthetic-secret'),
  )

  assert.equal(constructed, 0)
  assert.equal(writes, 0)
})
