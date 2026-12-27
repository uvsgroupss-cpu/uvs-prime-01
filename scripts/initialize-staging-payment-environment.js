import { createInterface } from 'node:readline/promises'
import { pathToFileURL } from 'node:url'
import path from 'node:path'
import { normalizeDatabaseUrl } from '../server/database-url.js'
import { resolveStagingTarget, STAGING_PROJECT_REFERENCE } from './staging-migration-workflow.js'

export const INITIALIZE_CONFIRMATION = 'INITIALIZE UVS PRIME STAGING PAYMENT ENVIRONMENT AS TEST'

const MARKER_ID = 'primary'
const SUPPORTED_VERCEL_ENVIRONMENTS = new Set(['development', 'preview', 'production'])

function configuredEnvironment(value) {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

export function resolveStagingDatabaseUrl(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
    throw new Error('DIRECT_URL is required; no marker was written.')
  }

  let url
  let databaseName
  try {
    url = new URL(rawUrl.trim())
    if (!['postgres:', 'postgresql:'].includes(url.protocol)
      || !url.hostname
      || !url.username
      || !url.password
      || url.hash) {
      throw new Error()
    }

    decodeURIComponent(url.username)
    decodeURIComponent(url.password)
    databaseName = decodeURIComponent(url.pathname.slice(1))
    const identityParameters = new Set(['host', 'port', 'user', 'password', 'dbname', 'service'])
    if ([...url.searchParams.keys()]
      .some((parameter) => identityParameters.has(parameter.toLowerCase()))) {
      throw new Error()
    }
  } catch {
    throw new Error('DIRECT_URL must be a valid, unambiguous Staging PostgreSQL URL; no marker was written.')
  }

  if (!databaseName || databaseName.includes('/') || Array.from(databaseName).some((character) => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127)) {
    throw new Error('DIRECT_URL must identify one database; no marker was written.')
  }

  const isDirectHost = /^db\.[a-z0-9]{20}\.supabase\.co$/i.test(url.hostname)
  const isPoolerHost = /^[a-z0-9-]+\.pooler\.supabase\.com$/i.test(url.hostname)
  if ((!isDirectHost && !isPoolerHost)
    || (isDirectHost && url.port && url.port !== '5432')
    || (isPoolerHost && !['5432', '6543'].includes(url.port))) {
    throw new Error('DIRECT_URL must use an identifiable Supabase PostgreSQL endpoint; no marker was written.')
  }

  let target
  let normalizedUrl
  try {
    target = resolveStagingTarget(url.toString())
    normalizedUrl = normalizeDatabaseUrl(url.toString())
  } catch {
    throw new Error('DIRECT_URL must identify only the approved Staging project; no marker was written.')
  }
  if (target.projectReference !== STAGING_PROJECT_REFERENCE || !normalizedUrl) {
    throw new Error('DIRECT_URL must identify only the approved Staging project; no marker was written.')
  }

  return { projectReference: target.projectReference, databaseUrl: normalizedUrl }
}

function validateRuntimeEnvironment(vercelEnvironment) {
  if (vercelEnvironment !== undefined
    && (typeof vercelEnvironment !== 'string' || !vercelEnvironment.trim())) {
    throw new Error('VERCEL_ENV is unknown; no marker was written.')
  }
  const environment = configuredEnvironment(vercelEnvironment)
  if (environment === 'production') {
    throw new Error('VERCEL_ENV=production is not allowed; no marker was written.')
  }
  if (environment && !SUPPORTED_VERCEL_ENVIRONMENTS.has(environment)) {
    throw new Error('VERCEL_ENV is unknown; no marker was written.')
  }
}

function hasAmbiguousPaymentHistory({ attempts, razorpayEvents, ordersWithPaymentState }) {
  const ambiguousAttempt = attempts.some(({ provider, providerEnvironment }) => !(
    (provider === 'mock' && (providerEnvironment === null || providerEnvironment === undefined))
    || (provider === 'razorpay' && providerEnvironment === 'test')
  ))
  return ambiguousAttempt
    || razorpayEvents.some(({ providerEnvironment }) => providerEnvironment !== 'test')
    || ordersWithPaymentState > 0
}

async function initializeMissingTestMarker(client) {
  if (!client?.$transaction) {
    throw new Error('A database transaction client is required; no marker was written.')
  }

  return client.$transaction(async (tx) => {
    const [markers, attempts, razorpayEvents, ordersWithPaymentState] = await Promise.all([
      tx.paymentDataEnvironment.findMany({ select: { id: true, environment: true } }),
      tx.paymentAttempt.findMany({ select: { provider: true, providerEnvironment: true } }),
      tx.webhookEvent.findMany({
        where: { provider: 'razorpay' },
        select: { providerEnvironment: true },
      }),
      tx.order.count({
        where: {
          OR: [
            { razorpayOrderId: { not: null } },
            { razorpayPaymentId: { not: null } },
            {
              paymentMethod: 'online',
              paymentStatus: { not: 'pending' },
            },
          ],
        },
      }),
    ])

    const primaryMarker = markers.find(({ id }) => id === MARKER_ID)
    if (markers.length > (primaryMarker ? 1 : 0)) {
      throw new Error('Existing payment environment markers conflict; no marker was written.')
    }
    if (primaryMarker && primaryMarker.environment !== 'test') {
      throw new Error('The primary payment environment marker is not Test; no marker was written.')
    }
    if (hasAmbiguousPaymentHistory({ attempts, razorpayEvents, ordersWithPaymentState })) {
      throw new Error('Payment history is ambiguous; no marker was written.')
    }
    if (primaryMarker) return 'already-initialized'

    await tx.paymentDataEnvironment.create({
      data: { id: MARKER_ID, environment: 'test' },
    })
    return 'initialized'
  }, { isolationLevel: 'Serializable' })
}

async function createPrismaClient(databaseUrl) {
  const { PrismaClient } = await import('@prisma/client')
  return new PrismaClient({ datasources: { db: { url: databaseUrl } }, log: [] })
}

export async function runStagingPaymentEnvironmentInitializer({
  rawUrl = process.env.DIRECT_URL,
  vercelEnvironment = process.env.VERCEL_ENV,
  confirm,
  createClient = createPrismaClient,
} = {}) {
  validateRuntimeEnvironment(vercelEnvironment)
  const target = resolveStagingDatabaseUrl(rawUrl)
  if (target.projectReference !== STAGING_PROJECT_REFERENCE) {
    throw new Error('DIRECT_URL must identify only the approved Staging project; no marker was written.')
  }
  if (typeof confirm !== 'function') {
    throw new Error('Interactive project and action confirmations are required; no marker was written.')
  }

  const projectConfirmed = await confirm(
    `Type "${STAGING_PROJECT_REFERENCE}" to confirm the Supabase Staging project: `,
    STAGING_PROJECT_REFERENCE,
  )
  if (!projectConfirmed) {
    throw new Error('Staging project confirmation did not match; no marker was written.')
  }
  const actionConfirmed = await confirm(
    `Type "${INITIALIZE_CONFIRMATION}" to create the missing test marker: `,
    INITIALIZE_CONFIRMATION,
  )
  if (!actionConfirmed) {
    throw new Error('Initialization action confirmation did not match; no marker was written.')
  }

  const client = await createClient(target.databaseUrl)
  try {
    return await initializeMissingTestMarker(client)
  } finally {
    await client?.$disconnect?.()
  }
}

async function main() {
  const prompt = createInterface({ input: process.stdin, output: process.stdout })
  try {
    const result = await runStagingPaymentEnvironmentInitializer({
      confirm: async (message, expected) => (await prompt.question(message)) === expected,
    })
    console.log(result === 'initialized'
      ? 'Staging payment environment marker initialized as Test.'
      : 'The primary Staging payment environment marker is already Test; no change was made.')
  } catch (error) {
    const message = error instanceof Error
      && /^(DIRECT_URL|VERCEL_ENV|The primary payment|Existing payment|Payment history|Staging project|Initialization action|Interactive project|A database transaction)/.test(error.message)
      ? error.message
      : 'An unexpected failure occurred; connection details were withheld. Inspect the marker read-only before retrying.'
    console.error(`Staging payment environment initialization stopped: ${message}`)
    process.exitCode = 1
  } finally {
    prompt.close()
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  void main()
}
