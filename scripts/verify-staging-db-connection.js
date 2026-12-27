import { PrismaClient } from '@prisma/client'
import dotenv from 'dotenv'
import { dirname, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import {
  assertScriptDatabaseTarget,
  STAGING_PROJECT_REFERENCE,
} from '../server/database-target.js'

const envPath = resolve(dirname(fileURLToPath(import.meta.url)), '..', '.env.staging.local')

function hasRequiredConnectionDetails(value) {
  try {
    if (typeof value !== 'string'
      || !value.trim()
      || /PASTE_STAGING|YOUR[-_ ]?PASSWORD|PLACEHOLDER|<[^>]+>|\[YOUR-/i.test(value)) return false
    const url = new URL(value)
    return ['postgres:', 'postgresql:'].includes(url.protocol)
      && Boolean(url.password)
      && url.pathname === '/postgres'
  } catch {
    return false
  }
}

export function validateStagingDatabaseEnvironment(env = process.env) {
  for (const name of ['DATABASE_URL', 'DIRECT_URL']) {
    if (!hasRequiredConnectionDetails(env[name])) {
      throw new Error(
        `${name} is missing or invalid for approved Staging project ${STAGING_PROJECT_REFERENCE}; no connection was attempted.`,
      )
    }
  }

  return assertScriptDatabaseTarget(env, {
    primaryVariable: 'DATABASE_URL',
    allowLocal: false,
    allowStaging: true,
  })
}

function getSafeFailure(error) {
  const knownCodes = /^(28P01|3D000|28000|08000|08003|08006|08001|08004|53300|57P03|P1000|P1001|P1002|P1003|P1010|P1011|P1017|ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ETIMEDOUT)$/i
  const codePattern = /\b(28P01|3D000|28000|08000|08003|08006|08001|08004|53300|57P03|P1000|P1001|P1002|P1003|P1010|P1011|P1017|ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ETIMEDOUT)\b/i
  const chain = []
  for (let current = error, depth = 0; current && depth < 4; current = current.cause, depth++) {
    chain.push(current)
  }

  let code
  for (const current of chain) {
    for (const candidate of [
      current.errorCode,
      current.code,
      current.sqlState,
      current.sqlstate,
      current.meta?.code,
      current.meta?.database_error_code,
    ]) {
      if (typeof candidate === 'string' && knownCodes.test(candidate)) {
        code = candidate.toUpperCase()
        break
      }
    }
    if (code) break
    const match = typeof current.message === 'string' ? current.message.match(codePattern) : null
    if (match) code = match[1].toUpperCase()
    if (code) break
  }

  const codeCategories = {
    '28P01': 'PostgreSQL authentication failure',
    '3D000': 'PostgreSQL database does not exist',
    '28000': 'PostgreSQL authorization or role failure',
    '08000': 'PostgreSQL connection exception',
    '08003': 'PostgreSQL connection does not exist',
    '08006': 'PostgreSQL connection failure',
    '08001': 'PostgreSQL connection could not be established',
    '08004': 'PostgreSQL connection rejected',
    '53300': 'PostgreSQL connection limit reached',
    '57P03': 'PostgreSQL temporarily cannot accept connections',
    P1000: 'Prisma authentication rejected',
    P1001: 'Prisma endpoint unreachable',
    P1002: 'Prisma connection timeout',
    P1003: 'Prisma database does not exist',
    P1010: 'Prisma access denied',
    P1011: 'TLS or network configuration rejected',
    ENOTFOUND: 'host lookup failed',
    EAI_AGAIN: 'temporary host lookup failure',
    ECONNREFUSED: 'connection refused',
    ETIMEDOUT: 'network timeout',
  }
  if (code && codeCategories[code]) {
    return { code, category: codeCategories[code] }
  }

  const message = chain.map((current) => typeof current.message === 'string' ? current.message : '').join('\n')
  const category = /password authentication failed|authentication failed|invalid password/i.test(message)
    ? 'authentication rejected; PostgreSQL error code unavailable'
    : /could not translate host|getaddrinfo/i.test(message)
      ? 'host lookup failed; PostgreSQL error code unavailable'
      : /timed out|cannot reach|can.t reach/i.test(message)
        ? 'endpoint timeout or unreachable; PostgreSQL error code unavailable'
        : /no pg_hba|SSL|TLS|certificate/i.test(message)
          ? 'TLS or network configuration rejected; PostgreSQL error code unavailable'
          : 'Prisma initialization error; PostgreSQL error code unavailable'
  return { code: null, category }
}

async function main() {
  delete process.env.DATABASE_URL
  delete process.env.DIRECT_URL

  const loaded = dotenv.config({ path: envPath })
  if (loaded.error) throw new Error('Could not load .env.staging.local.')

  validateStagingDatabaseEnvironment(process.env)

  let prisma
  try {
    prisma = new PrismaClient()
    const rows = await prisma.$queryRaw`SELECT 1`
    if (rows.length !== 1 || Object.values(rows[0])[0] !== 1) {
      const error = new Error('SELECT 1 returned an unexpected result.')
      error.code = 'SELECT_RESULT_INVALID'
      throw error
    }
    console.log(`CONNECTED: staging project ${STAGING_PROJECT_REFERENCE}; SELECT 1 succeeded.`)
  } catch (error) {
    const failure = getSafeFailure(error)
    const code = failure.code ? `; code: ${failure.code}` : ''
    const name = error && typeof error.name === 'string' && /^[A-Za-z0-9_]+$/.test(error.name)
      ? ` [${error.name}]`
      : ''
    console.error(`Staging connection failed${name}${code}; category: ${failure.category}; details withheld.`)
    process.exitCode = 1
  } finally {
    if (prisma) {
      try {
        await prisma.$disconnect()
      } catch {
        console.error('Prisma disconnect failed; error details withheld.')
        process.exitCode = 1
      }
    }
  }
}

if (process.argv[1]
  && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await main()
}
