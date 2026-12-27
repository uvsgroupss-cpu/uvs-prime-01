import assert from 'node:assert/strict'
import express from 'express'
import test from 'node:test'
import {
  createApiRateLimiters,
  createUpstashRestRateLimitStore,
  isExemptFromGlobalApiRateLimit,
  RATE_LIMIT_POLICIES,
  resolveRateLimitStoreMode,
} from './rate-limit.js'

async function withServer(t, configure) {
  const app = express()
  configure(app)
  app.use((error, _request, response, _next) => {
    const status = Number.isInteger(error?.status) ? error.status : 500
    response.status(status).json({ error: { message: error.message } })
  })
  const server = app.listen(0, '127.0.0.1')
  await new Promise((resolve, reject) => {
    server.once('listening', resolve)
    server.once('error', reject)
  })
  t.after(() => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve())
  }))
  return `http://127.0.0.1:${server.address().port}`
}

function createSharedMemoryAdapter(sharedCounts) {
  return (_policyName, prefix) => ({
    localKeys: false,
    async increment(key) {
      const fullKey = `${prefix}${key}`
      const totalHits = (sharedCounts.get(fullKey) || 0) + 1
      sharedCounts.set(fullKey, totalHits)
      return { totalHits, resetTime: new Date(Date.now() + 60_000) }
    },
    async decrement(key) {
      const fullKey = `${prefix}${key}`
      const current = sharedCounts.get(fullKey) || 0
      if (current > 0) sharedCounts.set(fullKey, current - 1)
    },
    async resetKey(key) {
      sharedCounts.delete(`${prefix}${key}`)
    },
    async resetAll() {
      for (const fullKey of [...sharedCounts.keys()]) {
        if (fullKey.startsWith(prefix)) sharedCounts.delete(fullKey)
      }
    },
  })
}

async function startFakeUpstashServer(t, { handler } = {}) {
  const counts = new Map()
  const app = express()
  app.use(express.json())
  app.post('/', (request, response) => {
    if (handler) return handler(request, response, counts)
    if (request.get('authorization') !== 'Bearer synthetic-redis-token') {
      return response.status(401).json({ error: 'WRONGPASS' })
    }
    const [command, , , key, windowMsRaw] = request.body || []
    if (command === 'EVAL' && windowMsRaw !== undefined) {
      const totalHits = (counts.get(key) || 0) + 1
      counts.set(key, totalHits)
      return response.json({ result: [totalHits, Number(windowMsRaw)] })
    }
    if (command === 'DEL') {
      counts.delete(request.body[1])
      return response.json({ result: 1 })
    }
    return response.json({ result: 0 })
  })
  const server = app.listen(0, '127.0.0.1')
  await new Promise((resolve, reject) => {
    server.once('listening', resolve)
    server.once('error', reject)
  })
  t.after(() => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve())
  }))
  return { url: `http://127.0.0.1:${server.address().port}`, counts }
}

test('resolveRateLimitStoreMode defaults to memory and rejects unknown modes', () => {
  assert.equal(resolveRateLimitStoreMode({}), 'memory')
  assert.equal(resolveRateLimitStoreMode({ RATE_LIMIT_STORE: 'memory' }), 'memory')
  assert.equal(resolveRateLimitStoreMode({ RATE_LIMIT_STORE: ' redis ' }), 'redis')
  assert.throws(() => resolveRateLimitStoreMode({ RATE_LIMIT_STORE: 'invalid' }), /RATE_LIMIT_STORE/)
})

test('preserves all six rate-limit policies with expected quotas', () => {
  assert.deepEqual(Object.keys(RATE_LIMIT_POLICIES).sort(), [
    'adminAccount',
    'adminChangePassword',
    'adminSetup',
    'api',
    'auth',
    'chat',
  ])
  assert.equal(RATE_LIMIT_POLICIES.api.limit, 300)
  assert.equal(RATE_LIMIT_POLICIES.chat.limit, 12)
  assert.equal(RATE_LIMIT_POLICIES.adminSetup.limit, 5)
  assert.equal(RATE_LIMIT_POLICIES.adminAccount.limit, 10)
  assert.equal(RATE_LIMIT_POLICIES.adminChangePassword.limit, 10)
  assert.equal(RATE_LIMIT_POLICIES.auth.limit, 20)
})

test('redis mode refuses silent fallback to memory when unconfigured or non-REST without adapter', () => {
  assert.throws(
    () => createApiRateLimiters({ storeMode: 'redis' }),
    /refusing silent fallback to memory/,
  )
  assert.throws(
    () => createApiRateLimiters({ storeMode: 'redis', redisUrl: 'rediss://redis.example.test:6379' }),
    /non-REST scheme requires an injected TCP Redis store adapter/,
  )
  assert.throws(
    () => createApiRateLimiters({ storeMode: 'redis', redisUrl: 'https://redis.example.test' }),
    /RATE_LIMIT_REDIS_TOKEN/,
  )
})

test('Upstash REST adapter shares counters atomically across independent instances with isolated prefixes', async (t) => {
  const redis = await startFakeUpstashServer(t)
  const policies = {
    api: { windowMs: 60_000, limit: 2 },
    auth: { windowMs: 60_000, limit: 1 },
  }
  const instanceA = createApiRateLimiters({
    storeMode: 'redis',
    redisUrl: redis.url,
    redisToken: 'synthetic-redis-token',
    keyPrefix: 'uvs:preview:rl',
    policies,
  })
  const instanceB = createApiRateLimiters({
    storeMode: 'redis',
    redisUrl: redis.url,
    redisToken: 'synthetic-redis-token',
    keyPrefix: 'uvs:preview:rl',
    policies,
  })

  const urlA = await withServer(t, (app) => {
    app.use('/api', instanceA.api)
    app.use('/api/auth', instanceA.auth)
    app.get('/api/products', (_req, res) => res.json({ ok: true }))
    app.get('/api/auth/login', (_req, res) => res.json({ ok: true }))
  })
  const urlB = await withServer(t, (app) => {
    app.use('/api', instanceB.api)
    app.use('/api/auth', instanceB.auth)
    app.get('/api/products', (_req, res) => res.json({ ok: true }))
    app.get('/api/auth/login', (_req, res) => res.json({ ok: true }))
  })

  assert.equal((await fetch(`${urlA}/api/products`)).status, 200)
  assert.equal((await fetch(`${urlB}/api/products`)).status, 200)
  const blocked = await fetch(`${urlA}/api/products`)
  assert.equal(blocked.status, 429)
  assert.ok(blocked.headers.get('ratelimit'))
  assert.equal(blocked.headers.get('x-ratelimit-limit'), null)

  const keys = [...redis.counts.keys()]
  assert.ok(keys.some((key) => key.startsWith('uvs:preview:rl:api:')))
  assert.equal(keys.some((key) => key.startsWith('uvs:preview:rl:auth:')), false)
})

test('Upstash REST adapter fails closed with 503 on HTTP errors, Redis errors, and timeouts', async (t) => {
  const logs = []
  const errorServer = await startFakeUpstashServer(t, {
    handler(_req, res) {
      res.status(503).json({ error: 'redis-internal-secret-token' })
    },
  })
  const httpFailLimiters = createApiRateLimiters({
    storeMode: 'redis',
    redisUrl: errorServer.url,
    redisToken: 'synthetic-redis-token',
    policies: { api: { windowMs: 60_000, limit: 5 } },
    logger: { error: (...args) => logs.push(args) },
  })
  const httpFailUrl = await withServer(t, (app) => {
    app.use('/api', httpFailLimiters.api)
    app.get('/api/ping', (_req, res) => res.json({ ok: true }))
  })
  const httpFailResponse = await fetch(`${httpFailUrl}/api/ping`)
  assert.equal(httpFailResponse.status, 503)
  assert.deepEqual(await httpFailResponse.json(), {
    error: { message: 'Request throttling is temporarily unavailable. Please try again shortly.' },
  })

  const malformedStore = createUpstashRestRateLimitStore({
    url: 'https://redis.example.test',
    token: 'secret-token-sentinel',
    prefix: 'uvs:test:rl:api:',
    windowMs: 60_000,
    fetchImpl: async () => new Response(JSON.stringify({ result: ['bad', -1] }), { status: 200 }),
  })
  await assert.rejects(() => malformedStore.increment('127.0.0.1'), /invalid counter values/)

  const slowStore = createUpstashRestRateLimitStore({
    url: 'https://redis.example.test',
    token: 'secret-token-sentinel',
    prefix: 'uvs:test:rl:api:',
    windowMs: 60_000,
    timeoutMs: 25,
    fetchImpl: (_url, { signal }) => new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(Object.assign(new Error('timeout'), { name: 'TimeoutError' })))
    }),
  })
  await assert.rejects(() => slowStore.increment('127.0.0.1'), /timeout/)
  assert.doesNotMatch(JSON.stringify(logs), /redis-internal-secret-token|synthetic-redis-token/)
})

test('Upstash REST adapter resets counters after TTL expiration and isolates policy prefixes', async (t) => {
  const entries = new Map()
  const now = () => Date.now()
  const ttlServer = await startFakeUpstashServer(t, {
    handler(req, res) {
      const [command, , , key, windowMsRaw] = req.body || []
      if (command === 'EVAL' && windowMsRaw !== undefined) {
        const windowMs = Number(windowMsRaw)
        const existing = entries.get(key)
        if (!existing || existing.expiresAt <= now()) {
          entries.set(key, { hits: 1, expiresAt: now() + windowMs })
          return res.json({ result: [1, windowMs] })
        }
        existing.hits += 1
        return res.json({ result: [existing.hits, Math.max(0, existing.expiresAt - now())] })
      }
      return res.json({ result: 0 })
    },
  })

  const limiters = createApiRateLimiters({
    storeMode: 'redis',
    redisUrl: ttlServer.url,
    redisToken: 'synthetic-redis-token',
    keyPrefix: 'uvs:rc:rl',
    policies: {
      api: { windowMs: 80, limit: 2 },
      auth: { windowMs: 80, limit: 1 },
    },
  })
  const url = await withServer(t, (app) => {
    app.use('/api/auth', limiters.auth)
    app.use('/api', limiters.api)
    app.get('/api/items', (_req, res) => res.json({ ok: true }))
    app.get('/api/auth/me', (_req, res) => res.json({ ok: true }))
  })

  assert.equal((await fetch(`${url}/api/auth/me`)).status, 200)
  // auth limit (1) blocks the second /api/auth/me even though api limit (2) still has capacity.
  assert.equal((await fetch(`${url}/api/auth/me`)).status, 429)
  // Distinct api policy prefix still has capacity for the same client IP.
  assert.equal((await fetch(`${url}/api/items`)).status, 200)
  assert.equal((await fetch(`${url}/api/items`)).status, 429)

  await new Promise((resolve) => setTimeout(resolve, 110))
  assert.equal((await fetch(`${url}/api/auth/me`)).status, 200)
  assert.equal((await fetch(`${url}/api/items`)).status, 200)
})

test('shared store shares counters across independent limiter instances with isolated policy prefixes', async (t) => {
  const sharedCounts = new Map()
  const policies = {
    api: { windowMs: 60_000, limit: 2 },
    auth: { windowMs: 60_000, limit: 1 },
  }
  const firstInstance = createApiRateLimiters({
    storeMode: 'redis',
    keyPrefix: 'uvs:test:rl',
    policies,
    createStore: createSharedMemoryAdapter(sharedCounts),
  })
  const secondInstance = createApiRateLimiters({
    storeMode: 'redis',
    keyPrefix: 'uvs:test:rl',
    policies,
    createStore: createSharedMemoryAdapter(sharedCounts),
  })

  const urlA = await withServer(t, (app) => {
    app.use('/api', firstInstance.api)
    app.get('/api/ping', (_req, res) => res.json({ ok: true }))
  })
  const urlB = await withServer(t, (app) => {
    app.use('/api', secondInstance.api)
    app.get('/api/ping', (_req, res) => res.json({ ok: true }))
  })

  assert.equal((await fetch(`${urlA}/api/ping`)).status, 200)
  assert.equal((await fetch(`${urlB}/api/ping`)).status, 200)
  assert.equal((await fetch(`${urlA}/api/ping`)).status, 429)
})

test('global /api limiter exempts exact webhook, health, and cron routes only', async (t) => {
  assert.equal(isExemptFromGlobalApiRateLimit({ path: '/webhooks/razorpay' }), true)
  assert.equal(isExemptFromGlobalApiRateLimit({ path: '/webhooks/razorpay/' }), true)
  assert.equal(isExemptFromGlobalApiRateLimit({ path: '/webhooks/shiprocket' }), true)
  assert.equal(isExemptFromGlobalApiRateLimit({ path: '/health' }), true)
  assert.equal(isExemptFromGlobalApiRateLimit({ path: '/cron/worker' }), true)
  assert.equal(isExemptFromGlobalApiRateLimit({ path: '/webhooks/razorpay/extra' }), false)
  assert.equal(isExemptFromGlobalApiRateLimit({ path: '/health-check' }), false)
  assert.equal(isExemptFromGlobalApiRateLimit({ path: '/cron/worker-extra' }), false)
  assert.equal(isExemptFromGlobalApiRateLimit({ path: '/products' }), false)

  const limiters = createApiRateLimiters({
    storeMode: 'memory',
    policies: { api: { windowMs: 60_000, limit: 1 } },
  })
  const url = await withServer(t, (app) => {
    app.use('/api', limiters.api)
    app.post('/api/webhooks/razorpay', (_req, res) => res.json({ ok: true }))
    app.post('/api/webhooks/shiprocket', (_req, res) => res.json({ ok: true }))
    app.get('/api/health', (_req, res) => res.json({ ok: true }))
    app.get('/api/cron/worker', (_req, res) => res.json({ ok: true }))
    app.get('/api/products', (_req, res) => res.json({ ok: true }))
  })

  for (let i = 0; i < 4; i += 1) {
    assert.equal((await fetch(`${url}/api/webhooks/razorpay`, { method: 'POST' })).status, 200)
    assert.equal((await fetch(`${url}/api/webhooks/shiprocket`, { method: 'POST' })).status, 200)
    assert.equal((await fetch(`${url}/api/health`)).status, 200)
    assert.equal((await fetch(`${url}/api/cron/worker`)).status, 200)
  }
  assert.equal((await fetch(`${url}/api/products`)).status, 200)
  assert.equal((await fetch(`${url}/api/products`)).status, 429)
})
