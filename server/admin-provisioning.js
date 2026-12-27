import { z } from 'zod'
import { hashPassword, passwordSchema } from './password.js'
import { resolveSupabaseProjectReference } from './database-url.js'
import { STAGING_PROJECT_REFERENCE } from './database-target.js'

const adminCredentialsSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().email().max(254),
  password: passwordSchema,
}).strict()

const LOCAL_DATABASE_HOSTS = new Set(['127.0.0.1', '[::1]'])
const CONNECTION_IDENTITY_PARAMETERS = new Set([
  'dbname',
  'host',
  'hostaddr',
  'options',
  'port',
  'service',
  'servicefile',
])

export function getDevelopmentDatabaseTarget({ nodeEnv, databaseUrl }) {
  if (nodeEnv !== 'development') {
    throw new Error('Admin setup is available only when NODE_ENV=development.')
  }
  if (!databaseUrl) throw new Error('DATABASE_URL is required for admin setup.')

  let url
  try {
    url = new URL(databaseUrl)
  } catch {
    throw new Error('DATABASE_URL is not a valid PostgreSQL connection URL.')
  }
  if (!['postgres:', 'postgresql:'].includes(url.protocol)) {
    throw new Error('DATABASE_URL must use PostgreSQL.')
  }
  const host = url.hostname.toLowerCase()
  if (!LOCAL_DATABASE_HOSTS.has(host)) {
    throw new Error('Development Admin setup is local-only and requires a loopback PostgreSQL URL.')
  }
  if (url.hash || [...url.searchParams.keys()].some((parameter) =>
    CONNECTION_IDENTITY_PARAMETERS.has(parameter.toLowerCase()))) {
    throw new Error('DATABASE_URL must not override the local database connection target.')
  }

  const databaseName = decodeURIComponent(url.pathname.slice(1))
  if (!databaseName || databaseName.includes('/')) {
    throw new Error('DATABASE_URL must include a valid database name.')
  }
  return {
    databaseName,
    projectReference: null,
    host,
    port: url.port || '5432',
  }
}

export function getDevelopmentDatabaseName(options) {
  return getDevelopmentDatabaseTarget(options).databaseName
}

export function validateAdminSetupTarget({
  nodeEnv,
  databaseUrl,
  directUrl,
}) {
  const runtimeTarget = getDevelopmentDatabaseTarget({ nodeEnv, databaseUrl })
  const directTarget = getDevelopmentDatabaseTarget({
    nodeEnv,
    databaseUrl: directUrl || databaseUrl,
  })
  if (runtimeTarget.databaseName !== directTarget.databaseName
    || runtimeTarget.projectReference !== directTarget.projectReference
    || runtimeTarget.host !== directTarget.host
    || runtimeTarget.port !== directTarget.port) {
    throw new Error('Admin setup requires matching runtime and direct development database targets.')
  }
  return runtimeTarget
}

export function validateDevelopmentAdminSetupTarget({
  nodeEnv,
  vercelEnv,
  databaseUrl,
  directUrl,
}) {
  if (nodeEnv !== 'development') {
    throw new Error('Development Admin setup is available only when NODE_ENV=development.')
  }
  if (vercelEnv !== undefined && vercelEnv !== 'development') {
    throw new Error('Development Admin setup is available only in the Vercel Development environment.')
  }
  return validateAdminSetupTarget({
    nodeEnv,
    databaseUrl,
    directUrl,
  })
}

function getPreviewDatabaseTarget(databaseUrl, variableName) {
  let projectReference
  let databaseName
  try {
    projectReference = resolveSupabaseProjectReference(databaseUrl)
    databaseName = decodeURIComponent(new URL(databaseUrl).pathname.slice(1))
  } catch {
    throw new Error(`${variableName} must identify the approved Preview Staging database.`)
  }
  if (!databaseName || databaseName.includes('/')) {
    throw new Error(`${variableName} must identify the approved Preview Staging database.`)
  }
  return { databaseName, projectReference }
}

export function validatePreviewAdminSetupTarget({ nodeEnv, vercelEnv, databaseUrl, directUrl }) {
  if (vercelEnv !== 'preview') {
    throw new Error('Preview Admin setup is available only when VERCEL_ENV=preview.')
  }
  if (nodeEnv !== 'production') {
    throw new Error('Preview Admin setup requires NODE_ENV=production.')
  }
  if (typeof databaseUrl !== 'string' || !databaseUrl.trim()) {
    throw new Error('DATABASE_URL is required for Preview Admin setup.')
  }

  const runtimeTarget = getPreviewDatabaseTarget(databaseUrl, 'DATABASE_URL')
  if (runtimeTarget.projectReference !== STAGING_PROJECT_REFERENCE) {
    throw new Error('DATABASE_URL does not identify the approved Preview Staging project.')
  }

  let directTarget = runtimeTarget
  if (directUrl !== undefined) {
    if (typeof directUrl !== 'string' || !directUrl.trim()) {
      throw new Error('DIRECT_URL must identify the approved Preview Staging database.')
    }
    directTarget = getPreviewDatabaseTarget(directUrl, 'DIRECT_URL')
  }
  if (directTarget.projectReference !== STAGING_PROJECT_REFERENCE
    || runtimeTarget.databaseName !== directTarget.databaseName) {
    throw new Error('Preview Admin setup requires matching approved Staging runtime and direct database targets.')
  }
  return runtimeTarget
}

export function validateDevelopmentDatabaseConfirmation(databaseName, confirmation) {
  if (confirmation !== databaseName) {
    throw new Error('Database name confirmation did not match; no account was changed.')
  }
}

export async function provisionFirstAdmin(prisma, credentials) {
  const input = adminCredentialsSchema.parse(credentials)
  const email = input.email.toLowerCase()

  try {
    return await prisma.$transaction(async (tx) => {
      const existingAdminCount = await tx.user.count({ where: { role: 'admin' } })
      if (existingAdminCount > 0) return { created: false }

      const existingUser = await tx.user.findFirst({
        where: { email: { equals: email, mode: 'insensitive' } },
        select: { id: true },
      })
      if (existingUser) {
        const error = new Error('That email already belongs to an account; no account was changed.')
        error.code = 'ADMIN_SETUP_EMAIL_IN_USE'
        throw error
      }

      const user = await tx.user.create({
        data: {
          name: input.name,
          email,
          passwordHash: await hashPassword(input.password),
          role: 'admin',
        },
        select: { id: true, email: true, role: true },
      })
      return { created: true, user }
    }, { isolationLevel: 'Serializable' })
  } catch (error) {
    if (error.code === 'P2034') {
      throw new Error('Another admin setup changed the database concurrently; rerun setup to verify its result.')
    }
    if (error.code === 'P2002') {
      const duplicateEmailError = new Error('The account could not be created because that email is already in use.')
      duplicateEmailError.code = 'ADMIN_SETUP_EMAIL_IN_USE'
      throw duplicateEmailError
    }
    throw error
  }
}
