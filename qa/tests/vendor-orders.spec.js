import { test, expect } from '../support/isolated-test.js'

const VENDOR_ORDER_ID = 'qa-vendor-order-001'
const VENDOR_ORDER_PATH = `/vendor/orders/${VENDOR_ORDER_ID}`

function vendorOrder(status = 'PENDING', fulfillmentAvailable = true) {
  return {
    id: VENDOR_ORDER_ID,
    orderNumber: 'QA-ORDER-001',
    status,
    orderStatus: 'confirmed',
    paymentMethod: 'cod',
    paymentStatus: 'pending',
    createdAt: '2026-11-18T12:00:00.000Z',
    orderCreatedAt: '2026-11-18T11:55:00.000Z',
    shippingAddress: {
      fullName: 'Fictional QA Buyer',
      line1: '100 Mock Test Lane',
      city: 'QA City',
      state: 'QA State',
      pincode: '000000',
      phone: '+910000000000',
    },
    contactPhone: '+910000000000',
    fulfillmentAvailable,
    items: [{
      id: 'qa-vendor-item-001',
      productName: 'QA Vendor Lamp',
      productSlug: 'qa-vendor-lamp',
      image: '/qa/fixtures/mock-hero.svg',
      sku: 'QA-LAMP-001',
      variantAttributes: { Finish: 'Matte' },
      unitPrice: 1250,
      quantity: 2,
      lineTotal: 2500,
    }],
    itemCount: 2,
    vendorTotal: 2500,
  }
}

test('vendor order list shows only returned items and opens the vendor order detail', async ({ qa }) => {
  await qa.seedIdentity('customer')
  qa.overrideApi('GET', '/vendor/orders', {
    status: 200,
    fixture: 'qa-vendor-orders-list',
    data: {
      items: [{
        id: VENDOR_ORDER_ID,
        status: 'PENDING',
        orderNumber: 'QA-ORDER-001',
        orderCreatedAt: '2026-11-18T11:55:00.000Z',
        paymentMethod: 'cod',
        paymentStatus: 'pending',
        itemCount: 2,
        vendorTotal: 2500,
        items: [{ id: 'qa-vendor-item-001', productName: 'QA Vendor Lamp', quantity: 2 }],
      }],
      pagination: { page: 1, limit: 20, total: 1, pages: 1 },
    },
  })
  qa.overrideApi('GET', VENDOR_ORDER_PATH, {
    status: 200,
    fixture: 'qa-vendor-order-detail',
    data: vendorOrder(),
  })

  await qa.goto('/vendor/orders')
  await expect(qa.page.getByRole('heading', { name: 'Vendor orders' })).toBeVisible()
  await expect(qa.page.getByText('QA-ORDER-001')).toBeVisible()
  await expect(qa.page.getByText('QA Vendor Lamp × 2')).toBeVisible()
  await qa.page.getByRole('button', { name: 'View order' }).click()
  await expect(qa.page).toHaveURL(new RegExp(`/vendor/orders/${VENDOR_ORDER_ID}$`))
  await expect(qa.page.getByRole('heading', { name: 'Your items' })).toBeVisible()
  await expect(qa.page.getByText('Fictional QA Buyer')).toBeVisible()
  await qa.expectRequest('GET', '/vendor/orders')
  await qa.expectRequest('GET', '/vendor/orders/:id')
})

test('vendor fulfillment advances status and reloads the detail', async ({ qa }) => {
  await qa.seedIdentity('customer')
  qa.overrideApiSequence('GET', VENDOR_ORDER_PATH, [
    { status: 200, fixture: 'qa-vendor-order-pending', data: vendorOrder('PENDING') },
    { status: 200, fixture: 'qa-vendor-order-pending', data: vendorOrder('PENDING') },
    { status: 200, fixture: 'qa-vendor-order-processing', data: vendorOrder('PROCESSING') },
  ])
  qa.overrideApi('PUT', `${VENDOR_ORDER_PATH}/status`, {
    status: 200,
    fixture: 'qa-vendor-order-processing-update',
    data: { id: VENDOR_ORDER_ID, status: 'PROCESSING' },
  })

  await qa.goto(VENDOR_ORDER_PATH)
  await expect(qa.page.getByRole('button', { name: 'Mark processing' })).toBeEnabled()
  await qa.page.getByRole('button', { name: 'Mark processing' }).click()
  await expect(qa.page.getByText('Vendor order marked processing.')).toBeVisible()
  await expect(qa.page.locator('.vendor-order-detail-header .vendor-order-status')).toHaveText('PROCESSING')
  await qa.expectRequest('PUT', '/vendor/orders/:id/status')
  expect(qa.records.filter((record) => record.method === 'PUT')).toHaveLength(1)
})

test('vendor cannot advance an online order before payment is confirmed', async ({ qa }) => {
  await qa.seedIdentity('customer')
  qa.overrideApi('GET', VENDOR_ORDER_PATH, {
    status: 200,
    fixture: 'qa-vendor-order-unpaid-online',
    data: {
      ...vendorOrder('PENDING', false),
      paymentMethod: 'online',
      paymentStatus: 'processing',
    },
  })

  await qa.goto(VENDOR_ORDER_PATH)
  await expect(qa.page.getByText(/Fulfillment actions are unavailable until payment is confirmed/)).toBeVisible()
  await expect(qa.page.getByRole('button', { name: 'Mark processing' })).toBeDisabled()
  expect(qa.records.some((record) => record.method === 'PUT' && record.path === '/vendor/orders/:id/status')).toBe(false)
})
