import assert from 'node:assert/strict'
import test from 'node:test'
import { ADMIN_NAVIGATION, isAdminPath, resolveAdminPage } from '../src/adminNavigation.js'

test('completed admin routes resolve to their page and navigation item', () => {
  const routes = [
    ['/admin', 'dashboard'],
    ['/admin/dashboard', 'dashboard'],
    ['/admin/products', 'products'],
    ['/admin/products/new', 'addProduct'],
    ['/admin/products/product-1/edit', 'products'],
    ['/admin/categories', 'categories'],
    ['/admin/categories/category-1/edit', 'categories'],
    ['/admin/orders/order-1', 'orders'],
    ['/admin/customers/customer-1', 'customers'],
    ['/admin/marketplace/applications', 'vendorApplications'],
    ['/admin/marketplace/payouts', 'vendorPayouts'],
    ['/admin/coupons', 'coupons'],
    ['/admin/coupons/new', 'coupons'],
    ['/admin/coupons/coupon-1/edit', 'coupons'],
    ['/admin/inventory', 'inventory'],
    ['/admin/reviews', 'reviews'],
    ['/admin/settings', 'settings'],
    ['/admin/settings/account', 'adminAccount'],
    ['/admin/settings/password', 'adminAccount'],
    ['/admin/analytics', 'analytics'],
    ['/admin/reports/gst', 'gstReports'],
    ['/admin/media', 'media'],
    ['/admin/storefront', 'storefront'],
    ['/admin/site-content', 'siteContent'],
  ]

  for (const [path, expectedKey] of routes) {
    const page = resolveAdminPage(path)
    assert.equal(page.key, expectedKey, path)
    const navigationItems = ADMIN_NAVIGATION.flatMap((item) => [item, ...(item.children || [])])
    assert.equal(navigationItems.filter((item) => item.key === page.key && item.path).length, 1, path)
  }

  assert.equal(ADMIN_NAVIGATION.find((item) => item.key === 'coupons')?.path, '/admin/coupons')
  assert.equal(ADMIN_NAVIGATION.find((item) => item.key === 'reports')?.children[0].path, '/admin/reports/gst')
  assert.deepEqual(
    ADMIN_NAVIGATION.find((item) => item.key === 'marketplace')?.children.map(({ key, path }) => [key, path]),
    [
      ['vendorApplications', '/admin/marketplace/applications'],
      ['vendorPayouts', '/admin/marketplace/payouts'],
      ['payoutPolicy', '/admin/marketplace/payout-policy'],
    ],
  )
  assert.equal(ADMIN_NAVIGATION.find((item) => item.key === 'siteContent')?.path, '/admin/site-content')
})

test('unknown and malformed admin routes do not resolve to a completed page', () => {
  for (const path of ['/admin/not-real', '/admin/products/product-1/unknown', '/admin/orders/order-1/edit']) {
    assert.equal(resolveAdminPage(path).key, 'notFound', path)
  }
  assert.equal(resolveAdminPage('/admin/products/').key, 'products')
})

test('admin route recognition does not capture similarly prefixed storefront paths', () => {
  assert.equal(isAdminPath('/admin'), true)
  assert.equal(isAdminPath('/admin/products'), true)
  assert.equal(isAdminPath('/admin/login'), true)
  assert.equal(isAdminPath('/admin/forgot-password'), false)
  assert.equal(isAdminPath('/admin/reset-password'), false)
  assert.equal(isAdminPath('/administrator'), false)
})
