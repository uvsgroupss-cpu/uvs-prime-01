import assert from 'node:assert/strict'
import express from 'express'
import test from 'node:test'
import {
  configureApiProxyTrust,
  createApiSecurityMiddleware,
  createCorsMiddleware,
  createCsrfOriginMiddleware,
  resolveTrustVercelProxy,
  shouldEnableHsts,
} from './http-security.js'
import { requestCorrelation } from './request-correlation.js'

async function withTestServer(t, configure) {
  const app = express()
  configure(app)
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

test('CORS allows only exact configured origins without credentials', async (t) => {
  const allowedOrigin = 'https://store.example.test'
  const url = await withTestServer(t, (app) => {
    app.use(requestCorrelation)
    app.use(createCorsMiddleware([allowedOrigin]))
    app.get('/resource', (_request, response) => response.json({ ok: true }))
  })

  const allowed = await fetch(`${url}/resource`, { headers: { Origin: allowedOrigin } })
  assert.equal(allowed.status, 200)
  assert.equal(allowed.headers.get('access-control-allow-origin'), allowedOrigin)
  assert.equal(allowed.headers.get('access-control-allow-credentials'), null)
  assert.match(allowed.headers.get('x-request-id'), /^[0-9a-f-]{36}$/i)
  assert.match(allowed.headers.get('access-control-expose-headers'), /X-Request-Id/i)

  const rejected = await fetch(`${url}/resource`, { headers: { Origin: 'https://evil.example.test' } })
  assert.equal(rejected.status, 403)
  assert.equal(rejected.headers.get('access-control-allow-origin'), null)
  assert.deepEqual(await rejected.json(), {
    error: { message: 'This website origin is not allowed by the API.' },
  })

  const nonBrowser = await fetch(`${url}/resource`)
  assert.equal(nonBrowser.status, 200)
  assert.equal(nonBrowser.headers.get('access-control-allow-origin'), null)
})

test('Preview CORS allows its validated Vercel deployment origin and configured origins only', async (t) => {
  const deploymentOrigin = 'https://uvs-frontend-b28pmyhxo-uvs3.vercel.app'
  const configuredOrigin = 'https://store.example.test'
  const url = await withTestServer(t, (app) => {
    app.use(createCorsMiddleware([configuredOrigin], {
      vercelEnv: 'preview',
      vercelUrl: 'uvs-frontend-b28pmyhxo-uvs3.vercel.app',
    }))
    app.get('/resource', (_request, response) => response.json({ ok: true }))
  })

  const deploymentRequest = await fetch(`${url}/resource`, { headers: { Origin: deploymentOrigin } })
  assert.equal(deploymentRequest.status, 200)
  assert.equal(deploymentRequest.headers.get('access-control-allow-origin'), deploymentOrigin)

  const configuredRequest = await fetch(`${url}/resource`, { headers: { Origin: configuredOrigin } })
  assert.equal(configuredRequest.status, 200)
  assert.equal(configuredRequest.headers.get('access-control-allow-origin'), configuredOrigin)

  const unrelatedRequest = await fetch(`${url}/resource`, { headers: { Origin: 'https://unrelated.example.test' } })
  assert.equal(unrelatedRequest.status, 403)
  assert.equal(unrelatedRequest.headers.get('access-control-allow-origin'), null)
})

test('Production CORS does not add the Vercel deployment origin and preserves FRONTEND_URL', async (t) => {
  const configuredOrigin = 'https://store.example.test'
  const url = await withTestServer(t, (app) => {
    app.use(createCorsMiddleware([configuredOrigin], {
      vercelEnv: 'production',
      vercelUrl: 'uvs-frontend-b28pmyhxo-uvs3.vercel.app',
    }))
    app.get('/resource', (_request, response) => response.json({ ok: true }))
  })

  const configuredRequest = await fetch(`${url}/resource`, { headers: { Origin: configuredOrigin } })
  assert.equal(configuredRequest.status, 200)
  assert.equal(configuredRequest.headers.get('access-control-allow-origin'), configuredOrigin)

  const previewRequest = await fetch(`${url}/resource`, {
    headers: { Origin: 'https://uvs-frontend-b28pmyhxo-uvs3.vercel.app' },
  })
  assert.equal(previewRequest.status, 403)
  assert.equal(previewRequest.headers.get('access-control-allow-origin'), null)
})

test('Preview CORS fails closed for missing or malformed VERCEL_URL', async (t) => {
  const deploymentOrigin = 'https://uvs-frontend-b28pmyhxo-uvs3.vercel.app'
  const malformedUrls = [
    undefined,
    '',
    'https://uvs-frontend-b28pmyhxo-uvs3.vercel.app',
    'uvs-frontend-b28pmyhxo-uvs3.vercel.app/path',
    'uvs-frontend-b28pmyhxo-uvs3.vercel.app:443',
    'preview.example.test',
    'uvs-frontend-b28pmyhxo-uvs3.vercel.app.evil.test',
  ]

  for (const vercelUrl of malformedUrls) {
    const url = await withTestServer(t, (app) => {
      app.use(createCorsMiddleware([], { vercelEnv: 'preview', vercelUrl }))
      app.get('/resource', (_request, response) => response.json({ ok: true }))
    })
    const response = await fetch(`${url}/resource`, { headers: { Origin: deploymentOrigin } })
    assert.equal(response.status, 403, `Expected VERCEL_URL ${String(vercelUrl)} to fail closed`)
    assert.equal(response.headers.get('access-control-allow-origin'), null)
  }
})

test('CORS preflight returns the configured methods and headers only for allowed origins', async (t) => {
  const allowedOrigin = 'https://store.example.test'
  const url = await withTestServer(t, (app) => app.use(createCorsMiddleware([allowedOrigin])))

  const response = await fetch(`${url}/resource`, {
    method: 'OPTIONS',
    headers: {
      Origin: allowedOrigin,
      'Access-Control-Request-Method': 'PATCH',
      'Access-Control-Request-Headers': 'authorization,x-media-kind',
    },
  })
  assert.equal(response.status, 204)
  assert.equal(response.headers.get('access-control-allow-origin'), allowedOrigin)
  assert.match(response.headers.get('access-control-allow-methods'), /PATCH/)
  assert.match(response.headers.get('access-control-allow-headers'), /Authorization/i)
  assert.equal(response.headers.get('access-control-allow-credentials'), null)
})

test('API CSP allows configured media origin and excludes arbitrary HTTPS images', async (t) => {
  const mediaOrigin = 'https://project.supabase.co'
  const url = await withTestServer(t, (app) => {
    app.use(createApiSecurityMiddleware({ mediaOrigin }))
    app.get('/resource', (_request, response) => response.json({ ok: true }))
  })

  const response = await fetch(`${url}/resource`)
  const policy = response.headers.get('content-security-policy')
  const imageSourceDirective = policy.split(';').find((directive) => directive.trim().startsWith('img-src'))
  assert.equal(imageSourceDirective.trim(), `img-src 'self' data: blob: ${mediaOrigin}`)
  assert.ok(policy.includes('script-src \'self\' https://checkout.razorpay.com https://accounts.google.com/gsi/client'))
  assert.equal(response.headers.get('x-powered-by'), null)
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff')
})

test('proxy forwarding headers do not override client IP or protocol when trust is disabled', async (t) => {
  const url = await withTestServer(t, (app) => {
    configureApiProxyTrust(app)
    app.get('/request-info', (request, response) => {
      response.json({ ip: request.ip, protocol: request.protocol })
    })
  })

  const response = await fetch(`${url}/request-info`, {
    headers: {
      'X-Forwarded-For': '203.0.113.10',
      'X-Forwarded-Proto': 'https',
    },
  })
  const requestInfo = await response.json()
  assert.equal(requestInfo.ip, '127.0.0.1')
  assert.equal(requestInfo.protocol, 'http')
})

test('Preview trusts only the Vercel forwarding hop for client IP resolution', async (t) => {
  const url = await withTestServer(t, (app) => {
    configureApiProxyTrust(app, { trustVercelPreviewProxy: true })
    app.get('/request-info', (request, response) => {
      response.json({ ip: request.ip, trustProxy: app.get('trust proxy') })
    })
  })

  const response = await fetch(`${url}/request-info`, {
    headers: {
      'X-Forwarded-For': '203.0.113.10',
      Forwarded: 'for=203.0.113.10',
    },
  })
  const requestInfo = await response.json()
  assert.equal(requestInfo.ip, '203.0.113.10')
  assert.equal(requestInfo.trustProxy, 1)
})

test('Vercel proxy trust enables single-hop trust in Preview and Production only', () => {
  assert.equal(resolveTrustVercelProxy({ VERCEL: '1', VERCEL_ENV: 'preview' }), true)
  assert.equal(resolveTrustVercelProxy({ VERCEL: '1', VERCEL_ENV: 'production' }), true)
  assert.equal(resolveTrustVercelProxy({ VERCEL: '1', VERCEL_ENV: 'development' }), false)
  assert.equal(resolveTrustVercelProxy({ VERCEL_ENV: 'production' }), false)
  assert.equal(resolveTrustVercelProxy({}), false)
})

test('HSTS is emitted only when explicitly enabled for HTTPS production', async (t) => {
  assert.equal(shouldEnableHsts({ NODE_ENV: 'production', VERCEL_ENV: 'production' }), true)
  assert.equal(shouldEnableHsts({ NODE_ENV: 'production', VERCEL_ENV: 'preview' }), false)
  assert.equal(shouldEnableHsts({ NODE_ENV: 'development', VERCEL_ENV: 'development' }), false)
  assert.equal(shouldEnableHsts({ NODE_ENV: 'production' }), false)

  const disabledUrl = await withTestServer(t, (app) => {
    app.use(createApiSecurityMiddleware({ enableHsts: false }))
    app.get('/ok', (_request, response) => response.json({ ok: true }))
  })
  const disabledResponse = await fetch(`${disabledUrl}/ok`)
  assert.equal(disabledResponse.headers.get('strict-transport-security'), null)

  const enabledUrl = await withTestServer(t, (app) => {
    app.use(createApiSecurityMiddleware({ enableHsts: true }))
    app.get('/ok', (_request, response) => response.json({ ok: true }))
  })
  const enabledResponse = await fetch(`${enabledUrl}/ok`)
  const hsts = enabledResponse.headers.get('strict-transport-security')
  assert.equal(hsts, 'max-age=15552000')
  assert.equal(/includeSubDomains/i.test(hsts), false)
})

test('CSRF origin check blocks cross-site and originless cookie mutations while allowing same-origin, Bearer, and webhooks', async (t) => {
  const allowedOrigin = 'https://store.example.test'
  const cookieHeader = 'uvsprime_session=synthetic-session-cookie'
  const url = await withTestServer(t, (app) => {
    app.use(createCsrfOriginMiddleware([allowedOrigin], {
      vercelEnv: 'preview',
      vercelUrl: 'uvs-frontend-preview-abc123.vercel.app',
    }))
    app.post('/api/orders', (_req, res) => res.json({ ok: true }))
    app.get('/api/orders', (_req, res) => res.json({ ok: true }))
    app.post('/api/webhooks/razorpay', (_req, res) => res.json({ ok: true }))
  })

  // Safe GET with cookie passes without Origin
  assert.equal((await fetch(`${url}/api/orders`, { headers: { Cookie: cookieHeader } })).status, 200)
  // Bearer-only mutation without cookie passes without Origin
  assert.equal((await fetch(`${url}/api/orders`, { method: 'POST', headers: { Authorization: 'Bearer abc' } })).status, 200)
  // Webhook mutation bypasses CSRF origin check
  assert.equal((await fetch(`${url}/api/webhooks/razorpay`, { method: 'POST', headers: { Cookie: cookieHeader } })).status, 200)
  // Cookie mutation with no Origin or Referer -> 403
  assert.equal((await fetch(`${url}/api/orders`, { method: 'POST', headers: { Cookie: cookieHeader } })).status, 403)
  // Cookie mutation from untrusted Origin -> 403
  assert.equal((await fetch(`${url}/api/orders`, { method: 'POST', headers: { Cookie: cookieHeader, Origin: 'https://evil.example.test' } })).status, 403)
  // Cookie mutation with Sec-Fetch-Site: cross-site -> 403
  assert.equal((await fetch(`${url}/api/orders`, { method: 'POST', headers: { Cookie: cookieHeader, Origin: allowedOrigin, 'Sec-Fetch-Site': 'cross-site' } })).status, 403)
  // Cookie mutation from configured allowed Origin -> 200
  assert.equal((await fetch(`${url}/api/orders`, { method: 'POST', headers: { Cookie: cookieHeader, Origin: allowedOrigin } })).status, 200)
  // Cookie mutation from Preview deployment Origin -> 200
  assert.equal((await fetch(`${url}/api/orders`, { method: 'POST', headers: { Cookie: cookieHeader, Origin: 'https://uvs-frontend-preview-abc123.vercel.app' } })).status, 200)
  // Cookie mutation with trusted Referer when Origin absent -> 200
  assert.equal((await fetch(`${url}/api/orders`, { method: 'POST', headers: { Cookie: cookieHeader, Referer: `${allowedOrigin}/checkout` } })).status, 200)
})
