import assert from 'node:assert/strict'
import test from 'node:test'
import { loadConfig } from '../server/config.js'
import { localCommands } from './dev-local.js'

const local = {
  NODE_ENV: 'development',
  UVS_PROCESS_ROLE: 'combined',
  AUTH_JWT_SECRET: 'a'.repeat(36),
  DATABASE_URL: 'postgresql://127.0.0.1:5432/uvs_dev',
  PAYMENT_MODE: 'mock',
  SHIPPING_MODE: 'mock',
  EMAIL_MODE: 'mock',
}

const gateway = {
  ...local,
  PAYMENT_MODE: 'razorpay',
  RAZORPAY_ENV: 'test',
  RAZORPAY_CAPTURE_MODE: 'automatic',
  RAZORPAY_TEST_KEY_ID: 'rzp_test_fixture',
  RAZORPAY_TEST_KEY_SECRET: 'synthetic-test-fixture',
  RAZORPAY_TEST_WEBHOOK_SECRET: 'w'.repeat(36),
}

for (const env of [local, gateway]) {
  test(`dev:all preserves ${env.PAYMENT_MODE} and starts only the API and storefront`, () => {
    const commands = localCommands(env)
    assert.deepEqual(commands.map(c => c.command), ['npm run server', 'npm run dev -- --host 127.0.0.1 --strictPort'])
    const config = loadConfig({ ...env, ...commands[0].env })
    assert.equal(config.razorpay.mode, env.PAYMENT_MODE)
    assert.equal(config.razorpay.environment, env.RAZORPAY_ENV)
    assert.equal(config.app.processRole, 'api')
    assert.equal(config.app.backgroundJobsEnabled, false)
    assert.equal(commands[1].env.VITE_API_URL, '/api')
  })
}

test('dev:all rejects unsafe settings before launching either process', () => {
  for (const override of [
    { NODE_ENV: 'production' }, { VERCEL_ENV: 'preview' },
    { DATABASE_URL: 'postgresql://db.example.test:5432/uvs' }, { DATABASE_URL: undefined },
    { BACKGROUND_JOBS_ENABLED: 'true' }, { RAZORPAY_ENV: 'live' },
    { PAYMENT_MODE: undefined }, { RAZORPAY_TEST_KEY_SECRET: undefined },
    { SHIPPING_MODE: 'shiprocket' }, { EMAIL_MODE: 'smtp' },
  ]) {
    assert.throws(() => localCommands({ ...gateway, ...override }), Object.keys(override)[0])
  }
})
