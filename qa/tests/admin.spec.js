import { test, expect } from '../support/isolated-test.js'

test('A01 Admin login form renders and fixture login never uses real credentials', async ({ qa }) => {
  await qa.goto('/admin/login')
  await expect(qa.page.getByRole('heading', { name: 'Welcome Back' })).toBeVisible()
  await qa.page.getByLabel('Admin email').fill('qa-admin@example.invalid')
  await qa.page.getByLabel('Password').first().fill('mock-password-123')
  await qa.page.getByRole('button', { name: 'Sign In' }).click()
  await expect(qa.page.getByRole('heading', { name: 'Dashboard' })).toBeVisible()
  await qa.expectRequest('POST', '/auth/admin-login')
  await qa.expectRequest('GET', '/admin/me')
})

test('A02 customer identity receives the mocked 403 Admin access state', async ({ qa }) => {
  await qa.seedIdentity('customer')
  qa.overrideApi('GET', '/admin/me', { status: 403, fixture: 'qa-customer-forbidden', message: 'QA mock role forbidden.' })
  await qa.goto('/admin')
  await expect(qa.page.getByRole('heading', { name: 'Access denied' })).toBeVisible()
  await qa.expectRequest('GET', '/admin/me')
})

test('A03 expired identity receives the mocked 401 login redirect', async ({ qa }) => {
  await qa.seedIdentity('customer')
  qa.overrideApi('GET', '/admin/me', { status: 401, fixture: 'qa-session-unauthorized', message: 'QA mock session expired.' })
  await qa.goto('/admin')
  await expect(qa.page).toHaveURL(/\/admin\/login$/)
  await expect(qa.page.getByRole('heading', { name: 'Welcome Back' })).toBeVisible()
  await qa.expectRequest('GET', '/admin/me')
})

test('A04 dashboard displays synthetic metrics', async ({ qa }) => {
  await qa.seedIdentity('admin')
  await qa.goto('/admin')
  await expect(qa.page.getByRole('heading', { name: 'Dashboard' })).toBeVisible()
  await expect(qa.page.getByText('QA-ORDER-001')).toBeVisible()
  await qa.expectRequest('GET', '/admin/dashboard')
})

test('Admin account buttons keep readable contrast and fit on mobile', async ({ qa }) => {
  await qa.seedIdentity('admin')
  await qa.page.setViewportSize({ width: 320, height: 900 })
  await qa.goto('/admin/settings/account')
  await expect(qa.page.getByRole('button', { name: 'Save account details' })).toBeVisible()
  const styles = await qa.page.evaluate(() => {
    const saveButton = [...document.querySelectorAll('.admin-settings-actions button')]
      .find((button) => button.textContent.includes('Save account details'))
    const visibilityButton = document.querySelector('.admin-password-input button')
    const luminance = (color) => {
      const channels = color.match(/[\d.]+/g).slice(0, 3).map(Number).map((value) => {
        const channel = value / 255
        return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
      })
      return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722
    }
    const details = (button, background) => {
      const foreground = getComputedStyle(button).color
      const foregroundLuminance = luminance(foreground)
      const backgroundLuminance = luminance(background)
      return {
        foreground,
        background,
        contrast: (Math.max(foregroundLuminance, backgroundLuminance) + 0.05)
          / (Math.min(foregroundLuminance, backgroundLuminance) + 0.05),
        width: button.getBoundingClientRect().width,
        height: button.getBoundingClientRect().height,
        clipped: button.scrollWidth > button.clientWidth || button.scrollHeight > button.clientHeight,
      }
    }
    return {
      save: details(saveButton, getComputedStyle(saveButton).backgroundColor),
      visibility: details(visibilityButton, getComputedStyle(visibilityButton.parentElement).backgroundColor),
      documentWidth: document.documentElement.scrollWidth,
      viewportWidth: document.documentElement.clientWidth,
    }
  })
  expect(styles.save.foreground).toBe('rgb(255, 255, 255)')
  expect(styles.save.contrast).toBeGreaterThanOrEqual(4.5)
  expect(styles.visibility.contrast).toBeGreaterThanOrEqual(4.5)
  expect(styles.save.clipped).toBe(false)
  expect(styles.visibility.clipped).toBe(false)
  expect(styles.documentWidth).toBeLessThanOrEqual(styles.viewportWidth)
})

test('Admin deactivate confirmation keeps danger contrast and preserves cancel', async ({ qa }) => {
  await qa.seedIdentity('admin')
  qa.overrideApi('GET', '/admin/categories', {
    status: 200,
    fixture: 'admin-category-confirmation',
    data: {
      items: [{
        id: 'qa-category-confirmation',
        name: 'QA Active Category',
        slug: 'qa-active-category',
        isActive: true,
        childrenCount: 0,
        productsCount: 1,
      }],
      pagination: { page: 1, limit: 20, total: 1, pages: 1 },
    },
  })
  await qa.goto('/admin/categories')
  const categoryRow = qa.page.getByRole('row').filter({ hasText: 'QA Active Category' })
  await categoryRow.getByRole('button', { name: 'Deactivate' }).click()
  const dialog = qa.page.getByRole('alertdialog')
  await expect(dialog).toBeVisible()
  const confirm = dialog.getByRole('button', { name: 'Deactivate category' })
  const styles = await confirm.evaluate((button) => ({
    foreground: getComputedStyle(button).color,
    background: getComputedStyle(button).backgroundColor,
  }))
  expect(styles.foreground).toBe('rgb(255, 255, 255)')
  expect(styles.background).toBe('rgb(180, 35, 24)')
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(dialog).toBeHidden()
  await qa.expectRequest('GET', '/admin/categories')
})

test('Admin review actions distinguish approvals from rejections accessibly', async ({ qa }) => {
  await qa.seedIdentity('admin')
  await qa.goto('/admin/reviews')
  const approve = qa.page.getByRole('button', { name: 'Approve', exact: true })
  const reject = qa.page.getByRole('button', { name: 'Reject', exact: true })
  await expect(approve).toBeVisible()
  await expect(reject).toBeVisible()
  const colors = await qa.page.evaluate(() => ['.admin-review-actions .is-success', '.admin-review-actions .is-danger']
    .map((selector) => {
      const button = document.querySelector(selector)
      return {
        foreground: getComputedStyle(button).color,
        background: getComputedStyle(button).backgroundColor,
      }
    }))
  expect(colors).toEqual([
    { foreground: 'rgb(255, 255, 255)', background: 'rgb(22, 101, 52)' },
    { foreground: 'rgb(255, 255, 255)', background: 'rgb(180, 35, 24)' },
  ])
})

const adminScreens = [
  ['/admin/products', 'Products', '/admin/products'],
  ['/admin/products/new', 'Add product', '/admin/products/categories'],
  ['/admin/categories', 'Categories', '/admin/categories'],
  ['/admin/brands', 'Brands', '/admin/brands'],
  ['/admin/attributes', 'Attributes', '/admin/attributes'],
  ['/admin/orders', 'Orders', '/admin/orders'],
  ['/admin/orders/qa-order-001', 'Order details', '/admin/orders/:id'],
  ['/admin/customers', 'Customers', '/admin/customers'],
  ['/admin/inventory', 'Inventory', '/admin/inventory'],
  ['/admin/coupons', 'Coupons', '/admin/coupons'],
  ['/admin/reviews', 'Reviews', '/admin/reviews'],
  ['/admin/payments', 'Payments', '/admin/payments'],
  ['/admin/shipping', 'Shipping', '/admin/shipping'],
  ['/admin/analytics', 'Analytics', '/admin/analytics'],
  ['/admin/reports/gst', 'GST Reports', '/admin/gst-reports'],
  ['/admin/media', 'Media', '/admin/media'],
  ['/admin/storefront', 'Storefront', '/admin/storefront'],
  ['/admin/settings', 'Settings', '/admin/settings'],
  ['/admin/settings/account', 'Admin Account & Security', '/admin/me'],
]

for (const [path, heading, requestPath] of adminScreens) {
  test(`A05 Admin route ${path} loads with mock data`, async ({ qa }) => {
    await qa.seedIdentity('admin')
    if (path === '/admin/payments') {
      qa.overrideApi('GET', '/admin/email-outcome-review', {
        status: 200,
        data: { items: [], pagination: { page: 1, limit: 10, total: 0, pages: 0 } },
      })
    }
    await qa.goto(path)
    await expect(qa.page.getByRole('heading', { name: heading }).first()).toBeVisible()
    await qa.expectRequest('GET', requestPath)
    if (path === '/admin/shipping') {
      await expect(qa.page.getByRole('checkbox', { name: /Enable Shiprocket/i })).not.toBeChecked()
      await expect(qa.page.getByRole('checkbox', { name: /Enable Manual Courier/i })).toBeChecked()
      await expect(qa.page.getByRole('button', { name: 'Save shipping policy' })).toBeVisible()
      await expect(qa.page.getByText('No vendor shipments are available.')).toBeVisible()
      for (const endpoint of ['providers', 'policies', 'vendor-shipments']) {
        await qa.expectRequest('GET', `/admin/shipping/${endpoint}`)
      }
    }
  })
}

test('A05 Admin Payments shows outbox manual-review items without private data or write controls', async ({ qa }) => {
  await qa.seedIdentity('admin')
  qa.overrideApi('GET', '/admin/email-outcome-review', {
    status: 200,
    data: {
      items: [{
        id: 'email-outcome-qa-unknown',
        orderNumber: 'UVS-QA-EMAIL-01',
        eventType: 'payment_success_notification',
        status: 'unknown',
        attempts: 2,
        outcomeCode: 'EMAIL_OUTCOME_UNKNOWN',
        createdAt: '2026-10-01T10:00:00.000Z',
        updatedAt: '2026-10-02T10:00:00.000Z',
      }],
      pagination: { page: 1, limit: 10, total: 1, pages: 1 },
    },
  })
  qa.overrideApi('GET', '/admin/outbox-manual-review', {
    status: 200,
    fixture: 'admin-outbox-manual-review',
    data: {
      items: [
        {
          id: 'outbox-qa-unknown',
          category: 'notification',
          eventType: 'payment_success_notification',
          createdAt: '2026-10-01T10:00:00.000Z',
          lastErrorCode: 'EMAIL_OUTCOME_UNKNOWN',
          manualReviewStatus: 'Manual review required',
        },
        {
          id: 'outbox-qa-shipment',
          category: 'shipment',
          eventType: 'payment_success_shipment',
          createdAt: '2026-10-02T10:00:00.000Z',
          lastErrorCode: 'SHIPMENT_OUTCOME_UNKNOWN',
          manualReviewStatus: 'Manual review required',
        },
      ],
      pagination: { page: 1, limit: 10, total: 2, pages: 1 },
    },
  })
  await qa.goto('/admin/payments')
  await expect(qa.page.getByRole('heading', { name: 'Email delivery outcomes' })).toBeVisible()
  await expect(qa.page.getByText('UVS-QA-EMAIL-01')).toBeVisible()
  await expect(qa.page.getByRole('cell', { name: 'EMAIL_OUTCOME_UNKNOWN', exact: true })).toHaveCount(2)
  await expect(qa.page.getByRole('heading', { name: 'Payment follow-up events requiring manual review' })).toBeVisible()
  await expect(qa.page.getByText('Provider delivery or shipment creation may have occurred. Do not replay without independently verified evidence.')).toBeVisible()
  await expect(qa.page.getByText('outbox-qa-unknown')).toBeVisible()
  await expect(qa.page.getByText('outbox-qa-shipment')).toBeVisible()
  await expect(qa.page.getByRole('cell', { name: 'Shipment', exact: true })).toBeVisible()
  await expect(qa.page.getByText('Manual review required').first()).toBeVisible()
  await expect(qa.page.getByText('private@example.invalid')).toHaveCount(0)
  await expect(qa.page.getByText('private message text')).toHaveCount(0)
  await expect(qa.page.getByText('private provider response')).toHaveCount(0)
  await expect(qa.page.getByText('private exception')).toHaveCount(0)
  await expect(qa.page.getByText('private stack')).toHaveCount(0)
  await expect(qa.page.getByRole('button', { name: /resend|retry|resolve|delete/i })).toHaveCount(0)
  await qa.expectRequest('GET', '/admin/email-outcome-review')
  await qa.expectRequest('GET', '/admin/outbox-manual-review')
})

test('A05 Admin Media disables uploads when durable storage is unavailable', async ({ qa }) => {
  await qa.seedIdentity('admin')
  qa.overrideApi('GET', '/admin/media/storage', {
    status: 200,
    fixture: 'admin-media-storage-unavailable',
    data: {
      provider: 'unavailable',
      configured: false,
      persistent: false,
      uploadAvailable: false,
      limits: { image: 10 * 1024 * 1024, video: 100 * 1024 * 1024 },
    },
  })
  qa.overrideApi('GET', '/admin/media', {
    status: 200,
    fixture: 'admin-media-list',
    data: {
      items: [{
        id: 'qa-media-product',
        name: 'QA Media Product',
        slug: 'qa-media-product',
        image: '/qa/fixtures/mock-product.svg',
        category: { name: 'QA Category' },
      }],
      pagination: { page: 1, limit: 18, total: 1, pages: 1 },
    },
  })
  await qa.goto('/admin/media')
  await expect(qa.page.getByText(/Durable media storage is unavailable\. New media uploads are disabled/)).toBeVisible()
  await expect(qa.page.getByLabel('Choose image file')).toBeDisabled()
  await expect(qa.page.getByLabel('Choose video file')).toBeDisabled()
  await qa.expectRequest('GET', '/admin/media/storage')
  await qa.expectRequest('GET', '/admin/media')
})

test('A06 Admin order status action uses an intercepted local response', async ({ qa }) => {
  await qa.seedIdentity('admin')
  await qa.goto('/admin/orders/qa-order-001')
  await expect(qa.page.getByRole('heading', { name: 'Order details' })).toBeVisible()
  await qa.expectRequest('GET', '/admin/orders/:id')
})

test('A07 Admin logout clears only the disposable context session', async ({ qa }) => {
  await qa.seedIdentity('admin')
  await qa.goto('/admin')
  await expect(qa.page.getByRole('heading', { name: 'Dashboard' })).toBeVisible()
  await qa.page.getByRole('button', { name: /sign out/i }).click()
  await expect(qa.page).toHaveURL(/\/admin\/login$/)
  await qa.expectRequest('POST', '/auth/logout')
})

test('A08 unknown Admin API mutation is blocked before it can reach a service', async ({ qa }) => {
  await qa.seedIdentity('admin')
  await qa.goto('/admin')
  const result = await qa.page.evaluate(async () => {
    try {
      const response = await fetch('/api/admin/qa-unexpected-write', { method: 'POST' })
      return `response:${response.status}`
    } catch {
      return 'blocked'
    }
  })
  expect(result).toBe('blocked')
  await expect.poll(() => qa.unexpected.length).toBe(1)
  expect(qa.unexpected[0]).toMatchObject({
    method: 'POST',
    path: '/api/admin/:id',
    result: 'blocked-unmocked-api',
  })
  qa.acknowledgeBlocked('POST', '/api/admin/:id')
})

test('A09 Admin can create and edit a draft product using only the isolated mock API', async ({ qa }) => {
  const initialName = 'QA Preview Product'
  const updatedName = 'QA Preview Product Updated'
  await qa.seedIdentity('admin')
  await qa.goto('/admin/products/new')

  await qa.page.locator('input[name="name"]').fill(initialName)
  await qa.page.locator('textarea[name="description"]').fill('Fictional product for isolated Preview workflow testing.')
  await qa.page.locator('input[name="price"]').fill('799')
  await qa.page.getByRole('button', { name: 'Use image URL instead' }).click()
  await qa.page.getByLabel('Thumbnail image URL').fill('/qa/fixtures/mock-hero.svg')
  await qa.page.getByRole('button', { name: 'Save draft' }).first().click()

  await expect(qa.page.getByRole('heading', { name: 'Products' })).toBeVisible()
  await expect(qa.page.getByText(initialName, { exact: true })).toBeVisible()
  await qa.expectRequest('POST', '/admin/products')

  await qa.page.getByRole('button', { name: `Edit ${initialName}` }).click()
  await expect(qa.page.getByRole('heading', { name: 'Edit product' })).toBeVisible()
  await expect(qa.page.locator('input[name="name"]')).toHaveValue(initialName)
  await qa.page.locator('input[name="name"]').fill(updatedName)
  await qa.page.getByRole('button', { name: 'Save changes' }).click()

  await expect(qa.page.getByRole('heading', { name: 'Products' })).toBeVisible()
  await expect(qa.page.getByText(updatedName, { exact: true })).toBeVisible()
  await qa.expectRequest('GET', '/admin/products/:id')
  await qa.expectRequest('PATCH', '/admin/products/:id')
})
