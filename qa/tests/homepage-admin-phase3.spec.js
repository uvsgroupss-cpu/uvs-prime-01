import { test, expect } from '../support/isolated-test.js'
import { MOCK_PRODUCTS } from '../fixtures/mock-data.js'

const homepageWidths = [320, 390, 430, 768, 1024, 1440]
const adminWidths = [320, 390, 430, 768, 1024, 1440]

test('P3H01 homepage hero carousel controls and CTA use mocked content', async ({ qa }) => {
  qa.overrideApi('GET', '/storefront/hero', {
    status: 200,
    fixture: 'qa-homepage-two-hero-slides',
    data: [
      {
        id: 'qa-hero-001',
        image: '/qa/fixtures/mock-hero.svg',
        alt: 'Fictional QA hero image one.',
        eyebrow: 'QA FEATURE ONE',
        title: 'QA Feature One',
        description: 'Fictional content for isolated frontend testing.',
        note: 'MOCK / QA DATA',
        subnote: 'Fictional fixture',
        ctaLabel: 'Open mock catalogue',
        ctaHref: '/products',
      },
      {
        id: 'qa-hero-002',
        image: '/qa/fixtures/mock-hero.svg',
        alt: 'Fictional QA hero image two.',
        eyebrow: 'QA FEATURE TWO',
        title: 'QA Feature Two',
        description: 'Fictional content for isolated frontend testing.',
        note: 'MOCK / QA DATA',
        subnote: 'Fictional fixture',
        ctaLabel: 'Browse mock items',
        ctaHref: '/products',
      },
    ],
  })

  await qa.goto('/')
  await expect(qa.page.getByRole('heading', { name: 'QA Feature One' })).toBeVisible()
  const secondSlide = qa.page.getByRole('button', { name: 'Show QA FEATURE TWO' })
  await secondSlide.focus()
  await secondSlide.press('Enter')
  await expect(qa.page.getByRole('heading', { name: 'QA Feature Two' })).toBeVisible()
  await qa.page.getByRole('link', { name: /browse mock items/i }).click()
  await expect(qa.page).toHaveURL(/\/products$/)
  await expect(qa.page.getByRole('heading', { name: /find your next favourite/i })).toBeVisible()
  await qa.page.getByRole('radio', { name: 'QA Apparel', exact: true }).click()
  await qa.page.getByRole('button', { name: 'Apply filters' }).click()
  await expect(qa.page).toHaveURL(/\/products\?category=qa-apparel/)
  await qa.expectRequest('GET', '/storefront/hero')
})

test('P3H02 homepage product cards preserve image fallback and mocked actions', async ({ qa }) => {
  await qa.seedIdentity('customer')
  const products = structuredClone(MOCK_PRODUCTS)
  products[0] = {
    ...products[0],
    id: 'qa-product-no-image',
    slug: 'qa-no-image-item',
    name: 'QA No Image Item',
    image: '',
    images: [],
  }
  qa.mockApi.setProducts(products)

  await qa.goto('/')
  const missingImageCard = qa.page.locator('.product-card').filter({ hasText: 'QA No Image Item' }).first()
  const validImageCard = qa.page.locator('.product-card').filter({ hasText: 'QA Ceramic Mug' }).first()
  await expect(missingImageCard.locator('.product-image-placeholder')).toBeVisible()
  await expect(missingImageCard.locator('img[src=""]')).toHaveCount(0)
  await expect(validImageCard.locator('img')).toHaveAttribute('src', MOCK_PRODUCTS[1].image)
  await missingImageCard.locator('.product-image-button').focus()
  await qa.page.keyboard.press('Tab')
  const cardFocusVisible = await qa.page.evaluate(() => (
    document.activeElement.matches(':focus-visible')
    && window.getComputedStyle(document.activeElement).outlineStyle !== 'none'
  ))
  expect(cardFocusVisible).toBe(true)

  await missingImageCard.getByRole('button', { name: 'Add QA No Image Item to wishlist' }).click()
  await expect(missingImageCard.getByRole('button', { name: 'Remove QA No Image Item from wishlist' })).toHaveAttribute('aria-pressed', 'true')
  await qa.expectRequest('POST', '/wishlist/:id')
  await missingImageCard.getByRole('button', { name: 'Add QA No Image Item to cart' }).click()
  await qa.expectRequest('POST', '/cart/items')
})

test('P3H03 homepage catalogue error offers the supported catalogue route', async ({ qa }) => {
  qa.overrideApi('GET', '/products', {
    status: 503,
    fixture: 'qa-homepage-catalogue-unavailable',
    message: 'QA mock catalogue error.',
  })

  await qa.goto('/')
  await expect(qa.page.getByRole('heading', { name: 'The current catalogue is unavailable.' })).toBeVisible()
  await expect(qa.page.getByRole('link', { name: /open the catalogue/i })).toBeVisible()
  await qa.page.getByRole('link', { name: /open the catalogue/i }).click()
  await expect(qa.page).toHaveURL(/\/products$/)
})

test('P3H04 homepage catalogue loading and empty states render with mocked data', async ({ qa }) => {
  qa.overrideApi('GET', '/products', {
    status: 200,
    fixture: 'qa-homepage-empty-catalogue-after-loading',
    data: [],
    delayMs: 250,
  })

  await qa.goto('/')
  await expect(qa.page.getByRole('heading', { name: 'Finding the good things.' })).toBeVisible()
  await expect(qa.page.getByRole('heading', { name: 'No products match your current filters.' })).toBeVisible()
  await qa.expectRequest('GET', '/products')
})

for (const width of homepageWidths) {
  test(`P3H-R${width} homepage has no document overflow at ${width}px`, async ({ qa }, testInfo) => {
    await qa.page.setViewportSize({ width, height: 900 })
    await qa.goto('/')
    await expect(qa.page.getByRole('heading', { level: 1 }).first()).toBeVisible()
    const layout = await qa.page.evaluate(() => ({
      viewportWidth: document.documentElement.clientWidth,
      documentWidth: document.documentElement.scrollWidth,
      hero: (() => {
        const rect = document.querySelector('.hero').getBoundingClientRect()
        return { left: rect.left, right: rect.right }
      })(),
    }))
    expect(layout.documentWidth, JSON.stringify(layout)).toBeLessThanOrEqual(layout.viewportWidth)
    expect(layout.hero.left, JSON.stringify(layout)).toBeGreaterThanOrEqual(0)
    expect(layout.hero.right, JSON.stringify(layout)).toBeLessThanOrEqual(layout.viewportWidth)
    await qa.page.screenshot({ path: testInfo.outputPath(`homepage-${width}px.png`) })
  })
}

test('P3H-A11Y01 mobile homepage controls meet the 44px touch-target guideline', async ({ qa }) => {
  await qa.page.setViewportSize({ width: 390, height: 844 })
  await qa.goto('/')
  await expect(qa.page.locator('.product-card').first()).toBeVisible()
  const targets = await qa.page.evaluate(() => [...document.querySelectorAll(
    '.categories-trigger, .menu-toggle, .search-form button, .hero-cta, .hero-controls button, .product-tools .wishlist-button, .product-actions .product-add-button',
  )].filter((element) => {
    const style = window.getComputedStyle(element)
    return style.display !== 'none' && style.visibility !== 'hidden'
  }).map((element) => {
    const rect = element.getBoundingClientRect()
    return {
      label: element.getAttribute('aria-label') || element.textContent.trim(),
      width: Math.round(rect.width),
      height: Math.round(rect.height),
    }
  }))
  const undersized = targets.filter((target) => target.width < 44 || target.height < 44)
  expect(undersized, JSON.stringify(targets)).toEqual([])
})

test('P3A01 dashboard renders synthetic metrics, order data, and quick navigation', async ({ qa }) => {
  await qa.seedIdentity('admin')
  await qa.goto('/admin')
  await expect(qa.page.getByRole('heading', { name: 'Dashboard' })).toBeVisible()
  await expect(qa.page.getByRole('heading', { name: 'Recent orders' })).toBeVisible()
  await expect(qa.page.getByText('QA-ORDER-001')).toBeVisible()
  await expect(qa.page.getByText('Chart data unavailable')).toBeVisible()
  await qa.page.getByRole('button', { name: 'Add product', exact: true }).click()
  await expect(qa.page).toHaveURL(/\/admin\/products\/new$/)
  await expect(qa.page.getByRole('heading', { name: 'Add product' })).toBeVisible()
  await qa.expectRequest('GET', '/admin/dashboard')
})

test('P3A02 dashboard exposes loading, error, retry, and empty states', async ({ qa }) => {
  await qa.seedIdentity('admin')
  const releases = []
  await qa.page.route('**/api/admin/dashboard', async (route) => {
    await new Promise((resolve) => releases.push(resolve))
    await route.fallback()
  })
  qa.overrideApiSequence('GET', '/admin/dashboard', [
    { status: 503, fixture: 'qa-dashboard-first-attempt-fails', message: 'QA dashboard unavailable.', delayMs: 250 },
    {
      status: 200,
      fixture: 'qa-dashboard-empty-retry-success',
      data: {
        summary: { totalOrders: 0, todaysOrders: 0, pendingOrders: 0, totalProducts: 0, activeProducts: 0, totalCustomers: 0, lowStockProducts: 0, totalRevenue: 0 },
        recentOrders: [],
        lowStockProducts: [],
      },
      delayMs: 250,
    },
  ])

  await qa.goto('/admin')
  await expect(qa.page.getByRole('status', { name: 'Loading dashboard' })).toBeVisible()
  await expect.poll(() => releases.length).toBe(1)
  releases.shift()()
  await expect(qa.page.getByRole('alert').getByText('Dashboard data couldn’t load')).toBeVisible()
  await qa.page.getByRole('button', { name: 'Try again' }).click()
  await expect(qa.page.getByRole('status', { name: 'Loading dashboard' })).toBeVisible()
  await expect.poll(() => releases.length).toBe(1)
  releases.shift()()
  await expect(qa.page.getByText('No orders yet')).toBeVisible()
  await expect(qa.page.getByText('No low-stock products')).toBeVisible()
  expect(qa.records.filter((record) => record.method === 'GET' && record.path === '/admin/dashboard')).toHaveLength(2)
})

test('P3A03 customer session cannot enter the admin workspace', async ({ qa }) => {
  await qa.seedIdentity('customer')
  qa.overrideApi('GET', '/admin/me', {
    status: 403,
    fixture: 'qa-admin-customer-forbidden',
    message: 'QA mock customer is not an administrator.',
  })
  await qa.goto('/admin')
  await expect(qa.page.getByRole('heading', { name: 'Access denied' })).toBeVisible()
})

test('P3A03b unauthenticated session is redirected to admin login', async ({ qa }) => {
  await qa.page.goto('/admin')
  await expect(qa.page).toHaveURL(/\/admin\/login$/)
})

test('P3A04 admin orders search and status filter remain mock-only', async ({ qa }) => {
  await qa.seedIdentity('admin')
  await qa.goto('/admin/orders')
  await expect(qa.page.getByText('QA-ORDER-001')).toBeVisible()

  const initialOrderLoads = qa.records.filter((record) => record.method === 'GET' && record.path === '/admin/orders').length
  await qa.page.getByLabel('Search orders').fill('QA-ORDER-001')
  await qa.page.getByRole('button', { name: 'Search', exact: true }).click()
  await expect(qa.page.getByText('QA-ORDER-001')).toBeVisible()
  await qa.page.getByLabel('Order status').selectOption('pending')
  await expect.poll(() => qa.records.filter((record) => record.method === 'GET' && record.path === '/admin/orders').length)
    .toBeGreaterThan(initialOrderLoads)
  expect(qa.records.some((record) => record.method !== 'GET' && record.path.startsWith('/admin/orders'))).toBe(false)
})

test('P3A05 empty product form validation prevents a mocked write', async ({ qa }) => {
  await qa.seedIdentity('admin')
  await qa.goto('/admin/products/new')
  await expect(qa.page.getByRole('heading', { name: 'Add product' })).toBeVisible()
  const productName = qa.page.getByLabel(/Product name/)
  await qa.page.getByRole('button', { name: 'Create product', exact: true }).click()
  await expect(productName).toHaveAttribute('aria-invalid', 'true')
  expect(qa.records.some((record) => record.method === 'POST' && record.path === '/admin/products')).toBe(false)
})

test('P3A05a product compliance fields are category-specific and block invalid values', async ({ qa }) => {
  await qa.seedIdentity('admin')
  qa.overrideApi('GET', '/admin/products/categories', {
    status: 200,
    fixture: 'admin-product-compliance-categories',
    data: [
      { id: 'qa-category-food', name: 'Food', slug: 'food', parentId: null, sortOrder: 1 },
      { id: 'qa-category-cosmetics', name: 'Cosmetics', slug: 'cosmetics', parentId: null, sortOrder: 2 },
      { id: 'qa-category-electronics', name: 'Electronics', slug: 'electronics', parentId: null, sortOrder: 3 },
    ],
  })

  await qa.goto('/admin/products/new')
  await qa.page.getByLabel('Primary category').selectOption('qa-category-food')
  const fssai = qa.page.getByLabel('FSSAI license')
  await expect(fssai).toBeVisible()
  await expect(qa.page.getByLabel('Cosmetics license')).toHaveCount(0)
  await expect(qa.page.getByLabel('BIS registration')).toHaveCount(0)
  await fssai.fill('1234567890123')
  await expect(qa.page.getByText('FSSAI License must be exactly 14 digits.')).toBeVisible()
  await expect(qa.page.getByRole('button', { name: 'Create product', exact: true })).toBeDisabled()
  await expect(qa.page.getByRole('button', { name: 'Save draft', exact: true }).first()).toBeDisabled()
  await fssai.fill('12345678901234')
  await expect(qa.page.getByRole('button', { name: 'Create product', exact: true })).toBeEnabled()

  await qa.goto('/admin/products/new')
  await qa.page.getByLabel('Primary category').selectOption('qa-category-cosmetics')
  const cosmetics = qa.page.getByLabel('Cosmetics license')
  await expect(cosmetics).toBeVisible()
  await cosmetics.fill('License-123')
  await expect(qa.page.getByText('Cosmetics license must contain only letters and numbers.')).toBeVisible()
  await expect(qa.page.getByRole('button', { name: 'Create product', exact: true })).toBeDisabled()

  await qa.goto('/admin/products/new')
  await qa.page.getByLabel('Primary category').selectOption('qa-category-electronics')
  const bis = qa.page.getByLabel('BIS registration')
  await expect(bis).toBeVisible()
  await bis.fill('R-1234567')
  await expect(qa.page.getByText("BIS must be 'R-' followed by 8 digits.")).toBeVisible()
  await expect(qa.page.getByRole('button', { name: 'Create product', exact: true })).toBeDisabled()
  await bis.fill('R-12345678')
  await expect(qa.page.getByRole('button', { name: 'Create product', exact: true })).toBeEnabled()
  expect(qa.records.some((record) => record.method === 'POST' && record.path === '/admin/products')).toBe(false)
})

test('P3A06 mobile admin navigation supports Escape and restores focus', async ({ qa }) => {
  await qa.seedIdentity('admin')
  await qa.page.setViewportSize({ width: 390, height: 844 })
  await qa.goto('/admin')
  const menuButton = qa.page.locator('.admin-menu-button')
  await menuButton.click()
  await expect(menuButton).toHaveAttribute('aria-expanded', 'true')
  await qa.page.keyboard.press('Escape')
  await expect(menuButton).toHaveAttribute('aria-expanded', 'false')
  await expect(menuButton).toBeFocused()
  const menuFocusVisible = await menuButton.evaluate((element) => (
    element.matches(':focus-visible')
    && window.getComputedStyle(element).outlineStyle !== 'none'
  ))
  expect(menuFocusVisible).toBe(true)

  await menuButton.click()
  await qa.page.getByRole('button', { name: 'Orders', exact: true }).click()
  await expect(qa.page).toHaveURL(/\/admin\/orders$/)
  await expect(qa.page.getByRole('heading', { name: 'Orders' })).toBeVisible()
})

test('P3A-A11Y01 mobile admin controls meet the 44px touch-target guideline', async ({ qa }) => {
  await qa.seedIdentity('admin')
  await qa.page.setViewportSize({ width: 390, height: 844 })
  await qa.goto('/admin')
  await qa.page.locator('.admin-menu-button').click()
  const targets = await qa.page.evaluate(() => [...document.querySelectorAll(
    '.admin-menu-button, .admin-nav-item, .admin-nav-child, .admin-signout, .admin-dashboard-quick-action',
  )].filter((element) => {
    const style = window.getComputedStyle(element)
    return style.display !== 'none' && style.visibility !== 'hidden'
  }).map((element) => {
    const rect = element.getBoundingClientRect()
    return {
      label: element.getAttribute('aria-label') || element.textContent.trim(),
      width: Math.round(rect.width),
      height: Math.round(rect.height),
    }
  }))
  const undersized = targets.filter((target) => target.width < 44 || target.height < 44)
  expect(undersized, JSON.stringify(targets)).toEqual([])
})

for (const width of adminWidths) {
  test(`P3A-R${width} admin dashboard fits ${width}px viewport`, async ({ qa }, testInfo) => {
    await qa.seedIdentity('admin')
    await qa.page.setViewportSize({ width, height: 900 })
    await qa.goto('/admin')
    await expect(qa.page.getByRole('heading', { name: 'Dashboard' })).toBeVisible()
    const layout = await qa.page.evaluate(() => ({
      viewportWidth: document.documentElement.clientWidth,
      documentWidth: document.documentElement.scrollWidth,
      content: (() => {
        const rect = document.querySelector('.admin-content').getBoundingClientRect()
        return { left: rect.left, right: rect.right }
      })(),
    }))
    expect(layout.documentWidth, JSON.stringify(layout)).toBeLessThanOrEqual(layout.viewportWidth)
    expect(layout.content.left, JSON.stringify(layout)).toBeGreaterThanOrEqual(0)
    expect(layout.content.right, JSON.stringify(layout)).toBeLessThanOrEqual(layout.viewportWidth)
    await qa.page.screenshot({ path: testInfo.outputPath(`admin-${width}px.png`) })
  })
}
