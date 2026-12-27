const SUPABASE_PROJECT_REFERENCE = /^[a-z0-9]{20}$/
const DIRECT_DATABASE_HOST = /^db\.([a-z0-9]{20})\.supabase\.co$/i
const SUPABASE_POOLER_HOST = /^[a-z0-9-]+\.pooler\.supabase\.com$/i
const POOLER_USERNAME = /^postgres\.([a-z0-9]{20})$/i
const IDENTITY_PARAMETERS = new Set([
  'dbname',
  'host',
  'hostaddr',
  'password',
  'port',
  'service',
  'user',
])

function projectReferenceError(code) {
  const error = new Error('Database URL does not identify an unambiguous Supabase PostgreSQL project.')
  error.code = code
  return error
}

export function isSupabaseProjectReference(value) {
  return typeof value === 'string' && SUPABASE_PROJECT_REFERENCE.test(value)
}

export function resolveSupabaseProjectReference(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
    throw projectReferenceError('SUPABASE_URL_MISSING_OR_INVALID')
  }

  let url
  try {
    url = new URL(rawUrl.trim())
  } catch {
    throw projectReferenceError('SUPABASE_URL_MISSING_OR_INVALID')
  }

  if (!['postgres:', 'postgresql:'].includes(url.protocol)) {
    throw projectReferenceError('SUPABASE_URL_INVALID_PROTOCOL')
  }

  if (!url.hostname || !url.username || !url.pathname.slice(1) || url.hash
    || [...url.searchParams.keys()].some((parameter) => IDENTITY_PARAMETERS.has(parameter.toLowerCase()))) {
    throw projectReferenceError('SUPABASE_URL_INVALID_IDENTITY')
  }

  let username
  try {
    username = decodeURIComponent(url.username)
    decodeURIComponent(url.password)
    const databaseName = decodeURIComponent(url.pathname.slice(1))
    if (!databaseName || databaseName.includes('/')) {
      throw new Error()
    }
  } catch {
    throw projectReferenceError('SUPABASE_URL_INVALID_IDENTITY')
  }

  const directReference = url.hostname.match(DIRECT_DATABASE_HOST)?.[1]?.toLowerCase()
  const usernameReference = username.match(POOLER_USERNAME)?.[1]?.toLowerCase()
  const isPoolerHost = SUPABASE_POOLER_HOST.test(url.hostname)

  if (directReference && usernameReference && directReference !== usernameReference) {
    throw projectReferenceError('SUPABASE_URL_CONFLICTING_PROJECTS')
  }

  const projectReference = directReference || (isPoolerHost ? usernameReference : null)
  if (!projectReference) {
    throw projectReferenceError('SUPABASE_URL_UNIDENTIFIABLE_PROJECT')
  }
  return projectReference
}

export function normalizeDatabaseUrl(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return undefined
  let url
  try {
    url = new URL(raw.trim())
  } catch {
    return raw.trim()
  }
  if (!['postgres:', 'postgresql:'].includes(url.protocol)) return raw.trim()

  url.password = decodeURIComponent(url.password)
  const transactionPool = url.port === '6543' || url.searchParams.get('pgbouncer') === 'true'
  if (transactionPool) {
    url.searchParams.set('pgbouncer', 'true')
    if (!url.searchParams.has('connection_limit')) url.searchParams.set('connection_limit', '1')
  }
  return url.toString()
}
