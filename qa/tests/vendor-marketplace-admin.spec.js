import { expect, test } from '../support/isolated-test.js'
import { MOCK_SITE_CONTENT } from '../fixtures/mock-data.js'

test('admin navigation exposes marketplace and footer policy destinations', async ({ qa }) => {
  await qa.seedIdentity('admin')
  qa.overrideApi('GET', '/marketplace/vendor-applications', {
    status: 200,
    data: { items: [], pagination: { page: 1, pages: 0, total: 0 } },
  })

  await qa.goto('/admin/marketplace/applications')

  const navigation = qa.page.getByRole('navigation', { name: 'Admin navigation' })
  await expect(navigation.getByRole('button', { name: 'Vendor Applications' })).toBeVisible()
  await expect(navigation.getByRole('button', { name: 'Vendor Payouts' })).toBeVisible()
  await expect(navigation.getByRole('button', { name: 'Footer & Policies' })).toBeVisible()
  await expect(qa.page.getByRole('heading', { name: 'Vendor Applications', level: 1, exact: true })).toBeVisible()

  await navigation.getByRole('button', { name: 'Footer & Policies' }).click()
  await expect(qa.page.getByRole('heading', { name: 'Footer & Policies', level: 1 })).toBeVisible()
})

test('reviewer requires a reason and can approve a vendor application', async ({ qa }) => {
  await qa.seedIdentity('admin')
  const application = {
    id: 'qa-application-001',
    applicantUserId: 'qa-user-001',
    submittedAt: '2026-01-05T00:00:00.000Z',
    applicationData: {
      storeName: 'QA North Goods',
      gstin: 'QA-GST-0001',
      contactDetails: { name: 'QA Applicant', email: 'qa-applicant@example.invalid', phone: '0000000000' },
    },
  }
  qa.overrideApiSequence('GET', '/marketplace/vendor-applications', [
    { status: 200, data: { items: [application], pagination: { page: 1, limit: 20, total: 1, pages: 1 } } },
    { status: 200, data: { items: [application], pagination: { page: 1, limit: 20, total: 1, pages: 1 } } },
    { status: 200, data: { items: [], pagination: { page: 1, limit: 20, total: 0, pages: 0 } } },
  ])
  qa.overrideApi('POST', '/marketplace/vendor-applications/qa-application-001/decision', {
    status: 200,
    data: { applicationId: 'qa-application-001', status: 'APPROVED' },
  })

  await qa.goto('/admin/marketplace/applications')
  const reason = qa.page.getByRole('textbox', { name: 'Review reason for QA North Goods' })
  await qa.page.getByRole('button', { name: 'Approve' }).click()
  await expect(qa.page.getByRole('alert')).toContainText('Enter a review reason before making a decision.')
  expect(qa.records.some((record) => record.method === 'POST' && record.path === '/marketplace/vendor-applications/:id/decision')).toBe(false)

  await reason.fill('QA evidence reviewed.')
  await qa.page.getByRole('button', { name: 'Approve' }).click()
  await expect(qa.page.getByRole('status').filter({ hasText: 'The application decision was saved.' })).toBeVisible()
  await expect(qa.page.getByText('There are no pending vendor applications on this page.')).toBeVisible()
  await qa.expectRequest('POST', '/marketplace/vendor-applications/:id/decision')
})

test('admin can save footer content through the site-content API', async ({ qa }) => {
  await qa.seedIdentity('admin')
  const updatedContent = structuredClone(MOCK_SITE_CONTENT)
  updatedContent.footer.tagline = 'Updated fictional QA tagline.'
  qa.overrideApi('PUT', '/admin/site-content', { status: 200, data: updatedContent })

  await qa.goto('/admin/site-content')
  const tagline = qa.page.getByLabel('Tagline')
  await expect(tagline).toHaveValue('MOCK / QA DATA')
  await tagline.fill(updatedContent.footer.tagline)
  await qa.page.getByRole('button', { name: 'Save Footer' }).click()

  await expect(qa.page.getByRole('status').filter({ hasText: 'Footer content saved.' })).toBeVisible()
  await expect(tagline).toHaveValue(updatedContent.footer.tagline)
  await qa.expectRequest('PUT', '/admin/site-content')
})

test('vendor product form requires and submits an active category selection', async ({ qa }) => {
  await qa.seedIdentity('customer')
  qa.overrideApi('GET', '/vendor/products', {
    status: 200,
    data: { items: [], pagination: { page: 1, limit: 20, total: 0, pages: 0 } },
  })
  qa.overrideApi('GET', '/categories', {
    status: 200,
    data: [{ id: 'qa-category-home', name: 'QA Home', slug: 'qa-home', children: [] }],
  })
  qa.overrideApi('POST', '/vendor/products', {
    status: 201,
    data: { id: 'qa-vendor-product', name: 'QA Vendor Lamp', categoryId: 'qa-category-home' },
  })
  qa.overrideApi('POST', '/vendor/products/media/upload', {
    status: 200,
    data: { url: 'https://qa.invalid/lamp.webp' },
  })

  await qa.goto('/vendor/products')
  await expect(qa.page.getByRole('heading', { name: 'Products', exact: true })).toBeVisible()
  await qa.page.locator('.vendor-product-list-header').getByRole('button', { name: 'Add product' }).click()
  await expect(qa.page.getByLabel('Category', { exact: true })).toHaveValue('')
  await expect(qa.page.getByLabel('Category', { exact: true })).toHaveAttribute('required', '')
  await qa.page.getByLabel('Product name', { exact: true }).fill('QA Vendor Lamp')
  await qa.page.getByLabel('Description', { exact: true }).fill('A fictional lamp used only in the isolated QA browser test.')
  await qa.page.getByLabel('Choose main product image', { exact: true }).setInputFiles({
    name: 'qa-vendor-lamp.png',
    mimeType: 'image/png',
    buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/rK8AAAAASUVORK5CYII=', 'base64'),
  })
  await expect(qa.page.getByText('Ready to upload')).toBeVisible()
  await qa.page.getByLabel('Price (INR)', { exact: true }).fill('1200')
  await qa.page.getByLabel('Stock quantity', { exact: true }).fill('2')
  await qa.page.getByRole('button', { name: 'Create draft' }).click()
  expect(qa.records.some((record) => record.method === 'POST' && record.path === '/vendor/products')).toBe(false)
  await qa.page.getByLabel('Category', { exact: true }).selectOption('qa-category-home')
  await qa.page.getByRole('button', { name: 'Create draft' }).click()

  await expect(qa.page.getByRole('status').filter({ hasText: 'QA Vendor Lamp was added as a draft.' })).toBeVisible()
  await qa.expectRequest('POST', '/vendor/products/media/upload')
  await qa.expectRequest('POST', '/vendor/products')
})

test('finance executor prepares a payout from the current vendor balance', async ({ qa }) => {
  await qa.seedIdentity('admin')
  qa.overrideApi('GET', '/marketplace/finance/payouts', {
    status: 200,
    data: {
      permissions: { canPrepare: true },
      items: [{
        vendorId: 'qa-vendor-north',
        displayName: 'QA North Goods',
        pendingBalance: 150,
        availableBalance: 150,
        pendingOrderCount: 1,
        availableOrderCount: 1,
      }],
      pagination: { page: 1, limit: 20, total: 1, pages: 1 },
    },
  })
  qa.overrideApi('GET', '/marketplace/finance/payout-batches', {
    status: 200,
    data: { items: [], pagination: { page: 1, limit: 20, total: 0, pages: 0 } },
  })
  qa.overrideApi('POST', '/marketplace/finance/payouts/qa-vendor-north/prepare', {
    status: 201,
    data: { id: 'qa-payout-001', vendorId: 'qa-vendor-north', amount: 150, status: 'PENDING' },
  })

  await qa.goto('/admin/marketplace/payouts')

  await expect(qa.page.getByRole('heading', { name: 'Vendor payouts' })).toBeVisible()
  await expect(qa.page.getByText(/No payment is initiated here/)).toBeVisible()
  await qa.page.getByRole('button', { name: 'Prepare payout' }).click()
  await expect(qa.page.getByRole('status').filter({ hasText: 'Payout prepared and sent for independent review.' })).toBeVisible()
  await qa.expectRequest('POST', '/marketplace/finance/payouts/:id/prepare')
  await qa.expectRequest('GET', '/marketplace/finance/payouts')
})

test('reviewer approves a prepared payout batch', async ({ qa }) => {
  await qa.seedIdentity('admin')
  qa.overrideApi('GET', '/marketplace/finance/payouts', {
    status: 200,
    data: {
      permissions: { canPrepare: false },
      items: [],
      pagination: { page: 1, limit: 20, total: 0, pages: 0 },
    },
  })
  qa.overrideApi('GET', '/marketplace/finance/payout-batches', {
    status: 200,
    data: {
      items: [{
        id: 'qa-payout-001',
        vendorId: 'qa-vendor-north',
        vendorName: 'QA North Goods',
        amount: 150,
        status: 'PENDING',
        orderCount: 1,
        actions: { canApprove: true, canRecord: false },
      }],
      pagination: { page: 1, limit: 20, total: 1, pages: 1 },
    },
  })
  qa.overrideApi('POST', '/marketplace/finance/payout-batches/qa-payout-001/approve', {
    status: 200,
    data: { id: 'qa-payout-001', status: 'APPROVED' },
  })

  await qa.goto('/admin/marketplace/payouts')
  await qa.page.getByRole('button', { name: 'Approve' }).click()

  await expect(qa.page.getByRole('status').filter({ hasText: 'Payout approved.' })).toBeVisible()
  await qa.expectRequest('POST', '/marketplace/finance/payout-batches/:id/approve')
})

test('preparing executor records a manual transfer reference after approval', async ({ qa }) => {
  await qa.seedIdentity('admin')
  qa.overrideApi('GET', '/marketplace/finance/payouts', {
    status: 200,
    data: {
      permissions: { canPrepare: false },
      items: [],
      pagination: { page: 1, limit: 20, total: 0, pages: 0 },
    },
  })
  qa.overrideApi('GET', '/marketplace/finance/payout-batches', {
    status: 200,
    data: {
      items: [{
        id: 'qa-payout-002',
        vendorId: 'qa-vendor-south',
        vendorName: 'QA South Goods',
        amount: 225.5,
        status: 'APPROVED',
        orderCount: 2,
        actions: { canApprove: false, canRecord: true },
      }],
      pagination: { page: 1, limit: 20, total: 1, pages: 1 },
    },
  })
  qa.overrideApi('POST', '/marketplace/finance/payout-batches/qa-payout-002/record', {
    status: 200,
    data: { id: 'qa-payout-002', status: 'PAID', referenceNumber: 'QA-BANK-REF' },
  })

  await qa.goto('/admin/marketplace/payouts')
  await qa.page.getByLabel('Bank or UPI transfer reference for QA South Goods').fill('QA-BANK-REF')
  await qa.page.getByRole('button', { name: 'Record paid' }).click()

  await expect(qa.page.getByRole('status').filter({ hasText: 'Manual transfer recorded.' })).toBeVisible()
  await qa.expectRequest('POST', '/marketplace/finance/payout-batches/:id/record')
})
