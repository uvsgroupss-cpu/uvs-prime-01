import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import express from 'express'
import test from 'node:test'
import { createAdminMiddleware, createAuthMiddleware, hashToken } from './auth.js'
import { createAdminRouter } from './admin-routes.js'
import { calculateTotals } from './routes.js'

function bearer(token) {
  return { Authorization: `Bearer ${token}` }
}

async function startSettingsApi(t, initialShipping) {
  const admin = { id: 'settings-admin', name: 'Settings Admin', email: 'settings-admin@example.test', role: 'admin' }
  const customer = { id: 'settings-customer', name: 'Settings Customer', email: 'settings-customer@example.test', role: 'customer' }
  const adminToken = 'e'.repeat(64)
  const customerToken = 'f'.repeat(64)
  const globalPolicy = {
    id: 'global-shipping-v1',
    policyKey: 'GLOBAL',
    version: 1,
    vendorId: null,
    status: 'ACTIVE',
    source: 'ADMIN',
    effectiveAt: new Date(Date.now() - 1000),
    rules: [
      { regionCode: 'TN', freeShippingThreshold: 899 },
      { regionCode: 'IN:*', freeShippingThreshold: 1000 },
    ],
  }
  const sessions = new Map([
    [hashToken(adminToken), { id: 'session-settings-admin', userId: admin.id, expiresAt: new Date(Date.now() + 60_000), revokedAt: null, user: admin }],
    [hashToken(customerToken), { id: 'session-settings-customer', userId: customer.id, expiresAt: new Date(Date.now() + 60_000), revokedAt: null, user: customer }],
  ])
  let shipping = initialShipping === undefined
    ? { id: 'default', freeThreshold: 1499, standardFee: 99, expressFee: 199, codFee: 0 }
    : initialShipping
  let shippingProviders = null
  const shippingPolicies = [globalPolicy]
  let nextPolicyId = 1
  const shippingPolicy = {
    findFirst: async ({ where }) => shippingPolicies
      .filter((policy) => Object.entries(where || {}).every(([key, value]) => {
        if (value && typeof value === 'object' && 'lte' in value) return policy[key] <= value.lte
        return policy[key] === value
      }))
      .sort((left, right) => right.version - left.version)[0] || null,
    findMany: async () => shippingPolicies.filter((policy) => policy.status === 'ACTIVE'),
    updateMany: async ({ where, data }) => {
      let count = 0
      for (const policy of shippingPolicies) {
        if (Object.entries(where).every(([key, value]) => policy[key] === value)) {
          Object.assign(policy, data)
          count += 1
        }
      }
      return { count }
    },
    create: async ({ data }) => {
      const policy = {
        id: `global-shipping-${++nextPolicyId}`,
        ...data,
        rules: data.rules.create.map((rule) => ({ ...rule })),
      }
      shippingPolicies.push(policy)
      return policy
    },
  }
  const prisma = {
    shippingProviderConfig: {
      findUnique: async () => shippingProviders ? { ...shippingProviders } : null,
      upsert: async ({ create, update }) => {
        shippingProviders = { ...(shippingProviders || create), ...update, id: 'default' }
        return { ...shippingProviders }
      },
    },
    shippingConfig: {
      findUnique: async () => shipping ? { ...shipping } : null,
      upsert: async ({ create, update }) => {
        shipping = { ...(shipping || create), ...update, id: 'default' }
        return { ...shipping }
      },
    },
    shippingPolicy,
    $transaction: async (callback) => callback(prisma),
    authSession: { findUnique: async ({ where }) => sessions.get(where.tokenHash) || null },
  }
  const app = express()
  app.use(express.json())
  app.use('/api/admin', createAuthMiddleware(prisma), createAdminMiddleware(), createAdminRouter({ prisma }))
  app.use((error, _request, response, _next) => response.status(error.status || (error.name === 'ZodError' ? 400 : 500)).json({ error: { message: error.message } }))
  const server = createServer(app)
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())))
  return {
    baseUrl: `http://127.0.0.1:${address.port}/api/admin`,
    adminToken,
    customerToken,
    getShipping: () => ({ ...shipping }),
  }
}

test('admin settings APIs protect configuration and persist only validated shipping settings', async (t) => {
  const original = {
    PAYMENT_MODE: process.env.PAYMENT_MODE,
    SHIPPING_MODE: process.env.SHIPPING_MODE,
    COD_ENABLED: process.env.COD_ENABLED,
    NODE_ENV: process.env.NODE_ENV,
  }
  process.env.PAYMENT_MODE = 'mock'
  process.env.SHIPPING_MODE = 'mock'
  process.env.COD_ENABLED = 'true'
  process.env.NODE_ENV = 'test'
  t.after(() => {
    for (const [name, value] of Object.entries(original)) {
      if (value === undefined) delete process.env[name]
      else process.env[name] = value
    }
  })

  const api = await startSettingsApi(t)
  const url = `${api.baseUrl}/settings`
  assert.equal((await fetch(url)).status, 401)
  assert.equal((await fetch(url, { headers: bearer(api.customerToken) })).status, 403)
  const adminHeaders = { ...bearer(api.adminToken), 'Content-Type': 'application/json' }
  const providerUrl = `${api.baseUrl}/shipping/providers`
  assert.equal((await fetch(providerUrl, { headers: bearer(api.customerToken) })).status, 403)
  const providerRead = await fetch(providerUrl, { headers: bearer(api.adminToken) })
  assert.equal(providerRead.status, 200)
  const providers = (await providerRead.json()).data
  assert.equal(providers.manualCourierEnabled, false)
  const providerUpdate = await fetch(providerUrl, {
    method: 'PUT',
    headers: adminHeaders,
    body: JSON.stringify({ shiprocketEnabled: false, manualCourierEnabled: true }),
  })
  assert.equal(providerUpdate.status, 200)
  assert.deepEqual(
    (({ shiprocketEnabled, manualCourierEnabled }) => ({ shiprocketEnabled, manualCourierEnabled }))((await providerUpdate.json()).data),
    { shiprocketEnabled: false, manualCourierEnabled: true },
  )
  assert.equal((await fetch(providerUrl, {
    method: 'PUT',
    headers: adminHeaders,
    body: JSON.stringify({ shiprocketEnabled: 'yes', manualCourierEnabled: true }),
  })).status, 400)
  const read = await fetch(url, { headers: adminHeaders })
  assert.equal(read.status, 200)
  const initial = (await read.json()).data
  assert.deepEqual(initial.shipping, { standardFee: 99, expressFee: 199, codFee: 0, freeThreshold: 1499 })
  const unconfiguredApi = await startSettingsApi(t, null)
  const unconfiguredSettings = await fetch(`${unconfiguredApi.baseUrl}/settings`, {
    headers: bearer(unconfiguredApi.adminToken),
  })
  assert.equal(unconfiguredSettings.status, 200)
  const unconfiguredData = (await unconfiguredSettings.json()).data
  assert.deepEqual(unconfiguredData.shipping, {
    standardFee: null,
    expressFee: null,
    codFee: null,
    freeThreshold: null,
  })
  assert.equal(unconfiguredData.checkout.codAvailable, false)
  const missingConfigUpdate = await fetch(`${unconfiguredApi.baseUrl}/settings`, {
    method: 'PATCH',
    headers: { ...bearer(unconfiguredApi.adminToken), 'Content-Type': 'application/json' },
    body: JSON.stringify({ shipping: { standardFee: 75 } }),
  })
  assert.equal(missingConfigUpdate.status, 400)
  assert.match((await missingConfigUpdate.json()).error.message, /expressFee, codFee/)
  assert.deepEqual(initial.freeShippingThresholds, [
    { regionCode: 'TN', threshold: 899 },
    { regionCode: 'IN:*', threshold: 1000 },
  ])
  assert.deepEqual(initial.editable, [
    'shipping.standardFee',
    'shipping.expressFee',
    'shipping.codFee',
    'shipping.freeThreshold',
  ])
  assert.deepEqual(initial.checkout, {
    onlinePaymentAvailable: true,
    codAvailable: true,
    onlinePaymentMode: 'mock',
    shippingProviderMode: 'mock',
    shippingServiceabilityAvailable: true,
  })
  const serialized = JSON.stringify(initial)
  for (const secretName of ['RAZORPAY_KEY_SECRET', 'SHIPROCKET_PASSWORD', 'SHIPROCKET_TOKEN', 'webhookSecret']) {
    assert.equal(serialized.includes(secretName), false)
  }

  const update = (token, body) => fetch(url, {
    method: 'PATCH',
    headers: { ...bearer(token), 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  assert.equal((await update(api.customerToken, { shipping: { standardFee: 50 } })).status, 403)
  assert.equal((await update(api.adminToken, { shipping: { standardFee: -1 } })).status, 400)
  assert.equal((await update(api.adminToken, { shipping: { standardFee: 10.001 } })).status, 400)
  assert.equal((await update(api.adminToken, { shipping: { freeThreshold: '1000' } })).status, 400)
  assert.equal((await update(api.adminToken, { shipping: { taxRate: 18 } })).status, 400)
  assert.equal((await update(api.adminToken, { checkout: { codAvailable: false } })).status, 400)
  assert.equal((await update(api.adminToken, { shipping: {} })).status, 400)
  assert.equal((await update(api.adminToken, {
    shipping: { standardFee: 55, codFee: 40, freeThreshold: 1200 },
  })).status, 200)

  const policyUrl = `${api.baseUrl}/shipping/policies`
  assert.equal((await fetch(policyUrl)).status, 401)
  assert.equal((await fetch(policyUrl, { headers: adminHeaders })).status, 200)
  assert.equal((await fetch(policyUrl, {
    method: 'PUT',
    headers: { ...bearer(api.customerToken), 'Content-Type': 'application/json' },
    body: JSON.stringify({ overrideVendorPolicies: true, rules: [] }),
  })).status, 403)
  assert.equal((await fetch(policyUrl, { method: 'PUT', headers: adminHeaders, body: JSON.stringify({
    overrideVendorPolicies: true,
    rules: [
      { regionCode: 'PIN:600001', standardFee: 25, expressFee: 50, freeShippingThreshold: 500 },
      { regionCode: 'PIN:600001', standardFee: 30, expressFee: 60, freeShippingThreshold: 600 },
    ],
  }) })).status, 400)
  const missingFallback = await fetch(policyUrl, {
    method: 'PUT',
    headers: adminHeaders,
    body: JSON.stringify({
      overrideVendorPolicies: true,
      rules: [{ regionCode: 'TN', standardFee: 20, expressFee: 40, freeShippingThreshold: null }],
    }),
  })
  assert.equal(missingFallback.status, 400)
  assert.match((await missingFallback.json()).error.message, /IN:\* India-wide fallback/)
  const policySave = await fetch(policyUrl, {
    method: 'PUT',
    headers: adminHeaders,
    body: JSON.stringify({
      overrideVendorPolicies: true,
      rules: [
        { regionCode: 'IN:*', standardFee: null, expressFee: null, freeShippingThreshold: 1400 },
        { regionCode: 'TN', standardFee: 20, expressFee: 40, freeShippingThreshold: 900 },
        { regionCode: 'PIN:600001', standardFee: 10, expressFee: 30, freeShippingThreshold: 700 },
      ],
    }),
  })
  assert.equal(policySave.status, 200)
  const savedPolicy = (await policySave.json()).data
  assert.equal(savedPolicy.overrideVendorPolicies, true)
  assert.equal(savedPolicy.policy.version, 2)
  assert.equal(savedPolicy.policy.rules.find((rule) => rule.regionCode === 'PIN:600001').standardFee, 10)

  const reloaded = await fetch(url, { headers: adminHeaders })
  const saved = (await reloaded.json()).data
  assert.deepEqual(saved.shipping, { standardFee: 55, expressFee: 199, codFee: 40, freeThreshold: 1200 })
  assert.deepEqual(api.getShipping(), { id: 'default', freeThreshold: 1200, standardFee: 55, expressFee: 199, codFee: 40 })
  const client = {
    shippingConfig: { findUnique: async () => api.getShipping() },
    shippingPolicy: {
      findMany: async () => [{
        policyKey: 'GLOBAL',
        vendorId: null,
        status: 'ACTIVE',
        rules: [
          { regionCode: 'TN', freeShippingThreshold: 899, standardFee: null, expressFee: null },
          { regionCode: 'IN:*', freeShippingThreshold: 1000, standardFee: null, expressFee: null },
        ],
      }],
    },
    coupon: { findUnique: async ({ where }) => where.code === 'WELCOME10' ? {
      code: 'WELCOME10',
      type: 'percentage',
      value: 10,
      minOrderAmount: 0,
      maxDiscount: null,
      expiresAt: null,
      usageLimit: null,
      usageCount: 0,
      isActive: true,
    } : null },
  }
  const withCoupon = await calculateTotals(1000, 'WELCOME10', 'standard', client)
  assert.equal(withCoupon.discount, 100)
  assert.equal(withCoupon.shipping, 55)
  const codAtThreshold = await calculateTotals(1000, null, 'standard', client, 'cod')
  assert.equal(codAtThreshold.shipping, 0)
  assert.equal(codAtThreshold.codFee, 40)
  assert.equal(codAtThreshold.total, 1040)
  assert.equal((await calculateTotals(999.99, null, 'standard', client, 'cod')).total, 1094.99)
  assert.equal((await calculateTotals(999.99, null, 'standard', client)).shipping, 55)
  assert.equal((await calculateTotals(1000, null, 'express', client)).shipping, 199)
  assert.equal((await calculateTotals(1000.01, null, 'standard', client)).shipping, 0)
})
