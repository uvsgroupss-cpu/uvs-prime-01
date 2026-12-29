import test from 'node:test'
import assert from 'node:assert/strict'
import { createVendorProfileController } from './controllers/vendor-profile.controller.js'

test('vendor profile reads are scoped to the authorized active vendor', async () => {
  let query
  const profile = {
    id: 'vendor-a',
    displayName: 'North Goods',
    publicSlug: 'north-goods',
    status: 'ACTIVE',
    kind: 'RETAIL',
    createdAt: new Date('2026-11-17T00:00:00Z'),
  }
  const response = { json(body) { this.body = body } }

  await createVendorProfileController({
    prisma: {
      vendor: {
        async findFirst(input) {
          query = input
          return profile
        },
      },
    },
  }).getProfile({ vendorId: 'vendor-a' }, response)

  assert.deepEqual(query.where, { id: 'vendor-a', status: 'ACTIVE' })
  assert.equal(response.body.data.displayName, 'North Goods')
})

test('vendor profile edits use optimistic scope and write an audit record', async () => {
  const calls = []
  const tx = {
    vendor: {
      async findFirst({ select }) {
        if (!select.publicSlug) return { id: 'vendor-a', displayName: 'North Goods' }
        return {
          id: 'vendor-a',
          displayName: 'North Goods Market',
          publicSlug: 'north-goods',
          status: 'ACTIVE',
          kind: 'RETAIL',
          createdAt: new Date('2026-11-17T00:00:00Z'),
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
  const response = { json(body) { this.body = body } }
  const prisma = {
    async $transaction(callback, options) {
      assert.deepEqual(options, { isolationLevel: 'Serializable' })
      return callback(tx)
    },
  }

  await createVendorProfileController({ prisma }).updateProfile({
    vendorId: 'vendor-a',
    user: { id: 'vendor-owner' },
    body: { displayName: 'North Goods Market' },
  }, response)

  assert.deepEqual(calls[0].where, {
    id: 'vendor-a',
    status: 'ACTIVE',
    displayName: 'North Goods',
  })
  assert.equal(calls[1].data.action, 'vendor.profile.updated')
  assert.equal(response.body.data.displayName, 'North Goods Market')
})
