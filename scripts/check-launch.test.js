import assert from 'node:assert/strict'
import test from 'node:test'
import { launchBlockers } from './check-launch.js'

test('launch checks flag simulations and identify settings without printing their values', () => {
  const fields = launchBlockers({
    NODE_ENV: 'development', PAYMENT_MODE: 'razorpay', RAZORPAY_ENV: 'test',
    SHIPPING_MODE: 'mock', EMAIL_MODE: 'mock', MOCK_COD_ENABLED: 'true',
    RAZORPAY_TEST_KEY_SECRET: 'synthetic-secret', CRON_SECRET: 'short-secret',
  }, { cron: true })
  for (const field of ['RAZORPAY_ENV', 'RAZORPAY_LIVE_WEBHOOK_SECRET', 'SHIPPING_MODE',
    'MOCK_COD_ENABLED', 'EMAIL_MODE', 'SMTP_PASS', 'CRON_SECRET']) assert.ok(fields.includes(field), field)
  assert.doesNotMatch(JSON.stringify(fields), /synthetic-secret|short-secret/)
})

test('Shiprocket accepts either API user credentials or token and cron is optional for a dedicated worker', () => {
  const env = {
    SHIPROCKET_EMAIL: 'courier@example.test', SHIPROCKET_PASSWORD: 'synthetic',
    PASSWORD_RESET_URL: 'http://localhost:5173/reset-password', PUBLIC_SITE_URL: 'https://example.test',
  }
  for (const config of [env, { ...env, SHIPROCKET_EMAIL: '', SHIPROCKET_PASSWORD: '', SHIPROCKET_TOKEN: 'synthetic' }]) {
    const fields = launchBlockers(config)
    assert.ok(fields.includes('PASSWORD_RESET_URL'))
    assert.ok(!fields.includes('PUBLIC_SITE_URL'))
    assert.ok(!fields.includes('CRON_SECRET'))
    assert.ok(!fields.some((name) => name.startsWith('SHIPROCKET_TOKEN')))
  }
})
test('launch checks reject a local database, mismatched COD settings and unsupported mail ports', () => {
  const fields = launchBlockers({
    NODE_ENV: 'production', VERCEL_ENV: 'production',
    DATABASE_URL: 'postgresql://localhost:5432/local', SMTP_PORT: '25',
    COD_ENABLED: 'true', SHIPROCKET_COD_SHIPMENT_ENABLED: 'false',
  })
  assert.ok(fields.some((field) => field.startsWith('DATABASE_URL')))
  assert.ok(fields.includes('SMTP_PORT'))
  assert.ok(fields.includes('SHIPROCKET_COD_SHIPMENT_ENABLED'))
})

