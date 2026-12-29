import cors from 'cors'
import helmet from 'helmet'
import { parseSessionCookie } from './auth.js'

const VERCEL_DEPLOYMENT_HOST = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+vercel\.app$/
const UNSAFE_HTTP_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])
const CSRF_EXEMPT_PATHS = new Set(['/api/webhooks/razorpay', '/api/webhooks/shiprocket'])

function getPreviewDeploymentOrigin(vercelEnv, vercelUrl) {
  if (vercelEnv !== 'preview' || typeof vercelUrl !== 'string' || !VERCEL_DEPLOYMENT_HOST.test(vercelUrl)) {
    return undefined
  }
  return `https://${vercelUrl}`
}

function buildAllowedOrigins(frontendUrls, { vercelEnv, vercelUrl } = {}) {
  const allowedOrigins = new Set(frontendUrls)
  const previewDeploymentOrigin = getPreviewDeploymentOrigin(vercelEnv, vercelUrl)
  if (previewDeploymentOrigin) allowedOrigins.add(previewDeploymentOrigin)
  return allowedOrigins
}

function extractRefererOrigin(referer) {
  if (typeof referer !== 'string' || !referer.trim()) return null
  try {
    return new URL(referer).origin
  } catch {
    return null
  }
}

function getRequestHostOrigin(request) {
  const host = request.get('host')
  if (typeof host !== 'string' || !host.trim()) return null
  const protocol = request.protocol === 'https' ? 'https' : 'http'
  try {
    return new URL(`${protocol}://${host.trim()}`).origin
  } catch {
    return null
  }
}

export function createCsrfOriginMiddleware(frontendUrls, { vercelEnv, vercelUrl } = {}) {
  const allowedOrigins = buildAllowedOrigins(frontendUrls, { vercelEnv, vercelUrl })

  return (request, response, next) => {
    if (!UNSAFE_HTTP_METHODS.has(request.method)) return next()
    const pathname = (request.path || '').replace(/\/+$/, '') || '/'
    if (CSRF_EXEMPT_PATHS.has(pathname)) return next()
    if (!parseSessionCookie(request)) return next()

    const fetchSite = (request.get('sec-fetch-site') || '').trim().toLowerCase()
    if (fetchSite === 'cross-site') {
      return response.status(403).json({ error: { message: 'Cross-site request blocked.' } })
    }

    const originHeader = (request.get('origin') || '').trim()
    const candidateOrigin = originHeader || extractRefererOrigin(request.get('referer'))
    const sameOrigin = getRequestHostOrigin(request)
    if (!candidateOrigin || (!allowedOrigins.has(candidateOrigin) && candidateOrigin !== sameOrigin)) {
      return response.status(403).json({ error: { message: 'Request origin could not be verified.' } })
    }
    return next()
  }
}

export function createCorsMiddleware(frontendUrls, { vercelEnv, vercelUrl } = {}) {
  const allowedOrigins = buildAllowedOrigins(frontendUrls, { vercelEnv, vercelUrl })

  const corsMiddleware = cors({
    origin(origin, callback) {
      callback(null, Boolean(origin && allowedOrigins.has(origin)))
    },
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Admin-Setup-Key', 'X-Media-Kind'],
    exposedHeaders: ['X-Request-Id'],
  })

  return (request, response, next) => {
    const origin = request.get('Origin')
    if (origin && !allowedOrigins.has(origin)) {
      return response.status(403).json({ error: { message: 'This website origin is not allowed by the API.' } })
    }
    return corsMiddleware(request, response, next)
  }
}

export function createApiSecurityMiddleware({ mediaOrigin, enableHsts = false } = {}) {
  return helmet({
    strictTransportSecurity: enableHsts
      ? { maxAge: 15552000, includeSubDomains: false }
      : false,
    contentSecurityPolicy: {
      directives: {
        ...helmet.contentSecurityPolicy.getDefaultDirectives(),
        'img-src': ["'self'", 'data:', 'blob:', ...(mediaOrigin ? [mediaOrigin] : [])],
        'script-src': ["'self'", 'https://checkout.razorpay.com', 'https://accounts.google.com/gsi/client'],
        'frame-src': ["'self'", 'https://api.razorpay.com', 'https://checkout.razorpay.com', 'https://accounts.google.com/gsi/'],
        'connect-src': ["'self'", 'https://api.razorpay.com', 'https://lumberjack.razorpay.com', 'https://accounts.google.com/gsi/'],
      },
    },
  })
}

export function resolveTrustVercelProxy(env = process.env) {
  return env.VERCEL === '1' && (env.VERCEL_ENV === 'preview' || env.VERCEL_ENV === 'production')
}

export function shouldEnableHsts(env = process.env) {
  return env.NODE_ENV === 'production' && env.VERCEL_ENV === 'production'
}

export function configureApiProxyTrust(app, { trustVercelProxy = false, trustVercelPreviewProxy = false } = {}) {
  // Vercel overwrites X-Forwarded-For with the client IP; trust only its single hop in Vercel Preview/Production.
  app.set('trust proxy', trustVercelProxy || trustVercelPreviewProxy ? 1 : false)
}
