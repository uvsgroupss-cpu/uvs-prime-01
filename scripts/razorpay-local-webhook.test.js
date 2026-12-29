import assert from 'node:assert/strict'
import test from 'node:test'
import { once } from 'node:events'
import { checkTestSettings, localWebhookApp, webhookPath } from './razorpay-local-webhook.js'

test('local Razorpay receiver requires development, test-only payments and local storage', () => {
  const env = {
    NODE_ENV: 'development', PAYMENT_MODE: 'razorpay', RAZORPAY_ENV: 'test',
    SHIPPING_MODE: 'mock', EMAIL_MODE: 'mock', DATABASE_URL: 'postgresql://127.0.0.1:5432/fixture',
    RAZORPAY_TEST_WEBHOOK_SECRET: 'w'.repeat(40), RAZORPAY_TEST_KEY_SECRET: 'a'.repeat(32),
  }
  assert.doesNotThrow(() => checkTestSettings(env, 'test'))
  for (const override of [
    { NODE_ENV: 'production' }, { VERCEL_ENV: 'preview' }, { RAZORPAY_ENV: 'live' },
    { DATABASE_URL: 'postgresql://database.invalid:5432/fixture' }, { PAYMENT_MODE: 'mock' },
    { SHIPPING_MODE: 'shiprocket' }, { EMAIL_MODE: 'smtp' }, { RAZORPAY_TEST_WEBHOOK_SECRET: 'short' },
    { RAZORPAY_TEST_KEY_SECRET: env.RAZORPAY_TEST_WEBHOOK_SECRET },
  ]) assert.throws(() => checkTestSettings({ ...env, ...override }, 'test'))
  assert.throws(() => checkTestSettings(env, 'live'))
  assert.throws(() => checkTestSettings(env, null))
})

test('local receiver isolates the raw callback and refuses admin, store, cron and malformed requests', async (t) => {
  const raw = '{ "event" : "payment.authorized" }\n'
  const calls = []
  const server = localWebhookApp((request, response) => {
    calls.push(request.body.toString('utf8'))
    response.sendStatus(401)
  }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => new Promise((resolve) => server.close(resolve)))
  const origin = 'http://127.0.0.1:' + server.address().port
  const post = (path, body = raw) => fetch(origin + path, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body,
  })
  for (const path of ['/', '/api/health', '/api/admin/orders', '/api/cron/worker', '/api/webhooks/shiprocket']) {
    assert.equal((await post(path)).status, 404)
  }
  assert.equal((await fetch(origin + webhookPath)).status, 404)
  assert.equal((await fetch(origin + webhookPath, { method: 'POST', body: raw })).status, 415)
  assert.equal((await post(webhookPath, 'x'.repeat(1024 * 1024 + 1))).status, 413)
  assert.equal((await post(webhookPath)).status, 401)
  assert.deepEqual(calls, [raw])
})
