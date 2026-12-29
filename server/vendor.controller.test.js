import test from 'node:test'
import assert from 'node:assert/strict'
import { createVendorController } from './controllers/vendor.controller.js'

function response() {
  return {
    statusCode: 200,
    status(code) {
      this.statusCode = code
      return this
    },
    json(body) {
      this.body = body
      return this
    },
  }
}

const validApplication = {
  storeName: 'North Goods',
  gstin: '22AAAAA0000A1Z5',
  contactDetails: {
    name: 'Owner Name',
    email: 'owner@example.test',
    phone: '+911234567890',
  },
}

test('vendor application submission rejects a second active application', async () => {
  let created = false
  const prisma = {
    async $transaction(callback) {
      return callback({
        vendorMembership: { async findFirst() { return null } },
        vendorApplication: {
          async findFirst() { return { id: 'existing-application' } },
          async create() { created = true },
        },
      })
    },
  }

  await assert.rejects(createVendorController({ prisma }).submitApplication({
    user: { id: 'applicant-a' },
    body: validApplication,
  }, response()), { status: 409 })
  assert.equal(created, false)
})

test('administrator accounts cannot access vendor applications', async () => {
  let databaseAccessed = false
  const controller = createVendorController({
    prisma: {
      async $transaction() { databaseAccessed = true },
      vendorApplication: {
        async findFirst() { databaseAccessed = true },
      },
    },
  })

  await assert.rejects(controller.submitApplication({
    user: { id: 'admin-a', role: 'admin' },
    body: validApplication,
  }, response()), { status: 403 })
  await assert.rejects(controller.getMyApplication({
    user: { id: 'admin-a', role: 'admin' },
  }, response()), { status: 403 })
  assert.equal(databaseAccessed, false)
})

test('applicant status lookup is restricted to the authenticated user and includes correction data', async () => {
  let query
  const application = {
    id: 'application-a',
    status: 'NEEDS_INFO',
    applicationData: validApplication,
    decisionReason: 'Please correct the contact details.',
  }
  const result = response()
  const prisma = {
    vendorApplication: {
      async findFirst(input) {
        query = input
        return application
      },
    },
  }

  await createVendorController({ prisma }).getMyApplication({
    user: { id: 'applicant-a' },
  }, result)

  assert.deepEqual(query.where, { applicantUserId: 'applicant-a' })
  assert.equal(result.body.data, application)
})

test('correction resubmission updates only the applicant-owned correction request and audits it', async () => {
  const calls = []
  const current = {
    id: 'application-a',
    applicantUserId: 'applicant-a',
    status: 'NEEDS_INFO',
  }
  const tx = {
    vendorApplication: {
      async findUnique(query) {
        calls.push(['findUnique', query])
        return query.select.applicantUserId ? current : {
          id: 'application-a',
          status: 'PENDING',
          submittedAt: new Date('2026-11-17T00:00:00Z'),
          revision: 2,
        }
      },
      async updateMany(query) {
        calls.push(['updateMany', query])
        return { count: 1 }
      },
    },
    marketplaceAuditLog: {
      async create(query) { calls.push(['audit', query]) },
    },
  }
  const prisma = { async $transaction(callback) { return callback(tx) } }
  const result = response()

  await createVendorController({ prisma }).resubmitApplication({
    params: { applicationId: 'application-a' },
    user: { id: 'applicant-a' },
    body: { ...validApplication, gstin: validApplication.gstin.toLowerCase() },
  }, result)

  const update = calls.find(([name]) => name === 'updateMany')[1]
  assert.deepEqual(update.where, {
    id: 'application-a',
    applicantUserId: 'applicant-a',
    status: 'NEEDS_INFO',
  })
  assert.equal(update.data.status, 'PENDING')
  assert.deepEqual(update.data.revision, { increment: 1 })
  assert.equal(result.body.data.revision, 2)
  assert.equal(calls.find(([name]) => name === 'audit')[1].data.action, 'vendor_application.corrections_submitted')
})

test('applicant cannot resubmit another user’s correction request', async () => {
  const prisma = {
    async $transaction(callback) {
      return callback({
        vendorApplication: {
          async findUnique() {
            return { id: 'application-b', applicantUserId: 'applicant-b', status: 'NEEDS_INFO' }
          },
        },
      })
    },
  }

  await assert.rejects(createVendorController({ prisma }).resubmitApplication({
    params: { applicationId: 'application-b' },
    user: { id: 'applicant-a' },
    body: validApplication,
  }, response()), { status: 404 })
})

test('reviewers can request corrections and retain the recorded reason', async () => {
  const calls = []
  const tx = {
    vendorApplication: {
      async findUnique() {
        return {
          id: 'application-a',
          applicantUserId: 'applicant-a',
          vendorId: null,
          status: 'PENDING',
          applicationData: validApplication,
        }
      },
      async updateMany(query) {
        calls.push(query)
        return { count: 1 }
      },
    },
    marketplaceAuditLog: {
      async create(query) { calls.push(query) },
    },
  }
  const prisma = { async $transaction(callback) { return callback(tx) } }
  const result = response()

  await createVendorController({ prisma }).reviewApplication({
    params: { applicationId: 'application-a' },
    user: { id: 'reviewer-a' },
    body: { decision: 'NEEDS_INFO', reason: 'Provide the missing business document.' },
  }, result)

  assert.equal(calls[0].data.status, 'NEEDS_INFO')
  assert.equal(calls[0].data.decisionReason, 'Provide the missing business document.')
  assert.equal(calls[1].data.action, 'vendor_application.corrections_requested')
  assert.equal(result.body.data.application.status, 'NEEDS_INFO')
})
