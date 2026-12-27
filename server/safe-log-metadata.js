const SAFE_ERROR_CODE = /^[A-Za-z0-9_]{1,80}$/
const PRISMA_CONNECTION_ERROR_CODE = /^P10(?:0[0-9]|1[0-7])$/
const ADDITIONAL_DATABASE_ERROR_CODES = new Set(['P2024', 'P2028', 'P2037'])
const SAFE_META_IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_$.-]{0,79}$/
const SAFE_CONTEXT_VALUE = /^[A-Za-z0-9_.:/ -]{1,160}$/
const SAFE_REQUEST_ID = /^[A-Za-z0-9_-]{1,80}$/
const SAFE_ERROR_CLASS = /^[A-Za-z][A-Za-z0-9]{0,79}$/
const SAFE_CART_TIMING_STAGES = new Set([
  'cart.user-lock',
  'cart.product-lookup',
  'cart.cart-upsert',
  'cart.item-lookup',
  'cart.item-write',
  'cart.inactive-cleanup',
  'cart.cart-load',
])
const SAFE_AUTH_STAGES = new Set([
  'input-validation',
  'user-lookup',
  'password-comparison',
  'token-signing',
  'session-creation-write',
  'response-handling',
])
const SAFE_DASHBOARD_OPERATIONS = new Set([
  'dashboard.products.total',
  'dashboard.products.active',
  'dashboard.orders.total',
  'dashboard.orders.pending',
  'dashboard.customers.total',
  'dashboard.products.low-stock-count',
  'dashboard.revenue.total',
  'dashboard.revenue.today',
  'dashboard.orders.today',
  'dashboard.orders.recent',
  'dashboard.products.low-stock-list',
])
const SAFE_DASHBOARD_ERROR_CLASSES = new Set([
  'Error',
  'TypeError',
  'RangeError',
  'SyntaxError',
  'PrismaClientKnownRequestError',
  'PrismaClientUnknownRequestError',
  'PrismaClientInitializationError',
  'PrismaClientValidationError',
  'PrismaClientRustPanicError',
])
const SAFE_DASHBOARD_STACK_FILES = new Set([
  'server/controllers/admin-analytics.controller.js',
])

function prismaErrorCode(error) {
  for (const candidate of [error?.code, error?.errorCode]) {
    if (typeof candidate === 'string' && SAFE_ERROR_CODE.test(candidate)) return candidate
  }
  return undefined
}

export function isPrismaDatabaseError(error) {
  if (!error || typeof error !== 'object') return false
  const code = prismaErrorCode(error)
  return error.name === 'PrismaClientInitializationError'
    || PRISMA_CONNECTION_ERROR_CODE.test(code || '')
    || ADDITIONAL_DATABASE_ERROR_CODES.has(code)
}

function classifyDatabaseMessage(message) {
  if (typeof message !== 'string') return undefined
  if (/timed?\s*out|timeout|expired/i.test(message)) return 'timeout'
  if (/transaction.{0,40}(?:closed|not found)|(?:closed|not found).{0,40}transaction/i.test(message)) {
    return 'transaction-closed'
  }
  if (/authentication|password authentication/i.test(message)) return 'authentication'
  if (/\b(?:tls|ssl)\b/i.test(message)) return 'tls'
  if (/connection|could not reach|can't reach|unreachable/i.test(message)) return 'connection'
  return undefined
}

function safePrismaMessage(error, code, meta) {
  const messageCategory = classifyDatabaseMessage(error.message)
    || classifyDatabaseMessage(meta?.error)
    || classifyDatabaseMessage(meta?.database_error)

  if (code === 'P2028') {
    if (messageCategory === 'timeout') return 'Interactive transaction timed out or expired.'
    if (messageCategory === 'transaction-closed') return 'Interactive transaction was closed before completion.'
    return 'Prisma transaction API error.'
  }
  if (code === 'P1000' || messageCategory === 'authentication') return 'Database authentication failed.'
  if (code === 'P1001' || messageCategory === 'connection') return 'Database server connection failed.'
  if (code === 'P1002' || messageCategory === 'timeout') return 'Database connection timed out.'
  if (code === 'P1011' || messageCategory === 'tls') return 'Database TLS connection failed.'
  if (code === 'P1017') return 'Database server closed the connection.'
  if (code === 'P2024') return 'Database connection pool timed out.'
  if (code === 'P2037') return 'Database connection limit reached.'
  if (error.name === 'PrismaClientInitializationError') return 'Prisma client initialization failed.'
  return 'Prisma database operation failed.'
}

function safePrismaMeta(meta) {
  if (!meta || typeof meta !== 'object' || Array.isArray(meta)) return {}

  const result = {}
  for (const key of ['modelName', 'field_name', 'constraint', 'table', 'column', 'column_name', 'database_name', 'schema']) {
    const value = meta[key]
    if (typeof value === 'string' && SAFE_META_IDENTIFIER.test(value)) result[key] = value
  }

  if (typeof meta.code === 'string' && SAFE_ERROR_CODE.test(meta.code)) result.code = meta.code
  if (typeof meta.clientVersion === 'string' && /^\d+\.\d+\.\d+(?:[-+][A-Za-z0-9.-]+)?$/.test(meta.clientVersion)) {
    result.clientVersion = meta.clientVersion
  }

  for (const key of ['timeout', 'maxWait', 'duration']) {
    const value = meta[key]
    if (Number.isSafeInteger(value) && value >= 0 && value <= 600000) result[key] = value
  }

  if (Array.isArray(meta.target)) {
    const target = meta.target
      .filter((value) => typeof value === 'string' && SAFE_META_IDENTIFIER.test(value))
      .slice(0, 8)
    if (target.length) result.target = target
  } else if (typeof meta.target === 'string' && SAFE_META_IDENTIFIER.test(meta.target)) {
    result.target = meta.target
  }

  const errorCategory = classifyDatabaseMessage(meta.error)
    || classifyDatabaseMessage(meta.database_error)
  if (errorCategory) result.errorCategory = errorCategory

  return result
}

function safeStackLocations(stack) {
  if (typeof stack !== 'string') return []

  const locations = []
  for (const line of stack.split('\n')) {
    const frame = line.match(/^\s*at\s+(?:.*?\s+\()?(.+?):(\d+):(\d+)\)?$/)
    if (!frame) continue

    const path = frame[1].replace(/^file:\/+/, '').replace(/\\/g, '/')
    const serverIndex = path.lastIndexOf('/server/')
    const prismaIndex = path.lastIndexOf('/node_modules/@prisma/client/')
    let relativePath
    if (serverIndex >= 0) relativePath = path.slice(serverIndex + 1)
    else if (prismaIndex >= 0) relativePath = path.slice(prismaIndex + 1)
    else if (path.startsWith('server/')) relativePath = path
    else if (path.startsWith('node_modules/@prisma/client/')) relativePath = path
    if (!relativePath || !/^[A-Za-z0-9_./@-]+$/.test(relativePath)) continue

    const location = `${relativePath}:${frame[2]}:${frame[3]}`
    if (!locations.includes(location)) locations.push(location)
    if (locations.length === 5) break
  }
  return locations
}

function safeServerStackLocation(stack) {
  return safeStackLocations(stack).find((location) => location.startsWith('server/'))
}

function safeDashboardStackLocation(stack) {
  if (typeof stack !== 'string') return undefined

  for (const line of stack.split('\n')) {
    const frame = line.match(/^\s*at\s+(?:.*?\s+\()?(.+?):(\d+):(\d+)\)?$/)
    if (!frame || !SAFE_DASHBOARD_STACK_FILES.has(frame[1])) continue
    return `${frame[1]}:${frame[2]}:${frame[3]}`
  }
  return undefined
}

export function safeAuthFailureMetadata(error, { requestId, stage } = {}) {
  const errorName = typeof error?.name === 'string' ? error.name : error?.constructor?.name
  const errorClass = typeof errorName === 'string' && SAFE_ERROR_CLASS.test(errorName)
    ? errorName
    : 'Error'
  const metadata = {
    requestId: typeof requestId === 'string' && SAFE_REQUEST_ID.test(requestId) ? requestId : 'unavailable',
    stage: SAFE_AUTH_STAGES.has(stage) ? stage : 'unknown',
    errorClass,
  }
  const code = prismaErrorCode(error)
  if (typeof code === 'string' && /^P\d{4}$/.test(code)) metadata.prismaErrorCode = code

  const stackLocation = safeServerStackLocation(error?.stack)
  if (stackLocation) metadata.stackLocation = stackLocation
  return metadata
}

export function safeDashboardQueryErrorMetadata(error, { operation, requestId } = {}) {
  const errorName = typeof error?.name === 'string' ? error.name : error?.constructor?.name
  const metadata = {
    operation: SAFE_DASHBOARD_OPERATIONS.has(operation) ? operation : 'unknown',
    errorClass: SAFE_DASHBOARD_ERROR_CLASSES.has(errorName) ? errorName : 'Error',
  }
  const code = prismaErrorCode(error)
  if (typeof code === 'string' && /^P\d{4}$/.test(code)) metadata.prismaErrorCode = code

  const stackLocation = safeDashboardStackLocation(error?.stack)
  if (stackLocation) metadata.stackLocation = stackLocation
  metadata.requestId = typeof requestId === 'string' && SAFE_REQUEST_ID.test(requestId) ? requestId : 'unavailable'
  return metadata
}

export function safeErrorMetadata(error, context = {}) {
  const metadata = {}
  if (!error || typeof error !== 'object') return metadata

  const code = prismaErrorCode(error)
  if (code) metadata.errorCode = code
  if (Number.isInteger(error.status) && error.status >= 400 && error.status < 600) {
    metadata.status = error.status
  }

  if (isPrismaDatabaseError(error)) {
    metadata.safeMessage = safePrismaMessage(error, code, error.meta)
    metadata.prismaMeta = safePrismaMeta(error.meta)
    metadata.stackLocation = safeStackLocations(error.stack)
    const transactionTiming = context.transactionTiming
    if (Number.isSafeInteger(transactionTiming?.durationMs)
      && transactionTiming.durationMs >= 0
      && transactionTiming.durationMs <= 600_000) {
      metadata.transactionDurationMs = transactionTiming.durationMs
    }
    if (Array.isArray(transactionTiming?.stages)) {
      const stages = transactionTiming.stages
        .filter((entry) => SAFE_CART_TIMING_STAGES.has(entry?.name)
          && Number.isSafeInteger(entry.durationMs)
          && entry.durationMs >= 0
          && entry.durationMs <= 600_000)
        .slice(0, SAFE_CART_TIMING_STAGES.size)
        .map(({ name, durationMs }) => ({ name, durationMs }))
      if (stages.length) metadata.transactionStages = stages
    }
    if (typeof context.operation === 'string' && SAFE_CONTEXT_VALUE.test(context.operation)) {
      metadata.operation = context.operation
    }
    if (typeof context.requestId === 'string' && SAFE_REQUEST_ID.test(context.requestId)) {
      metadata.requestId = context.requestId
    }
  }

  return metadata
}
