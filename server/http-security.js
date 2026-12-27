import cors from 'cors'
import helmet from 'helmet'

const VERCEL_DEPLOYMENT_HOST = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+vercel\.app$/

function getPreviewDeploymentOrigin(vercelEnv, vercelUrl) {
  if (vercelEnv !== 'preview' || typeof vercelUrl !== 'string' || !VERCEL_DEPLOYMENT_HOST.test(vercelUrl)) {
    return undefined
  }
  return `https://${vercelUrl}`
}

export function createCorsMiddleware(frontendUrls, { vercelEnv, vercelUrl } = {}) {
  const allowedOrigins = new Set(frontendUrls)
  const previewDeploymentOrigin = getPreviewDeploymentOrigin(vercelEnv, vercelUrl)
  if (previewDeploymentOrigin) allowedOrigins.add(previewDeploymentOrigin)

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
