import assert from 'node:assert/strict'
import test from 'node:test'
import {
  getDevelopmentDatabaseTarget,
} from './admin-provisioning.js'

const PRODUCTION_PROJECT_REFERENCE = 'awsmydslvxuujzetlptc'
const STAGING_PROJECT_REFERENCE = 'oyxcobiuevowdxjlqjsn'
const poolerUrl = (projectReference) =>
  `postgresql://postgres.${projectReference}:test-password@aws-0-region.pooler.supabase.com:6543/postgres`
const localConfig = {
  nodeEnv: 'development',
  databaseUrl: 'postgresql://developer:test-password@127.0.0.1:5432/uvs_dev',
}

test('Development target accepts only a loopback PostgreSQL URL', () => {
  assert.deepEqual(getDevelopmentDatabaseTarget(localConfig), {
    databaseName: 'uvs_dev',
    projectReference: null,
    host: '127.0.0.1',
    port: '5432',
  })
  assert.deepEqual(getDevelopmentDatabaseTarget({
    ...localConfig,
    databaseUrl: 'postgresql://developer:test-password@[::1]:5433/uvs_dev',
  }), {
    databaseName: 'uvs_dev',
    projectReference: null,
    host: '[::1]',
    port: '5433',
  })
  assert.throws(
    () => getDevelopmentDatabaseTarget({
      ...localConfig,
      databaseUrl: 'postgresql://developer:test-password@localhost:5432/uvs_dev',
    }),
    /loopback PostgreSQL URL/,
  )
})

test('remote Development targets reject Production, Staging, and unknown Supabase projects', () => {
  for (const projectReference of [
    PRODUCTION_PROJECT_REFERENCE,
    STAGING_PROJECT_REFERENCE,
    'bbbbbbbbbbbbbbbbbbbb',
  ]) {
    assert.throws(
      () => getDevelopmentDatabaseTarget({
        ...localConfig,
        databaseUrl: poolerUrl(projectReference),
        allowedSupabaseProjectRef: projectReference,
      }),
      /local-only/,
    )
  }
})

test('loopback targets reject connection parameters that can override database identity', () => {
  for (const parameter of ['host=db.example.com', 'hostaddr=203.0.113.1', 'port=6543', 'dbname=postgres', 'service=remote']) {
    assert.throws(
      () => getDevelopmentDatabaseTarget({
        ...localConfig,
        databaseUrl: `${localConfig.databaseUrl}?${parameter}`,
      }),
      /must not override/,
    )
  }
})

test('Development target rejects non-development runtime and malformed connection URLs', () => {
  assert.throws(
    () => getDevelopmentDatabaseTarget({ ...localConfig, nodeEnv: 'production' }),
    /NODE_ENV=development/,
  )
  for (const databaseUrl of [
    'not-a-url',
    'mysql://127.0.0.1/uvs_dev',
    'postgresql://127.0.0.1/',
    'postgresql://db.example.com:5432/uvs_dev',
  ]) {
    assert.throws(() => getDevelopmentDatabaseTarget({ ...localConfig, databaseUrl }))
  }
})

