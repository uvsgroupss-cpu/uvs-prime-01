import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { runLocalDatabaseMigration } from './database-script-safety.js'

const STAGING_REFERENCE = 'oyxcobiuevowdxjlqjsn'
const PRODUCTION_REFERENCE = 'bbbbbbbbbbbbbbbbbbbb'
const STAGING_URL = `postgresql://postgres:synthetic-password@db.${STAGING_REFERENCE}.supabase.co:5432/postgres`
const PRODUCTION_URL = `postgresql://postgres:synthetic-password@db.${PRODUCTION_REFERENCE}.supabase.co:5432/postgres`

test('generic db:migrate is routed through the local-only guard', () => {
  const packageJsonPath = fileURLToPath(new URL('../package.json', import.meta.url))
  const packageJson = JSON.parse(readFileSync(packageJsonPath, 'utf8'))
  assert.equal(packageJson.scripts['db:migrate'], 'node scripts/migrate-local.js')
})

test('generic migration does not start for Staging, Production, or unknown remote URLs', () => {
  for (const env of [
    { NODE_ENV: 'development', DIRECT_URL: STAGING_URL },
    { NODE_ENV: 'development', DIRECT_URL: PRODUCTION_URL },
    { NODE_ENV: 'development', DIRECT_URL: 'postgresql://db.example.test/postgres' },
    {
      NODE_ENV: 'development',
      DIRECT_URL: 'postgresql://localhost:5432/uvs_dev',
      DATABASE_URL: STAGING_URL,
    },
  ]) {
    let migrationStarted = false
    assert.throws(() => runLocalDatabaseMigration({
      env,
      spawnMigration: () => { migrationStarted = true },
    }))
    assert.equal(migrationStarted, false)
  }
})

test('generic migration retains local loopback behavior', async () => {
  let migrationStarted = false
  await runLocalDatabaseMigration({
    env: {
      NODE_ENV: 'development',
      DIRECT_URL: 'postgresql://localhost:5432/uvs_dev',
      DATABASE_URL: 'postgresql://localhost:5432/uvs_dev',
    },
    spawnMigration: async () => { migrationStarted = true },
  })
  assert.equal(migrationStarted, true)
})
