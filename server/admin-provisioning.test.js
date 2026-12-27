import assert from 'node:assert/strict'
import bcrypt from 'bcryptjs'
import test from 'node:test'
import {
  getDevelopmentDatabaseName,
  provisionFirstAdmin,
  validateAdminSetupTarget,
  validateDevelopmentAdminSetupTarget,
  validateDevelopmentDatabaseConfirmation,
  validatePreviewAdminSetupTarget,
} from './admin-provisioning.js'

const STAGING_PROJECT_REFERENCE = 'pivuggvhevmyyutifagx'
const PRODUCTION_PROJECT_REFERENCE = 'awsmydslvxuujzetlptc'
const previewDatabaseUrl = `postgresql://postgres.${STAGING_PROJECT_REFERENCE}:synthetic-password@aws-0-region.pooler.supabase.com:6543/postgres`
const previewDirectUrl = `postgresql://postgres:synthetic-password@db.${STAGING_PROJECT_REFERENCE}.supabase.co:5432/postgres`

class MemoryPrisma {
  constructor(users = []) {
    this.users = new Map(users.map((user) => [user.id, user]))
    this.nextId = 1
    this.user = {
      count: async ({ where }) => [...this.users.values()].filter((user) => user.role === where.role).length,
      findUnique: async ({ where }) => [...this.users.values()].find((user) => user.email === where.email) ?? null,
      findFirst: async ({ where }) => [...this.users.values()].find((user) =>
        user.email.toLowerCase() === where.email.equals.toLowerCase()) ?? null,
      create: async ({ data, select }) => {
        if ([...this.users.values()].some((user) => user.email === data.email)) {
          const error = new Error('Unique constraint failed')
          error.code = 'P2002'
          throw error
        }
        const user = { id: `user-${this.nextId++}`, ...data }
        this.users.set(user.id, user)
        return Object.fromEntries(Object.keys(select).map((key) => [key, user[key]]))
      },
    }
  }

  async $transaction(operation, options) {
    assert.deepEqual(options, { isolationLevel: 'Serializable' })
    return operation(this)
  }
}

test('first-admin setup validates local development database configuration and confirmation', () => {
  const databaseUrl = 'postgresql://developer:secret@127.0.0.1:5432/uvs_dev'
  assert.equal(getDevelopmentDatabaseName({ nodeEnv: 'development', databaseUrl }), 'uvs_dev')
  validateDevelopmentDatabaseConfirmation('uvs_dev', 'uvs_dev')

  assert.throws(() => getDevelopmentDatabaseName({ nodeEnv: 'production', databaseUrl }), /NODE_ENV=development/)
  assert.throws(() => getDevelopmentDatabaseName({ nodeEnv: 'development', databaseUrl: '' }), /DATABASE_URL is required/)
  assert.throws(() => getDevelopmentDatabaseName({ nodeEnv: 'development', databaseUrl: 'not-a-url' }), /valid PostgreSQL/)
  assert.throws(() => getDevelopmentDatabaseName({ nodeEnv: 'development', databaseUrl: 'mysql://localhost/uvs_dev' }), /must use PostgreSQL/)
  assert.throws(() => getDevelopmentDatabaseName({ nodeEnv: 'development', databaseUrl: 'postgresql://user:pass@db.example.com/uvs_dev' }), /local-only/)
  assert.throws(() => getDevelopmentDatabaseName({ nodeEnv: 'development', databaseUrl: 'postgresql://127.0.0.1/' }), /database name/)
  assert.throws(() => validateDevelopmentDatabaseConfirmation('uvs_dev', 'production'), /did not match/)
})

test('first-admin setup requires matching runtime and direct development database targets', () => {
  const localTarget = {
    nodeEnv: 'development',
    databaseUrl: 'postgresql://127.0.0.1:5432/uvs_dev',
    directUrl: 'postgresql://127.0.0.1:5432/uvs_dev',
  }
  assert.deepEqual(validateAdminSetupTarget(localTarget), {
    databaseName: 'uvs_dev',
    projectReference: null,
    host: '127.0.0.1',
    port: '5432',
  })
  assert.throws(() => validateAdminSetupTarget({
    ...localTarget,
    directUrl: 'postgresql://127.0.0.1:5432/another_db',
  }), /matching runtime and direct/)
  assert.throws(() => validateAdminSetupTarget({
    ...localTarget,
    directUrl: 'postgresql://[::1]:5432/uvs_dev',
  }), /matching runtime and direct/)
  assert.throws(() => validateAdminSetupTarget({
    ...localTarget,
    directUrl: 'postgresql://127.0.0.1:5433/uvs_dev',
  }), /matching runtime and direct/)
  assert.throws(() => validateAdminSetupTarget({
    ...localTarget,
    nodeEnv: 'production',
  }), /NODE_ENV=development/)
  assert.throws(() => validateAdminSetupTarget({
    ...localTarget,
    databaseUrl: 'postgresql://db.example.com:5432/uvs_dev',
    directUrl: 'postgresql://db.example.com:5432/uvs_dev',
  }), /local-only/)
})

test('CLI first-admin target validation rejects Production and Staging even when supplied as allowed refs', () => {
  for (const projectReference of [PRODUCTION_PROJECT_REFERENCE, STAGING_PROJECT_REFERENCE]) {
    const remoteUrl = `postgresql://postgres.${projectReference}:synthetic-password@aws-0-region.pooler.supabase.com:6543/postgres`
    assert.throws(() => validateAdminSetupTarget({
      nodeEnv: 'development',
      databaseUrl: remoteUrl,
      directUrl: remoteUrl,
      allowedSupabaseProjectRef: projectReference,
    }), /local-only/)
  }
})

test('Development Admin setup accepts only loopback targets and rejects cross-environment projects', () => {
  const localTarget = {
    nodeEnv: 'development',
    databaseUrl: 'postgresql://developer:synthetic-password@127.0.0.1:5432/uvs_dev',
    directUrl: 'postgresql://developer:synthetic-password@127.0.0.1:5432/uvs_dev',
  }
  assert.deepEqual(validateDevelopmentAdminSetupTarget(localTarget), {
    databaseName: 'uvs_dev',
    projectReference: null,
    host: '127.0.0.1',
    port: '5432',
  })
  assert.deepEqual(validateDevelopmentAdminSetupTarget({
    ...localTarget,
    vercelEnv: 'development',
  }), {
    databaseName: 'uvs_dev',
    projectReference: null,
    host: '127.0.0.1',
    port: '5432',
  })

  for (const overrides of [
    { nodeEnv: 'production' },
    { nodeEnv: 'staging' },
    { vercelEnv: 'preview' },
    { vercelEnv: 'production' },
    { vercelEnv: 'unknown' },
  ]) {
    assert.throws(() => validateDevelopmentAdminSetupTarget({ ...localTarget, ...overrides }))
  }

  for (const projectReference of [
    PRODUCTION_PROJECT_REFERENCE,
    STAGING_PROJECT_REFERENCE,
    'bbbbbbbbbbbbbbbbbbbb',
  ]) {
    const remoteUrl = `postgresql://postgres.${projectReference}:synthetic-password@aws-0-region.pooler.supabase.com:6543/postgres`
    assert.throws(() => validateDevelopmentAdminSetupTarget({
      nodeEnv: 'development',
      databaseUrl: remoteUrl,
      directUrl: remoteUrl,
    }))
  }
})

test('Preview Admin setup accepts only the approved Preview Staging database targets', () => {
  const target = {
    nodeEnv: 'production',
    vercelEnv: 'preview',
    databaseUrl: previewDatabaseUrl,
    directUrl: previewDirectUrl,
  }
  assert.deepEqual(validatePreviewAdminSetupTarget(target), {
    databaseName: 'postgres',
    projectReference: STAGING_PROJECT_REFERENCE,
  })
})

test('Preview Admin setup rejects non-Preview environments and missing target configuration', () => {
  const target = {
    nodeEnv: 'production',
    vercelEnv: 'preview',
    databaseUrl: previewDatabaseUrl,
    directUrl: previewDirectUrl,
  }
  for (const overrides of [
    { vercelEnv: 'production' },
    { vercelEnv: 'development' },
    { vercelEnv: 'unknown' },
    { vercelEnv: undefined },
    { nodeEnv: 'development' },
    { nodeEnv: 'staging' },
    { databaseUrl: undefined },
    { databaseUrl: '' },
  ]) {
    assert.throws(() => validatePreviewAdminSetupTarget({ ...target, ...overrides }))
  }
})

test('Preview Admin setup rejects unapproved, malformed, or mismatched database targets', () => {
  const target = {
    nodeEnv: 'production',
    vercelEnv: 'preview',
    databaseUrl: previewDatabaseUrl,
    directUrl: previewDirectUrl,
  }
  assert.throws(() => validatePreviewAdminSetupTarget({
    ...target,
    databaseUrl: 'postgresql://postgres.bbbbbbbbbbbbbbbbbbbb:synthetic-password@aws-0-region.pooler.supabase.com:6543/postgres',
  }), /approved Preview Staging project/)
  assert.throws(() => validatePreviewAdminSetupTarget({
    ...target,
    databaseUrl: 'postgresql://user:synthetic-password@db.example.test:5432/postgres',
  }), /approved Preview Staging database/)
  assert.throws(() => validatePreviewAdminSetupTarget({
    ...target,
    directUrl: '',
  }), /DIRECT_URL/)
  assert.throws(() => validatePreviewAdminSetupTarget({
    ...target,
    directUrl: 'postgresql://postgres.bbbbbbbbbbbbbbbbbbbb:synthetic-password@aws-0-region.pooler.supabase.com:6543/postgres',
  }), /matching approved Staging/)
  assert.throws(() => validatePreviewAdminSetupTarget({
    ...target,
    directUrl: `postgresql://postgres:synthetic-password@db.${STAGING_PROJECT_REFERENCE}.supabase.co:5432/another_database`,
  }), /matching approved Staging/)
})

test('first-admin setup hashes the password, creates only one admin, and is safe to rerun', async () => {
  const prisma = new MemoryPrisma()
  const credentials = { name: 'UVS Admin', email: 'Admin@Example.test', password: 'Secure-password-123' }
  const created = await provisionFirstAdmin(prisma, credentials)

  assert.equal(created.created, true)
  assert.deepEqual(created.user, { id: 'user-1', email: 'admin@example.test', role: 'admin' })
  const stored = prisma.users.get(created.user.id)
  assert.equal(await bcrypt.compare(credentials.password, stored.passwordHash), true)
  assert.notEqual(stored.passwordHash, credentials.password)

  const rerun = await provisionFirstAdmin(prisma, {
    name: 'Different Name',
    email: 'another@example.test',
    password: 'Another-password-123',
  })
  assert.deepEqual(rerun, { created: false })
  assert.equal(prisma.users.size, 1)
  assert.equal(prisma.users.get(created.user.id).name, 'UVS Admin')
})

test('first-admin setup never promotes or changes an existing customer account', async () => {
  const existingCustomer = {
    id: 'customer-1',
    name: 'Existing Customer',
    email: 'buyer@example.test',
    role: 'customer',
    passwordHash: 'existing-hash',
  }
  const prisma = new MemoryPrisma([existingCustomer])
  existingCustomer.email = 'Buyer@Example.test'

  await assert.rejects(
    provisionFirstAdmin(prisma, {
      name: 'Admin Account',
      email: 'buyer@example.test',
      password: 'Secure-password-123',
    }),
    /already belongs to an account/,
  )
  assert.deepEqual(prisma.users.get(existingCustomer.id), existingCustomer)
  assert.equal(prisma.users.size, 1)
})

test('first-admin setup rejects invalid credentials without creating accounts', async () => {
  const prisma = new MemoryPrisma()

  await assert.rejects(
    provisionFirstAdmin(prisma, { name: 'A', email: 'not-an-email', password: 'short' }),
  )
  assert.equal(prisma.users.size, 0)
})
