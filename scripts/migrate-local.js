import 'dotenv/config'
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { fileURLToPath, pathToFileURL } from 'node:url'
import path from 'node:path'
import { runLocalDatabaseMigration } from './database-script-safety.js'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const require = createRequire(import.meta.url)
const PRISMA_CLI = require.resolve('prisma/build/index.js')

function spawnPrismaMigration() {
  return new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      [PRISMA_CLI, 'migrate', 'deploy'],
      { cwd: ROOT, env: process.env, stdio: 'inherit' },
    )
    child.once('error', () => reject(new Error('Prisma migration process could not start.')))
    child.once('exit', (code) => {
      if (code === 0) resolve()
      else reject(new Error(`Prisma migration process failed with exit code ${code}.`))
    })
  })
}

async function main() {
  try {
    await runLocalDatabaseMigration({ env: process.env, spawnMigration: spawnPrismaMigration })
  } catch (error) {
    const safeMessage = error instanceof Error
      && /^(DATABASE_URL|DIRECT_URL|NODE_ENV|VERCEL_ENV|Remote database|Local database|Production database|The generic database|A migration process)/.test(error.message)
      ? error.message
      : 'Local database migration stopped; connection details were withheld.'
    console.error(`Database migration stopped safely: ${safeMessage}`)
    process.exitCode = 1
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  void main()
}
