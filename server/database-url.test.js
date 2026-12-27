import assert from 'node:assert/strict'
import test from 'node:test'
import { normalizeDatabaseUrl, resolveSupabaseProjectReference } from './database-url.js'

const STAGING_REFERENCE = 'pivuggvhevmyyutifagx'
const OTHER_REFERENCE = 'awsmydslvxuujzetlptc'

test('transaction pooler URLs encode reserved password characters and cap connections', () => {
  const normalized = normalizeDatabaseUrl(
    'postgresql://postgres.projectref:secret@word@aws-0-ap-southeast-1.pooler.supabase.com:6543/postgres?pgbouncer=true',
  )
  const url = new URL(normalized)
  assert.equal(decodeURIComponent(url.password), 'secret@word')
  assert.equal(url.searchParams.get('pgbouncer'), 'true')
  assert.equal(url.searchParams.get('connection_limit'), '1')
  assert.match(normalized, /secret%40word/)
})

test('session pooler URLs stay available for migrations', () => {
  const normalized = normalizeDatabaseUrl(
    'postgresql://postgres.projectref:secret%40word@aws-0-ap-southeast-1.pooler.supabase.com:5432/postgres',
  )
  const url = new URL(normalized)
  assert.equal(url.port, '5432')
  assert.equal(url.searchParams.get('connection_limit'), null)
  assert.equal(url.searchParams.get('pgbouncer'), null)
  assert.equal(decodeURIComponent(url.password), 'secret@word')
})

test('resolves Supabase project references from direct and pooler URLs', () => {
  assert.equal(
    resolveSupabaseProjectReference(
      `postgresql://postgres:synthetic-password@db.${STAGING_REFERENCE}.supabase.co:5432/postgres`,
    ),
    STAGING_REFERENCE,
  )
  assert.equal(
    resolveSupabaseProjectReference(
      `postgresql://postgres.${STAGING_REFERENCE}:synthetic-password@aws-0-region.pooler.supabase.com:6543/postgres`,
    ),
    STAGING_REFERENCE,
  )
})

test('rejects malformed, unsupported, ambiguous, and contradictory Supabase URLs', () => {
  const invalidUrls = [
    undefined,
    '',
    'not-a-url',
    `https://db.${STAGING_REFERENCE}.supabase.co/postgres`,
    'postgresql://postgres:password@database.example.test:5432/postgres',
    `postgresql://postgres.${STAGING_REFERENCE}:password@database.example.test:5432/postgres`,
    'postgresql://postgres:password@aws-0-region.pooler.supabase.com:6543/postgres',
    `postgresql://postgres:bad%ZZ@db.${STAGING_REFERENCE}.supabase.co:5432/postgres`,
    `postgresql://postgres:password@db.${STAGING_REFERENCE}.supabase.co:5432/postgres/extra`,
    `postgresql://postgres.%E0%A4%A:password@aws-0-region.pooler.supabase.com:6543/postgres`,
    `postgresql://postgres.${OTHER_REFERENCE}:password@db.${STAGING_REFERENCE}.supabase.co:5432/postgres`,
    `postgresql://postgres:password@db.${STAGING_REFERENCE}.supabase.co:5432/postgres?host=db.${OTHER_REFERENCE}.supabase.co`,
  ]

  for (const rawUrl of invalidUrls) {
    assert.throws(() => resolveSupabaseProjectReference(rawUrl))
  }
})

test('project-reference parsing errors do not include the supplied connection URL', () => {
  const rawUrl = 'postgresql://postgres:synthetic-secret@database.example.test:5432/postgres'
  assert.throws(
    () => resolveSupabaseProjectReference(rawUrl),
    (error) => !error.message.includes(rawUrl) && !error.message.includes('synthetic-secret'),
  )
})
