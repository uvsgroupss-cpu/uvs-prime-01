import { pathToFileURL } from 'node:url'
import path from 'node:path'
import {
  previewOrderEmail,
  previewPasswordResetEmail,
} from '../server/email.js'
import { PROVIDER_OUTCOMES } from '../server/provider-outcomes.js'

const RESEND_API_URL = 'https://api.resend.com/emails'
const DUMMY_RESET_CODE = '0000000000000000000000000000000000000000000000000000000000000000'
const TEMPLATE_NAMES = new Set([
  'order-confirmation',
  'payment-success',
  'payment-failure',
  'order-cancellation',
  'refund',
  'password-reset',
])

function isValidEmail(value) {
  return typeof value === 'string'
    && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)
    && !/[\r\n]/.test(value)
}

function safeHttpsUrl(value) {
  if (typeof value !== 'string' || !value.trim()) return null
  try {
    const url = new URL(value)
    if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) return null
    return url
  } catch {
    return null
  }
}

function readTestConfiguration() {
  if (process.env.NODE_ENV !== 'staging'
    || process.env.EMAIL_MODE !== 'mock'
    || process.env.EMAIL_TEST_MODE !== 'true') {
    throw new Error('Staging email test sending is not enabled for this environment.')
  }

  const rawApiKey = process.env.EMAIL_TEST_RESEND_API_KEY
  const rawFrom = process.env.EMAIL_TEST_FROM
  const apiKey = rawApiKey?.trim()
  const from = rawFrom?.trim()
  const recipients = process.env.EMAIL_TEST_ALLOWED_RECIPIENTS?.split(',').map((item) => item.trim())
  const assetUrls = process.env.EMAIL_TEST_ASSET_URLS?.split(',').map((item) => item.trim())
  const publicSiteUrl = safeHttpsUrl(process.env.PUBLIC_SITE_URL?.trim())
  const resetUrl = safeHttpsUrl(process.env.PASSWORD_RESET_URL?.trim())
  const senderAddress = from?.match(/<([^<>]+)>$/)?.[1] || from

  if (!apiKey || /[\r\n]/.test(rawApiKey || '') || !from || /[\r\n]/.test(rawFrom || '')
    || !isValidEmail(senderAddress)
    || !recipients?.length || recipients.some((recipient) => !isValidEmail(recipient) || recipient.includes('*'))
    || new Set(recipients).size !== recipients.length
    || !publicSiteUrl || !resetUrl || publicSiteUrl.origin !== resetUrl.origin
    || !assetUrls || assetUrls.length !== 3 || new Set(assetUrls).size !== assetUrls.length
    || assetUrls.some((assetUrl) => !safeHttpsUrl(assetUrl))) {
    throw new Error('Staging email test configuration is incomplete or invalid.')
  }

  const logoUrl = new URL('/Brand/uvs-prime-logo.png', publicSiteUrl).href
  if (assetUrls[0] !== logoUrl) {
    throw new Error('The approved asset list must begin with the original staging logo URL.')
  }

  return { apiKey, from, recipients, assetUrls }
}

function createSyntheticOrder(recipient, productImageUrls, paymentStatus, status = 'confirmed') {
  return {
    orderNumber: 'STAGING-EMAIL-TEST-001',
    createdAt: '2026-11-11T12:00:00.000Z',
    contactEmail: recipient,
    paymentMethod: 'online',
    paymentStatus,
    status,
    subtotal: '1498.00',
    discount: '0.00',
    shipping: '0.00',
    total: '1498.00',
    shippingAddress: {
      fullName: 'Staging Test Customer',
      line1: '100 Test Avenue',
      locality: 'Test District',
      city: 'Test City',
      state: 'Test State',
      pincode: '000000',
    },
    items: [
      {
        productName: 'Staging Test Product One',
        quantity: 1,
        unitPrice: '999.00',
        lineTotal: '999.00',
        image: productImageUrls[0],
        gstRate: 0,
        taxableValue: '999.00',
        gstAmount: '0.00',
      },
      {
        productName: 'Staging Test Product Two',
        quantity: 1,
        unitPrice: '499.00',
        lineTotal: '499.00',
        image: productImageUrls[1],
        gstRate: 0,
        taxableValue: '499.00',
        gstAmount: '0.00',
      },
    ],
  }
}

function createTestMessage(template, recipient, assetUrls) {
  const productImageUrls = assetUrls.slice(1)
  const common = { order: createSyntheticOrder(recipient, productImageUrls, 'processing'), to: recipient }
  switch (template) {
    case 'order-confirmation':
      return previewOrderEmail({ ...common, event: 'order_confirmation' })
    case 'payment-success':
      return previewOrderEmail({
        ...common,
        event: 'payment_success',
        order: { ...common.order, paymentStatus: 'paid' },
      })
    case 'payment-failure':
      return previewOrderEmail({
        ...common,
        event: 'payment_failure',
        order: { ...common.order, paymentStatus: 'failed' },
      })
    case 'order-cancellation':
      return previewOrderEmail({
        ...common,
        event: 'cancellation',
        order: { ...common.order, status: 'cancelled' },
      })
    case 'refund':
      return previewOrderEmail({
        ...common,
        event: 'refund',
        order: { ...common.order, paymentStatus: 'refunded' },
      })
    case 'password-reset':
      return previewPasswordResetEmail({ to: recipient, token: DUMMY_RESET_CODE })
    default:
      throw new Error('Unsupported staging email test template.')
  }
}

function assertMessageAssetsApproved(message, assetUrls) {
  const imageUrls = [...message.html.matchAll(/<img\b[^>]*\bsrc="([^"]+)"/gi)]
    .map(([, url]) => url.replaceAll('&amp;', '&'))
  const logoUrl = assetUrls[0]
  if (!imageUrls.includes(logoUrl) || imageUrls.some((url) => !assetUrls.includes(url))) {
    throw new Error('A staging email test asset is not approved.')
  }
}

async function deliverTestMessage(message, template, { apiKey, from }) {
  try {
    const response = await fetch(RESEND_API_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      signal: AbortSignal.timeout(10_000),
      body: JSON.stringify({
        from,
        to: [message.to],
        subject: message.subject,
        html: message.html,
        text: message.text,
      }),
    })
    if (!response.ok) {
      const outcome = response.status >= 500
        ? PROVIDER_OUTCOMES.UNKNOWN
        : PROVIDER_OUTCOMES.CONFIRMED_UNSUCCESSFUL
      console.error('Staging email test provider rejected a message.', { template, status: response.status })
      const error = new Error('Staging email test delivery failed.')
      error.outcome = outcome
      error.code = outcome === PROVIDER_OUTCOMES.UNKNOWN
        ? 'EMAIL_PROVIDER_OUTCOME_UNKNOWN'
        : 'EMAIL_PROVIDER_REJECTED'
      throw error
    }
    return { delivered: true, outcome: PROVIDER_OUTCOMES.CONFIRMED_SUCCESS }
  } catch (error) {
    if (error.outcome) throw error
    console.error('Staging email test provider request failed.', { template })
    const failure = new Error('Staging email test delivery is temporarily unavailable.')
    failure.outcome = PROVIDER_OUTCOMES.UNKNOWN
    failure.code = 'EMAIL_PROVIDER_OUTCOME_UNKNOWN'
    throw failure
  }
}

export async function runStagingEmailTest({ template, recipient }) {
  if (!TEMPLATE_NAMES.has(template)) throw new Error('Unsupported staging email test template.')
  const configuration = readTestConfiguration()
  if (!configuration.recipients.includes(recipient)) {
    throw new Error('Recipient is not on the staging email test allowlist.')
  }

  const message = createTestMessage(template, recipient, configuration.assetUrls)
  assertMessageAssetsApproved(message, configuration.assetUrls)

  const result = await deliverTestMessage(message, template, configuration)
  console.info('Staging email test completed.', { template, outcome: result.outcome })
  return result
}

async function main(args) {
  if (args.length !== 2 || !TEMPLATE_NAMES.has(args[0])) {
    throw new Error('Usage: npm run email:staging-test -- <template> <allowlisted-recipient>')
  }
  await runStagingEmailTest({ template: args[0], recipient: args[1] })
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main(process.argv.slice(2)).catch(() => {
    console.error('Staging email test was not sent; check the approved staging test configuration.')
    process.exitCode = 1
  })
}
