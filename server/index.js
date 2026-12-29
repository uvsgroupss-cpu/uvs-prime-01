import 'dotenv/config'
import express from 'express'
import { Prisma } from '@prisma/client'
import { requireDatabase, prisma } from './db.js'
import { buildSafeRazorpayStartupDiagnostic, ConfigurationError, loadConfig } from './config.js'
import {
  configureApiProxyTrust,
  createApiSecurityMiddleware,
  createCorsMiddleware,
  createCsrfOriginMiddleware,
  resolveTrustVercelProxy,
  shouldEnableHsts,
} from './http-security.js'
import { createApiRateLimiters } from './rate-limit.js'
import { safeErrorMetadata } from './safe-log-metadata.js'
import { paymentTransactionStage, paymentTransactionTiming } from './payment-diagnostics.js'
import { p2028FailureResponse } from './p2028-error.js'
import { requestCorrelation } from './request-correlation.js'
import { releaseExpiredOnlineOrders } from './maintenance.js'
import { processPaymentOutbox } from './payment-outbox.js'
import { startWorkerScheduler } from './worker-scheduler.js'
import { createCronWorkerHandler } from './cron-handler.js'
import { router } from './routes.js'
import { razorpayWebhook, shiprocketWebhook } from './webhooks.js'

let config
try {
  config = loadConfig(process.env, { requireExplicitNodeEnv: true })
} catch (error) {
  if (error instanceof ConfigurationError && error.issues.some(({ field }) => field === 'RAZORPAY_ENV')) {
    console.error(
      'Server startup configuration validation failed.',
      buildSafeRazorpayStartupDiagnostic(process.env, error.issues),
    )
  }
  throw error
}
if (!['api', 'combined'].includes(config.app.processRole)) {
  throw new Error('UVS_PROCESS_ROLE must be api or combined to start the Express API.')
}
if (config.auth.initialAdminSetupKeyInvalid) {
  console.warn('Initial administrator setup is disabled: ADMIN_INITIAL_SETUP_KEY must contain at least 32 bytes.')
}
const port = config.app.port
const frontendUrls = [...config.app.frontendUrls]
if (config.app.nodeEnv !== 'production') {
  frontendUrls.push('http://localhost:5174', 'http://127.0.0.1:5173', 'http://127.0.0.1:5174')
}
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const uploadsDir = path.resolve(__dirname, '../public/uploads')
const isDirectExecution = !process.env.VERCEL && process.argv[1]
  && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)

const app = express()

const rateLimitStoreMode = config.rateLimit.storeMode
if (rateLimitStoreMode === 'memory' && ['preview', 'production'].includes(process.env.VERCEL_ENV)) {
  console.warn('API rate limiting is using process-local memory storage. Configure RATE_LIMIT_STORE=redis or edge WAF limits for multi-instance consistency.')
}
const rateLimiters = createApiRateLimiters({
  storeMode: rateLimitStoreMode,
  redisUrl: config.rateLimit.redisUrl,
  redisToken: config.rateLimit.redisToken,
  keyPrefix: `uvs:${process.env.VERCEL_ENV || config.app.nodeEnv}:rl`,
})

app.use(requestCorrelation)
app.disable('x-powered-by')
configureApiProxyTrust(app, {
  trustVercelProxy: resolveTrustVercelProxy(process.env),
})
app.use(createApiSecurityMiddleware({
  mediaOrigin: config.media.supabaseUrl,
  enableHsts: shouldEnableHsts(process.env),
}))
app.use('/uploads', express.static(uploadsDir, { maxAge: '7d' }))
app.use(createCorsMiddleware(frontendUrls, {
  vercelEnv: process.env.VERCEL_ENV,
  vercelUrl: process.env.VERCEL_URL,
}))
app.use(createCsrfOriginMiddleware(frontendUrls, {
  vercelEnv: process.env.VERCEL_ENV,
  vercelUrl: process.env.VERCEL_URL,
}))
app.use('/api', rateLimiters.api)
app.use('/api/chat', rateLimiters.chat)
app.use('/api/auth/admin-setup', rateLimiters.adminSetup)
app.use('/api/auth/admin/account', rateLimiters.adminAccount)
app.use('/api/auth/admin/change-password', rateLimiters.adminChangePassword)
app.use('/api/auth', rateLimiters.auth)
app.post('/api/webhooks/razorpay', express.raw({ type: 'application/json', limit: '1mb' }), (request, response, next) => {
  if (!prisma) return response.status(503).json({ error: { message: 'Database is not configured.' } })
  Promise.resolve(razorpayWebhook(request, response)).catch(next)
})
app.use(express.json({ limit: '32kb' }))
app.post('/api/webhooks/shiprocket', (request, response, next) => {
  if (!prisma) return response.status(503).json({ error: { message: 'Database is not configured.' } })
  Promise.resolve(shiprocketWebhook(request, response)).catch(next)
})

app.get('/api/health', async (request, response) => {
  if (!prisma) return response.status(503).json({ error: { message: 'Database is not configured.' } })
  try {
    await prisma.$queryRaw`SELECT 1`
    response.json({ data: { status: 'ok', database: 'connected' } })
  } catch (error) {
    console.error('Database health check failed.', safeErrorMetadata(error, {
      operation: 'database.health-check',
      requestId: request.correlationId,
    }))
    response.status(503).json({ error: { message: 'Database is unavailable.' } })
  }
})

app.get('/api/cron/worker', createCronWorkerHandler({
  client: prisma,
  cleanup: releaseExpiredOnlineOrders,
  processOutbox: processPaymentOutbox,
}))

app.use('/api', requireDatabase, router)

app.use((request, response) => {
  response.status(404).json({ error: { message: 'The requested API route was not found.' } })
})

function requestOperation(request) {
  const method = typeof request.method === 'string' && /^[A-Z]+$/.test(request.method)
    ? request.method
    : 'UNKNOWN'
  const route = typeof request.route?.path === 'string'
    ? `${request.baseUrl || ''}${request.route.path}`
    : 'unmatched'
  return `${method} ${route}`
}

function databaseErrorContext(request, error) {
  const stage = paymentTransactionStage(error)
  return {
    operation: stage === 'unclassified' ? requestOperation(request) : stage,
    requestId: request.correlationId,
    transactionTiming: paymentTransactionTiming(error),
  }
}

app.use((error, request, response, _next) => {
  if (error instanceof Prisma.PrismaClientInitializationError) {
    console.error('Database connection failed.', safeErrorMetadata(error, databaseErrorContext(request, error)))
    return response.status(503).json({ error: { message: 'Database is unavailable. Check the server database configuration and try again.' } })
  }
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === 'P2002') return response.status(409).json({ error: { message: 'A record with those details already exists.' } })
    if (error.code === 'P2025') return response.status(404).json({ error: { message: 'The requested record was not found.' } })
    if (error.code === 'P2003') return response.status(400).json({ error: { message: 'The request references a record that does not exist.' } })
    if (error.code === 'P2028') {
      const route = typeof request.route?.path === 'string'
        ? `${request.baseUrl || ''}${request.route.path}`
        : 'unmatched'
      console.error('Payment or checkout transaction failed.', {
        method: request.method,
        route,
        ...safeErrorMetadata(error, databaseErrorContext(request, error)),
      })
      const { status, message } = p2028FailureResponse(error, route)
      return response.status(status).json({ error: { message } })
    }
    if (error.code === 'P2034') return response.status(409).json({ error: { message: 'The data changed while processing your request. Please try again.' } })
    if (error.code.startsWith('P1')) {
      console.error('Database connection failed.', safeErrorMetadata(error, databaseErrorContext(request, error)))
      return response.status(503).json({ error: { message: 'Database is unavailable. Please try again shortly.' } })
    }
  }
  if (error?.name === 'ZodError') {
    return response.status(400).json({
      error: {
        message: 'Please check the information you entered.',
        details: error.issues.map((issue) => ({ field: issue.path.join('.'), message: issue.message })),
      },
    })
  }
  if (error?.type === 'entity.parse.failed') return response.status(400).json({ error: { message: 'Request body must contain valid JSON.' } })
  if (error?.type === 'entity.too.large') return response.status(413).json({ error: { message: 'Request body is too large.' } })
  const status = Number.isInteger(error?.status) && error.status >= 400 && error.status < 600 ? error.status : 500
  if (status >= 500) console.error('Request failed.', safeErrorMetadata(error, databaseErrorContext(request, error)))
  const message = status === 500 ? 'Something went wrong. Please try again.' : error.message
  response.status(status).json({ error: { message } })
})

export default app

if (isDirectExecution) {
  const server = app.listen(port, () => {
    console.log(`UVS Prime API listening on port ${port}`)
    if (!prisma) console.warn('DATABASE_URL is missing; database-backed API routes will return 503.')
  })
  const scheduler = config.app.processRole === 'combined'
    ? startWorkerScheduler({
      cleanup: releaseExpiredOnlineOrders,
      processOutbox: processPaymentOutbox,
    })
    : null

  let shuttingDown = false
  async function shutdown(signal) {
    if (shuttingDown) return
    shuttingDown = true
    console.log(`${signal} received; shutting down the API.`)
    const serverClosed = new Promise((resolve) => server.close(resolve))
    await Promise.all([serverClosed, scheduler?.stop()])
    if (prisma) await prisma.$disconnect()
    process.exit(0)
  }

  const handleShutdown = (signal) => {
    void shutdown(signal).catch((error) => {
      console.error('API shutdown failed.', {
        errorCode: typeof error?.code === 'string' ? error.code : undefined,
        errorName: typeof error?.name === 'string' ? error.name : 'Error',
      })
      process.exit(1)
    })
  }
  process.on('SIGINT', () => handleShutdown('SIGINT'))
  process.on('SIGTERM', () => handleShutdown('SIGTERM'))
}
