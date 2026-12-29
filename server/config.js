import { isKnownVercelEnvironment, resolveRazorpayEnvironment } from './payment-environment.js'

const DEFAULT_FRONTEND_URLS = ['http://localhost:5173']
const GOOGLE_WEB_CLIENT_ID = /^[0-9]+-[A-Za-z0-9_-]+\.apps\.googleusercontent\.com$/
const BUCKET_NAME = /^[a-z0-9][a-z0-9._-]{0,62}$/i
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])

export class ConfigurationError extends Error {
  constructor(issues) {
    const fields = [...new Set(issues.map(({ field }) => field))]
    super(`Invalid server configuration: ${fields.join(', ')}. Check the named variables without sharing their values.`)
    this.name = 'ConfigurationError'
    this.issues = issues.map(({ field, message }) => ({ field, message }))
  }
}

function readValue(env, field) {
  const value = env[field]
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

function addIssue(issues, field, message) {
  issues.push({ field, message })
}

const SAFE_RAZORPAY_ISSUE_REASONS = new Map([
  ['is required when PAYMENT_MODE=razorpay.', 'required'],
  ['must be test or live.', 'invalid_environment'],
  ['must be test in Vercel preview.', 'preview_environment_mismatch'],
  ['does not match the configured deployment environment.', 'deployment_environment_mismatch'],
])

export function buildSafeRazorpayStartupDiagnostic(env, issues) {
  const rawEnvironment = env.RAZORPAY_ENV
  const normalizedEnvironment = readValue(env, 'RAZORPAY_ENV')
  const vercelEnvironment = readValue(env, 'VERCEL_ENV')
  const rawNodeEnvironment = readValue(env, 'NODE_ENV')
  const validNodeEnvironments = ['development', 'test', 'staging', 'production']
  const nodeEnvironment = rawNodeEnvironment === undefined
    ? 'development'
    : validNodeEnvironments.includes(rawNodeEnvironment) ? rawNodeEnvironment : undefined
  const resolvedEnvironment = resolveRazorpayEnvironment({
    ...env,
    NODE_ENV: nodeEnvironment,
  })

  return {
    razorpayEnvExists: rawEnvironment !== undefined,
    razorpayEnvEmptyOrWhitespaceOnly: typeof rawEnvironment === 'string'
      && rawEnvironment.trim() === '',
    razorpayEnvRecognizedAsTest: normalizedEnvironment === 'test',
    vercelEnvIsPreview: vercelEnvironment === 'preview',
    nodeEnvIsProduction: rawNodeEnvironment === 'production',
    resolvedPaymentEnvironmentMatchesExpectedPreviewTest: vercelEnvironment === 'preview'
      && resolvedEnvironment === 'test'
      && normalizedEnvironment === 'test',
    failingConfiguration: issues
      .filter(({ field }) => field === 'RAZORPAY_ENV')
      .map(({ message }) => ({
        field: 'RAZORPAY_ENV',
        reason: SAFE_RAZORPAY_ISSUE_REASONS.get(message) || 'validation_failed',
      })),
  }
}

function parseEnum(env, field, allowed, fallback, issues) {
  const value = readValue(env, field) || fallback
  if (value === undefined) return undefined
  if (!allowed.includes(value)) {
    addIssue(issues, field, `must be one of: ${allowed.join(', ')}.`)
    return undefined
  }
  return value
}

function parseInteger(env, field, fallback, { minimum = 1, maximum = Number.MAX_SAFE_INTEGER } = {}, issues) {
  const rawValue = readValue(env, field)
  if (rawValue === undefined) return fallback
  if (!/^\d+$/.test(rawValue)) {
    addIssue(issues, field, 'must be a whole number.')
    return fallback
  }
  const value = Number(rawValue)
  if (!Number.isSafeInteger(value) || value < minimum || value > maximum) {
    addIssue(issues, field, `must be between ${minimum} and ${maximum}.`)
    return fallback
  }
  return value
}

function parseBoolean(env, field, fallback, issues) {
  const value = readValue(env, field)?.toLowerCase()
  if (value === undefined) return fallback
  if (value === 'true') return true
  if (value === 'false') return false
  addIssue(issues, field, 'must be true or false.')
  return fallback
}

function resolveProcessRole(env, nodeEnv, issues) {
  const configuredRole = readValue(env, 'UVS_PROCESS_ROLE')
  const legacyJobsEnabled = parseBoolean(env, 'BACKGROUND_JOBS_ENABLED', undefined, issues)
  let processRole = configuredRole

  if (!processRole && nodeEnv !== 'production') {
    processRole = legacyJobsEnabled ? 'combined' : 'api'
  }
  if (!processRole && nodeEnv === 'production') {
    addIssue(issues, 'UVS_PROCESS_ROLE', 'is required in production.')
  }

  const validRole = parseEnum(
    { UVS_PROCESS_ROLE: processRole },
    'UVS_PROCESS_ROLE',
    ['api', 'worker', 'combined'],
    undefined,
    issues,
  )
  const periodicJobsEnabled = validRole === 'worker' || validRole === 'combined'

  if (legacyJobsEnabled !== undefined && validRole && legacyJobsEnabled !== periodicJobsEnabled) {
    addIssue(issues, 'BACKGROUND_JOBS_ENABLED', `must match UVS_PROCESS_ROLE=${validRole}, or be removed.`)
  }
  if (nodeEnv === 'production' && validRole === 'combined' && legacyJobsEnabled === false) {
    addIssue(issues, 'BACKGROUND_JOBS_ENABLED', 'must be true for the legacy combined production role.')
  }

  return { processRole: validRole, periodicJobsEnabled }
}

function runtimeNumber(env, field, fallback) {
  return Number(env[field]) || fallback
}

function parseNonNegativeNumber(env, field, fallback, issues) {
  const rawValue = readValue(env, field)
  if (rawValue === undefined) return fallback
  const value = Number(rawValue)
  if (!Number.isFinite(value) || value < 0) {
    addIssue(issues, field, 'must be a non-negative number.')
    return fallback
  }
  return value
}

function parseClampedLimit(env, field, fallback, maximum, issues) {
  const rawValue = env[field]
  if (typeof rawValue !== 'string' || rawValue.trim() === '') return fallback
  const value = Number(rawValue)
  if (!Number.isSafeInteger(value) || value <= 0) {
    addIssue(issues, field, 'must be a positive integer.')
    return fallback
  }
  return Math.min(value, maximum)
}

function optionalUrl(value, field, options) {
  const issues = []
  const url = parseUrl(value, field, issues, options)
  return url?.href
}

function parseUrl(value, field, issues, {
  protocols = ['https:'],
  allowLocalHttp = false,
  allowCredentials = false,
  originOnly = false,
} = {}) {
  if (!value) return undefined
  let url
  try {
    url = new URL(value)
  } catch {
    addIssue(issues, field, 'must be a valid absolute URL.')
    return undefined
  }
  const localHttp = allowLocalHttp
    && url.protocol === 'http:'
    && LOCAL_HOSTS.has(url.hostname)
  if ((!protocols.includes(url.protocol) && !localHttp)
    || (!allowCredentials && (url.username || url.password))
    || (originOnly && (url.pathname !== '/' || url.search || url.hash))) {
    addIssue(issues, field, 'must use an allowed URL without credentials.')
    return undefined
  }
  return url
}

function parseDatabaseUrl(env, field, issues) {
  const value = readValue(env, field)
  if (!value) return undefined
  const url = parseUrl(value, field, issues, {
    protocols: ['postgres:', 'postgresql:'],
    allowCredentials: true,
  })
  if (url && (!url.hostname || !url.pathname.slice(1))) {
    addIssue(issues, field, 'must include a PostgreSQL host and database name.')
    return undefined
  }
  return value
}

function parseEmail(value, field, issues) {
  if (!value) return undefined
  if (/[\r\n]/.test(value) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
    addIssue(issues, field, 'must be a valid email address.')
    return undefined
  }
  return value
}

function parseFrontendUrls(env, nodeEnv, processRole, issues) {
  const configured = readValue(env, 'FRONTEND_URL')
  if (nodeEnv === 'production' && processRole === 'api' && !configured) {
    addIssue(issues, 'FRONTEND_URL', 'must be explicitly configured in production.')
  }
  const origins = configured
    ? configured.split(',').map((origin) => origin.trim())
    : nodeEnv === 'production' ? [] : DEFAULT_FRONTEND_URLS
  const productionLike = nodeEnv === 'production' || nodeEnv === 'staging'
  const validOrigins = []
  for (const origin of origins) {
    if (!origin) {
      addIssue(issues, 'FRONTEND_URL', 'must not contain an empty origin.')
      continue
    }
    const parsedOrigin = parseUrl(origin, 'FRONTEND_URL', issues, {
      protocols: productionLike ? ['https:'] : ['https:', 'http:'],
      allowLocalHttp: nodeEnv === 'staging',
      originOnly: true,
    })
    if (parsedOrigin) validOrigins.push(parsedOrigin.origin)
  }
  return validOrigins
}

function validateRazorpay(env, nodeEnv, mode, processRole, issues) {
  const expirySeconds = Math.min(3600, Math.max(900, runtimeNumber(env, 'RAZORPAY_ORDER_EXPIRY_SECONDS', 1800)))
  const environment = readValue(env, 'RAZORPAY_ENV')
  const captureMode = readValue(env, 'RAZORPAY_CAPTURE_MODE')
  const credentials = {
    test: {
      keyId: readValue(env, 'RAZORPAY_TEST_KEY_ID'),
      keySecret: readValue(env, 'RAZORPAY_TEST_KEY_SECRET'),
      webhookSecret: readValue(env, 'RAZORPAY_TEST_WEBHOOK_SECRET'),
    },
    live: {
      keyId: readValue(env, 'RAZORPAY_LIVE_KEY_ID'),
      keySecret: readValue(env, 'RAZORPAY_LIVE_KEY_SECRET'),
      webhookSecret: readValue(env, 'RAZORPAY_LIVE_WEBHOOK_SECRET'),
    },
  }
  const legacyFields = ['RAZORPAY_KEY_ID', 'RAZORPAY_KEY_SECRET', 'RAZORPAY_WEBHOOK_SECRET']
  const legacyConfigured = legacyFields.filter((field) => readValue(env, field))
  const vercelEnvironment = readValue(env, 'VERCEL_ENV')

  if (vercelEnvironment === 'production' || vercelEnvironment === 'preview') {
    const forbiddenEnvironment = vercelEnvironment === 'production' ? 'test' : 'live'
    for (const [name, value] of Object.entries(credentials[forbiddenEnvironment])) {
      if (value) {
        const suffix = name === 'keyId' ? 'KEY_ID' : name === 'keySecret' ? 'KEY_SECRET' : 'WEBHOOK_SECRET'
        addIssue(
          issues,
          `RAZORPAY_${forbiddenEnvironment.toUpperCase()}_${suffix}`,
          `must be blank in Vercel ${vercelEnvironment}.`,
        )
      }
    }
    for (const field of legacyConfigured) {
      addIssue(issues, field, `legacy Razorpay credentials are not supported in Vercel ${vercelEnvironment}.`)
    }
    const expectedEnvironment = vercelEnvironment === 'production' ? 'live' : 'test'
    if (environment && environment !== expectedEnvironment) {
      addIssue(issues, 'RAZORPAY_ENV', `must be ${expectedEnvironment} in Vercel ${vercelEnvironment}.`)
    }
    if (vercelEnvironment === 'production' && mode === 'mock') {
      addIssue(issues, 'PAYMENT_MODE', 'mock payments are not allowed in Vercel production.')
    }
  }

  if (processRole === 'worker') {
    return {
      mode,
      environment: undefined,
      captureMode: undefined,
      credentials: {
        test: { keyId: undefined, keySecret: undefined, webhookSecret: undefined },
        live: { keyId: undefined, keySecret: undefined, webhookSecret: undefined },
      },
      orderExpirySeconds: expirySeconds,
    }
  }

  if (mode === 'razorpay') {
    const expectedEnvironment = resolveRazorpayEnvironment({ ...env, NODE_ENV: nodeEnv })
    if (!readValue(env, 'NODE_ENV')) {
      addIssue(issues, 'NODE_ENV', 'must be explicitly set when Razorpay is selected.')
    }
    if (!environment) addIssue(issues, 'RAZORPAY_ENV', 'is required when PAYMENT_MODE=razorpay.')
    else if (!['test', 'live'].includes(environment)) addIssue(issues, 'RAZORPAY_ENV', 'must be test or live.')
    else if (!expectedEnvironment || environment !== expectedEnvironment) {
      addIssue(issues, 'RAZORPAY_ENV', 'does not match the configured deployment environment.')
    }
    if (!captureMode) addIssue(issues, 'RAZORPAY_CAPTURE_MODE', 'is required when PAYMENT_MODE=razorpay.')
    else if (!['automatic', 'manual'].includes(captureMode)) {
      addIssue(issues, 'RAZORPAY_CAPTURE_MODE', 'must be automatic or manual.')
    }
    if (['test', 'live'].includes(environment)) {
      const expectedKeyPrefix = environment === 'test' ? 'rzp_test_' : 'rzp_live_'
      for (const [name, value] of Object.entries(credentials[environment])) {
        const suffix = name === 'keyId' ? 'KEY_ID' : name === 'keySecret' ? 'KEY_SECRET' : 'WEBHOOK_SECRET'
        const field = `RAZORPAY_${environment.toUpperCase()}_${suffix}`
        if (!value) {
          addIssue(issues, field, 'is required for the selected Razorpay environment.')
        } else if (name === 'keyId'
          && (!value.startsWith(expectedKeyPrefix) || value.length === expectedKeyPrefix.length)) {
          addIssue(issues, field, 'must use a Key ID for the selected Razorpay environment.')
        } else if (name === 'webhookSecret' && /^https?:\/\//i.test(value)) {
          addIssue(issues, field, 'must be the Razorpay webhook signing secret, not the webhook endpoint URL.')
        }
      }
      const inactiveEnvironment = environment === 'test' ? 'live' : 'test'
      for (const [name, value] of Object.entries(credentials[inactiveEnvironment])) {
        if (value) {
          const suffix = name === 'keyId' ? 'KEY_ID' : name === 'keySecret' ? 'KEY_SECRET' : 'WEBHOOK_SECRET'
          addIssue(issues, `RAZORPAY_${inactiveEnvironment.toUpperCase()}_${suffix}`, 'must be blank when the other Razorpay environment is selected.')
        }
      }
    }
    if (legacyConfigured.length) {
      for (const field of legacyConfigured) addIssue(issues, field, 'legacy Razorpay credentials are not supported.')
    }
  }

  return {
    mode,
    environment: ['test', 'live'].includes(environment) ? environment : undefined,
    captureMode: ['automatic', 'manual'].includes(captureMode) ? captureMode : undefined,
    credentials,
    orderExpirySeconds: expirySeconds,
  }
}

function validateShiprocket(env, mode, processRole, issues) {
  const token = readValue(env, 'SHIPROCKET_TOKEN')
  const email = readValue(env, 'SHIPROCKET_EMAIL')
  const password = readValue(env, 'SHIPROCKET_PASSWORD')
  const pickupLocation = readValue(env, 'SHIPROCKET_PICKUP_LOCATION')
  const pickupPincode = readValue(env, 'SHIPROCKET_PICKUP_PINCODE')
  const webhookToken = processRole === 'worker' ? undefined : readValue(env, 'SHIPROCKET_WEBHOOK_TOKEN')
  const apiUrl = (env.SHIPROCKET_API_URL || 'https://apiv2.shiprocket.in/v1/external').replace(/\/+$/, '')
  const mockUnserviceablePincodes = (readValue(env, 'MOCK_SHIPPING_UNSERVICEABLE_PINCODES') || '')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean)
  if (mode === 'shiprocket') parseUrl(apiUrl, 'SHIPROCKET_API_URL', issues, { protocols: ['https:'] })
  if (mode === 'mock' && mockUnserviceablePincodes.some((pincode) => !/^\d{6}$/.test(pincode))) {
    addIssue(issues, 'MOCK_SHIPPING_UNSERVICEABLE_PINCODES', 'must be a comma-separated list of six-digit PIN codes.')
  }

  if (mode === 'shiprocket') {
    if (!token && !(email && password)) {
      addIssue(issues, 'SHIPROCKET_TOKEN', 'or both SHIPROCKET_EMAIL and SHIPROCKET_PASSWORD are required when SHIPPING_MODE=shiprocket.')
    }
    if (Boolean(email) !== Boolean(password) && !token) {
      addIssue(issues, email ? 'SHIPROCKET_PASSWORD' : 'SHIPROCKET_EMAIL', 'must be configured with the other account credential or use SHIPROCKET_TOKEN.')
    }
    if (!pickupLocation) addIssue(issues, 'SHIPROCKET_PICKUP_LOCATION', 'is required when SHIPPING_MODE=shiprocket.')
    if (!pickupPincode) addIssue(issues, 'SHIPROCKET_PICKUP_PINCODE', 'is required when SHIPPING_MODE=shiprocket.')
    else if (!/^\d{6}$/.test(pickupPincode)) addIssue(issues, 'SHIPROCKET_PICKUP_PINCODE', 'must contain six digits.')
    if (processRole !== 'worker' && !webhookToken) {
      addIssue(issues, 'SHIPROCKET_WEBHOOK_TOKEN', 'is required when SHIPPING_MODE=shiprocket.')
    }
  }

  return {
    mode,
    token,
    email,
    password,
    apiUrl,
    pickupLocation,
    pickupPincode,
    webhookToken,
    mockUnserviceablePincodes,
    timeoutMs: 15_000,
    defaultWeightKg: Math.max(0.1, runtimeNumber(env, 'SHIPROCKET_DEFAULT_WEIGHT_KG', 0.5)),
    packageLengthCm: runtimeNumber(env, 'SHIPROCKET_PACKAGE_LENGTH_CM', 20),
    packageBreadthCm: runtimeNumber(env, 'SHIPROCKET_PACKAGE_BREADTH_CM', 15),
    packageHeightCm: runtimeNumber(env, 'SHIPROCKET_PACKAGE_HEIGHT_CM', 10),
    channelId: readValue(env, 'SHIPROCKET_CHANNEL_ID'),
    codShipmentEnabled: env.SHIPROCKET_COD_SHIPMENT_ENABLED !== 'false',
  }
}

function validateMedia(env, issues, nodeEnv) {
  const requestedProvider = readValue(env, 'MEDIA_STORAGE_PROVIDER') || 'supabase'
  const supabaseUrl = readValue(env, 'SUPABASE_URL')
  const serviceRoleKey = readValue(env, 'SUPABASE_SERVICE_ROLE_KEY')
  const bucket = readValue(env, 'SUPABASE_MEDIA_BUCKET')
  const urlIssues = []
  const parsedSupabaseUrl = supabaseUrl
    ? parseUrl(supabaseUrl, 'SUPABASE_URL', urlIssues, { protocols: ['https:'] })
    : undefined
  const validSupabaseUrl = parsedSupabaseUrl
    && !parsedSupabaseUrl.search
    && !parsedSupabaseUrl.hash
  const validBucket = Boolean(bucket && BUCKET_NAME.test(bucket))
  const supabaseConfigured = requestedProvider === 'supabase'
    && Boolean(validSupabaseUrl && serviceRoleKey && validBucket)
  const productionStorageUnavailable = nodeEnv === 'production' && !supabaseConfigured

  return {
    provider: supabaseConfigured ? 'supabase' : productionStorageUnavailable ? 'unavailable' : 'local',
    supabaseUrl: supabaseConfigured ? parsedSupabaseUrl.origin : undefined,
    serviceRoleKey: supabaseConfigured ? serviceRoleKey : undefined,
    bucket: supabaseConfigured ? bucket : undefined,
    supabaseConfigured,
    localFallback: !supabaseConfigured && !productionStorageUnavailable,
    uploadAvailable: supabaseConfigured || !productionStorageUnavailable,
    imageLimitBytes: parseClampedLimit(env, 'MEDIA_MAX_IMAGE_BYTES', 10 * 1024 * 1024, 20 * 1024 * 1024, issues),
    videoLimitBytes: parseClampedLimit(env, 'MEDIA_MAX_VIDEO_BYTES', 100 * 1024 * 1024, 100 * 1024 * 1024, issues),
    allowedImageTypes: ['image/jpeg', 'image/png', 'image/webp', 'image/avif'],
    allowedVideoTypes: ['video/mp4', 'video/webm'],
  }
}

function validateEmail(env, nodeEnv, issues) {
  const mode = parseEnum(
    { EMAIL_MODE: readValue(env, 'EMAIL_MODE')?.toLowerCase() },
    'EMAIL_MODE',
    ['mock', 'smtp'],
    'mock',
    issues,
  )
  const rawSmtpHostUnchecked = env.SMTP_HOST
  const rawSmtpHost = readValue(env, 'SMTP_HOST')
  const smtpHostPattern = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i
  const smtpHostInvalid = typeof rawSmtpHostUnchecked === 'string'
    && (/[\r\n]/.test(rawSmtpHostUnchecked) || (rawSmtpHost && !smtpHostPattern.test(rawSmtpHost)))
  const smtpHost = rawSmtpHost && !smtpHostInvalid
    ? rawSmtpHost.toLowerCase()
    : smtpHostInvalid ? undefined : 'smtp.hostinger.com'
  if (smtpHostInvalid && mode === 'smtp') {
    addIssue(issues, 'SMTP_HOST', 'must be a valid SMTP hostname without protocol or port.')
  }
  const smtpUser = readValue(env, 'SMTP_USER')
  const smtpPass = readValue(env, 'SMTP_PASS')
  const smtpPort = mode === 'smtp'
    ? parseInteger(env, 'SMTP_PORT', undefined, { minimum: 1, maximum: 65_535 }, issues)
    : undefined
  const rawFrom = env.EMAIL_FROM
  const from = typeof rawFrom === 'string' && rawFrom.trim() && !/[\r\n]/.test(rawFrom)
    ? rawFrom.trim()
    : undefined
  const passwordResetUrl = optionalUrl(readValue(env, 'PASSWORD_RESET_URL'), 'PASSWORD_RESET_URL', {
    protocols: ['https:'],
    allowLocalHttp: true,
  })
  const publicSiteUrl = optionalUrl(readValue(env, 'PUBLIC_SITE_URL'), 'PUBLIC_SITE_URL', { protocols: ['https:'] })
  const logoUrl = optionalUrl(readValue(env, 'EMAIL_LOGO_URL'), 'EMAIL_LOGO_URL', { protocols: ['https:'] })
  if (nodeEnv === 'production' && mode === 'smtp') {
    if (!smtpUser) addIssue(issues, 'SMTP_USER', 'is required when production email delivery is enabled.')
    if (!smtpPass) addIssue(issues, 'SMTP_PASS', 'is required when production email delivery is enabled.')
    if (!smtpPort) addIssue(issues, 'SMTP_PORT', 'is required when production email delivery is enabled.')
    if (!from) addIssue(issues, 'EMAIL_FROM', 'is required when production email delivery is enabled.')
    if (!publicSiteUrl || LOCAL_HOSTS.has(new URL(publicSiteUrl).hostname)) {
      addIssue(issues, 'PUBLIC_SITE_URL', 'must be a public HTTPS storefront URL to render production email.')
    }
  }

  return {
    mode,
    smtpHost,
    smtpPort,
    smtpUser,
    smtpPass,
    from,
    senderDomain: from?.split('@')[1],
    passwordResetUrl,
    publicSiteUrl,
    logoUrl,
    supportEmail: (() => {
      const value = readValue(env, 'EMAIL_SUPPORT_EMAIL')
      return parseEmail(value, 'EMAIL_SUPPORT_EMAIL', []) ? value : undefined
    })(),
  }
}

export function loadConfig(env = process.env, { requireExplicitNodeEnv = false } = {}) {
  const issues = []
  if (requireExplicitNodeEnv && !readValue(env, 'NODE_ENV')) {
    addIssue(issues, 'NODE_ENV', 'must be explicitly set for server startup.')
  }
  const nodeEnv = parseEnum(env, 'NODE_ENV', ['development', 'test', 'staging', 'production'], 'development', issues)
  const vercelEnvironment = readValue(env, 'VERCEL_ENV')
  if (!isKnownVercelEnvironment(vercelEnvironment)) {
    addIssue(issues, 'VERCEL_ENV', 'must be development, preview, or production.')
  } else if (vercelEnvironment === 'production' && nodeEnv !== 'production') {
    addIssue(issues, 'NODE_ENV', 'must be production when VERCEL_ENV=production.')
  } else if (vercelEnvironment === 'development' && nodeEnv !== 'development') {
    addIssue(issues, 'NODE_ENV', 'must be development when VERCEL_ENV=development.')
  }
  const port = parseInteger(env, 'PORT', 4001, { minimum: 1, maximum: 65_535 }, issues)
  const { processRole, periodicJobsEnabled } = resolveProcessRole(env, nodeEnv, issues)
  const frontendUrls = parseFrontendUrls(env, nodeEnv, processRole, issues)
  const databaseUrl = parseDatabaseUrl(env, 'DATABASE_URL', issues)
  const directUrl = parseDatabaseUrl(env, 'DIRECT_URL', issues)

  if (nodeEnv === 'production' && processRole === 'combined') {
    addIssue(issues, 'UVS_PROCESS_ROLE', 'production requires separate api and worker processes.')
  }
  if (nodeEnv === 'production' && !databaseUrl) {
    addIssue(issues, 'DATABASE_URL', 'is required for production API and worker startup.')
  }

  const jwtSecret = readValue(env, 'AUTH_JWT_SECRET')
  if (jwtSecret && Buffer.byteLength(jwtSecret, 'utf8') < 32) {
    addIssue(issues, 'AUTH_JWT_SECRET', 'must contain at least 32 bytes.')
  }
  if (['api', 'combined'].includes(processRole) && !jwtSecret) {
    addIssue(issues, 'AUTH_JWT_SECRET', 'is required for API authentication.')
  }
  const configuredAdminSetupKey = readValue(env, 'ADMIN_INITIAL_SETUP_KEY')
  const adminSetupKeyInvalid = Boolean(
    configuredAdminSetupKey && Buffer.byteLength(configuredAdminSetupKey, 'utf8') < 32,
  )
  const adminSetupKey = adminSetupKeyInvalid ? undefined : configuredAdminSetupKey
  const paymentMode = parseEnum(env, 'PAYMENT_MODE', ['mock', 'razorpay'], undefined, issues)
  if (!readValue(env, 'PAYMENT_MODE')) {
    addIssue(issues, 'PAYMENT_MODE', 'is required and must be either "mock" or "razorpay".')
  }
  if (vercelEnvironment === 'production' && paymentMode === 'mock') {
    addIssue(issues, 'PAYMENT_MODE', 'mock payments are not allowed in Vercel production.')
  }
  const rawShippingMode = readValue(env, 'SHIPPING_MODE')
  const shippingMode = parseEnum(env, 'SHIPPING_MODE', ['mock', 'shiprocket'], 'mock', issues)
  const allowPreviewMockShipping = parseBoolean(env, 'ALLOW_PREVIEW_MOCK_SHIPPING', false, issues)
  if (vercelEnvironment === 'production' && rawShippingMode === 'mock') {
    addIssue(issues, 'SHIPPING_MODE', 'mock shipping is not allowed in Vercel production.')
  }
  if (vercelEnvironment === 'production' && allowPreviewMockShipping) {
    addIssue(issues, 'ALLOW_PREVIEW_MOCK_SHIPPING', 'must be false or unset in Vercel production.')
  }
  if (vercelEnvironment === 'preview' && rawShippingMode === 'mock' && !allowPreviewMockShipping) {
    addIssue(issues, 'ALLOW_PREVIEW_MOCK_SHIPPING', 'must be true to explicitly authorize mock shipping in Vercel preview.')
  }
  const razorpay = validateRazorpay(env, nodeEnv, paymentMode, processRole, issues)
  const shiprocket = validateShiprocket(env, shippingMode, processRole, issues)
  const media = validateMedia(env, issues, nodeEnv)
  const email = validateEmail(env, nodeEnv, issues)
  const googleClientId = readValue(env, 'GOOGLE_CLIENT_ID')
  const publicGoogleClientId = readValue(env, 'VITE_GOOGLE_CLIENT_ID')
  for (const [field, value] of [
    ['GOOGLE_CLIENT_ID', googleClientId],
    ['VITE_GOOGLE_CLIENT_ID', publicGoogleClientId],
  ]) {
    if (value && !GOOGLE_WEB_CLIENT_ID.test(value)) {
      addIssue(issues, field, 'must be a Google OAuth web client ID.')
    }
  }
  if (googleClientId && publicGoogleClientId && googleClientId !== publicGoogleClientId) {
    addIssue(issues, 'VITE_GOOGLE_CLIENT_ID', 'must match GOOGLE_CLIENT_ID for the current sign-in flow.')
  }

  const notificationMode = parseEnum(
    { WHATSAPP_MODE: readValue(env, 'WHATSAPP_MODE')?.toLowerCase() },
    'WHATSAPP_MODE',
    ['mock'],
    'mock',
    issues,
  )
  const browserNotificationMode = parseEnum(
    { BROWSER_NOTIFICATION_MODE: readValue(env, 'BROWSER_NOTIFICATION_MODE')?.toLowerCase() },
    'BROWSER_NOTIFICATION_MODE',
    ['mock'],
    'mock',
    issues,
  )
  const codEnabled = env.COD_ENABLED !== 'false'
  const stockWritesPaused = env.STOCK_WRITES_PAUSED === 'true'
  const heroVideoEnabled = env.HERO_VIDEO_ENABLED === 'true'
  const rateLimitStore = parseEnum(
    { RATE_LIMIT_STORE: readValue(env, 'RATE_LIMIT_STORE')?.toLowerCase() },
    'RATE_LIMIT_STORE',
    ['memory', 'redis'],
    'memory',
    issues,
  )
  const rateLimitRedisUrl = readValue(env, 'RATE_LIMIT_REDIS_URL')
  const rateLimitRedisToken = readValue(env, 'RATE_LIMIT_REDIS_TOKEN')
  if (rateLimitStore === 'redis' && processRole !== 'worker') {
    if (!rateLimitRedisUrl) {
      addIssue(issues, 'RATE_LIMIT_REDIS_URL', 'is required when RATE_LIMIT_STORE=redis.')
    } else {
      const parsedRedis = parseUrl(rateLimitRedisUrl, 'RATE_LIMIT_REDIS_URL', issues, {
        protocols: nodeEnv === 'production' ? ['https:', 'rediss:'] : ['https:', 'http:', 'rediss:', 'redis:'],
        allowLocalHttp: nodeEnv !== 'production',
        allowCredentials: true,
      })
      if (parsedRedis && ['https:', 'http:'].includes(parsedRedis.protocol) && !rateLimitRedisToken) {
        addIssue(issues, 'RATE_LIMIT_REDIS_TOKEN', 'is required when RATE_LIMIT_REDIS_URL uses HTTP(S) REST.')
      }
      if (parsedRedis && ['https:', 'http:'].includes(parsedRedis.protocol) && (parsedRedis.username || parsedRedis.password)) {
        addIssue(issues, 'RATE_LIMIT_REDIS_URL', 'must not embed credentials in a REST URL; use RATE_LIMIT_REDIS_TOKEN.')
      }
    }
  }

  const config = {
    app: {
      nodeEnv,
      port,
      processRole,
      backgroundJobsEnabled: periodicJobsEnabled,
      frontendUrls,
      standardShippingFee: parseNonNegativeNumber(env, 'STANDARD_SHIPPING_FEE', 99, issues),
      expressShippingFee: parseNonNegativeNumber(env, 'EXPRESS_SHIPPING_FEE', 199, issues),
      codEnabled,
      stockWritesPaused,
      heroVideoEnabled,
    },
    database: {
      url: databaseUrl,
      directUrl,
      configured: Boolean(databaseUrl),
      requiredForServerStartup: nodeEnv === 'production',
      requiredForDatabaseBackedApi: true,
      requiredForPrismaCli: true,
    },
    auth: {
      jwtSecret,
      initialAdminSetupKey: adminSetupKey,
      initialAdminSetupKeyInvalid: adminSetupKeyInvalid,
    },
    razorpay,
    shiprocket,
    media,
    email,
    google: {
      backendAudienceClientId: googleClientId,
      publicFrontendClientId: publicGoogleClientId,
      clientSecretSupported: false,
    },
    notifications: {
      whatsappMode: notificationMode,
      browserMode: browserNotificationMode,
    },
    rateLimit: {
      storeMode: rateLimitStore || 'memory',
      redisUrl: rateLimitStore === 'redis' ? rateLimitRedisUrl : undefined,
      redisToken: rateLimitStore === 'redis' ? rateLimitRedisToken : undefined,
    },
  }

  if (issues.length) throw new ConfigurationError(issues)
  return config
}
