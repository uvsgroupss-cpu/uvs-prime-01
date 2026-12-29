export const ADMIN_NAVIGATION = [
  { key: 'dashboard', label: 'Dashboard', icon: '◫', path: '/admin' },
  { key: 'products', label: 'Products', icon: '◇', path: null, children: [
    { key: 'products', label: 'All Products', path: '/admin/products' },
    { key: 'addProduct', label: 'Add New Product', path: '/admin/products/new' },
    { key: 'categories', label: 'Categories', path: '/admin/categories' },
    { key: 'brands', label: 'Brands', path: '/admin/brands' },
    { key: 'tags', label: 'Tags', path: '/admin/tags' },
    { key: 'attributes', label: 'Attributes', path: '/admin/attributes' },
    { key: 'reviews', label: 'Reviews', path: '/admin/reviews' },
  ] },
  { key: 'orders', label: 'Orders', icon: '▤', path: '/admin/orders' },
  { key: 'customers', label: 'Customers', icon: '♙', path: '/admin/customers' },
  { key: 'marketplace', label: 'Marketplace', icon: '◇', path: null, children: [
    { key: 'vendorApplications', label: 'Vendor Applications', path: '/admin/marketplace/applications' },
    { key: 'vendorPayouts', label: 'Vendor Payouts', path: '/admin/marketplace/payouts' },
    { key: 'payoutPolicy', label: 'Payout Eligibility Policy', path: '/admin/marketplace/payout-policy' },
  ] },
  { key: 'inventory', label: 'Inventory', icon: '▥', path: '/admin/inventory' },
  { key: 'coupons', label: 'Coupons', icon: '％', path: '/admin/coupons' },
  { key: 'shipping', label: 'Shipping', icon: '↗', path: '/admin/shipping' },
  { key: 'payments', label: 'Payments', icon: '◎', path: '/admin/payments' },
  { key: 'settings', label: 'Settings', icon: '⚙', path: '/admin/settings' },
  { key: 'adminAccount', label: 'Admin Account & Security', icon: '♙', path: '/admin/settings/account' },
  { key: 'analytics', label: 'Analytics', icon: '▥', path: '/admin/analytics' },
  { key: 'reports', label: 'Reports', icon: '▤', path: null, children: [
    { key: 'gstReports', label: 'GST Reports', path: '/admin/reports/gst' },
  ] },
  { key: 'media', label: 'Media', icon: '▧', path: '/admin/media' },
  { key: 'storefront', label: 'Storefront', icon: '⌂', path: '/admin/storefront' },
  { key: 'siteContent', label: 'Footer & Policies', icon: '▧', path: '/admin/site-content' },
]

const ADMIN_PAGE_META = {
  dashboard: { title: 'Dashboard', eyebrow: 'STORE OVERVIEW', description: 'A clear view of how your store is doing.' },
  products: { title: 'Products', eyebrow: 'CATALOGUE', description: 'Manage product details and storefront visibility.' },
  addProduct: { title: 'Add New Product', eyebrow: 'CATALOGUE', description: 'Create a product listing and manage its catalog details.' },
  categories: { title: 'Categories', eyebrow: 'CATALOGUE', description: 'Organise visible categories and their hierarchy.' },
  brands: { title: 'Brands', eyebrow: 'CATALOGUE', description: 'Manage reusable product brand names.' },
  tags: { title: 'Tags', eyebrow: 'CATALOGUE', description: 'Manage reusable product tags.' },
  attributes: { title: 'Attributes', eyebrow: 'CATALOGUE', description: 'Manage product options and variation terms.' },
  orders: { title: 'Orders', eyebrow: 'FULFILMENT', description: 'Review customer orders, payment and delivery details.' },
  customers: { title: 'Customers', eyebrow: 'RELATIONSHIPS', description: 'Review customer profiles and their order history.' },
  vendorApplications: { title: 'Vendor Applications', eyebrow: 'MARKETPLACE GOVERNANCE', description: 'Review vendor applications and record approval decisions.' },
  vendorPayouts: { title: 'Vendor Payouts', eyebrow: 'MARKETPLACE FINANCE', description: 'Review payable vendor balances and payout batches.' },
  payoutPolicy: { title: 'Payout Eligibility Policy', eyebrow: 'MARKETPLACE GOVERNANCE', description: 'Schedule audited payout waiting-period changes.' },
  inventory: { title: 'Inventory', eyebrow: 'OPERATIONS', description: 'Monitor availability and update product stock.' },
  coupons: { title: 'Coupons', eyebrow: 'PROMOTIONS', description: 'Manage discount codes used by customer checkout.' },
  reviews: { title: 'Reviews', eyebrow: 'OPERATIONS', description: 'Review customer feedback and manage public visibility.' },
  shipping: { title: 'Shipping', eyebrow: 'FULFILMENT', description: 'Monitor dispatch progress and maintain shipment tracking details.' },
  payments: { title: 'Payments', eyebrow: 'FINANCE', description: 'Review collected revenue, payment status, and provider attempts.' },
  settings: { title: 'Settings', eyebrow: 'CONFIGURATION', description: 'Manage supported shipping and checkout configuration.' },
  adminAccount: { title: 'Admin Account & Security', eyebrow: 'ACCOUNT SECURITY', description: 'Manage your administrator name, login email, and password.' },
  analytics: { title: 'Analytics', eyebrow: 'PERFORMANCE', description: 'Explore store performance with reliable historical metrics.' },
  gstReports: { title: 'GST Reports', eyebrow: 'ACCOUNTING · GST', description: 'Review order-time GST snapshots and export an internal sales register for accounting.' },
  media: { title: 'Media', eyebrow: 'CATALOGUE', description: 'Preview and safely update product images.' },
  storefront: { title: 'Storefront', eyebrow: 'CATALOGUE', description: 'Manage homepage hero content and reuse existing store sections.' },
  siteContent: { title: 'Footer & Policies', eyebrow: 'STOREFRONT CONTENT', description: 'Edit the customer-facing footer and policy pages.' },
  notFound: { title: 'Page not found', eyebrow: 'ADMINISTRATION', description: 'This admin page does not exist.' },
}

export function isAdminPath(path) {
  if (['/admin/forgot-password', '/admin/reset-password', '/admin/setup'].includes(path)) return false
  return path === '/admin' || path.startsWith('/admin/')
}

export function getAdminSearchDestination(type, id) {
  if (typeof id !== 'string' || !id) return null
  const encodedId = encodeURIComponent(id)
  const destinations = {
    products: `/admin/products/${encodedId}/edit`,
    orders: `/admin/orders/${encodedId}`,
    customers: `/admin/customers/${encodedId}`,
    categories: `/admin/categories/${encodedId}/edit`,
    vendors: '/admin/marketplace/payouts',
  }
  return destinations[type] || null
}

export function resolveAdminPage(path) {
  const normalized = path.replace(/\/+$/, '') || '/'
  if (normalized === '/admin' || normalized === '/admin/dashboard') return { key: 'dashboard', ...ADMIN_PAGE_META.dashboard }
  const routeRules = [
    { key: 'addProduct', pattern: /^\/admin\/products\/new$/ },
    { key: 'products', pattern: /^\/admin\/products(?:\/[^/]+\/edit)?$/ },
    { key: 'categories', pattern: /^\/admin\/categories(?:\/new|\/[^/]+\/edit)?$/ },
    { key: 'brands', pattern: /^\/admin\/brands$/ },
    { key: 'tags', pattern: /^\/admin\/tags$/ },
    { key: 'attributes', pattern: /^\/admin\/attributes(?:\/[^/]+\/terms)?$/ },
    { key: 'orders', pattern: /^\/admin\/orders(?:\/[^/]+)?$/ },
    { key: 'customers', pattern: /^\/admin\/customers(?:\/[^/]+)?$/ },
    { key: 'vendorApplications', pattern: /^\/admin\/marketplace\/applications$/ },
    { key: 'vendorPayouts', pattern: /^\/admin\/marketplace\/payouts$/ },
    { key: 'payoutPolicy', pattern: /^\/admin\/marketplace\/payout-policy$/ },
    { key: 'coupons', pattern: /^\/admin\/coupons(?:\/new|\/[^/]+\/edit)?$/ },
    { key: 'inventory', pattern: /^\/admin\/inventory$/ },
    { key: 'reviews', pattern: /^\/admin\/reviews$/ },
    { key: 'shipping', pattern: /^\/admin\/shipping$/ },
    { key: 'payments', pattern: /^\/admin\/payments$/ },
    { key: 'settings', pattern: /^\/admin\/settings$/ },
    { key: 'adminAccount', pattern: /^\/admin\/settings\/account$/ },
    { key: 'adminAccount', pattern: /^\/admin\/settings\/password$/ },
    { key: 'analytics', pattern: /^\/admin\/analytics$/ },
    { key: 'gstReports', pattern: /^\/admin\/reports\/gst$/ },
    { key: 'media', pattern: /^\/admin\/media$/ },
    { key: 'storefront', pattern: /^\/admin\/storefront$/ },
    { key: 'siteContent', pattern: /^\/admin\/site-content$/ },
  ]
  const matched = routeRules.find((rule) => rule.pattern.test(normalized))
  if (!matched) return { key: 'notFound', ...ADMIN_PAGE_META.notFound }

  let title = ADMIN_PAGE_META[matched.key].title
  if (/\/new$/.test(normalized)) title = `Add ${matched.key === 'categories' ? 'category' : matched.key.slice(0, -1)}`
  else if (/\/edit$/.test(normalized)) title = `Edit ${matched.key === 'categories' ? 'category' : matched.key.slice(0, -1)}`
  else if (matched.key === 'orders' && normalized !== '/admin/orders') title = 'Order details'
  else if (matched.key === 'customers' && normalized !== '/admin/customers') title = 'Customer details'
  return { key: matched.key, ...ADMIN_PAGE_META[matched.key], title }
}
