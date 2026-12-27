import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'

const SESSION_LIFETIME_MS = 7 * 24 * 60 * 60 * 1000
const JWT_ISSUER = 'uvsprime-api'
const JWT_AUDIENCE = 'uvsprime-customer-api'
const JWT_CLOCK_SKEW_SECONDS = 30

function authError(message, status = 401) {
  const error = new Error(message)
  error.status = status
  return error
}

function jwtSecret() {
  const secret = process.env.AUTH_JWT_SECRET
  if (typeof secret !== 'string' || Buffer.byteLength(secret, 'utf8') < 32) {
    throw authError('Authentication is temporarily unavailable.', 503)
  }
  return secret
}

function encodeJwtPart(value) {
  return Buffer.from(JSON.stringify(value)).toString('base64url')
}

export function signSessionToken(userId, issuedAt) {
  issuedAt = Math.floor(issuedAt / 1000) * 1000
  const expiresAt = issuedAt + SESSION_LIFETIME_MS
  const header = encodeJwtPart({ alg: 'HS256', typ: 'JWT' })
  const payload = encodeJwtPart({
    sub: userId,
    iss: JWT_ISSUER,
    aud: JWT_AUDIENCE,
    iat: Math.floor(issuedAt / 1000),
    exp: Math.floor(expiresAt / 1000),
    jti: randomUUID(),
  })
  const unsignedToken = `${header}.${payload}`
  const signature = createHmac('sha256', jwtSecret()).update(unsignedToken).digest('base64url')
  return { token: `${unsignedToken}.${signature}`, expiresAt: new Date(expiresAt) }
}

function parseJwtPart(part) {
  try {
    const value = JSON.parse(Buffer.from(part, 'base64url').toString('utf8'))
    if (value && typeof value === 'object' && !Array.isArray(value)) return value
  } catch {
    // Malformed JWT JSON is treated as an invalid credential.
  }
  throw authError('Your session is invalid or expired. Please sign in again.')
}

function verifySessionToken(token) {
  const parts = token.split('.')
  if (parts.length !== 3) return null
  const [encodedHeader, encodedPayload, encodedSignature] = parts
  const header = parseJwtPart(encodedHeader)
  const claims = parseJwtPart(encodedPayload)
  if (header.alg !== 'HS256' || header.typ !== 'JWT') {
    throw authError('Your session is invalid or expired. Please sign in again.')
  }

  const expectedSignature = createHmac('sha256', jwtSecret())
    .update(`${encodedHeader}.${encodedPayload}`)
    .digest()
  const actualSignature = Buffer.from(encodedSignature, 'base64url')
  if (actualSignature.length !== expectedSignature.length || !timingSafeEqual(actualSignature, expectedSignature)) {
    throw authError('Your session is invalid or expired. Please sign in again.')
  }

  const now = Math.floor(Date.now() / 1000)
  if (typeof claims.sub !== 'string'
    || claims.sub.length === 0
    || claims.iss !== JWT_ISSUER
    || claims.aud !== JWT_AUDIENCE
    || !Number.isInteger(claims.iat)
    || !Number.isInteger(claims.exp)
    || claims.iat > now + JWT_CLOCK_SKEW_SECONDS
    || claims.exp <= now
    || claims.exp <= claims.iat
    || claims.exp - claims.iat > SESSION_LIFETIME_MS / 1000
    || typeof claims.jti !== 'string'
    || claims.jti.length === 0) {
    throw authError('Your session is invalid or expired. Please sign in again.')
  }
  return claims
}

export function hashToken(token) {
  return createHash('sha256').update(token).digest('hex')
}

export function createOpaqueToken() {
  return randomBytes(32).toString('hex')
}

export async function persistSession(prisma, userId, { token, expiresAt }) {
  await prisma.authSession.create({
    data: { userId, tokenHash: hashToken(token), expiresAt },
  })
}

export async function createSession(prisma, userId) {
  const session = signSessionToken(userId, Date.now())
  await persistSession(prisma, userId, session)
  return session
}

export function createAuthMiddleware(prisma) {
  return async function authenticate(request, _response, next) {
    try {
      const authorization = request.get('authorization') || ''
      const match = /^Bearer\s+(\S+)$/i.exec(authorization)
      if (!match) {
        throw authError('Sign in to continue.')
      }

      const claims = verifySessionToken(match[1])
      const session = await prisma.authSession.findUnique({
        where: { tokenHash: hashToken(match[1]) },
        include: { user: { select: { id: true, email: true, name: true, role: true } } },
      })
      if (!session || session.revokedAt || session.expiresAt <= new Date() || !session.user) {
        throw authError('Your session is invalid or expired. Please sign in again.')
      }
      if (claims && (claims.sub !== session.userId || claims.exp * 1000 !== session.expiresAt.getTime())) {
        throw authError('Your session is invalid or expired. Please sign in again.')
      }

      request.user = session.user
      request.authSession = { id: session.id }
      next()
    } catch (error) {
      next(error)
    }
  }
}

export function createOptionalAuthMiddleware(prisma) {
  const authenticate = createAuthMiddleware(prisma)
  return function optionallyAuthenticate(request, response, next) {
    if (!(request.get('authorization') || '').trim()) return next()
    authenticate(request, response, next)
  }
}

export function createAdminMiddleware() {
  return function authorizeAdmin(request, _response, next) {
    if (request.user?.role === 'admin') return next()

    const error = new Error('Administrator access is required.')
    error.status = 403
    next(error)
  }
}
