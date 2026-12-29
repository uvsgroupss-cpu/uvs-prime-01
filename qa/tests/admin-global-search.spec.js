import { test, expect } from '../support/isolated-test.js'

const GROUPED_RESULTS = {
  products: [{ id: 'qa-product-search-001', name: 'QA Linen Shirt', sku: 'QA-LINEN-001' }],
  orders: [{ id: 'qa-order-search-001', orderNumber: 'UVS-QA-001', status: 'confirmed', customerName: 'QA Search Customer' }],
  customers: [{ id: 'qa-customer-search-001', name: 'QA Search Customer', email: 'qa-customer@example.invalid', phone: '+910000000001' }],
  vendors: [{ id: 'qa-vendor-search-001', name: 'QA Search Vendor', email: 'qa-vendor@example.invalid', status: 'ACTIVE' }],
  categories: [{ id: 'qa-category-search-001', name: 'QA Search Category' }],
}

test('Admin global search debounces, groups results, and navigates to an existing order detail route', async ({ qa }) => {
  await qa.seedIdentity('admin')
  qa.overrideApi('GET', '/admin/global-search', {
    status: 200,
    fixture: 'qa-admin-global-search',
    data: GROUPED_RESULTS,
    delayMs: 350,
  })
  qa.overrideApi('GET', '/admin/orders/qa-order-search-001', {
    status: 404,
    fixture: 'qa-admin-search-order-detail',
    message: 'QA order detail fixture.',
  })

  await qa.goto('/admin')
  const search = qa.page.getByRole('combobox', { name: /Search products, orders, customers/ })
  await search.focus()
  const focusStyles = await qa.page.evaluate(() => {
    const field = document.querySelector('.admin-global-search-field')
    const input = field.querySelector('input')
    return {
      inputOutline: getComputedStyle(input).outlineStyle,
      inputBoxShadow: getComputedStyle(input).boxShadow,
      fieldBoxShadow: getComputedStyle(field).boxShadow,
    }
  })
  expect(focusStyles.inputOutline).toBe('none')
  expect(focusStyles.inputBoxShadow).toBe('none')
  expect(focusStyles.fieldBoxShadow).not.toBe('none')

  await search.pressSequentially('uvs', { delay: 35 })
  await expect(qa.page.locator('.admin-global-search-message[role="status"]')).toContainText('Searching Admin records…')
  await expect(qa.page.getByRole('group', { name: 'Products' })).toContainText('QA Linen Shirt')
  await expect(qa.page.getByRole('group', { name: 'Orders' })).toContainText('UVS-QA-001')
  await expect(qa.page.getByRole('group', { name: 'Customers' })).toContainText('qa-customer@example.invalid')
  await expect(qa.page.getByRole('group', { name: 'Vendors' })).toContainText('QA Search Vendor')
  await expect(qa.page.getByRole('group', { name: 'Categories' })).toContainText('QA Search Category')
  await expect.poll(() => qa.records.filter((record) => record.path === '/admin/global-search').length).toBe(1)

  await qa.page.getByRole('option', { name: /UVS-QA-001/ }).click()
  await expect(qa.page).toHaveURL(/\/admin\/orders\/qa-order-search-001$/)
  await qa.expectRequest('GET', '/admin/orders/:id')
})

test('Admin global search exposes loading, retry, empty, and mobile-fit states', async ({ qa }) => {
  await qa.seedIdentity('admin')
  await qa.page.setViewportSize({ width: 320, height: 800 })
  qa.overrideApiSequence('GET', '/admin/global-search', [
    { status: 503, fixture: 'qa-admin-search-unavailable', message: 'QA search temporarily unavailable.' },
    { status: 200, fixture: 'qa-admin-search-empty', data: { products: [], orders: [], customers: [], vendors: [], categories: [] } },
  ])

  await qa.goto('/admin')
  const search = qa.page.getByRole('combobox', { name: /Search products, orders, customers/ })
  await expect(search).toBeVisible()
  await search.fill('no')
  await expect(qa.page.getByRole('alert')).toContainText('QA search temporarily unavailable.')
  await qa.page.getByRole('button', { name: 'Try again' }).click()
  await expect(qa.page.locator('.admin-global-search-message[role="status"]')).toContainText('No matching Admin records found.')
  await expect.poll(() => qa.records.filter((record) => record.path === '/admin/global-search').length).toBe(2)

  const layout = await qa.page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    document: document.documentElement.scrollWidth,
    field: document.querySelector('.admin-global-search-field').getBoundingClientRect(),
    dropdown: document.querySelector('.admin-global-search-dropdown').getBoundingClientRect(),
  }))
  expect(layout.document).toBeLessThanOrEqual(layout.viewport)
  expect(layout.field.width).toBeLessThanOrEqual(layout.viewport)
  expect(layout.dropdown.right).toBeLessThanOrEqual(layout.viewport)
})
