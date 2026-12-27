import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import test from 'node:test'
import {
  createWebhookRelayHandler,
  isAllowedDestination,
  MAX_BODY_BYTES,
  PREVIEW_WEBHOOK_TARGET,
  UPSTREAM_TIMEOUT_MS,
} from './relay.js'

const secret = 'unit-test-webhook-secret'
const oidcToken = 'unit-test-oidc-token'
const eventId = 'evt_test_123'
const env = {
  VERCEL_ENV: 'preview',
  RAZORPAY_ENV: 'test',
  RAZORPAY_TEST_WEBHOOK_SECRET: secret,
}

function signatureFor(body) {
  return createHmac('sha256', secret).update(body).digest('hex')
}

function requestFor(body, {
  signature = signatureFor(body),
  id = eventId,
  contentType = 'application/json',
  contentLength,
} = {}) {
  const headers = {
    'content-type': contentType,
    'x-razorpay-signature': signature,
    'x-razorpay-event-id': id,
  }
  if (contentLength !== undefined) headers['content-length'] = String(contentLength)
  return new Request('https://relay.example/api/razorpay-webhook', {
    method: 'POST',
    headers,
    body,
  })
}

function capturedEvent(extra = '') {
  return Buffer.from(`{"event":"payment.captured","payload":{}}${extra}`)
}

function createHandler({
  runtime = env,
  forwarded = [],
  logs = [],
  upstreamStatus = 200,
  upstreamBody = '',
  upstreamHeaders = {},
  fetchError,
  timeoutMs,
} = {}) {
  return createWebhookRelayHandler({
    env: runtime,
    getOidcToken: async () => oidcToken,
    logger: (...args) => logs.push(args),
    timeoutMs,
    fetchImpl: async (url, options) => {
      forwarded.push({ url, options })
      if (fetchError) throw fetchError
      return new Response(upstreamBody, { status: upstreamStatus, headers: upstreamHeaders })
    },
  })
}

test('valid signed Test webhook forwards identical bytes and original headers to the fixed Preview endpoint', async () => {
  const rawBody = Buffer.from('{\n"event":"payment.captured","payload":{}\n}\n')
  const forwarded = []
  const handler = createHandler({ forwarded })

  const response = await handler(requestFor(rawBody))

  assert.equal(response.status, 200)
  assert.deepEqual(forwarded[0].url, PREVIEW_WEBHOOK_TARGET)
  assert.deepEqual(Buffer.from(forwarded[0].options.body), rawBody)
  assert.equal(forwarded[0].options.headers['x-razorpay-signature'], signatureFor(rawBody))
  assert.equal(forwarded[0].options.headers['x-razorpay-event-id'], eventId)
  assert.equal(forwarded[0].options.headers['x-vercel-trusted-oidc-idp-token'], oidcToken)
  assert.equal(forwarded[0].options.redirect, 'manual')
  assert.ok(forwarded[0].options.signal instanceof AbortSignal)
})

test('invalid and altered-body signatures are rejected before OIDC or forwarding', async () => {
  let oidcCalls = 0
  const forwarded = []
  const handler = createWebhookRelayHandler({
    env,
    getOidcToken: async () => { oidcCalls += 1; return oidcToken },
    fetchImpl: async (...args) => { forwarded.push(args); return new Response('', { status: 200 }) },
  })
  const original = capturedEvent()

  const invalid = await handler(requestFor(original, { signature: 'invalid' }))
  const altered = await handler(requestFor(capturedEvent(' '), { signature: signatureFor(original) }))

  assert.equal(invalid.status, 401)
  assert.equal(altered.status, 401)
  assert.equal(oidcCalls, 0)
  assert.equal(forwarded.length, 0)
})

test('duplicate deliveries and a valid changed-payload replay are passed unchanged to the backend event ledger', async () => {
  const forwarded = []
  const handler = createHandler({ forwarded })
  const firstBody = capturedEvent()
  const changedBody = Buffer.from('{"event":"payment.captured","payload":{"changed":true}}')

  assert.equal((await handler(requestFor(firstBody, { id: 'evt_replay' }))).status, 200)
  assert.equal((await handler(requestFor(firstBody, { id: 'evt_replay' }))).status, 200)
  assert.equal((await handler(requestFor(changedBody, { id: 'evt_replay' }))).status, 200)
  assert.equal(forwarded.length, 3)
  assert.deepEqual(Buffer.from(forwarded[0].options.body), firstBody)
  assert.deepEqual(Buffer.from(forwarded[1].options.body), firstBody)
  assert.deepEqual(Buffer.from(forwarded[2].options.body), changedBody)
  assert.equal(forwarded[2].options.headers['x-razorpay-event-id'], 'evt_replay')
})

test('destination is immutable and runtime rejects destination overrides and non-Preview or Live configuration', async (t) => {
  assert.equal(isAllowedDestination(PREVIEW_WEBHOOK_TARGET), true)
  for (const destination of [
    'https://attacker.example/api/webhooks/razorpay',
    'https://uvs-frontend.vercel.app/api/webhooks/razorpay',
    `${PREVIEW_WEBHOOK_TARGET}?next=https://attacker.example`,
    `${PREVIEW_WEBHOOK_TARGET}/`,
  ]) {
    assert.equal(isAllowedDestination(destination), false)
  }

  const invalidConfigurations = [
    { ...env, VERCEL_ENV: 'production' },
    { ...env, RAZORPAY_ENV: 'live' },
    { ...env, RAZORPAY_LIVE_KEY_SECRET: 'not-a-real-secret' },
    { ...env, RAZORPAY_PREVIEW_WEBHOOK_URL: 'https://attacker.example' },
    { ...env, RAZORPAY_TEST_WEBHOOK_SECRET: ' ' },
  ]
  for (const runtime of invalidConfigurations) {
    await t.test('rejects invalid runtime configuration', async () => {
      let fetchCalls = 0
      const handler = createWebhookRelayHandler({
        env: runtime,
        getOidcToken: async () => oidcToken,
        fetchImpl: async () => { fetchCalls += 1; return new Response('', { status: 200 }) },
      })
      assert.equal((await handler(requestFor(capturedEvent()))).status, 503)
      assert.equal(fetchCalls, 0)
    })
  }
})

test('oversized bodies, invalid event IDs, and unsupported media types are rejected', async () => {
  const handler = createHandler()
  const oversized = Buffer.concat([
    Buffer.from('{"event":"payment.captured","payload":{}}'),
    Buffer.alloc(MAX_BODY_BYTES + 1 - Buffer.byteLength('{"event":"payment.captured","payload":{}}'), 32),
  ])
  const tooLarge = await handler(requestFor(oversized, { contentLength: oversized.length }))
  const invalidId = await handler(requestFor(capturedEvent(), { id: 'bad event id' }))
  const unsupportedType = await handler(requestFor(capturedEvent(), { contentType: 'text/plain' }))

  assert.equal(tooLarge.status, 413)
  assert.equal(invalidId.status, 400)
  assert.equal(unsupportedType.status, 415)
})

test('non-JSON signed payloads are rejected without forwarding', async () => {
  const forwarded = []
  const handler = createHandler({ forwarded })
  const response = await handler(requestFor(Buffer.from('not json')))

  assert.equal(response.status, 400)
  assert.equal(forwarded.length, 0)
})

test('unknown signed event types are acknowledged without forwarding', async () => {
  const forwarded = []
  const handler = createHandler({ forwarded })
  const response = await handler(requestFor(Buffer.from('{"event":"unsubscribed.event"}')))

  assert.equal(response.status, 200)
  assert.equal(forwarded.length, 0)
})

test('forwarding failures return a retryable response and log no sensitive values', async () => {
  const logs = []
  const body = capturedEvent()
  const handler = createHandler({
    logs,
    fetchError: new Error('must not appear in logs'),
  })

  const response = await handler(requestFor(body))
  const logText = JSON.stringify(logs)

  assert.equal(response.status, 503)
  assert.equal(logText.includes('must not appear in logs'), false)
  assert.equal(logText.includes(secret), false)
  assert.equal(logText.includes(oidcToken), false)
  assert.equal(logText.includes(eventId), false)
  assert.equal(logText.includes(body.toString()), false)
})

test('upstream rejection and OIDC failure remain retryable without exposing details', async () => {
  const rejectLogs = []
  const body = capturedEvent()
  const sig = signatureFor(body)
  const fakeJwt = 'eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiIxMjMifQ.signaturepart'
  const rejected = createHandler({
    logs: rejectLogs,
    upstreamStatus: 403,
    upstreamHeaders: {
      'content-type': 'application/json',
      'x-vercel-error': 'TRUSTED_SOURCES_ENVIRONMENT_MISMATCH',
    },
    upstreamBody: JSON.stringify({
      error: {
        code: 'TRUSTED_SOURCES_ENVIRONMENT_MISMATCH',
        message: `Access denied for ${secret} token ${oidcToken} sig ${sig} jwt ${fakeJwt} ` + 'x'.repeat(240),
        extra: 'must-not-be-logged',
      },
      payload: { secret: 'must-not-be-logged' },
    }),
  })
  assert.equal((await rejected(requestFor(body))).status, 503)
  assert.equal(rejectLogs.length, 1)
  assert.equal(rejectLogs[0][0], 'razorpay_relay.forward_failed')
  assert.equal(rejectLogs[0][1].reason, 'upstream_rejected')
  assert.equal(rejectLogs[0][1].status, 403)
  assert.equal(rejectLogs[0][1].xVercelError, 'TRUSTED_SOURCES_ENVIRONMENT_MISMATCH')
  assert.equal(rejectLogs[0][1].errorCode, 'TRUSTED_SOURCES_ENVIRONMENT_MISMATCH')
  assert.ok(rejectLogs[0][1].errorMessage.endsWith('...'))
  assert.ok(rejectLogs[0][1].errorMessage.length <= 163)
  const serialized = JSON.stringify(rejectLogs)
  for (const privateValue of [secret, oidcToken, sig, fakeJwt, 'must-not-be-logged', eventId]) {
    assert.equal(serialized.includes(privateValue), false)
  }

  const htmlLogs = []
  const htmlRejected = createHandler({
    logs: htmlLogs,
    upstreamStatus: 403,
    upstreamHeaders: {
      'content-type': 'text/html; charset=utf-8',
      'x-vercel-error': 'FORBIDDEN',
    },
    upstreamBody: '<!doctype html><html><head><title>Authentication Required</title></head><body>TRUSTED_SOURCES_UNAUTHORIZED private html</body></html>',
  })
  assert.equal((await htmlRejected(requestFor(body))).status, 503)
  assert.equal(htmlLogs[0][1].xVercelError, 'FORBIDDEN')
  assert.equal(htmlLogs[0][1].errorCode, 'TRUSTED_SOURCES_UNAUTHORIZED')
  assert.equal(htmlLogs[0][1].errorMessage, 'Authentication Required')
  assert.equal(JSON.stringify(htmlLogs).includes('private html'), false)

  const logs = []
  const noToken = createWebhookRelayHandler({
    env,
    getOidcToken: async () => { throw new Error('sensitive token detail') },
    fetchImpl: async () => assert.fail('must not forward without OIDC'),
    logger: (...args) => logs.push(args),
  })
  const response = await noToken(requestFor(capturedEvent()))
  assert.equal(response.status, 503)
  assert.equal(JSON.stringify(logs).includes('sensitive token detail'), false)
})

test('upstream timeouts abort forwarding and return a retryable response', async () => {
  assert.equal(UPSTREAM_TIMEOUT_MS, 25000)
  const handler = createWebhookRelayHandler({
    env,
    getOidcToken: async () => oidcToken,
    timeoutMs: 1,
    logger: () => {},
    fetchImpl: async (_url, { signal }) => new Promise((_resolve, reject) => {
      const onAbort = () => reject(new Error('timeout details must remain private'))
      if (signal.aborted) onAbort()
      else signal.addEventListener('abort', onAbort, { once: true })
    }),
  })

  const response = await handler(requestFor(capturedEvent()))
  assert.equal(response.status, 503)
})

test('non-POST methods are rejected', async () => {
  const handler = createHandler()
  const response = await handler(new Request('https://relay.example/api/razorpay-webhook'))
  assert.equal(response.status, 405)
})
