import { test, expect } from '../support/isolated-test.js'
import { MOCK_ORDER } from '../fixtures/mock-data.js'

const widths = [320, 390, 430, 768, 1024, 1440]
const responsiveRoutes = [
  { route: '/', heading: 'QA Store' },
  { route: '/products', heading: /find your next favourite/i },
  { route: '/products?category=qa-apparel', heading: /qa apparel/i },
  { route: '/products?search=cotton', heading: /search results for/i },
  { route: '/product/qa-cotton-shirt', heading: 'QA Cotton Shirt' },
  { route: '/deals', heading: /thoughtful finds, lower prices/i },
  { route: '/wishlist', heading: 'Your wishlist.', role: 'customer' },
  { route: '/cart', heading: /your shopping bag/i, role: 'customer' },
  { route: '/checkout', heading: /get it to you/i, role: 'customer' },
  { route: '/login', heading: /welcome back/i },
  { route: '/register', heading: /create your account/i },
  { route: '/forgot-password', heading: /reset your password|forgot password/i },
  { route: '/reset-password?token=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', heading: /choose a new password/i },
  { route: '/account', heading: /your account|account overview/i, role: 'customer' },
  { route: '/account?section=Orders', heading: /your account|account overview/i, role: 'customer' },
  { route: '/account', heading: /your account|account overview/i, role: 'customer', section: 'Addresses' },
  { route: '/account/orders/qa-order-001', heading: /order details|your uvs prime order/i, role: 'customer' },
  { route: '/order-success', heading: /your order is confirmed|payment confirmation pending|order confirmation/i, role: 'customer', orderSnapshot: true },
  { route: '/about', heading: /about qa store/i },
  { route: '/contact', heading: /qa contact/i },
  { route: '/shipping', heading: /qa shipping policy/i },
  { route: '/returns', heading: /qa returns policy/i },
  { route: '/privacy', heading: /qa privacy policy/i },
  { route: '/terms', heading: /qa terms/i },
  { route: '/faqs', heading: /qa faqs/i },
  { route: '/info/shipping', heading: /qa shipping policy/i },
  { route: '/info/returns', heading: /qa returns policy/i },
  { route: '/info/privacy', heading: /qa privacy policy/i },
  { route: '/info/terms', heading: /qa terms/i },
  { route: '/info/faq', heading: /qa faqs/i },
  { route: '/not-a-customer-route', heading: /this page wandered off/i },
  { route: '/admin', heading: 'Dashboard', role: 'admin' },
  { route: '/admin/dashboard', heading: 'Dashboard', role: 'admin' },
  { route: '/admin/products', heading: 'Products', role: 'admin' },
  { route: '/admin/products/new', heading: 'Add product', role: 'admin' },
  { route: '/admin/products/qa-product-001/edit', heading: 'Edit product', role: 'admin' },
  { route: '/admin/categories', heading: 'Categories', role: 'admin' },
  { route: '/admin/categories/new', heading: 'Add category', role: 'admin' },
  { route: '/admin/categories/qa-category-001/edit', heading: 'Edit category', role: 'admin' },
  { route: '/admin/brands', heading: 'Brands', role: 'admin' },
  { route: '/admin/tags', heading: 'Tags', role: 'admin' },
  { route: '/admin/attributes', heading: 'Attributes', role: 'admin' },
  { route: '/admin/attributes/qa-size/terms', heading: /Add new QA Size/, role: 'admin' },
  { route: '/admin/orders', heading: 'Orders', role: 'admin' },
  { route: '/admin/orders/qa-order-001', heading: 'Order details', role: 'admin' },
  { route: '/admin/customers', heading: 'Customers', role: 'admin' },
  { route: '/admin/customers/qa-customer-001', heading: 'Customer details', role: 'admin' },
  { route: '/admin/inventory', heading: 'Inventory', role: 'admin' },
  { route: '/admin/coupons', heading: 'Coupons', role: 'admin' },
  { route: '/admin/coupons/new', heading: 'Add coupon', role: 'admin' },
  { route: '/admin/coupons/qa-coupon-001/edit', heading: 'Edit coupon', role: 'admin' },
  { route: '/admin/reviews', heading: 'Reviews', role: 'admin' },
  { route: '/admin/payments', heading: 'Payments', role: 'admin' },
  { route: '/admin/shipping', heading: 'Shipping', role: 'admin' },
  { route: '/admin/analytics', heading: 'Analytics', role: 'admin' },
  { route: '/admin/reports/gst', heading: 'GST Reports', role: 'admin' },
  { route: '/admin/media', heading: 'Media', role: 'admin' },
  { route: '/admin/storefront', heading: 'Storefront', role: 'admin' },
  { route: '/admin/settings', heading: 'Settings', role: 'admin' },
  { route: '/admin/settings/account', heading: 'Admin Account & Security', role: 'admin' },
  { route: '/admin/settings/password', heading: 'Admin Account & Security', role: 'admin' },
]

for (const width of widths) {
  test(`R-${width} Customer Search and Wishlist controls are responsive and touch-friendly`, async ({ qa }, testInfo) => {
    await qa.seedIdentity('customer')
    await qa.page.setViewportSize({ width, height: 900 })
    await qa.goto('/products?search=cotton')
    await expect(qa.page.getByRole('heading', { name: /search results for/i })).toBeVisible()
    const searchTargets = await qa.page.evaluate(() => [...document.querySelectorAll(
      '.search-form input, .search-form button',
    )].map((element) => {
      const rect = element.getBoundingClientRect()
      return { label: element.getAttribute('aria-label') || element.textContent.trim(), width: rect.width, height: rect.height }
    }))
    expect(searchTargets.length).toBeGreaterThanOrEqual(2)
    expect(searchTargets.filter((target) => target.width < 44 || target.height < 44), JSON.stringify(searchTargets)).toEqual([])
    await expect.poll(() => qa.page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true)
    if (width <= 430) {
      await qa.page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
      await expect.poll(() => qa.page.locator('.site-header').evaluate((header) => header.classList.contains('is-scrolled'))).toBe(true)
      const scrolledSearchTargets = await qa.page.evaluate(() => [...document.querySelectorAll(
        '.site-header .search-form input, .site-header .search-form button',
      )].filter((element) => element.getClientRects().length > 0).map((element) => {
        const rect = element.getBoundingClientRect()
        return { width: rect.width, height: rect.height }
      }))
      expect(scrolledSearchTargets.filter((target) => target.width < 44 || target.height < 44), JSON.stringify(scrolledSearchTargets)).toEqual([])
    }
    await qa.page.screenshot({ path: testInfo.outputPath('search.png'), fullPage: true })

    await qa.page.locator('.wishlist-action').click()
    await expect(qa.page.getByRole('heading', { name: 'Your wishlist.' })).toBeVisible()
    const wishlistTargets = await qa.page.evaluate(() => [...document.querySelectorAll(
      '.wishlist-page .wishlist-button, .wishlist-page .product-actions .button',
    )].map((element) => {
      const rect = element.getBoundingClientRect()
      return { label: element.getAttribute('aria-label') || element.textContent.trim(), width: rect.width, height: rect.height }
    }))
    expect(wishlistTargets.length).toBeGreaterThanOrEqual(3)
    expect(wishlistTargets.filter((target) => target.width < 44 || target.height < 44), JSON.stringify(wishlistTargets)).toEqual([])
    await expect.poll(() => qa.page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true)
    await qa.page.screenshot({ path: testInfo.outputPath('wishlist.png'), fullPage: true })

    await qa.page.getByRole('button', { name: 'Remove QA Cotton Shirt from wishlist' }).click()
    await expect(qa.page.getByRole('heading', { name: 'Nothing saved just yet.' })).toBeVisible()
    await expect(qa.page.getByRole('link', { name: 'Explore products' })).toBeVisible()
    const removalNotice = qa.page.getByRole('status').filter({ hasText: 'QA Cotton Shirt removed from your wishlist' })
    await expect(removalNotice).toBeVisible()
    await expect(removalNotice).toBeHidden()
    await expect.poll(() => qa.page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true)
    await qa.page.screenshot({ path: testInfo.outputPath('wishlist-empty.png'), fullPage: true })
  })

  for (const { route, heading, role, section, orderSnapshot } of responsiveRoutes) {
    const audience = role === 'admin' ? 'Admin' : 'Customer'
    test(`R-${width} ${audience} ${route}${section ? ` ${section}` : ''} has no document-level horizontal overflow`, async ({ qa }) => {
      if (role) await qa.seedIdentity(role)
      if (orderSnapshot) {
        await qa.context.addInitScript((order) => {
          localStorage.setItem('uvsprime_order', JSON.stringify(order))
        }, { ...MOCK_ORDER, userId: 'qa-customer-001' })
      }
      await qa.page.setViewportSize({ width, height: 900 })
      await qa.goto(route)
      await expect(qa.page.getByRole('heading', { name: heading }).first()).toBeVisible()
      if (route === '/admin/customers/qa-customer-001') {
        await expect(qa.page.getByText('100 Fictional Test Lane')).toBeVisible()
        await expect(qa.page.getByText('QA-ORDER-001')).toBeVisible()
      }
      if (section) {
        await qa.page.getByRole('button', { name: section, exact: true }).click()
        if (section === 'Addresses') await expect(qa.page.getByText('100 Fictional Test Lane')).toBeVisible()
        if (section === 'Orders') await expect(qa.page.getByText('QA-ORDER-001').first()).toBeVisible()
      }
      const bounds = await qa.page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
        bodyScrollWidth: document.body.scrollWidth,
        bodyClientWidth: document.body.clientWidth,
        layout: ['.admin-app', '.admin-main-column', '.admin-content', '.admin-inventory', '.admin-inventory-table-wrap', '.admin-inventory-table']
          .map((selector) => {
            const element = document.querySelector(selector)
            if (!element) return { selector, missing: true }
            const rect = element.getBoundingClientRect()
            const style = getComputedStyle(element)
            return {
              selector,
              left: Math.round(rect.left),
              right: Math.round(rect.right),
              width: Math.round(rect.width),
              minWidth: style.minWidth,
              gridTemplateColumns: style.gridTemplateColumns,
              overflowX: style.overflowX,
              clientWidth: element.clientWidth,
              scrollWidth: element.scrollWidth,
            }
          }),
        overflowingElements: Array.from(document.body.querySelectorAll('*'))
          .map((element) => {
            const rect = element.getBoundingClientRect()
            return {
              tag: element.tagName,
              className: typeof element.className === 'string' ? element.className : '',
              left: Math.round(rect.left),
              right: Math.round(rect.right),
              width: Math.round(rect.width),
              overflowX: getComputedStyle(element).overflowX,
            }
          })
          .filter((element) => element.right > window.innerWidth + 1)
          .sort((left, right) => right.right - left.right)
          .slice(0, 8),
      }))
      expect(bounds.scrollWidth, JSON.stringify(bounds)).toBeLessThanOrEqual(bounds.clientWidth)
      expect(bounds.bodyScrollWidth, JSON.stringify(bounds)).toBeLessThanOrEqual(bounds.bodyClientWidth)
    })
  }

  test(`R-${width} Customer product listing grid, images, and touch targets remain usable`, async ({ qa }) => {
    await qa.page.setViewportSize({ width, height: 900 })
    await qa.goto('/products')
    await expect(qa.page.locator('.shop-results .product-card').first()).toBeVisible()
    const layout = await qa.page.evaluate(() => {
      const grid = document.querySelector('.shop-results .product-grid')
      const images = [...document.querySelectorAll('.shop-results .product-image-button img')]
      const titles = [...document.querySelectorAll('.shop-results .product-title')]
      const targets = [...document.querySelectorAll([
        '.shop-page .discovery-search-form button',
        '.shop-page .shop-toolbar-actions select',
        '.shop-page .mobile-filter-trigger',
        '.shop-page .shop-filter-group label',
        '.shop-page .product-tools .icon-button',
        '.shop-page .product-actions .button',
      ].join(','))]
        .filter((element) => element.getClientRects().length > 0)
        .map((element) => {
          const rect = element.getBoundingClientRect()
          return {
            label: element.getAttribute('aria-label') || element.textContent.trim().replace(/\s+/g, ' '),
            width: Math.round(rect.width),
            height: Math.round(rect.height),
          }
        })
      return {
        documentWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
        gridColumns: getComputedStyle(grid).gridTemplateColumns.split(' ').length,
        imagesLoaded: images.length > 0 && images.every((image) => image.complete && image.naturalWidth > 0),
        titlesClipped: titles.some((title) => title.scrollHeight > title.clientHeight),
        targets,
        sidebarVisible: getComputedStyle(document.querySelector('.shop-sidebar')).display !== 'none',
        mobileFilterVisible: getComputedStyle(document.querySelector('.mobile-filter-trigger')).display !== 'none',
      }
    })
    const expectedColumns = width < 900 ? 2 : 3
    expect(layout.documentWidth, JSON.stringify(layout)).toBeLessThanOrEqual(layout.clientWidth)
    expect(layout.gridColumns, JSON.stringify(layout)).toBe(expectedColumns)
    expect(layout.imagesLoaded, JSON.stringify(layout)).toBe(true)
    expect(layout.titlesClipped, JSON.stringify(layout)).toBe(false)
    expect(layout.targets.filter((target) => target.width < 44 || target.height < 44), JSON.stringify(layout)).toEqual([])
    expect(layout.sidebarVisible).toBe(width >= 1024)
    expect(layout.mobileFilterVisible).toBe(width <= 1023)
  })

  if (width <= 430) {
    test(`R-${width} Customer mobile navigation opens, closes, and keeps search available`, async ({ qa }) => {
      await qa.page.setViewportSize({ width, height: 900 })
      await qa.goto('/')
      const menuButton = qa.page.getByRole('button', { name: 'Categories', exact: true })
      await expect(menuButton).toBeVisible()
      await menuButton.click()
      await expect(menuButton).toHaveAttribute('aria-expanded', 'true')
      await expect(qa.page.getByRole('navigation', { name: 'Browse product categories' })).toBeVisible()
      await expect(qa.page.getByRole('combobox', { name: 'Search products and categories' })).toBeVisible()
      await qa.page.keyboard.press('Escape')
      await expect(menuButton).toBeFocused()
      await expect(menuButton).toHaveAttribute('aria-expanded', 'false')
    })

    test(`R-${width} Admin mobile navigation opens and closes`, async ({ qa }) => {
      await qa.seedIdentity('admin')
      await qa.page.setViewportSize({ width, height: 900 })
      await qa.goto('/admin')
      await expect(qa.page.getByRole('heading', { name: 'Dashboard' })).toBeVisible()
      const menuButton = qa.page.getByRole('button', { name: 'Open admin navigation' })
      await expect(menuButton).toBeVisible()
      await menuButton.click()
      await expect(qa.page.getByRole('navigation', { name: 'Admin navigation' })).toBeVisible()
      await expect(qa.page.getByRole('button', { name: 'Close admin navigation' })).toHaveAttribute('aria-expanded', 'true')
      await qa.page.keyboard.press('Shift+Tab')
      await expect(qa.page.getByRole('button', { name: 'Sign out' })).toBeFocused()
      await qa.page.keyboard.press('Escape')
      await expect(qa.page.getByRole('button', { name: 'Open admin navigation' })).toBeFocused()
      await expect(qa.page.getByRole('button', { name: 'Open admin navigation' })).toHaveAttribute('aria-expanded', 'false')
    })
  }
}
