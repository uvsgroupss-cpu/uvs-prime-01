import assert from 'node:assert/strict'
import test from 'node:test'
import { createPayoutPolicyController } from './controllers/payout-policy.controller.js'
import {
  createMarketplacePayoutPolicyAuthorization,
  createMarketplacePayoutReconciliationAuthorization,
} from './middleware/marketplace.js'

function response() {
  return {
    body: null,
    statusCode: 200,
    json(body) {
      this.body = body
      return this
    },
    status(statusCode) {
      this.statusCode = statusCode
      return this
    },
  }
}

test('payout policy changes are effective-dated, versioned, and audited transactionally', async () => {
  const writes = []
  const tx = {
    vendorPayoutPolicy: {
      async findFirst({ where, orderBy }) {
        assert.deepEqual(where, { policyKey: 'GLOBAL' })
        assert.deepEqual(orderBy, [{ version: 'desc' }])
        return { version: 1, effectiveAt: new Date('1970-01-01T00:00:00.000Z') }
      },
      async create({ data }) {
        writes.push(['policy', data])
        return {
          id: 'policy-v2',
          ...data,
          createdAt: new Date('2026-11-17T00:00:00.000Z'),
        }
      },
    },
    marketplaceAuditLog: {
      async create({ data }) {
        writes.push(['audit', data])
      },
    },
  }
  const prisma = {
    async $transaction(operation, options) {
      assert.deepEqual(options, { isolationLevel: 'Serializable' })
      return operation(tx)
    },
  }
  const controller = createPayoutPolicyController({ prisma })
  const result = response()
  const effectiveAt = new Date(Date.now() + 60_000).toISOString()

  await controller.createPolicy({
    user: { id: 'owner-a' },
    body: { waitingPeriodDays: 6, effectiveAt },
  }, result)

  assert.equal(result.statusCode, 201)
  assert.equal(result.body.data.version, 2)
  assert.equal(result.body.data.waitingPeriodHours, 144)
  assert.equal(result.body.data.effectiveAt.toISOString(), effectiveAt)
  assert.equal(writes[0][1].createdByUserId, 'owner-a')
  assert.equal(writes[1][1].action, 'vendor_payout_policy.created')
  assert.equal(writes[1][1].targetId, 'policy-v2')
})

test('payout policy creation rejects non-future and non-increasing effective dates', async () => {
  let transactionCount = 0
  const controller = createPayoutPolicyController({
    prisma: {
      async $transaction(operation) {
        transactionCount += 1
        return operation({
          vendorPayoutPolicy: {
            async findFirst() {
              return { version: 2, effectiveAt: new Date('2040-01-01T00:00:00.000Z') }
            },
          },
        })
      },
    },
  })
  const past = response()
  const pastDate = new Date(Date.now() - 60_000).toISOString()
  await assert.rejects(controller.createPolicy({
    user: { id: 'owner-a' },
    body: { waitingPeriodDays: 4, effectiveAt: pastDate },
  }, past), { status: 400 })

  await assert.rejects(controller.createPolicy({
    user: { id: 'owner-a' },
    body: { waitingPeriodDays: 4, effectiveAt: '2039-01-01T00:00:00.000Z' },
  }, response()), { status: 409 })
  assert.equal(transactionCount, 1)
})

test('payout policy authorization requires an admin role and an explicit active global grant', async () => {
  const queries = []
  const authorize = createMarketplacePayoutPolicyAuthorization({
    marketplacePermissionGrant: {
      async findFirst(query) {
        queries.push(query.where)
        return query.where.permission === 'MARKETPLACE_PAYOUT_POLICY_ADMIN'
          ? { id: 'grant-a' }
          : null
      },
    },
  })
  const request = { user: { id: 'owner-a', role: 'admin' } }
  let nextError

  await authorize(request, {}, (error) => { nextError = error })

  assert.equal(nextError, undefined)
  const policyQuery = queries.find((query) => query.permission === 'MARKETPLACE_PAYOUT_POLICY_ADMIN')
  assert.equal(queries.length, 4)
  assert.deepEqual(policyQuery, {
    subjectUserId: 'owner-a',
    permission: 'MARKETPLACE_PAYOUT_POLICY_ADMIN',
    scopeVendorId: null,
    revokedAt: null,
    grantedAt: { lte: policyQuery.grantedAt.lte },
  })

  nextError = undefined
  await authorize({ user: { id: 'owner-a', role: 'customer' } }, {}, (error) => { nextError = error })
  assert.equal(nextError.status, 403)
})

test('payout reconciliation permission is separate from finance, review, and policy administration', async () => {
  const authorize = createMarketplacePayoutReconciliationAuthorization({
    marketplacePermissionGrant: {
      async findFirst({ where }) {
        return where.permission === 'MARKETPLACE_PAYOUT_RECONCILER'
          ? { id: 'reconciler-grant' }
          : null
      },
    },
  })
  const request = { user: { id: 'reconciler-a', role: 'admin' } }
  let nextError

  await authorize(request, {}, (error) => { nextError = error })

  assert.equal(nextError, undefined)
  assert.equal(request.marketplacePayoutPermissions.canReconcile, true)
  assert.equal(request.marketplacePayoutPermissions.canPrepare, undefined)
})
