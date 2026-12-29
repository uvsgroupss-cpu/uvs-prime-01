import assert from 'node:assert/strict'
import test from 'node:test'
import { calculateTotals, cartSubtotal } from './routes.js'
import { createCheckoutController } from './controllers/checkout.controller.js'

function createCommerceClient({
  freeThreshold = 1499,
  standardFee = 99,
  expressFee = 199,
  codFee = 0,
  coupons = [],
} = {}) {
  const couponByCode = new Map(coupons.map((coupon) => [coupon.code, coupon]))
  const globalPolicy = {
    policyKey: 'GLOBAL',
    vendorId: null,
    status: 'ACTIVE',
    rules: [
      { regionCode: 'IN:*', freeShippingThreshold: freeThreshold, standardFee: null, expressFee: null },
    ],
  }
  return {
    shippingConfig: {
      findUnique: async () => ({ freeThreshold, standardFee, expressFee, codFee }),
    },
    shippingPolicy: { findMany: async () => [globalPolicy] },
    coupon: {
      findUnique: async ({ where }) => couponByCode.get(where.code) || null,
    },
  }
}

const welcomeCoupon = {
  code: 'WELCOME10',
  type: 'percentage',
  value: 10,
  minOrderAmount: 0,
  maxDiscount: 500,
  expiresAt: null,
  usageLimit: null,
  usageCount: 0,
  isActive: true,
}

test('validates WELCOME10 and caps percentage discounts at maxDiscount', async () => {
  const totals = await calculateTotals(6000, ' welcome10 ', 'standard', createCommerceClient({ coupons: [welcomeCoupon] }))
  assert.deepEqual(totals, {
    subtotal: 6000,
    discount: 500,
    shipping: 0,
    shippingBreakdown: [{
      vendorId: null,
      vendorName: 'UVS Prime',
      subtotal: 6000,
      discount: 500,
      shipping: 0,
    }],
    codFee: 0,
    taxAmount: null,
    total: 5500,
    couponCode: 'WELCOME10',
    freeShippingThreshold: 1499,
    deliveryMethod: 'standard',
  })

  test('reports included GST only when every cart item has a supported tax snapshot', async () => {
    const client = createCommerceClient({ standardFee: 0 })
    const item = { quantity: 1, product: { price: 1180, gstRate: 18 } }
    const withTax = await calculateTotals(1180, null, 'standard', client, 'online', { items: [item] })
    assert.equal(withTax.taxAmount, 180)

    const unknownTax = await calculateTotals(1180, null, 'standard', client, 'online', {
      items: [{ quantity: 1, product: { price: 1180, gstRate: null } }],
    })
    assert.equal(unknownTax.taxAmount, null)
  })
})

test('rejects unknown, inactive, expired, exhausted, and below-minimum coupons', async () => {
  const now = new Date()
  const coupons = [
    { ...welcomeCoupon, code: 'INACTIVE', isActive: false },
    { ...welcomeCoupon, code: 'EXPIRED', expiresAt: new Date(now.getTime() - 1000) },
    { ...welcomeCoupon, code: 'EXHAUSTED', usageLimit: 2, usageCount: 2 },
    { ...welcomeCoupon, code: 'MINIMUM', minOrderAmount: 1500 },
  ]
  const client = createCommerceClient({ coupons })
  for (const code of ['UNKNOWN', 'INACTIVE', 'EXPIRED', 'EXHAUSTED']) {
    await assert.rejects(calculateTotals(2000, code, 'standard', client), { status: 400 })
  }
  await assert.rejects(calculateTotals(1499, 'MINIMUM', 'standard', client), { status: 400 })
})

test('calculates percentage and fixed discounts from subtotal, capped at subtotal', async () => {
  const client = createCommerceClient({
    coupons: [
      { ...welcomeCoupon, code: 'PERCENT20', value: 20, maxDiscount: null },
      { ...welcomeCoupon, code: 'FIXED', type: 'fixed', value: 125 },
      { ...welcomeCoupon, code: 'LARGEFIXED', type: 'fixed', value: 9999 },
    ],
  })
  assert.equal((await calculateTotals(500, 'PERCENT20', 'express', client)).discount, 100)
  assert.equal((await calculateTotals(500, 'FIXED', 'standard', client)).discount, 125)
  assert.equal((await calculateTotals(50, 'LARGEFIXED', 'standard', client)).discount, 50)
})

test('rejects invalid discount configuration and untrusted subtotal values', async () => {
  const client = createCommerceClient({
    coupons: [{ ...welcomeCoupon, code: 'BADPERCENT', value: 120 }],
  })
  await assert.rejects(calculateTotals(100, 'BADPERCENT', 'standard', client), { status: 400 })
  await assert.rejects(calculateTotals(Number.NaN, null, 'standard', client), { status: 400 })
})

test('applies configured shipping fees and the free-shipping threshold', async () => {
  const client = createCommerceClient({ freeThreshold: 1000, standardFee: 75, expressFee: 180 })
  assert.equal((await calculateTotals(999.99, null, 'standard', client)).shipping, 75)
  assert.equal((await calculateTotals(1000, null, 'standard', client)).shipping, 0)
  assert.equal((await calculateTotals(1000.01, null, 'standard', client)).shipping, 0)
  assert.equal((await calculateTotals(1000, null, 'express', client)).shipping, 180)
})

test('shipping uses region and vendor-group post-discount subtotals with vendor-specific overrides', async () => {
  const globalPolicy = {
    policyKey: 'GLOBAL',
    vendorId: null,
    status: 'ACTIVE',
    rules: [
      { regionCode: 'TN', freeShippingThreshold: 899, standardFee: 10, expressFee: 20 },
      { regionCode: 'IN:*', freeShippingThreshold: 1499, standardFee: 10, expressFee: 20 },
    ],
  }
  const vendorPolicy = {
    policyKey: 'VENDOR:vendor-a',
    vendorId: 'vendor-a',
    status: 'ACTIVE',
    rules: [{ regionCode: 'TN', freeShippingThreshold: 1000, standardFee: null, expressFee: null }],
  }
  const coupon = { ...welcomeCoupon, code: 'OFF', type: 'fixed', value: 100, maxDiscount: null }
  const client = {
    shippingConfig: { findUnique: async () => ({ standardFee: 99, expressFee: 199, codFee: 0 }) },
    shippingPolicy: { findMany: async () => [globalPolicy, vendorPolicy] },
    coupon: { findUnique: async () => coupon },
  }
  const items = [
    { product: { vendorId: 'vendor-a', price: 500 }, quantity: 1 },
    { product: { vendorId: 'vendor-a', price: 400 }, quantity: 1 },
    { product: { vendorId: 'vendor-b', price: 899 }, quantity: 1 },
    { product: { vendorId: null, price: 500 }, quantity: 1 },
  ]

  const totals = await calculateTotals(2299, 'OFF', 'standard', client, 'online', {
    items,
    state: 'Tamil Nadu',
  })

  assert.equal(totals.discount, 100)
  assert.equal(totals.shipping, 30)
  assert.equal(totals.total, 2229)
  assert.deepEqual(totals.shippingBreakdown.map(({ vendorId, shipping }) => ({ vendorId, shipping })), [
    { vendorId: 'vendor-a', shipping: 10 },
    { vendorId: 'vendor-b', shipping: 10 },
    { vendorId: null, shipping: 10 },
  ])
})

test('uses configured platform fees when a region has no explicit policy and applies free shipping after coupons', async () => {
  const client = createCommerceClient({ freeThreshold: 1000, standardFee: 75 })
  client.shippingPolicy.findMany = async () => []
  const totals = await calculateTotals(1100, 'SAVE', 'standard', {
    ...client,
    coupon: {
      findUnique: async () => ({
        ...welcomeCoupon,
        code: 'SAVE',
        type: 'fixed',
        value: 101,
        maxDiscount: null,
      }),
    },
  }, 'online', {
    items: [{ product: { vendorId: 'vendor-a', price: 1100, vendor: { displayName: 'Vendor A' } }, quantity: 1 }],
    state: 'Karnataka',
  })

  assert.equal(totals.shipping, 75)
  assert.equal(totals.freeShippingThreshold, 1000)
  assert.deepEqual(totals.shippingBreakdown, [{
    vendorId: 'vendor-a',
    vendorName: 'Vendor A',
    subtotal: 1100,
    discount: 101,
    shipping: 75,
  }])
})

test('prefers PIN-code rules, then Indian state rules, then the all-India rule', async () => {
  const client = createCommerceClient({ standardFee: 99 })
  client.shippingPolicy.findMany = async () => [{
    policyKey: 'GLOBAL',
    vendorId: null,
    status: 'ACTIVE',
    rules: [
      { regionCode: 'IN:*', freeShippingThreshold: null, standardFee: 90, expressFee: 190 },
      { regionCode: 'TN', freeShippingThreshold: null, standardFee: 30, expressFee: 130 },
      { regionCode: 'KA', freeShippingThreshold: null, standardFee: 40, expressFee: 140 },
      { regionCode: 'PIN:600001', freeShippingThreshold: null, standardFee: 5, expressFee: null },
      { regionCode: 'PIN:600002', freeShippingThreshold: null, standardFee: null, expressFee: null },
    ],
  }]

  const tamilNadu = await calculateTotals(100, null, 'standard', client, 'online', {
    items: [{ product: { vendorId: null, price: 100 }, quantity: 1 }],
    state: 'Tamil Nadu',
    pincode: '600001',
  })
  const karnataka = await calculateTotals(100, null, 'standard', client, 'online', {
    items: [{ product: { vendorId: null, price: 100 }, quantity: 1 }],
    state: 'Karnataka',
    pincode: '560001',
  })
  const pinFallback = await calculateTotals(100, null, 'standard', client, 'online', {
    items: [{ product: { vendorId: null, price: 100 }, quantity: 1 }],
    state: 'Tamil Nadu',
    pincode: '600002',
  })
  const expressStateFallback = await calculateTotals(100, null, 'express', client, 'online', {
    items: [{ product: { vendorId: null, price: 100 }, quantity: 1 }],
    state: 'Tamil Nadu',
    pincode: '600001',
  })

  assert.equal(tamilNadu.shipping, 5)
  assert.equal(karnataka.shipping, 40)
  assert.equal(pinFallback.shipping, 30)
  assert.equal(expressStateFallback.shipping, 130)
})

test('explicit Admin override rules supersede vendor rates without changing normal vendor policies', async () => {
  const globalPolicy = {
    policyKey: 'GLOBAL',
    vendorId: null,
    status: 'ACTIVE',
    source: 'ADMIN_OVERRIDE',
    rules: [{ regionCode: 'IN:*', freeShippingThreshold: 2000, standardFee: 25, expressFee: 45 }],
  }
  const vendorPolicy = {
    policyKey: 'VENDOR:vendor-a',
    vendorId: 'vendor-a',
    status: 'ACTIVE',
    rules: [{ regionCode: 'IN:*', freeShippingThreshold: 1000, standardFee: 5, expressFee: 10 }],
  }
  const client = {
    shippingConfig: { findUnique: async () => ({ standardFee: 99, expressFee: 199, codFee: 0 }) },
    shippingPolicy: { findMany: async () => [globalPolicy, vendorPolicy] },
    coupon: { findUnique: async () => null },
  }

  const totals = await calculateTotals(1200, null, 'standard', client, 'online', {
    items: [{ product: { vendorId: 'vendor-a', price: 1200 }, quantity: 1 }],
    state: 'Karnataka',
  })

  assert.equal(totals.shipping, 25)
})

test('applies the configured COD fee only to COD totals', async () => {
  const client = createCommerceClient({ codFee: 40 })
  const codTotals = await calculateTotals(2000, null, 'standard', client, 'cod')
  const onlineTotals = await calculateTotals(2000, null, 'standard', client, 'online')
  assert.equal(codTotals.codFee, 40)
  assert.equal(codTotals.total, 2040)
  assert.equal(onlineTotals.codFee, 0)
  assert.equal(onlineTotals.total, 2000)
})

test('does not assume a missing COD fee is zero', async () => {
  const client = createCommerceClient({ codFee: null })
  await assert.rejects(
    calculateTotals(100, null, 'standard', client, 'cod'),
    (error) => error.status === 503 && error.code === 'COD_FEE_NOT_CONFIGURED',
  )
})

test('checkout quote and coupon endpoints return the COD fee when requested', async () => {
  const prisma = {
    shippingConfig: { findUnique: async () => ({ freeThreshold: 1000, standardFee: 99, expressFee: 199, codFee: 40 }) },
    shippingPolicy: {
      findMany: async () => [{
        policyKey: 'GLOBAL',
        vendorId: null,
        status: 'ACTIVE',
        rules: [{ regionCode: 'IN:*', freeShippingThreshold: 1000, standardFee: null, expressFee: null }],
      }],
    },
    coupon: {
      findUnique: async ({ where }) => where.code === 'SAVE' ? {
        code: 'SAVE',
        type: 'fixed',
        value: 100,
        minOrderAmount: 0,
        maxDiscount: null,
        expiresAt: null,
        usageLimit: null,
        usageCount: 0,
        isActive: true,
      } : null,
    },
    cart: {
      findUnique: async () => ({ items: [{ product: { price: 2000 }, variant: null, quantity: 1 }] }),
    },
  }
  const controller = createCheckoutController({ prisma })
  const makeResponse = () => ({
    json(payload) { this.payload = payload },
  })
  const quoteResponse = makeResponse()
  await controller.calculateShipping({ user: { id: 'customer-1' }, body: { paymentMethod: 'cod' } }, quoteResponse)
  assert.equal(quoteResponse.payload.data.codFee, 40)
  assert.equal(quoteResponse.payload.data.total, 2040)

  const couponResponse = makeResponse()
  await controller.validateCoupon({ user: { id: 'customer-1' }, body: { code: 'SAVE', paymentMethod: 'cod' } }, couponResponse)
  assert.equal(couponResponse.payload.data.codFee, 40)
  assert.equal(couponResponse.payload.data.total, 1940)
})

test('cart and checkout subtotal use the selected variant price', () => {
  const subtotal = cartSubtotal([
    { product: { price: 99 }, variant: { price: 250.25 }, quantity: 2 },
    { product: { price: 40 }, variant: null, quantity: 1 },
  ])
  assert.equal(subtotal, 540.5)
})

test('reports invalid persisted or environment shipping configuration instead of returning bad totals', async () => {
  const client = createCommerceClient({ standardFee: -1 })
  await assert.rejects(calculateTotals(100, null, 'standard', client), { status: 503 })
})
