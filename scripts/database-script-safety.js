import { assertScriptDatabaseTarget } from '../server/database-target.js'

export function runLocalDatabaseMigration({ env = process.env, spawnMigration }) {
  const target = assertScriptDatabaseTarget(env, {
    primaryVariable: 'DIRECT_URL',
    allowLocal: true,
    allowStaging: false,
  })
  if (target.kind !== 'local') {
    throw new Error('The generic database migration command is local-only; use the phased Staging workflow.')
  }
  if (typeof spawnMigration !== 'function') {
    throw new Error('A migration process runner is required.')
  }
  return spawnMigration()
}
