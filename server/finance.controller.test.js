import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import express from 'express'
import test from 'node:test'
import { createFinanceController } from './controllers/finance.controller.js'
import {
  createMarketplaceFinanceAuthorization,
  createMarketplacePayoutReadAuthorization,
  createMarketplaceReviewAuthorization,
} from './middleware/marketplace.js'
import { createFinanceRouter } from './routes/finance.routes.js'

function createResponse() {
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

function createPayoutPrisma() {
  const state = {
    vendor: { id: 'vendor-a', displayName: 'North Goods', status: 'ACTIVE' },
    orders: [
      { id: 'vendor-order-a', vendorId: 'vendor-a', status: 'DELIVERED', netPayoutAmount: '100.10', payoutId: null },
      { id: 'vendor-order-b', vendorId: 'vendor-a', status: 'DELIVERED', netPayoutAmount: '5.25', payoutId: null },
    ],
    payouts: new Map(),
    reconciliations: [],
    auditEvents: [],
    orderQueries: [],
    nextPayoutId: 1,
  }
  const matchesPayoutWhere = (payout, where) => Object.entries(where).every(([key, value]) => {
    if (key === 'approvedByUserId' && value && typeof value === 'object' && 'not' in value) {
      return payout.approvedByUserId !== value.not
    }
    return payout[key] === value
  })
  const tx = {
    vendor: {
      async findUnique({ where }) {
        return where.id === state.vendor.id ? state.vendor : null
      },
    },
    vendorPayoutReconciliation: {
      async create({ data }) {
        const reconciliation = {
          id: `reconciliation-${state.reconciliations.length + 1}`,
          createdAt: new Date(`2026-11-${17 + state.reconciliations.length}T00:00:00Z`),
          ...data,
        }
        state.reconciliations.push(reconciliation)
        return reconciliation
      },
      async findFirst({ where }) {
        return state.reconciliations
          .filter((reconciliation) => reconciliation.payoutId === where.payoutId)
          .sort((left, right) => right.createdAt - left.createdAt)[0] || null
      },
    },
    vendorOrder: {
      async findMany({ where }) {
        state.orderQueries.push(where)
        return state.orders.filter((order) => order.vendorId === where.vendorId
          && order.payoutId === where.payoutId
          && (!where.id?.in || where.id.in.includes(order.id)))
      },
      async count({ where }) {
        return state.orders.filter((order) => order.vendorId === where.vendorId
          && order.payoutId === where.payoutId).length
      },
      async updateMany({ where, data }) {
        const matching = state.orders.filter((order) => order.vendorId === where.vendorId
          && order.payoutId === where.payoutId
          && where.id.in.includes(order.id))
        for (const order of matching) Object.assign(order, data)
        return { count: matching.length }
      },
    },
    vendorPayout: {
      async create({ data }) {
        const payout = {
          id: `payout-${state.nextPayoutId++}`,
          createdAt: new Date('2026-11-16T00:00:00Z'),
          updatedAt: new Date('2026-11-16T00:00:00Z'),
          vendor: state.vendor,
          approvedByUserId: null,
          approvedAt: null,
          paidByUserId: null,
          referenceNumber: null,
          paidAt: null,
          ...data,
        }
        state.payouts.set(payout.id, payout)
        return payout
      },
      async findUnique({ where }) {
        return state.payouts.get(where.id) || null
      },
      async updateMany({ where, data }) {
        const payout = state.payouts.get(where.id)
        if (!payout || !matchesPayoutWhere(payout, where)) return { count: 0 }
        Object.assign(payout, data)
        return { count: 1 }
      },
    },
    marketplaceAuditLog: {
      async create({ data }) {
        state.auditEvents.push(data)
        return data
      },
    },
  }
  const prisma = {
    async $transaction(operation, options) {
      assert.equal(options.isolationLevel, 'Serializable')
      return operation(tx)
    },
  }
  return { prisma, state }
}

test('vendor earnings only aggregates the authenticated vendor and exposes payout history', async () => {
  const queries = []
  const prisma = {
    vendorOrder: {
      async aggregate(query) {
        queries.push(query)
        return query.where.payoutEligibleAt
          ? { _sum: { netPayoutAmount: '80.00' }, _count: { _all: 1 } }
          : { _sum: { netPayoutAmount: '125.00' }, _count: { _all: 3 } }
      },
    },
    vendorPayout: {
      async aggregate(query) {
        assert.deepEqual(query.where, { vendorId: 'vendor-a', status: 'PAID' })
        return { _sum: { amount: '40.00' } }
      },
      async findMany(query) {
        assert.deepEqual(query.where, { vendorId: 'vendor-a' })
        return [{
          id: 'payout-a',
          amount: '40.00',
          status: 'PAID',
          referenceNumber: 'bank-ref',
          paidAt: new Date('2026-11-15T00:00:00Z'),
          createdAt: new Date('2026-11-15T00:00:00Z'),
          _count: { vendorOrders: 2 },
          reconciliations: [{
            outcome: 'MATCHED',
            referenceNumber: 'worksheet-1',
            actorUserId: 'reconciler',
          }],
        }]
      },
    },
  }
  const response = createResponse()

  await createFinanceController({ prisma }).getVendorEarnings({ vendorId: 'vendor-a' }, response)

  assert.equal(queries.length, 2)
  assert.ok(queries.every((query) => query.where.vendorId === 'vendor-a'))
  assert.equal(response.body.data.pendingBalance, 125)
  assert.equal(response.body.data.availableBalance, 80)
  assert.equal(response.body.data.paidBalance, 40)
  assert.equal(response.body.data.payoutHistory[0].orderCount, 2)
})

test('marketplace payout review separates pending and currently eligible balances', async () => {
  const groupQueries = []
  const prisma = {
    vendor: {
      async findMany() {
        return [{ id: 'vendor-a', displayName: 'North Goods', publicSlug: 'north-goods' }]
      },
      async count() { return 1 },
    },
    vendorOrder: {
      async groupBy(query) {
        groupQueries.push(query)
        return query.where.payoutEligibleAt
          ? [{ vendorId: 'vendor-a', _sum: { netPayoutAmount: '75.00' }, _count: { _all: 1 } }]
          : [{ vendorId: 'vendor-a', _sum: { netPayoutAmount: '100.00' }, _count: { _all: 2 } }]
      },
    },
  }
  const response = createResponse()

  await createFinanceController({ prisma }).listMarketplacePayouts({ query: {} }, response)

  assert.equal(groupQueries.length, 2)
  assert.deepEqual(groupQueries[0].by, ['vendorId'])
  assert.equal(response.body.data.items[0].pendingBalance, 100)
  assert.equal(response.body.data.items[0].availableBalance, 75)
  assert.equal(response.body.data.items[0].availableOrderCount, 1)
  assert.equal(response.body.data.pagination.total, 1)
})

test('legacy direct-to-paid endpoint fails closed without a payout state transition', async () => {
  const controller = createFinanceController({ prisma: {} })
  await assert.rejects(controller.rejectLegacyPayoutWrite(), {
    status: 409,
    message: /prepare, approve, and manual-record/,
  })
})

test('payout follows prepare, independent approval, then manual recording using immutable snapshots', async () => {
  const { prisma, state } = createPayoutPrisma()
  const controller = createFinanceController({ prisma })
  const preparedResponse = createResponse()

  await controller.prepareVendorPayout({
    params: { vendorId: 'vendor-a' },
    body: {},
    user: { id: 'executor' },
  }, preparedResponse)

  const prepared = preparedResponse.body.data
  assert.equal(prepared.status, 'PENDING')
  assert.equal(prepared.amount, 105.35)
  assert.equal(prepared.orderCount, 2)
  assert.ok(state.orders.every((order) => order.payoutId === prepared.id))
  assert.equal(state.orderQueries[0].order.is.AND.length, 3)

  const reconciliationResponse = createResponse()
  await controller.reconcileVendorPayout({
    params: { payoutId: prepared.id },
    body: {
      referenceNumber: 'worksheet-2026-001',
      observedAmount: '105.35',
      observedOrderCount: 2,
    },
    user: { id: 'reconciler' },
  }, reconciliationResponse)
  assert.equal(reconciliationResponse.statusCode, 201)
  assert.equal(reconciliationResponse.body.data.outcome, 'MATCHED')

  const approvedResponse = createResponse()
  await controller.approveVendorPayout({
    params: { payoutId: prepared.id },
    body: {},
    user: { id: 'reviewer' },
  }, approvedResponse)
  assert.equal(approvedResponse.body.data.status, 'APPROVED')
  assert.equal(approvedResponse.body.data.approvedByUserId, 'reviewer')

  const paidResponse = createResponse()
  await controller.recordVendorPayout({
    params: { payoutId: prepared.id },
    body: { referenceNumber: 'bank-ref-2026-001' },
    user: { id: 'executor' },
  }, paidResponse)
  assert.equal(paidResponse.body.data.status, 'PAID')
  assert.equal(paidResponse.body.data.referenceNumber, 'bank-ref-2026-001')
  assert.equal(paidResponse.body.data.paidByUserId, 'executor')
  assert.deepEqual(state.auditEvents.map((event) => event.action), [
    'vendor_payout.prepared',
    'vendor_payout.manually_reconciled',
    'vendor_payout.approved',
    'vendor_payout.manual_transfer_recorded',
  ])
})

test('payout reconciliation records discrepancies and leaves the batch pending', async () => {
  const { prisma, state } = createPayoutPrisma()
  const controller = createFinanceController({ prisma })
  const preparedResponse = createResponse()
  await controller.prepareVendorPayout({
    params: { vendorId: 'vendor-a' },
    body: {},
    user: { id: 'executor' },
  }, preparedResponse)
  const payoutId = preparedResponse.body.data.id
  const response = createResponse()

  await controller.reconcileVendorPayout({
    params: { payoutId },
    body: {
      referenceNumber: 'worksheet-mismatch',
      observedAmount: '100.00',
      observedOrderCount: 1,
    },
    user: { id: 'reconciler' },
  }, response)

  assert.equal(response.statusCode, 409)
  assert.equal(response.body.error.code, 'PAYOUT_RECONCILIATION_MISMATCH')
  assert.equal(response.body.error.reconciliation.outcome, 'DISCREPANCY')
  assert.equal(state.payouts.get(payoutId).status, 'PENDING')
  assert.equal(state.auditEvents.at(-1).outcome, 'discrepancy')
  await assert.rejects(controller.approveVendorPayout({
    params: { payoutId },
    body: {},
    user: { id: 'reviewer' },
  }, createResponse()), { status: 409 })
})

test('payout controller prevents self-approval, premature payment, and client-supplied amounts', async () => {
  const { prisma, state } = createPayoutPrisma()
  const controller = createFinanceController({ prisma })
  await assert.rejects(controller.prepareVendorPayout({
    params: { vendorId: 'vendor-a' },
    body: { amount: 1 },
    user: { id: 'executor' },
  }, createResponse()), { name: 'ZodError' })
  assert.equal(state.payouts.size, 0)

  const preparedResponse = createResponse()
  await controller.prepareVendorPayout({
    params: { vendorId: 'vendor-a' },
    body: {},
    user: { id: 'executor' },
  }, preparedResponse)
  const payoutId = preparedResponse.body.data.id
  await assert.rejects(controller.reconcileVendorPayout({
    params: { payoutId },
    body: {
      referenceNumber: 'same-person',
      observedAmount: '105.35',
      observedOrderCount: 2,
    },
    user: { id: 'executor' },
  }, createResponse()), { status: 403 })
  await assert.rejects(controller.approveVendorPayout({
    params: { payoutId },
    body: {},
    user: { id: 'executor' },
  }, createResponse()), { status: 403 })
  await assert.rejects(controller.recordVendorPayout({
    params: { payoutId },
    body: { referenceNumber: 'too-early' },
    user: { id: 'executor' },
  }, createResponse()), { status: 409 })
  assert.equal(state.payouts.get(payoutId).status, 'PENDING')
})

test('only the preparing executor can record an approved payout', async () => {
  const { prisma } = createPayoutPrisma()
  const controller = createFinanceController({ prisma })
  const preparedResponse = createResponse()
  await controller.prepareVendorPayout({
    params: { vendorId: 'vendor-a' },
    body: {},
    user: { id: 'executor' },
  }, preparedResponse)
  const payoutId = preparedResponse.body.data.id
  await controller.reconcileVendorPayout({
    params: { payoutId },
    body: {
      referenceNumber: 'worksheet-approval-test',
      observedAmount: '105.35',
      observedOrderCount: 2,
    },
    user: { id: 'reconciler' },
  }, createResponse())
  await controller.approveVendorPayout({
    params: { payoutId },
    body: {},
    user: { id: 'reviewer' },
  }, createResponse())

  await assert.rejects(controller.recordVendorPayout({
    params: { payoutId },
    body: { referenceNumber: 'other-executor-ref' },
    user: { id: 'different-finance-user' },
  }, createResponse()), { status: 403 })
  await assert.rejects(controller.recordVendorPayout({
    params: { payoutId },
    body: { referenceNumber: 'reviewer-ref' },
    user: { id: 'reviewer' },
  }, createResponse()), { status: 403 })
})

test('payout queue exposes only the action allowed by the caller grant and batch state', async () => {
  const queries = []
  const controller = createFinanceController({
    prisma: {
      vendorPayout: {
        async findMany(query) {
          queries.push(query)
          return [{
            id: 'payout-pending',
            vendorId: 'vendor-a',
            vendor: { displayName: 'North Goods' },
            amount: '105.35',
            status: 'PENDING',
            preparedByUserId: 'executor',
            preparedAt: new Date('2026-11-15T00:00:00Z'),
            approvedByUserId: null,
            approvedAt: null,
            paidByUserId: null,
            referenceNumber: null,
            paidAt: null,
            createdAt: new Date('2026-11-15T00:00:00Z'),
            _count: { vendorOrders: 2 },
            reconciliations: [{
              outcome: 'MATCHED',
              referenceNumber: 'worksheet-2026-001',
              observedAmount: '105.35',
              observedOrderCount: 2,
              actorUserId: 'reconciler',
              createdAt: new Date('2026-11-16T00:00:00Z'),
            }],
          }]
        },
        async count(query) {
          assert.deepEqual(query.where, { status: 'PENDING' })
          return 1
        },
      },
    },
  })
  const response = createResponse()

  await controller.listPayoutBatches({
    query: { page: '1', limit: '20', status: 'PENDING' },
    user: { id: 'reviewer' },
    marketplacePayoutPermissions: { canApprove: true, canRecord: false, canReconcile: false },
  }, response)

  assert.deepEqual(queries[0].where, { status: 'PENDING' })
  assert.equal(response.body.data.items[0].actions.canApprove, true)
  assert.equal(response.body.data.items[0].actions.canRecord, false)
  assert.equal(response.body.data.items[0].actions.canReconcile, false)
  assert.equal(response.body.data.items[0].amount, 105.35)
  assert.equal(response.body.data.items[0].orderCount, 2)
})

test('finance authorization requires an active global finance grant', async () => {
  const queries = []
  const authorizeFinance = createMarketplaceFinanceAuthorization({
    marketplacePermissionGrant: {
      async findFirst(args) {
        queries.push(args)
        return args.where.permission === 'MARKETPLACE_FINANCE_ADMIN' ? { id: 'grant-a' } : null
      },
    },
  })
  const request = { user: { id: 'finance-admin', role: 'admin' } }
  let nextError

  await authorizeFinance(request, {}, (error) => { nextError = error })

  assert.equal(nextError, undefined)
  assert.equal(queries.length, 4)
  assert.deepEqual(queries.map((query) => query.where.permission).sort(), [
    'MARKETPLACE_ADMIN_REVIEW',
    'MARKETPLACE_FINANCE_ADMIN',
    'MARKETPLACE_PAYOUT_POLICY_ADMIN',
    'MARKETPLACE_PAYOUT_RECONCILER',
  ])
  for (const query of queries) {
    assert.equal(query.where.subjectUserId, 'finance-admin')
    assert.equal(query.where.scopeVendorId, null)
    assert.equal(query.where.revokedAt, null)
    assert.ok(query.where.grantedAt.lte instanceof Date)
  }
})

test('finance authorization rejects users without a finance grant', async () => {
  const authorizeFinance = createMarketplaceFinanceAuthorization({
    marketplacePermissionGrant: { async findFirst() { return null } },
  })
  let nextError

  await authorizeFinance({ user: { id: 'reviewer', role: 'admin' } }, {}, (error) => { nextError = error })

  assert.equal(nextError.status, 403)
  assert.match(nextError.message, /finance permission/)
})

test('finance authorization rejects users who also have marketplace review permission', async () => {
  const authorizeFinance = createMarketplaceFinanceAuthorization({
    marketplacePermissionGrant: {
      async findFirst({ where }) {
        return { id: `${where.permission}-grant` }
      },
    },
  })
  let nextError

  await authorizeFinance({ user: { id: 'dual-role-admin', role: 'admin' } }, {}, (error) => { nextError = error })

  assert.equal(nextError.status, 403)
  assert.match(nextError.message, /must be assigned to different users/)
})

test('review authorization rejects users who also have finance permission', async () => {
  const authorizeReview = createMarketplaceReviewAuthorization({
    marketplacePermissionGrant: {
      async findFirst({ where }) {
        return { id: `${where.permission}-grant` }
      },
    },
  })
  let nextError

  await authorizeReview({ user: { id: 'dual-role-admin', role: 'admin' } }, {}, (error) => { nextError = error })

  assert.equal(nextError.status, 403)
  assert.match(nextError.message, /must be assigned to different users/)
})

test('payout read authorization accepts only explicit review or finance grants', async () => {
  for (const permission of ['MARKETPLACE_ADMIN_REVIEW', 'MARKETPLACE_FINANCE_ADMIN', 'MARKETPLACE_PAYOUT_RECONCILER']) {
    const authorizePayoutRead = createMarketplacePayoutReadAuthorization({
      marketplacePermissionGrant: {
        async findFirst({ where }) {
          return where.permission === permission ? { id: `${permission}-grant` } : null
        },
      },
    })
    let nextError
    const request = { user: { id: 'marketplace-admin', role: 'admin' } }
    await authorizePayoutRead(request, {}, (error) => { nextError = error })
    assert.equal(nextError, undefined)
    assert.deepEqual(request.marketplacePayoutPermissions, {
      canPrepare: permission === 'MARKETPLACE_FINANCE_ADMIN',
      canApprove: permission === 'MARKETPLACE_ADMIN_REVIEW',
      canRecord: permission === 'MARKETPLACE_FINANCE_ADMIN',
      canReconcile: permission === 'MARKETPLACE_PAYOUT_RECONCILER',
    })
  }

  const authorizePayoutRead = createMarketplacePayoutReadAuthorization({
    marketplacePermissionGrant: { async findFirst() { return null } },
  })
  let nextError
  await authorizePayoutRead({ user: { id: 'normal-admin', role: 'admin' } }, {}, (error) => { nextError = error })
  assert.equal(nextError.status, 403)
})

test('payout read authorization rejects users with both maker and checker permissions', async () => {
  const authorizePayoutRead = createMarketplacePayoutReadAuthorization({
    marketplacePermissionGrant: {
      async findFirst({ where }) {
        return { id: `${where.permission}-grant` }
      },
    },
  })
  let nextError

  await authorizePayoutRead({ user: { id: 'dual-role-admin', role: 'admin' } }, {}, (error) => { nextError = error })

  assert.equal(nextError.status, 403)
  assert.match(nextError.message, /must be assigned to different users/)
})

test('non-admin users cannot use marketplace permissions even when grants exist', async () => {
  let grantLookups = 0
  const prisma = {
    marketplacePermissionGrant: {
      async findFirst() {
        grantLookups += 1
        return { id: 'grant-a' }
      },
    },
  }
  const authorizers = [
    createMarketplaceFinanceAuthorization(prisma),
    createMarketplaceReviewAuthorization(prisma),
    createMarketplacePayoutReadAuthorization(prisma),
  ]

  for (const authorize of authorizers) {
    let nextError
    await authorize({ user: { id: 'customer-a', role: 'customer' } }, {}, (error) => { nextError = error })
    assert.equal(nextError.status, 403)
    assert.match(nextError.message, /administrator access/)
  }
  assert.equal(grantLookups, 0)
})

test('marketplace permission middleware rejects unauthenticated callers', async () => {
  const prisma = {
    marketplacePermissionGrant: {
      async findFirst() {
        assert.fail('Permission grants must not be queried before authentication.')
      },
    },
  }
  const authorizers = [
    createMarketplaceFinanceAuthorization(prisma),
    createMarketplaceReviewAuthorization(prisma),
    createMarketplacePayoutReadAuthorization(prisma),
  ]

  for (const authorize of authorizers) {
    let nextError
    await authorize({}, {}, (error) => { nextError = error })
    assert.equal(nextError.status, 401)
  }
})

test('finance routes apply vendor, review, and finance authorization at the requested endpoints', async (context) => {
  const calls = []
  const pass = (name) => (request, _response, next) => {
    calls.push(name)
    if (name === 'authenticate') request.user = { id: 'finance-admin' }
    if (name === 'authorizeVendor') request.vendorId = 'vendor-a'
    next()
  }
  const prisma = {
    async $transaction(callback) {
      return callback({
        vendor: { async findFirst() { return { id: 'vendor-a' } } },
        vendorOrder: { async findMany() { return [] } },
      })
    },
    vendorOrder: {
      async aggregate() { return { _sum: { netPayoutAmount: 0 }, _count: { _all: 0 } } },
      async groupBy() { return [] },
      async findMany() { return [] },
    },
    vendorPayout: {
      async aggregate() { return { _sum: { amount: 0 } } },
      async findMany() { return [] },
    },
    vendor: {
      async findMany() { return [] },
      async count() { return 0 },
    },
  }
  const app = express()
  app.use(express.json())
  app.use(createFinanceRouter({
    prisma,
    authenticate: pass('authenticate'),
    authorizeVendor: pass('authorizeVendor'),
    authorizePayoutRead: pass('authorizePayoutRead'),
    authorizeFinance: pass('authorizeFinance'),
    authorizeReview: pass('authorizeReview'),
    authorizePayoutPolicy: pass('authorizePayoutPolicy'),
    authorizePayoutReconciliation: pass('authorizePayoutReconciliation'),
  }))
  app.use((error, _request, response, _next) => {
    response.status(error.status || 500).json({ error: { message: error.message } })
  })
  const server = createServer(app)
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  context.after(() => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve())
  }))
  const baseUrl = `http://127.0.0.1:${server.address().port}`

  const vendorResponse = await fetch(`${baseUrl}/vendor/finance/earnings`)
  assert.equal(vendorResponse.status, 200)
  assert.deepEqual(calls.splice(0), ['authenticate', 'authorizeVendor'])

  const reviewResponse = await fetch(`${baseUrl}/marketplace/finance/payouts`)
  assert.equal(reviewResponse.status, 200)
  assert.deepEqual(calls.splice(0), ['authenticate', 'authorizePayoutRead'])

  const financeResponse = await fetch(`${baseUrl}/marketplace/finance/payouts/vendor-a/pay`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ referenceNumber: 'external-transfer-ref' }),
  })
  const financeBody = await financeResponse.json()
  assert.equal(financeResponse.status, 409, JSON.stringify(financeBody))
  assert.match(financeBody.error.message, /prepare, approve, and manual-record/)
  assert.deepEqual(calls, ['authenticate', 'authorizeFinance'])
})

test('payout mutation routes bind preparation and recording to finance and approval to review', async (context) => {
  const calls = []
  const pass = (name, stop = false) => (request, response, next) => {
    calls.push(name)
    if (name === 'authenticate') request.user = { id: 'finance-admin' }
    if (stop) {
      response.status(204).end()
      return
    }
    next()
  }
  const app = express()
  app.use(express.json())
  app.use(createFinanceRouter({
    prisma: {},
    authenticate: pass('authenticate'),
    authorizeVendor: pass('authorizeVendor'),
    authorizePayoutRead: pass('authorizePayoutRead'),
    authorizeFinance: pass('authorizeFinance', true),
    authorizeReview: pass('authorizeReview', true),
    authorizePayoutPolicy: pass('authorizePayoutPolicy', true),
    authorizePayoutReconciliation: pass('authorizePayoutReconciliation', true),
  }))
  const server = createServer(app)
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  context.after(() => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve())
  }))
  const baseUrl = `http://127.0.0.1:${server.address().port}/marketplace/finance`

  const prepare = await fetch(`${baseUrl}/payouts/vendor-a/prepare`, { method: 'POST' })
  assert.equal(prepare.status, 204)
  assert.deepEqual(calls.splice(0), ['authenticate', 'authorizeFinance'])

  const approve = await fetch(`${baseUrl}/payout-batches/payout-a/approve`, { method: 'POST' })
  assert.equal(approve.status, 204)
  assert.deepEqual(calls.splice(0), ['authenticate', 'authorizeReview'])

  const reconcile = await fetch(`${baseUrl}/payout-batches/payout-a/reconcile`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      referenceNumber: 'manual-reconciliation',
      observedAmount: '25.00',
      observedOrderCount: 1,
    }),
  })
  assert.equal(reconcile.status, 204)
  assert.deepEqual(calls.splice(0), ['authenticate', 'authorizePayoutReconciliation'])

  const record = await fetch(`${baseUrl}/payout-batches/payout-a/record`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ referenceNumber: 'manual-transfer-ref' }),
  })
  assert.equal(record.status, 204)
  assert.deepEqual(calls, ['authenticate', 'authorizeFinance'])
})
