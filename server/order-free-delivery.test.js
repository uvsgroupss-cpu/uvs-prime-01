import assert from 'node:assert/strict'
import test from 'node:test'
import { createCheckoutController } from './controllers/checkout.controller.js'
import {
  calculateTotals,
  serializeCustomerOrder,
} from './controllers/order.controller.js'

function policy(vendorId, rules) {
  return {
    id: vendorId ? `vendor-${vendorId}` : 'global',
    vendorId,
    policyKey: vendorId ? 'VENDOR' : 'GLOBAL',
    source: 'ADMIN',
    status: 'ACTIVE',
    effectiveAt: new Date(0),
    rules,
  }
}

function rule(regionCode, { standardFee = null, expressFee = null, freeShippingThreshold = null } = {}) {
  return { regionCode, standardFee, expressFee, freeShippingThreshold }
}

function shippingClient(policies, config = {}) {
  return {
    shippingPolicy: { findMany: async () => policies },
    shippingConfig: {
      findUnique: async () => ({
        standardFee: null,
        expressFee: null,
        codFee: 0,
        freeThreshold: null,
        ...config,
      }),
    },
    coupon: {
      findUnique: async ({ where }) => where.code === 'SAVE'
        ? {
            code: 'SAVE',
            isActive: true,
            expiresAt: null,
            usageLimit: null,
            usageCount: 0,
            minOrderAmount: 0,
            type: 'fixed',
            value: 400,
            maxDiscount: null,
          }
        : null,
    },
  }
}

function item(price, { vendorId = null, freeDelivery = false, quantity = 1 } = {}) {
  return {
    quantity,
    product: {
      price,
      vendorId,
      commerceMetadata: { freeDelivery },
      vendor: { displayName: vendorId || 'UVS Prime' },
    },
  }
}

test('free-delivery-only cart does not need a configured shipping rate', async () => {
  const totals = await calculateTotals(1200, null, 'standard', shippingClient([
    policy(null, [rule('IN:*')]),
  ]), 'online', {
    items: [item(1200, { freeDelivery: true })],
    state: 'Tamil Nadu',
    pincode: '600001',
  })

  assert.equal(totals.shipping, 0)
  assert.deepEqual(totals.shippingBreakdown.map(({ vendorId, shipping }) => ({ vendorId, shipping })), [
    { vendorId: null, shipping: 0 },
  ])
})

test('free item does not make paid items free or satisfy their threshold', async () => {
  const totals = await calculateTotals(2000, null, 'standard', shippingClient([
    policy(null, [rule('IN:*', { standardFee: 65, freeShippingThreshold: 1500 })]),
  ]), 'online', {
    items: [item(1000), item(1000, { freeDelivery: true })],
    state: 'Tamil Nadu',
  })

  assert.equal(totals.shipping, 65)
  assert.equal(totals.shippingBreakdown[0].subtotal, 2000)
})

test('express pricing applies only to chargeable products', async () => {
  const client = shippingClient([
    policy(null, [rule('IN:*', { standardFee: 35, expressFee: 95 })]),
  ])
  const paid = await calculateTotals(500, null, 'express', client, 'online', {
    items: [item(500)],
    state: 'Tamil Nadu',
  })
  const free = await calculateTotals(500, null, 'express', client, 'online', {
    items: [item(500, { freeDelivery: true })],
    state: 'Tamil Nadu',
  })

  assert.equal(paid.shipping, 95)
  assert.equal(free.shipping, 0)
})

test('multi-vendor shipping charges only the vendor group with paid-delivery items', async () => {
  const totals = await calculateTotals(350, null, 'standard', shippingClient([
    policy(null, [rule('IN:*', { standardFee: 45 })]),
    policy('vendor-paid', [rule('IN:*', { standardFee: 70 })]),
  ]), 'online', {
    items: [
      item(100, { vendorId: 'vendor-free', freeDelivery: true }),
      item(250, { vendorId: 'vendor-paid' }),
    ],
    state: 'Kerala',
  })

  assert.equal(totals.shipping, 70)
  assert.deepEqual(
    totals.shippingBreakdown.map(({ vendorId, shipping }) => ({ vendorId, shipping })),
    [
      { vendorId: 'vendor-free', shipping: 0 },
      { vendorId: 'vendor-paid', shipping: 70 },
    ],
  )
})

test('coupon-adjusted paid-item subtotal controls free-shipping eligibility', async () => {
  const client = shippingClient([
    policy(null, [rule('IN:*', { standardFee: 55, freeShippingThreshold: 1500 })]),
  ])
  const belowThreshold = await calculateTotals(2000, 'SAVE', 'standard', client, 'online', {
    items: [item(1000), item(1000)],
    state: 'Tamil Nadu',
  })

  assert.equal(belowThreshold.discount, 400)
  assert.equal(belowThreshold.shipping, 0)

  const mixedCart = await calculateTotals(2000, 'SAVE', 'standard', client, 'online', {
    items: [item(1000), item(1000, { freeDelivery: true })],
    state: 'Tamil Nadu',
  })
  assert.equal(mixedCart.shipping, 55)
})

test('PIN and state rules take precedence over the India-wide fallback', async () => {
  const totals = await calculateTotals(500, null, 'standard', shippingClient([
    policy(null, [
      rule('IN:*', { standardFee: 90 }),
      rule('TN', { standardFee: 80 }),
      rule('PIN:600001', { standardFee: 70 }),
    ]),
  ]), 'online', {
    items: [item(500)],
    state: 'Tamil Nadu',
    pincode: '600001',
  })
  assert.equal(totals.shipping, 70)

  const stateTotals = await calculateTotals(500, null, 'standard', shippingClient([
    policy(null, [
      rule('IN:*', { standardFee: 90 }),
      rule('TN', { standardFee: 80 }),
    ]),
  ]), 'online', {
    items: [item(500)],
    state: 'Tamil Nadu',
    pincode: '600002',
  })
  assert.equal(stateTotals.shipping, 80)
})

test('PIN 623707 uses the Tamil Nadu regional rule for Standard and Express', async () => {
  const client = shippingClient([
    policy(null, [
      rule('IN:*', { standardFee: 60, expressFee: 90, freeShippingThreshold: 1499 }),
      rule('TN', { standardFee: 40, expressFee: 70, freeShippingThreshold: 899 }),
    ]),
  ])
  const context = {
    items: [item(500)],
    state: 'Tamil Nadu',
    pincode: '623707',
  }
  const standard = await calculateTotals(500, null, 'standard', client, 'online', context)
  const express = await calculateTotals(500, null, 'express', client, 'online', context)

  assert.equal(standard.shipping, 40)
  assert.equal(standard.freeShippingThreshold, 899)
  assert.equal(standard.total, 540)
  assert.equal(express.shipping, 70)
  assert.equal(express.freeShippingThreshold, 899)
  assert.equal(express.total, 570)
})

test('other Indian states use the IN:* fallback for Standard and Express', async () => {
  const client = shippingClient([
    policy(null, [
      rule('IN:*', { standardFee: 60, expressFee: 90, freeShippingThreshold: 1499 }),
      rule('TN', { standardFee: 40, expressFee: 70, freeShippingThreshold: 899 }),
    ]),
  ])
  const context = {
    items: [item(500)],
    state: 'Karnataka',
    pincode: '560001',
  }
  const standard = await calculateTotals(500, null, 'standard', client, 'online', context)
  const express = await calculateTotals(500, null, 'express', client, 'online', context)

  assert.equal(standard.shipping, 60)
  assert.equal(standard.freeShippingThreshold, 1499)
  assert.equal(express.shipping, 90)
  assert.equal(express.freeShippingThreshold, 1499)
})

test('Tamil Nadu and India-wide free-delivery thresholds include the threshold amount', async () => {
  const client = shippingClient([
    policy(null, [
      rule('IN:*', { standardFee: 40, freeShippingThreshold: 1499 }),
      rule('TN', { standardFee: 40, freeShippingThreshold: 899 }),
    ]),
  ])
  const tamilNadu = await calculateTotals(899, null, 'standard', client, 'online', {
    items: [item(899)],
    state: 'Tamil Nadu',
    pincode: '623707',
  })
  const otherIndia = await calculateTotals(1499, null, 'standard', client, 'online', {
    items: [item(1499)],
    state: 'Karnataka',
    pincode: '560001',
  })

  assert.equal(tamilNadu.shipping, 0)
  assert.equal(tamilNadu.total, 899)
  assert.equal(otherIndia.shipping, 0)
  assert.equal(otherIndia.total, 1499)
})

test('post-coupon discounted subtotal determines the regional free-delivery threshold', async () => {
  const totals = await calculateTotals(1000, 'SAVE', 'standard', shippingClient([
    policy(null, [
      rule('IN:*', { standardFee: 40, freeShippingThreshold: 1499 }),
      rule('TN', { standardFee: 40, freeShippingThreshold: 899 }),
    ]),
  ]), 'online', {
    items: [item(1000)],
    state: 'Tamil Nadu',
    pincode: '623707',
  })

  assert.equal(totals.discount, 400)
  assert.equal(totals.shipping, 40)
  assert.equal(totals.total, 640)
})

test('missing Tamil Nadu and India-wide fees return a clear configuration error', async () => {
  await assert.rejects(
    calculateTotals(500, null, 'standard', shippingClient([
      policy(null, [rule('TN'), rule('IN:*')]),
    ]), 'online', {
      items: [item(500)],
      state: 'Tamil Nadu',
      pincode: '623707',
    }),
    (error) => error.code === 'SHIPPING_FEE_NOT_CONFIGURED'
      && error.status === 503
      && error.message === 'Shipping fees are not configured for region TN.',
  )
})

test('paid-delivery item still fails closed when no configured rate exists', async () => {
  await assert.rejects(
    calculateTotals(500, null, 'standard', shippingClient([
      policy(null, [rule('IN:*')]),
    ]), 'online', {
      items: [item(500)],
      state: 'Tamil Nadu',
    }),
    (error) => error.code === 'SHIPPING_FEE_NOT_CONFIGURED',
  )
})

test('checkout options use the signed-in cart for a free-only delivery method', async () => {
  const client = shippingClient([policy(null, [rule('IN:*')])])
  client.paymentDataEnvironment = { findUnique: async () => null }
  client.shippingProviderConfig = {
    findUnique: async () => ({ shiprocketEnabled: false, manualCourierEnabled: true }),
  }
  client.cart = {
    findUnique: async () => ({
      items: [item(1200, { freeDelivery: true })],
    }),
  }

  const response = {
    statusCode: 200,
    status(code) {
      this.statusCode = code
      return this
    },
    json(payload) {
      this.payload = payload
      return this
    },
  }
  await createCheckoutController({ prisma: client }).getCheckoutOptions({
    user: { id: 'customer-1' },
  }, response)

  assert.equal(response.statusCode, 200)
  assert.deepEqual(response.payload.data.shippingMethods, ['standard', 'express'])
  assert.deepEqual(response.payload.data.courierMethods, ['manual'])
  assert.deepEqual(response.payload.data.shippingFees, { standard: 0, express: 0 })
})

test('customer order serialization preserves delivery snapshot and legacy unknown values', () => {
  const order = serializeCustomerOrder({
    id: 'order-1',
    orderNumber: 'UVS-ORDER-1',
    items: [
      { id: 'free-item', freeDelivery: true },
      { id: 'paid-item', freeDelivery: false },
      { id: 'legacy-item', freeDelivery: null },
    ],
    shippingAddress: null,
    returnRequest: null,
    refundReviews: [],
  })

  assert.deepEqual(order.items.map(({ freeDelivery }) => freeDelivery), [true, false, null])
})
