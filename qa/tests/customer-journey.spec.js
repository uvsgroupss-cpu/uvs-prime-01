import { test, expect } from '../support/isolated-test.js'
import { MOCK_TRACKING } from '../fixtures/mock-data.js'

test('CJ01 registered customer completes a local mock purchase through admin order management', async ({ qa }) => {
  const customerName = 'QA Journey Customer'
  const email = 'journey-customer@example.invalid'
  const password = 'QA_ONLY_FAKE_PASSWORD_123'

  qa.mockApi.setCart([])
  qa.mockApi.setTracking({
    ...structuredClone(MOCK_TRACKING),
    status: 'in_transit',
    courier: 'QA Mock Carrier',
    awbCode: 'QA-MOCK-AWB-001',
    events: [{ status: 'in_transit', description: 'Synthetic QA shipment update.', occurredAt: '2026-01-06T00:00:00.000Z' }],
  })

  await qa.goto('/register')
  await qa.page.getByLabel('Full name').fill(customerName)
  await qa.page.getByLabel('Email address').fill(email)
  await qa.page.locator('#prime-login-password').fill(password)
  await qa.page.getByRole('button', { name: /create account/i }).click()
  await expect(qa.page).toHaveURL(/\/account$/)
  await expect(qa.page.getByText(email).first()).toBeVisible()
  await qa.expectRequest('POST', '/auth/register')

  await qa.page.getByRole('button', { name: 'Addresses' }).click()
  await qa.page.getByRole('button', { name: 'Add address' }).click()
  await qa.page.locator('input[name="fullName"]').fill(customerName)
  await qa.page.locator('input[name="phone"]').fill('+919876543212')
  await qa.page.locator('input[name="line1"]').fill('13 QA Test Avenue')
  await qa.page.locator('input[name="locality"]').fill('Test Area')
  await qa.page.locator('input[name="city"]').fill('Mock City')
  await qa.page.locator('input[name="state"]').fill('Test State')
  await qa.page.locator('input[name="pincode"]').fill('600001')
  await qa.page.getByRole('button', { name: 'Add address' }).click()
  const addressCard = qa.page.locator('.account-address-card').filter({ hasText: customerName })
  await expect(addressCard).toContainText('13 QA Test Avenue')
  await qa.expectRequest('POST', '/addresses')

  await addressCard.getByRole('button', { name: 'Edit' }).click()
  await qa.page.locator('input[name="locality"]').fill('Updated Test Area')
  await qa.page.getByRole('button', { name: 'Save changes' }).click()
  await expect(qa.page.locator('.account-address-card').filter({ hasText: customerName })).toContainText('Updated Test Area')
  await qa.expectRequest('PUT', '/addresses/:id')

  await qa.page.getByRole('button', { name: 'Log out' }).click()
  await expect(qa.page).toHaveURL(/\/$/)
  await qa.expectRequest('POST', '/auth/logout')
  await qa.goto('/login')
  await qa.page.getByLabel('Email address').fill(email)
  await qa.page.locator('#prime-login-password').fill(password)
  await qa.page.getByRole('button', { name: /sign in/i }).click()
  await expect(qa.page).toHaveURL(/\/account$/)
  await expect(qa.page.getByText(customerName).first()).toBeVisible()
  await qa.expectRequest('POST', '/auth/login')

  await qa.goto('/')
  await qa.page.getByRole('combobox', { name: 'Search products and categories' }).fill('cotton')
  await qa.page.getByRole('button', { name: 'Search', exact: true }).click()
  await expect(qa.page).toHaveURL(/\/products\?search=cotton/)
  await expect(qa.page.getByText('QA Cotton Shirt').first()).toBeVisible()
  await qa.expectRequest('GET', '/products/discovery')

  await qa.goto('/product/qa-cotton-shirt')
  await expect(qa.page.getByRole('heading', { name: 'QA Cotton Shirt' })).toBeVisible()
  await qa.page.getByRole('button', { name: /add to cart/i }).click()
  await qa.expectRequest('POST', '/cart/items')
  await qa.goto('/cart')
  await qa.page.getByRole('button', { name: 'Increase QA Cotton Shirt quantity' }).click()
  await expect(qa.page.locator('.cart-page-item .quantity-control span')).toHaveText('2')
  await qa.page.getByRole('button', { name: 'Remove', exact: true }).click()
  await expect(qa.page.getByRole('heading', { name: 'Your bag is taking a little break.' })).toBeVisible()
  await qa.expectRequest('DELETE', '/cart/items/:id')

  await qa.goto('/products?search=cotton')
  const addButton = qa.page.getByRole('button', { name: 'Add QA Cotton Shirt to cart' })
  await addButton.click()
  await addButton.click()
  await qa.goto('/cart')
  await expect(qa.page.locator('.cart-page-item .quantity-control span')).toHaveText('2')
  await qa.goto('/checkout')
  await qa.page.getByLabel('Select a saved delivery address').selectOption('qa-address-created')
  await qa.page.getByLabel('Coupon code').fill('QA10')
  await qa.page.getByRole('button', { name: 'Apply', exact: true }).click()
  await expect(qa.page.locator('.checkout-summary .summary-discount')).toContainText('100')
  await expect(qa.page.locator('.checkout-summary .summary-total strong').nth(1)).toContainText('1,498')
  await expect(qa.page.getByText('Delivery is available to this PIN code.')).toBeVisible()
  await qa.expectRequest('POST', '/coupons/validate')
  await qa.expectRequest('POST', '/shipping/calculate')

  await qa.page.getByLabel(/online/i).check()
  await qa.page.getByRole('button', { name: /pay now/i }).click()
  await expect(qa.page.getByRole('region', { name: 'Online payment' })).toBeVisible()
  await qa.page.getByRole('button', { name: 'Continue payment verification' }).click()
  await expect(qa.page.getByRole('heading', { name: /order.*confirmed|thank you/i })).toBeVisible()
  await qa.expectRequest('POST', '/orders')
  await qa.expectRequest('POST', '/orders/:id/payment/mock-result')

  const [invoiceDownload] = await Promise.all([
    qa.page.waitForEvent('download'),
    qa.page.getByRole('button', { name: 'Download Invoice' }).click(),
  ])
  expect(invoiceDownload.suggestedFilename()).toMatch(/UVS-Prime-Invoice-QA-ORDER-001\.pdf/)
  await qa.expectRequest('GET', '/orders/:id/invoice')

  await qa.page.getByRole('button', { name: 'View orders' }).click()
  await expect(qa.page).toHaveURL(/\/account\?section=Orders$/)
  await expect(qa.page.getByText('QA-ORDER-001').first()).toBeVisible()
  await qa.expectRequest('GET', '/orders')
  await qa.page.getByRole('link', { name: 'View order details' }).click()
  await expect(qa.page).toHaveURL(/\/account\/orders\/qa-order-001$/)
  await expect(qa.page.locator('.success-order-heading .order-status')).toHaveText('confirmed')
  await expect(qa.page.getByText('QA-ORDER-001').first()).toBeVisible()
  await expect(qa.page.getByText('QA-MOCK-AWB-001')).toBeVisible()
  await qa.expectRequest('GET', '/orders/:id')
  await qa.expectRequest('GET', '/orders/:id/tracking')

  await qa.seedIdentity('admin')
  await qa.goto('/admin/orders/qa-order-001')
  await expect(qa.page.getByRole('heading', { name: 'QA-ORDER-001' })).toBeVisible()
  await expect(qa.page.locator('.admin-order-facts').getByText(/paid/i)).toBeVisible()
  await expect(qa.page.getByRole('button', { name: 'Mark processing' })).toBeVisible()
  await qa.page.getByRole('button', { name: 'Mark processing' }).click()
  await expect(qa.page.getByRole('status')).toContainText('Order moved to processing.')
  await qa.expectRequest('PATCH', '/admin/orders/:id/status')
})
