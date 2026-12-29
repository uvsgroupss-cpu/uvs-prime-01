const OPT_IN_VARIABLE = 'UVS_RUN_DATABASE_INTEGRATION_TESTS'
const DATABASE_VARIABLE = 'UVS_DISPOSABLE_TEST_DATABASE_URL'
const DATABASE_ID_VARIABLE = 'UVS_DISPOSABLE_TEST_DATABASE_ID'

const skipReason =
  `Skipped by default. Set ${OPT_IN_VARIABLE}=1 and provision a dedicated database using ${DATABASE_VARIABLE} and ${DATABASE_ID_VARIABLE}.`

function unsafeDatabaseError() {
  return new Error('Database integration tests require an explicitly opted-in, verified local disposable PostgreSQL database. No test data was written.')
}

function parseDisposableDatabaseUrl(configuredUrl) {
  let url
  try {
    url = new URL(configuredUrl)
  } catch {
    throw unsafeDatabaseError()
  }

  const host = url.hostname.toLowerCase().replace(/\.$/, '')
  const isLoopbackHost = ['localhost', '127.0.0.1', '::1', '[::1]'].includes(host)
  const isPostgres = ['postgres:', 'postgresql:'].includes(url.protocol)
  const authority = configuredUrl.match(/^[a-z][a-z\d+.-]*:\/\/([^/?#]*)/i)?.[1]
  const hasQueryOrFragment = configuredUrl.includes('?') || configuredUrl.includes('#')
  const userinfoMatch = authority?.match(/^([^@]+)@(.+)$/)
  const credentialMatch = userinfoMatch?.[1].match(/^([^:]+):([^:]+)$/)
  const validCredentialComponent = (value) => /^(?:[a-z\d._~-]|%[0-9a-f]{2})+$/i.test(value)
  let validCredentials = false
  if (credentialMatch
    && validCredentialComponent(credentialMatch[1])
    && validCredentialComponent(credentialMatch[2])
    && url.username
    && url.password) {
    try {
      validCredentials = decodeURIComponent(credentialMatch[1]) === decodeURIComponent(url.username)
        && decodeURIComponent(credentialMatch[2]) === decodeURIComponent(url.password)
    } catch {
      throw unsafeDatabaseError()
    }
  }
  const authorityMatch = userinfoMatch?.[2].match(/^(localhost\.?|127\.0\.0\.1|\[::1\])(?::(\d+))?$/i)
  const explicitPort = authorityMatch?.[2]
  const validPort = Boolean(authorityMatch)
    && (explicitPort === undefined || (explicitPort.length <= 5 && Number(explicitPort) >= 1 && Number(explicitPort) <= 65535))
  let databaseName
  try {
    databaseName = decodeURIComponent(url.pathname.slice(1)).toLowerCase()
  } catch {
    throw unsafeDatabaseError()
  }

  const nameParts = databaseName.split(/[-_]+/)
  const hasDisposableMarker = nameParts.includes('disposable')
  const hasTestMarker = nameParts.some((part) => part === 'test' || part === 'integration')
  const validDatabaseName = /^[a-z0-9_-]+$/.test(databaseName)

  if (!isPostgres
    || !isLoopbackHost
    || !validCredentials
    || !validPort
    || !validDatabaseName
    || !hasDisposableMarker
    || !hasTestMarker
    || hasQueryOrFragment) {
    throw unsafeDatabaseError()
  }

  return { url, databaseName }
}

export async function configureDisposableIntegrationDatabase() {
  if (process.env[OPT_IN_VARIABLE] !== '1') return { skipReason }

  const configuredUrl = process.env[DATABASE_VARIABLE]
  const databaseId = process.env[DATABASE_ID_VARIABLE]
  if (!configuredUrl || !databaseId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(databaseId)) {
    throw unsafeDatabaseError()
  }

  const { databaseName } = parseDisposableDatabaseUrl(configuredUrl)
  let PrismaClient
  try {
    ({ PrismaClient } = await import('@prisma/client'))
  } catch {
    throw unsafeDatabaseError()
  }

  let verifier
  let verificationError
  try {
    verifier = new PrismaClient({ datasources: { db: { url: configuredUrl } } })
    const rows = await verifier.$queryRaw`
      SELECT current_database() AS database_name,
        (
          SELECT shobj_description(oid, 'pg_database')
          FROM pg_database
          WHERE datname = current_database()
        ) AS database_marker
    `
    const expectedMarker = `uvsprime-disposable-test:${databaseId}`
    if (rows.length !== 1
      || rows[0].database_name !== databaseName
      || rows[0].database_marker !== expectedMarker) {
      verificationError = unsafeDatabaseError()
    }
  } catch {
    verificationError = unsafeDatabaseError()
  }

  if (verifier) {
    try {
      await verifier.$disconnect()
    } catch {
      verificationError = unsafeDatabaseError()
    }
  }

  if (verificationError) throw verificationError

  process.env.DATABASE_URL = configuredUrl
  return { skipReason: null }
}
