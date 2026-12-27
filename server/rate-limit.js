import rateLimit from 'express-rate-limit'
import { safeErrorMetadata } from './safe-log-metadata.js'

export const RATE_LIMIT_POLICIES = Object.freeze({
  api: Object.freeze({ windowMs: 15 * 60 * 1000, limit: 300 }),
  chat: Object.freeze({ windowMs: 15 * 60 * 1000, limit: 12 }),
  adminSetup: Object.freeze({ windowMs: 60 * 60 * 1000, limit: 5 }),
  adminAccount: Object.freeze({ windowMs: 15 * 60 * 1000, limit: 10 }),
  adminChangePassword: Object.freeze({ windowMs: 15 * 60 * 1000, limit: 10 }),
  auth: Object.freeze({ windowMs: 15 * 60 * 1000, limit: 20 }),
})

// Authenticated webhook/cron callbacks and lightweight liveness checks must not
// share the general per-IP /api quota (shared provider egress IPs could drop valid retries).
export const GLOBAL_RATE_LIMIT_EXEMPT_PATHS = Object.freeze(new Set([
  '/webhooks/razorpay',
  '/webhooks/shiprocket',
  '/health',
  '/cron/worker',
]))

const SUPPORTED_STORE_MODES = new Set(['memory', 'redis'])
const DEFAULT_REDIS_TIMEOUT_MS = 2500

const ATOMIC_INCREMENT_SCRIPT = `
local hits = redis.call('INCR', KEYS[1])
if hits == 1 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
end
local ttl = redis.call('PTTL', KEYS[1])
if ttl < 0 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
  ttl = tonumber(ARGV[1])
end
return {hits, ttl}
`.trim()

const SAFE_DECREMENT_SCRIPT = `
local hits = tonumber(redis.call('GET', KEYS[1]) or '0')
if hits > 0 then
  return redis.call('DECR', KEYS[1])
end
return 0
`.trim()

export function isExemptFromGlobalApiRateLimit(request) {
  const rawPath = typeof request?.path === 'string' ? request.path : ''
  const normalized = rawPath.length > 1 ? rawPath.replace(/\/+$/, '') : rawPath
  return GLOBAL_RATE_LIMIT_EXEMPT_PATHS.has(normalized)
}

export function resolveRateLimitStoreMode(env = process.env) {
  const raw = typeof env.RATE_LIMIT_STORE === 'string' ? env.RATE_LIMIT_STORE.trim().toLowerCase() : ''
  if (!raw) return 'memory'
  if (!SUPPORTED_STORE_MODES.has(raw)) {
    throw new Error('RATE_LIMIT_STORE must be "memory" or "redis".')
  }
  return raw
}

export function createUpstashRestRateLimitStore({
  url,
  token,
  prefix,
  windowMs,
  fetchImpl = fetch,
  timeoutMs = DEFAULT_REDIS_TIMEOUT_MS,
} = {}) {
  if (typeof url !== 'string' || !url.trim()) {
    throw new Error('RATE_LIMIT_REDIS_URL is required for the Redis REST rate-limit store.')
  }
  if (typeof token !== 'string' || !token.trim()) {
    throw new Error('RATE_LIMIT_REDIS_TOKEN is required for the Redis REST rate-limit store.')
  }
  if (!Number.isSafeInteger(windowMs) || windowMs <= 0) {
    throw new Error('Rate-limit windowMs must be a positive integer.')
  }
  const endpoint = url.trim().replace(/\/+$/, '')
  const keyPrefix = typeof prefix === 'string' ? prefix : 'uvs:rl:'

  async function runCommand(command) {
    const response = await fetchImpl(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token.trim()}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(command),
      signal: AbortSignal.timeout(timeoutMs),
    })
    if (!response.ok) {
      const error = new Error('Redis REST rate-limit request failed.')
      error.code = `REDIS_HTTP_${response.status}`
      throw error
    }
    const payload = await response.json()
    if (!payload || typeof payload !== 'object' || 'error' in payload) {
      const error = new Error('Redis REST rate-limit response returned an error.')
      error.code = 'REDIS_COMMAND_ERROR'
      throw error
    }
    return payload.result
  }

  return {
    localKeys: false,
    prefix: keyPrefix,
    async increment(key) {
      const result = await runCommand(['EVAL', ATOMIC_INCREMENT_SCRIPT, '1', `${keyPrefix}${key}`, String(windowMs)])
      if (!Array.isArray(result) || result.length !== 2) {
        const error = new Error('Redis REST increment returned an unexpected payload.')
        error.code = 'REDIS_INVALID_RESPONSE'
        throw error
      }
      const totalHits = Number(result[0])
      const ttlMs = Number(result[1])
      if (!Number.isSafeInteger(totalHits) || totalHits < 1 || !Number.isFinite(ttlMs) || ttlMs < 0) {
        const error = new Error('Redis REST increment returned invalid counter values.')
        error.code = 'REDIS_INVALID_RESPONSE'
        throw error
      }
      return {
        totalHits,
        resetTime: new Date(Date.now() + ttlMs),
      }
    },
    async decrement(key) {
      await runCommand(['EVAL', SAFE_DECREMENT_SCRIPT, '1', `${keyPrefix}${key}`])
    },
    async resetKey(key) {
      await runCommand(['DEL', `${keyPrefix}${key}`])
    },
  }
}

export function resolveRateLimitStoreFactory({
  storeMode = 'memory',
  redisUrl,
  redisToken,
  createStore,
  fetchImpl = fetch,
  timeoutMs = DEFAULT_REDIS_TIMEOUT_MS,
  policies = RATE_LIMIT_POLICIES,
} = {}) {
  if (storeMode !== 'redis') return undefined
  if (typeof createStore === 'function') return createStore
  if (typeof redisUrl !== 'string' || !redisUrl.trim()) {
    throw new Error('RATE_LIMIT_STORE=redis requires RATE_LIMIT_REDIS_URL or a configured shared store adapter; refusing silent fallback to memory.')
  }
  let parsed
  try {
    parsed = new URL(redisUrl.trim())
  } catch {
    throw new Error('RATE_LIMIT_REDIS_URL must be a valid URL.')
  }
  if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
    if (typeof redisToken !== 'string' || !redisToken.trim()) {
      throw new Error('RATE_LIMIT_REDIS_TOKEN is required when RATE_LIMIT_REDIS_URL uses HTTP(S) REST.')
    }
    return (policyName, policyPrefix) => createUpstashRestRateLimitStore({
      url: redisUrl,
      token: redisToken,
      prefix: policyPrefix,
      windowMs: policies[policyName]?.windowMs,
      fetchImpl,
      timeoutMs,
    })
  }
  throw new Error('RATE_LIMIT_REDIS_URL with a non-REST scheme requires an injected TCP Redis store adapter; refusing silent fallback to memory.')
}

function wrapFailClosedStore(store, policyName, policyPrefix, logger) {
  if (!store) return undefined
  const wrapMethod = (methodName) => {
    if (typeof store[methodName] !== 'function') return undefined
    return async (...args) => {
      try {
        return await store[methodName](...args)
      } catch (error) {
        logger.error('Rate-limit store operation failed.', safeErrorMetadata(error, {
          operation: `rate-limit.${policyName}.${methodName}`,
        }))
        const unavailableError = new Error('Request throttling is temporarily unavailable. Please try again shortly.')
        unavailableError.status = 503
        unavailableError.code = 'RATE_LIMIT_STORE_UNAVAILABLE'
        throw unavailableError
      }
    }
  }

  return {
    init: typeof store.init === 'function' ? store.init.bind(store) : undefined,
    localKeys: Boolean(store.localKeys),
    prefix: typeof store.prefix === 'string' ? store.prefix : policyPrefix,
    increment: wrapMethod('increment'),
    decrement: wrapMethod('decrement'),
    resetKey: wrapMethod('resetKey'),
    resetAll: wrapMethod('resetAll'),
    shutdown: typeof store.shutdown === 'function' ? store.shutdown.bind(store) : undefined,
  }
}

export function createApiRateLimiters({
  storeMode = 'memory',
  redisUrl,
  redisToken,
  createStore,
  fetchImpl = fetch,
  timeoutMs = DEFAULT_REDIS_TIMEOUT_MS,
  keyPrefix = 'uvs:rl',
  logger = console,
  policies = RATE_LIMIT_POLICIES,
} = {}) {
  if (!SUPPORTED_STORE_MODES.has(storeMode)) {
    throw new Error('RATE_LIMIT_STORE must be "memory" or "redis".')
  }
  const storeFactory = resolveRateLimitStoreFactory({
    storeMode,
    redisUrl,
    redisToken,
    createStore,
    fetchImpl,
    timeoutMs,
    policies,
  })

  const limiters = {}
  for (const [policyName, policy] of Object.entries(policies)) {
    const policyPrefix = `${keyPrefix}:${policyName}:`
    const externalStore = storeFactory
      ? wrapFailClosedStore(storeFactory(policyName, policyPrefix), policyName, policyPrefix, logger)
      : undefined

    limiters[policyName] = rateLimit({
      windowMs: policy.windowMs,
      limit: policy.limit,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      passOnStoreError: false,
      ...(policyName === 'api' ? { skip: isExemptFromGlobalApiRateLimit } : {}),
      ...(externalStore ? { store: externalStore } : {}),
    })
  }
  return limiters
}
