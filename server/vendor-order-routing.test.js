import assert from 'node:assert/strict'
import test from 'node:test'
import {
  allocateDiscountAcrossItems,
  createVendorOrderRouting,
  synchronizeVendorOrderDelivery,
  synchronizeVendorOrderPayoutEligibility,
  vendorOrderSnapshotFields,
} from './vendor-order-routing.js'

test('checkout routing creates one vendor order per vendor and snapshots seller details', async () => {
  const createdVendorOrders = []
  let queriedVendorIds
  let vendorQuery
  const tx = {
    vendor: {
      async findMany(query) {
        vendorQuery = query
        const { where } = query
        queriedVendorIds = where.id.in
        return [
          { id: 'vendor-a', displayName: 'North & Co.', publicSlug: 'north-co' },
          { id: 'vendor-b', displayName: 'South Goods', publicSlug: null },
        ]
      },
    },
    vendorOrder: {
      async create({ data }) {
        const row = { id: `vendor-order-${createdVendorOrders.length + 1}`, ...data }
        createdVendorOrders.push(row)
        return { id: row.id }
      },
    },
  }
  const cartItems = [
    { product: { id: 'product-a', vendorId: 'vendor-a', price: 10, categoryId: 'cat-a', category: { id: 'cat-a', isActive: true, commissionRate: 15 } }, quantity: 1 },
    { product: { id: 'product-b', vendorId: 'vendor-a', price: 15, categoryId: 'cat-a', category: { id: 'cat-a', isActive: true, commissionRate: 15 } }, quantity: 1 },
    { product: { id: 'product-c', vendorId: 'vendor-b', price: 25, categoryId: 'cat-b', category: { id: 'cat-b', isActive: true, commissionRate: 5 } }, quantity: 1 },
    { product: { id: 'platform-product', vendorId: null, price: 50 }, quantity: 1 },
  ]

  const routing = await createVendorOrderRouting(tx, 'order-a', cartItems, 10)

  assert.deepEqual(queriedVendorIds, ['vendor-a', 'vendor-b'])
  assert.equal(vendorQuery.where.status, 'ACTIVE')
  assert.equal(createdVendorOrders.length, 2)
  assert.deepEqual(createdVendorOrders.map(({ orderId, vendorId, status }) => ({ orderId, vendorId, status })), [
    { orderId: 'order-a', vendorId: 'vendor-a', status: 'PENDING' },
    { orderId: 'order-a', vendorId: 'vendor-b', status: 'PENDING' },
  ])
  assert.deepEqual(createdVendorOrders.map(({ commissionAmount, gstOnCommission, netPayoutAmount }) => ({
    commissionAmount,
    gstOnCommission,
    netPayoutAmount,
  })), [
    { commissionAmount: '3.38', gstOnCommission: '0.61', netPayoutAmount: '18.51' },
    { commissionAmount: '1.13', gstOnCommission: '0.20', netPayoutAmount: '21.17' },
  ])
  assert.deepEqual(vendorOrderSnapshotFields(cartItems[0].product, routing), {
    vendorId: 'vendor-a',
    vendorOrderId: 'vendor-order-1',
    sellerNameSnapshot: 'North & Co.',
    sellerSlugSnapshot: 'north-co',
  })
  assert.deepEqual(vendorOrderSnapshotFields(cartItems[2].product, routing), {
    vendorId: 'vendor-b',
    vendorOrderId: 'vendor-order-2',
    sellerNameSnapshot: 'South Goods',
    sellerSlugSnapshot: 'south-goods-vendor-b',
  })
  assert.deepEqual(vendorOrderSnapshotFields(cartItems[3].product, routing), {
    vendorId: null,
    vendorOrderId: null,
    sellerNameSnapshot: null,
    sellerSlugSnapshot: null,
  })
})

test('checkout routing rejects vendor products without an active category rate', async () => {
  let createdVendorOrder = false
  const tx = {
    vendor: {
      async findMany() {
        return [{ id: 'vendor-a', displayName: 'North & Co.', publicSlug: 'north-co' }]
      },
    },
    vendorOrder: {
      async create() { createdVendorOrder = true },
    },
  }

  await assert.rejects(createVendorOrderRouting(tx, 'order-a', [{
    product: { vendorId: 'vendor-a', price: 20, categoryId: null, category: null },
    quantity: 1,
  }]), {
    status: 409,
    message: 'Vendor products must belong to an active category with a configured commission rate.',
  })

  test('checkout commission snapshots stay non-negative through the maximum tax-safe rate', async () => {
    const snapshots = []
    const tx = {
      vendor: {
        async findMany() {
          return [{ id: 'vendor-a', displayName: 'North & Co.', publicSlug: 'north-co' }]
        },
      },
      vendorOrder: {
        async create({ data }) {
          snapshots.push(data)
          return { id: `vendor-order-${snapshots.length}` }
        },
      },
    }

    for (const commissionRate of [0, 10, 84.74]) {
      await createVendorOrderRouting(tx, 'order-a', [{
        product: {
          vendorId: 'vendor-a',
          price: 100,
          categoryId: 'category-a',
          category: { id: 'category-a', isActive: true, commissionRate },
        },
        quantity: 1,
      }])
    }

    assert.deepEqual(snapshots.map(({ commissionAmount, gstOnCommission, netPayoutAmount }) => ({
      commissionAmount,
      gstOnCommission,
      netPayoutAmount,
    })), [
      { commissionAmount: '0.00', gstOnCommission: '0.00', netPayoutAmount: '100.00' },
      { commissionAmount: '10.00', gstOnCommission: '1.80', netPayoutAmount: '88.20' },
      { commissionAmount: '84.74', gstOnCommission: '15.25', netPayoutAmount: '0.01' },
    ])
  })

  test('checkout fails closed for stored commission rates above the safe ceiling', async () => {
    const tx = {
      vendor: {
        async findMany() {
          return [{ id: 'vendor-a', displayName: 'North & Co.', publicSlug: 'north-co' }]
        },
      },
      vendorOrder: {
        async create() {
          assert.fail('Must not create a negative payout snapshot')
        },
      },
    }

    await assert.rejects(createVendorOrderRouting(tx, 'order-a', [{
      product: {
        vendorId: 'vendor-a',
        price: 100,
        categoryId: 'category-a',
        category: { id: 'category-a', isActive: true, commissionRate: 84.75 },
      },
      quantity: 1,
    }]), {
      status: 503,
      message: 'Category commission rate exceeds the safe configured maximum.',
    })
  })
  assert.equal(createdVendorOrder, false)
})

test('discount allocation uses deterministic paise rounding and includes platform items', () => {
  const items = [
    { product: { price: 0.01 }, quantity: 1 },
    { product: { price: 0.01 }, quantity: 1 },
    { product: { price: 0.01 }, quantity: 1 },
  ]

  assert.deepEqual(allocateDiscountAcrossItems(items, 0.01), [1n, 0n, 0n])
})

test('checkout routing fails atomically when a vendor product has no vendor record', async () => {
  const tx = {
    vendor: { async findMany() { return [] } },
    vendorOrder: { async create() { assert.fail('Must not create a partial vendor order') } },
  }

  await assert.rejects(
    createVendorOrderRouting(tx, 'order-a', [{ product: { vendorId: 'missing-vendor' } }]),
    { status: 409, message: 'A vendor product could not be routed to its vendor record.' },
  )
})

test('payout eligibility begins exactly 96 hours after verified delivery and is blocked by financial reviews', async () => {
  const updates = []
  const tx = {
    vendorOrder: {
      async findMany() { return [] },
      async updateMany(args) {
        updates.push(args)
        return { count: 1 }
      },
    },
    vendorPayoutPolicy: {
      async findFirst() {
        return { id: 'policy-v1', waitingPeriodHours: 96 }
      },
    },
  }
  const deliveredAt = new Date('2026-11-01T10:00:00.000Z')
  const deliveryEvidence = {
    deliveredAt,
    deliveredAtSource: 'SHIPROCKET_WEBHOOK',
    deliveryProviderEventId: 'shiprocket-event-1',
  }

  await synchronizeVendorOrderDelivery(tx, {
    id: 'order-paid',
    ...deliveryEvidence,
    paymentStatus: 'paid',
  })
  await synchronizeVendorOrderDelivery(tx, {
    id: 'order-cod',
    ...deliveryEvidence,
    paymentStatus: 'pending',
  })
  await synchronizeVendorOrderDelivery(tx, {
    id: 'order-remitted',
    ...deliveryEvidence,
    paymentStatus: 'remitted',
  })
  await synchronizeVendorOrderDelivery(tx, {
    id: 'order-return',
    ...deliveryEvidence,
    paymentStatus: 'paid',
    returnRequest: { status: 'requested' },
  })
  await synchronizeVendorOrderDelivery(tx, {
    id: 'order-refund-review',
    ...deliveryEvidence,
    paymentStatus: 'paid',
    refundReviews: [{ status: 'manual_review' }],
  })
  await synchronizeVendorOrderDelivery(tx, {
    id: 'order-no-provider-evidence',
    deliveredAt,
    paymentStatus: 'paid',
  })
  await synchronizeVendorOrderDelivery(tx, {
    id: 'order-no-timestamp',
    paymentStatus: 'paid',
  })

  assert.equal(updates[0].data.payoutEligibleAt.toISOString(), '2026-11-05T10:00:00.000Z')
  assert.equal(updates[1].data.payoutEligibleAt, null)
  assert.equal(updates[2].data.payoutEligibleAt.toISOString(), '2026-11-05T10:00:00.000Z')
  assert.equal(updates[3].data.payoutEligibleAt, null)
  assert.equal(updates[4].data.payoutEligibleAt, null)
  assert.equal(updates[5].data.payoutEligibleAt, null)
  assert.equal(updates[6].data.payoutEligibleAt, null)
  assert.equal(updates[0].data.payoutPolicyId, 'policy-v1')
})

test('effective-dated payout policy is selected from the verified delivery time', async () => {
  const updates = []
  const tx = {
    vendorOrder: {
      async findMany() { return [] },
      async updateMany(args) {
        updates.push(args)
        return { count: 1 }
      },
    },
    vendorPayoutPolicy: {
      async findFirst({ where, orderBy }) {
        assert.deepEqual(orderBy, [{ effectiveAt: 'desc' }, { version: 'desc' }])
        return where.effectiveAt.lte < new Date('2026-11-10T00:00:00.000Z')
          ? { id: 'policy-v1', waitingPeriodHours: 96 }
          : { id: 'policy-v2', waitingPeriodHours: 120 }
      },
    },
  }
  const evidence = {
    deliveredAtSource: 'SHIPROCKET_WEBHOOK',
    deliveryProviderEventId: 'shiprocket-event',
    paymentStatus: 'paid',
  }

  await synchronizeVendorOrderDelivery(tx, {
    id: 'order-before',
    deliveredAt: new Date('2026-11-09T00:00:00.000Z'),
    ...evidence,
  })
  await synchronizeVendorOrderDelivery(tx, {
    id: 'order-after',
    deliveredAt: new Date('2026-11-11T00:00:00.000Z'),
    ...evidence,
  })

  assert.deepEqual(updates.map(({ data }) => ({
    payoutPolicyId: data.payoutPolicyId,
    payoutEligibleAt: data.payoutEligibleAt.toISOString(),
  })), [
    { payoutPolicyId: 'policy-v1', payoutEligibleAt: '2026-11-13T00:00:00.000Z' },
    { payoutPolicyId: 'policy-v2', payoutEligibleAt: '2026-11-16T00:00:00.000Z' },
  ])
})

test('eligibility refresh preserves the policy snapshot already assigned to a delivery', async () => {
  let updated
  const tx = {
    vendorOrder: {
      async findMany() {
        return [{ payoutPolicyId: 'policy-v1' }]
      },
      async updateMany(args) {
        updated = args
        return { count: 1 }
      },
    },
    vendorPayoutPolicy: {
      async findUnique({ where }) {
        assert.deepEqual(where, { id: 'policy-v1' })
        return { id: 'policy-v1', waitingPeriodHours: 96 }
      },
      async findFirst() {
        assert.fail('A later policy must not replace an assigned delivery snapshot')
      },
    },
  }

  await synchronizeVendorOrderPayoutEligibility(tx, {
    id: 'order-previous-policy',
    deliveredAt: new Date('2026-11-01T10:00:00.000Z'),
    deliveredAtSource: 'SHIPROCKET_WEBHOOK',
    deliveryProviderEventId: 'shiprocket-event',
    paymentStatus: 'paid',
    returnRequest: { status: 'rejected' },
  })

  assert.equal(updated.data.payoutPolicyId, 'policy-v1')
  assert.equal(updated.data.payoutEligibleAt.toISOString(), '2026-11-05T10:00:00.000Z')
})

test('vendor product order-item snapshot requires a matching vendor order', () => {
  assert.throws(
    () => vendorOrderSnapshotFields({ vendorId: 'vendor-a' }, new Map()),
    { status: 409, message: 'A vendor product could not be routed to its vendor order.' },
  )
})
