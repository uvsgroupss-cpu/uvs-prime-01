
import {
  isSupabaseProjectReference,
  normalizeDatabaseUrl,
  resolveSupabaseProjectReference,
} from './database-url.js'

export const STAGING_PROJECT_REFERENCE = 'pivuggvhevmyyutifagx'
export const PRODUCTION_PROJECT_REFERENCE_VARIABLE = 'UVS_PRODUCTION_SUPABASE_PROJECT_REF'

const LOCAL_DATABASE_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])

const DEVELOPMENT_DATABASE_HOSTS = new Set([
  '127.0.0.1',
  '[::1]',
])

const DEVELOPMENT_DATABASE_IDENTITY_PARAMETERS = new Set([
  'dbname',
  'host',
  'hostaddr',
  'options',
  'port',
  'service',
  'servicefile',
  'user',
  'password',
])

const PRISMA_MIGRATION_ACTIONS = new Set([
  'deploy',
  'dev',
  'reset',
  'resolve',
])

const SCRIPT_DATABASE_IDENTITY_PARAMETERS = new Set([
  'dbname',
  'host',
  'hostaddr',
  'password',
  'port',
  'service',
  'user',
])

function containsControlCharacters(value) {
  return [...value].some((character) => {
    const code = character.charCodeAt(0)
    return code <= 31 || code === 127
  })
}

function assertUrlProjectReference(
  rawUrl,
  variableName,
  expectedReference,
) {
  let actualReference

  try {
    actualReference = resolveSupabaseProjectReference(rawUrl)
  } catch {
    throw new Error(
      `${variableName} must identify an unambiguous Supabase PostgreSQL project.`,
    )
  }

  if (actualReference !== expectedReference) {
    throw new Error(
      `${variableName} does not identify the approved project for this Vercel environment.`,
    )
  }
}

function parseScriptDatabaseUrl(rawUrl, variableName) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
    throw new Error(
      `${variableName} must be a valid PostgreSQL database URL.`,
    )
  }

  let url
  let databaseName

  try {
    url = new URL(rawUrl.trim())

    if (
      !['postgres:', 'postgresql:'].includes(url.protocol)
      || !url.hostname
      || !url.pathname.slice(1)
      || url.hash
      || [...url.searchParams.keys()].some(
        (parameter) =>
          SCRIPT_DATABASE_IDENTITY_PARAMETERS.has(
            parameter.toLowerCase(),
          ),
      )
    ) {
      throw new Error()
    }

    if (url.username) decodeURIComponent(url.username)
    if (url.password) decodeURIComponent(url.password)

    databaseName = decodeURIComponent(url.pathname.slice(1))

    if (
      !databaseName
      || databaseName.includes('/')
      || containsControlCharacters(databaseName)
    ) {
      throw new Error()
    }
  } catch {
    throw new Error(
      `${variableName} must be a valid PostgreSQL database URL.`,
    )
  }

  const host = url.hostname.toLowerCase()

  if (LOCAL_DATABASE_HOSTS.has(host)) {
    return {
      kind: 'local',
      databaseName,
      host,
      port: url.port || '5432',
    }
  }

  let projectReference

  try {
    projectReference = resolveSupabaseProjectReference(rawUrl)
  } catch {
    throw new Error(
      `${variableName} must identify the approved Staging project or a loopback database.`,
    )
  }

  return {
    kind: 'supabase',
    databaseName,
    projectReference,
  }
}

function assertScriptEnvironment(env) {
  const {
    NODE_ENV: nodeEnvironment,
    VERCEL_ENV: vercelEnvironment,
  } = env

  if (
    nodeEnvironment !== undefined
    && !['development', 'test', 'production'].includes(nodeEnvironment)
  ) {
    throw new Error(
      'NODE_ENV is unknown; database script target validation failed.',
    )
  }

  if (
    vercelEnvironment !== undefined
    && !['development', 'preview', 'production'].includes(vercelEnvironment)
  ) {
    throw new Error(
      'VERCEL_ENV is unknown; database script target validation failed.',
    )
  }

  if (
    vercelEnvironment === 'production'
    || (
      nodeEnvironment === 'production'
      && vercelEnvironment !== 'preview'
    )
  ) {
    throw new Error(
      'Production database targets are not allowed by this database script.',
    )
  }

  if (
    vercelEnvironment === 'preview'
    && nodeEnvironment !== 'production'
  ) {
    throw new Error(
      'NODE_ENV must be production when VERCEL_ENV=preview.',
    )
  }

  if (
    vercelEnvironment === 'development'
    && nodeEnvironment !== 'development'
  ) {
    throw new Error(
      'NODE_ENV must be development when VERCEL_ENV=development.',
    )
  }
}

function assertSameScriptTarget(first, second, variableName) {
  const sameTarget =
    first.kind === second.kind
    && first.databaseName === second.databaseName
    && (
      first.kind === 'supabase'
        ? first.projectReference === second.projectReference
        : first.host === second.host && first.port === second.port
    )

  if (!sameTarget) {
    throw new Error(
      `${variableName} does not identify the same database target as the primary URL.`,
    )
  }
}

function parseDevelopmentDatabaseTarget(rawUrl, variableName) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
    throw new Error(
      `${variableName} must identify a loopback Development PostgreSQL database.`,
    )
  }

  let url
  let databaseName

  try {
    url = new URL(rawUrl.trim())

    if (
      !['postgres:', 'postgresql:'].includes(url.protocol)
      || !url.hostname
      || url.hash
      || [...url.searchParams.keys()].some(
        (parameter) =>
          DEVELOPMENT_DATABASE_IDENTITY_PARAMETERS.has(
            parameter.toLowerCase(),
          ),
      )
    ) {
      throw new Error()
    }

    databaseName = decodeURIComponent(url.pathname.slice(1))

    if (
      !databaseName
      || databaseName.includes('/')
      || containsControlCharacters(databaseName)
    ) {
      throw new Error()
    }
  } catch {
    throw new Error(
      `${variableName} must identify a loopback Development PostgreSQL database.`,
    )
  }

  const host = url.hostname.toLowerCase()

  if (!DEVELOPMENT_DATABASE_HOSTS.has(host)) {
    throw new Error(
      `${variableName} must identify a loopback Development PostgreSQL database.`,
    )
  }

  return {
    kind: 'local',
    databaseName,
    host,
    port: url.port || '5432',
  }
}

function assertDevelopmentRuntimeDatabaseTarget(env) {
  const variables = ['DATABASE_URL', 'DIRECT_URL']
    .filter((variableName) => env[variableName] !== undefined)

  if (variables.length === 0) return

  const primaryVariable = variables[0]

  const primary = parseDevelopmentDatabaseTarget(
    env[primaryVariable],
    primaryVariable,
  )

  for (const variableName of variables.slice(1)) {
    const target = parseDevelopmentDatabaseTarget(
      env[variableName],
      variableName,
    )

    assertSameScriptTarget(primary, target, variableName)
  }
}

export function assertScriptDatabaseTarget(
  env = process.env,
  {
    primaryVariable = 'DATABASE_URL',
    allowLocal = true,
    allowStaging = true,
  } = {},
) {
  assertScriptEnvironment(env)

  const primaryUrl = env[primaryVariable]

  const primary = parseScriptDatabaseUrl(
    primaryUrl,
    primaryVariable,
  )

  const otherVariable =
    primaryVariable === 'DATABASE_URL'
      ? 'DIRECT_URL'
      : 'DATABASE_URL'

  if (env[otherVariable] !== undefined) {
    const other = parseScriptDatabaseUrl(
      env[otherVariable],
      otherVariable,
    )

    assertSameScriptTarget(primary, other, otherVariable)
  }

  if (primary.kind === 'local') {
    if (
      !allowLocal
      || env.VERCEL_ENV === 'preview'
      || env.NODE_ENV === 'production'
    ) {
      throw new Error(
        'Local database targets are not allowed in this environment.',
      )
    }

    return primary
  }

  if (
    !allowStaging
    || primary.projectReference !== STAGING_PROJECT_REFERENCE
  ) {
    throw new Error(
      'Remote database scripts require the exact approved Staging project reference.',
    )
  }

  return primary
}

export function assertGenericPrismaMigrationTarget(
  env = process.env,
  args = process.argv,
) {
  const action = genericPrismaMigrationAction(args)

  if (!action) return null

  return assertScriptDatabaseTarget(env, {
    primaryVariable: 'DIRECT_URL',
    allowLocal: true,
    allowStaging: false,
  })
}

function genericPrismaMigrationAction(args) {
  const migrationIndex = args.indexOf('migrate')
  const action =
    migrationIndex >= 0 ? args[migrationIndex + 1] : undefined

  return PRISMA_MIGRATION_ACTIONS.has(action) ? action : null
}

export function preparePrismaCliDatabaseUrl(
  env = process.env,
  args = process.argv,
) {
  if (!genericPrismaMigrationAction(args)) return false

  if (
    typeof env.DIRECT_URL !== 'string'
    || !env.DIRECT_URL.trim()
  ) {
    throw new Error(
      'DIRECT_URL is required for Prisma CLI migration commands.',
    )
  }

  assertGenericPrismaMigrationTarget(env, args)

  const directUrl = normalizeDatabaseUrl(env.DIRECT_URL)

  if (!directUrl) {
    throw new Error(
      'DIRECT_URL is required for Prisma CLI migration commands.',
    )
  }

  env.DATABASE_URL = directUrl

  return true
}

export function createScriptPrismaClient({
  env = process.env,
  createClient,
  allowLocal = true,
  allowStaging = true,
} = {}) {
  assertScriptDatabaseTarget(env, {
    allowLocal,
    allowStaging,
  })

  if (typeof createClient !== 'function') {
    throw new Error('A Prisma client factory is required.')
  }

  const databaseUrl = normalizeDatabaseUrl(env.DATABASE_URL)

  if (!databaseUrl) {
    throw new Error('DATABASE_URL is required.')
  }

  env.DATABASE_URL = databaseUrl

  return createClient()
}

export function assertRuntimeDatabaseTarget(env = process.env) {
  const {
    NODE_ENV: nodeEnvironment,
    VERCEL_ENV: vercelEnvironment,
  } = env

  if (vercelEnvironment === undefined) {
    if (
      nodeEnvironment !== undefined
      && !['development', 'test'].includes(nodeEnvironment)
    ) {
      throw new Error(
        'VERCEL_ENV is required for non-local database target validation.',
      )
    }

    if (nodeEnvironment === 'development') {
      assertDevelopmentRuntimeDatabaseTarget(env)
    }

    return null
  }

  if (
    !['development', 'preview', 'production'].includes(vercelEnvironment)
  ) {
    throw new Error(
      'VERCEL_ENV is unknown; database target validation failed.',
    )
  }

  if (vercelEnvironment === 'development') {
    if (nodeEnvironment !== 'development') {
      throw new Error(
        'NODE_ENV must be development when VERCEL_ENV=development.',
      )
    }

    assertDevelopmentRuntimeDatabaseTarget(env)

    return null
  }

  if (nodeEnvironment !== 'production') {
    throw new Error(
      'NODE_ENV must be production when VERCEL_ENV is preview or production.',
    )
  }

  let expectedReference

  if (vercelEnvironment === 'preview') {
    if (
      env[PRODUCTION_PROJECT_REFERENCE_VARIABLE] !== undefined
    ) {
      throw new Error(
        `${PRODUCTION_PROJECT_REFERENCE_VARIABLE} must be configured only for Vercel Production.`,
      )
    }

    expectedReference = STAGING_PROJECT_REFERENCE
  } else {
    const productionReference =
      env[PRODUCTION_PROJECT_REFERENCE_VARIABLE]

    if (!productionReference) {
      throw new Error(
        `${PRODUCTION_PROJECT_REFERENCE_VARIABLE} is required for Vercel Production.`,
      )
    }

    if (!isSupabaseProjectReference(productionReference)) {
      throw new Error(
        `${PRODUCTION_PROJECT_REFERENCE_VARIABLE} must be a 20-character lowercase project reference.`,
      )
    }

    if (productionReference === STAGING_PROJECT_REFERENCE) {
      throw new Error(
        `${PRODUCTION_PROJECT_REFERENCE_VARIABLE} must not identify the Staging project.`,
      )
    }

    expectedReference = productionReference
  }

  assertUrlProjectReference(
    env.DATABASE_URL,
    'DATABASE_URL',
    expectedReference,
  )

  if (env.DIRECT_URL !== undefined) {
    assertUrlProjectReference(
      env.DIRECT_URL,
      'DIRECT_URL',
      expectedReference,
    )
  }

  return expectedReference
}

export function createRuntimeDatabaseClient({
  env = process.env,
  createClient,
}) {
  assertRuntimeDatabaseTarget(env)

  const databaseUrl = normalizeDatabaseUrl(env.DATABASE_URL)

  if (databaseUrl) {
    env.DATABASE_URL = databaseUrl
  }

  return databaseUrl ? createClient() : null
}
