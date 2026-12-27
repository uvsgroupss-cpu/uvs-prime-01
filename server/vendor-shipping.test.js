import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import express from 'express'
import test from 'node:test'
import { createVendorAuthorization } from './middleware/vendor.js'
import { createVendorShippingRouter } from './routes/vendor-shipping.routes.js'

const vendorOwnerToken = 'vendor-owner-test-token'
const otherUserToken = 'other-user-test-token'
const adminToken = 'admin-test-token'

function matchesWhere(policy, where) {
  return Object.entries(where).every(([key, value]) => {
    if (value && typeof value === 'object' && 'lte' in value) {
      return new Date(policy[key]) <= value.lte
    }
    return policy[key] === value
  })
}

function createShippingApi(t) {
  const policies = []
  let nextId = 0
  const prisma = {
    vendorMembership: {
      findMany: async ({ where }) => where.userId === 'owner-1'
        ? [{ vendorId: 'vendor-a' }]
        : [],
    },
    vendor: {
      findFirst: async ({ where }) => where.id === 'vendor-a' && where.status === 'ACTIVE'
        ? { id: 'vendor-a' }
        : null,
    },
    shippingPolicy: {
      findFirst: async ({ where }) => policies
        .filter((policy) => matchesWhere(policy, where))
        .sort((left, right) => right.version - left.version)[0] || null,
    },
    $transaction: async (callback) => callback({
      shippingPolicy: {
        findFirst: async ({ where }) => policies
          .filter((policy) => matchesWhere(policy, where))
          .sort((left, right) => right.version - left.version)[0] || null,
        updateMany: async ({ where, data }) => {
          let count = 0
          for (const policy of policies) {
            if (Object.entries(where).every(([key, value]) => policy[key] === value)) {
              Object.assign(policy, data)
              count += 1
            }
          }
          return { count }
        },
        create: async ({ data }) => {
          const policy = {
            id: `vendor-policy-${++nextId}`,
            ...data,
            rules: data.rules.create.map((rule) => ({ ...rule })),
          }
          policies.push(policy)
          return policy
        },
      },
      marketplaceAuditLog: { create: async () => ({ id: 'audit-1' }) },
    }),
  }
  const app = express()
  app.use(express.json())
  const authenticate = (request, response, next) => {
    const token = request.get('authorization')?.replace(/^Bearer\s+/i, '')
    if (![vendorOwnerToken, otherUserToken, adminToken].includes(token)) {
      return response.status(401).json({ error: { message: 'Sign in required.' } })
    }
    request.user = {
      id: token === vendorOwnerToken ? 'owner-1' : token === adminToken ? 'admin-1' : 'user-2',
      role: token === adminToken ? 'admin' : 'customer',
    }
    next()
  }
  app.use('/api/vendor/shipping', createVendorShippingRouter({
    prisma,
    authenticate,
    authorizeVendor: createVendorAuthorization(prisma),
  }))
  app.use((error, _request, response, _next) => {
    response.status(error.status || (error.name === 'ZodError' ? 400 : 500))
      .json({ error: { message: error.message } })
  })
  const server = createServer(app)
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address()
      t.after(() => new Promise((closeResolve, closeReject) => {
        server.close((error) => error ? closeReject(error) : closeResolve())
      }))
      resolve({ baseUrl: `http://127.0.0.1:${port}/api/vendor/shipping`, policies })
    })
  })
}

test('vendor shipping settings are owner-scoped, validated, versioned and independent', async (t) => {
  const api = await createShippingApi(t)
  const ownerHeaders = { Authorization: `Bearer ${vendorOwnerToken}`, 'Content-Type': 'application/json' }

  assert.equal((await fetch(api.baseUrl)).status, 401)
  assert.equal((await fetch(api.baseUrl, { headers: { Authorization: `Bearer ${otherUserToken}` } })).status, 403)
  assert.equal((await fetch(api.baseUrl, { headers: { Authorization: `Bearer ${adminToken}` } })).status, 403)

  const input = {
    rules: [
      { regionCode: 'IN:*', standardFee: 80, expressFee: 150, freeShippingThreshold: 1200 },
      { regionCode: 'PIN:600001', standardFee: 20, expressFee: 45, freeShippingThreshold: 500 },
    ],
  }
  const firstSave = await fetch(api.baseUrl, {
    method: 'PUT',
    headers: ownerHeaders,
    body: JSON.stringify(input),
  })
  assert.equal(firstSave.status, 200)
  const firstPolicy = (await firstSave.json()).data.policy
  assert.equal(firstPolicy.version, 1)
  assert.equal(firstPolicy.rules.find((rule) => rule.regionCode === 'PIN:600001').standardFee, 20)
  assert.equal(api.policies[0].vendorId, 'vendor-a')

  const getResponse = await fetch(api.baseUrl, { headers: ownerHeaders })
  assert.equal((await getResponse.json()).data.policy.id, firstPolicy.id)

  const secondSave = await fetch(api.baseUrl, {
    method: 'PUT',
    headers: ownerHeaders,
    body: JSON.stringify(input),
  })
  assert.equal(secondSave.status, 200)
  assert.equal((await secondSave.json()).data.policy.version, 2)
  assert.equal(api.policies.filter((policy) => policy.status === 'ACTIVE').length, 1)

  const crossVendorAttempt = await fetch(api.baseUrl, {
    method: 'PUT',
    headers: ownerHeaders,
    body: JSON.stringify({ ...input, vendorId: 'vendor-b' }),
  })
  assert.equal(crossVendorAttempt.status, 400)
  assert.equal(api.policies.every((policy) => policy.vendorId === 'vendor-a'), true)
})

test('vendor shipping rates require an explicit default and reject duplicate or invalid regions', async (t) => {
  const api = await createShippingApi(t)
  const headers = { Authorization: `Bearer ${vendorOwnerToken}`, 'Content-Type': 'application/json' }
  const invalidPolicies = [
    { rules: [{ regionCode: 'IN:*', standardFee: 10.001, expressFee: 20, freeShippingThreshold: null }] },
    { rules: [{ regionCode: 'PIN:600001', standardFee: 10, expressFee: 20, freeShippingThreshold: null }] },
    { rules: [
      { regionCode: 'IN:*', standardFee: 10, expressFee: 20, freeShippingThreshold: null },
      { regionCode: 'PIN:000000', standardFee: 10, expressFee: 20, freeShippingThreshold: null },
    ] },
    { rules: [
      { regionCode: 'IN:*', standardFee: 10, expressFee: 20, freeShippingThreshold: null },
      { regionCode: 'TN', standardFee: 10, expressFee: 20, freeShippingThreshold: null },
      { regionCode: 'TN', standardFee: 15, expressFee: 25, freeShippingThreshold: null },
    ] },
  ]

  for (const body of invalidPolicies) {
    const response = await fetch(api.baseUrl, { method: 'PUT', headers, body: JSON.stringify(body) })
    assert.equal(response.status, 400)
  }
  assert.equal(api.policies.length, 0)
})
