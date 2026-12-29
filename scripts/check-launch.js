import { ConfigurationError, loadConfig } from '../server/config.js'
import { assertRuntimeDatabaseTarget } from '../server/database-target.js'
import { MAX_COD_ORDER_VALUE_PAISE } from '../server/cod-eligibility.js'

function publicHttps(value) {
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && !url.username && !url.password
      && !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  } catch {
    return false
  }
}

// Report setting names only. This check never writes configuration or contacts providers.
export function launchBlockers(env, { cron = false } = {}) {
  const fields = new Set()
  if (env.VERCEL_ENV !== 'production') fields.add('VERCEL_ENV')
  try {
    assertRuntimeDatabaseTarget({ ...env, NODE_ENV: 'production', VERCEL_ENV: 'production' })
  } catch {
    fields.add('DATABASE_URL / DIRECT_URL / production project reference')
  }
  const required = (field) => {
    if (!env[field]?.trim()) fields.add(field)
  }
  if (env.NODE_ENV !== 'production') fields.add('NODE_ENV')
  if (env.UVS_PROCESS_ROLE !== 'api') fields.add('UVS_PROCESS_ROLE')
  if (env.PAYMENT_MODE !== 'razorpay') fields.add('PAYMENT_MODE')
  if (env.RAZORPAY_ENV !== 'live') fields.add('RAZORPAY_ENV')
  if (env.SHIPPING_MODE !== 'shiprocket') fields.add('SHIPPING_MODE')
  if (env.EMAIL_MODE !== 'smtp') fields.add('EMAIL_MODE')
  if (!['465', '587'].includes(env.SMTP_PORT?.trim())) fields.add('SMTP_PORT')
  if (env.COD_ENABLED !== 'false' && env.SHIPROCKET_COD_SHIPMENT_ENABLED === 'false') {
    fields.add('SHIPROCKET_COD_SHIPMENT_ENABLED')
  }
  if (env.MOCK_COD_ENABLED === 'true') fields.add('MOCK_COD_ENABLED')
  if (!publicHttps(env.PUBLIC_SITE_URL)) fields.add('PUBLIC_SITE_URL')
  if (!publicHttps(env.PASSWORD_RESET_URL)) fields.add('PASSWORD_RESET_URL')
  if (cron && Buffer.byteLength(env.CRON_SECRET?.trim() || '') < 32) fields.add('CRON_SECRET')
  for (const key of ['RAZORPAY_LIVE_KEY_ID', 'RAZORPAY_LIVE_KEY_SECRET', 'RAZORPAY_LIVE_WEBHOOK_SECRET',
    'SHIPROCKET_PICKUP_LOCATION', 'SHIPROCKET_PICKUP_PINCODE', 'SHIPROCKET_WEBHOOK_TOKEN',
    'SMTP_USER', 'SMTP_PASS', 'SMTP_PORT', 'EMAIL_FROM']) required(key)
  if (!env.SHIPROCKET_TOKEN?.trim() && !(env.SHIPROCKET_EMAIL?.trim() && env.SHIPROCKET_PASSWORD?.trim())) {
    fields.add('SHIPROCKET_TOKEN or SHIPROCKET_EMAIL + SHIPROCKET_PASSWORD')
  }
  try {
    loadConfig(env)
  } catch (error) {
    if (!(error instanceof ConfigurationError)) throw error
    for (const issue of error.issues) fields.add(issue.field)
  }
  return [...fields].sort()
}

if (import.meta.main) {
  const fields = launchBlockers(process.env, { cron: process.argv.includes('--cron') })
  console.log('Real COD cap in rupees', MAX_COD_ORDER_VALUE_PAISE / 100)
  if (fields.length) {
    console.log('Missing or incompatible launch settings')
    for (const field of fields) console.log('-', field)
    process.exitCode = 1
  } else {
    console.log('Local configuration checks passed. Verify provider delivery, scheduling and restore separately.')
  }
}
