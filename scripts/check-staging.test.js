import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { parse } from 'dotenv'
import { checkPreview } from './check-staging.js'

const fixture = parse(readFileSync(new URL('../docs/staging-preview.example', import.meta.url)))

test('preview settings pass with synthetic credentials and isolated staging identity', () => {
  assert.doesNotThrow(() => checkPreview(fixture))
})

test('preview rejects wrong targets, live payments, jobs and exposed secrets', () => {
  for (const change of [
    { VERCEL_ENV: 'production' }, { DATABASE_URL: 'postgresql://localhost:5432/dev' },
    { DIRECT_URL: 'postgresql://db.aaaaaaaaaaaaaaaaaaaa.supabase.co:5432/postgres' },
    { RAZORPAY_ENV: 'live' }, { RAZORPAY_LIVE_KEY_ID: 'rzp_live_fixture' },
    { RAZORPAY_TEST_WEBHOOK_SECRET: fixture.RAZORPAY_TEST_KEY_SECRET },
    { UVS_PROCESS_ROLE: 'worker' }, { EMAIL_MODE: 'smtp' }, { SHIPPING_MODE: 'shiprocket' },
    { ALLOW_PREVIEW_MOCK_SHIPPING: 'false' },
    { SUPABASE_URL: 'https://other.example.invalid' }, { VITE_PRIVATE_KEY: 'fixture' },
  ]) {
    assert.throws(() => checkPreview({ ...fixture, ...change }), Object.keys(change)[0])
  }
})
