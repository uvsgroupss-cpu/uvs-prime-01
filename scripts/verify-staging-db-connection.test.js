import assert from 'node:assert/strict'
import test from 'node:test'
import { STAGING_PROJECT_REFERENCE } from '../server/database-target.js'
import { validateStagingDatabaseEnvironment } from './verify-staging-db-connection.js'

const LIVE_PROJECT_REFERENCE = 'awsmydslvxuujzetlptc'
const OTHER_PROJECT_REFERENCE = 'aaaaaaaaaaaaaaaaaaaa'

function approvedEnvironment(overrides = {}) {
  return {
    NODE_ENV: 'test',
    DATABASE_URL: `postgresql://postgres.synthetic:synthetic-password@db.${STAGING_PROJECT_REFERENCE}.supabase.co:5432/postgres`,
    DIRECT_URL: `postgresql://postgres.${STAGING_PROJECT_REFERENCE}:synthetic-password@aws-0-region.pooler.supabase.com:5432/postgres`,
    ...overrides,
  }
}

test('accepts both URLs for the authoritative Staging project', () => {
  assert.deepEqual(
    validateStagingDatabaseEnvironment(approvedEnvironment()),
    {
      kind: 'supabase',
      databaseName: 'postgres',
      projectReference: STAGING_PROJECT_REFERENCE,
    },
  )
})

test('rejects a different Supabase project', () => {
  assert.throws(
    () => validateStagingDatabaseEnvironment(approvedEnvironment({
      DIRECT_URL: `postgresql://postgres.${OTHER_PROJECT_REFERENCE}:synthetic-password@aws-0-region.pooler.supabase.com:5432/postgres`,
    })),
    /DIRECT_URL/,
  )
})

test('rejects the Live project without connecting', () => {
  assert.throws(
    () => validateStagingDatabaseEnvironment(approvedEnvironment({
      DATABASE_URL: `postgresql://postgres.${LIVE_PROJECT_REFERENCE}:synthetic-password@aws-0-region.pooler.supabase.com:5432/postgres`,
      DIRECT_URL: `postgresql://postgres:synthetic-password@db.${LIVE_PROJECT_REFERENCE}.supabase.co:5432/postgres`,
    })),
    /approved Staging project reference/,
  )
})

test('rejects a missing DATABASE_URL', () => {
  assert.throws(
    () => validateStagingDatabaseEnvironment(approvedEnvironment({ DATABASE_URL: undefined })),
    /DATABASE_URL.*no connection was attempted/,
  )
})

test('rejects a missing DIRECT_URL', () => {
  assert.throws(
    () => validateStagingDatabaseEnvironment(approvedEnvironment({ DIRECT_URL: undefined })),
    /DIRECT_URL.*no connection was attempted/,
  )
})

test('rejects a malformed DATABASE_URL', () => {
  assert.throws(
    () => validateStagingDatabaseEnvironment(approvedEnvironment({
      DATABASE_URL: 'not-a-postgresql-url',
    })),
    /DATABASE_URL.*no connection was attempted/,
  )
})

test('rejects a malformed DIRECT_URL', () => {
  assert.throws(
    () => validateStagingDatabaseEnvironment(approvedEnvironment({
      DIRECT_URL: 'not-a-postgresql-url',
    })),
    /DIRECT_URL.*no connection was attempted/,
  )
})

test('rejects DATABASE_URL and DIRECT_URL targeting different projects', () => {
  assert.throws(
    () => validateStagingDatabaseEnvironment(approvedEnvironment({
      DIRECT_URL: `postgresql://postgres.${OTHER_PROJECT_REFERENCE}:synthetic-password@aws-0-region.pooler.supabase.com:5432/postgres`,
    })),
    /DIRECT_URL/,
  )
})
