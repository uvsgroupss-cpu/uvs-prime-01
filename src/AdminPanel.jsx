import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import BrandLogo from './BrandLogo'
import { useBrand } from './brand-context-value'
import { ADMIN_NAVIGATION, resolveAdminPage } from './adminNavigation'
import AdminGlobalSearch from './components/admin/AdminGlobalSearch'
import './AdminPanel.css'
import './AdminDesignTokens.css'

const AdminCategories = lazy(() => import('./AdminCategories'))
const AdminCustomers = lazy(() => import('./AdminCustomers'))
const AdminCoupons = lazy(() => import('./AdminCoupons'))
const AdminInventory = lazy(() => import('./AdminInventory'))
const AdminOrders = lazy(() => import('./AdminOrders'))
const AdminProducts = lazy(() => import('./AdminProducts'))
const AdminReviews = lazy(() => import('./AdminReviews'))
const AdminSettings = lazy(() => import('./AdminSettings'))
const AdminAccountSecurity = lazy(() => import('./AdminAccountSecurity'))
const AdminAnalytics = lazy(() => import('./AdminAnalytics'))
const AdminGstReports = lazy(() => import('./AdminGstReports'))
const AdminMedia = lazy(() => import('./AdminMedia'))
const AdminStorefront = lazy(() => import('./AdminStorefront'))
const AdminShipping = lazy(() => import('./AdminShipping'))
const AdminPayments = lazy(() => import('./AdminPayments'))
const AdminProductTaxonomies = lazy(() => import('./AdminProductTaxonomies'))
const VendorApplicationsReview = lazy(() => import('./components/admin/VendorApplicationsReview'))
const VendorPayoutsReview = lazy(() => import('./components/admin/VendorPayoutsReview'))
const VendorPayoutPolicy = lazy(() => import('./components/admin/VendorPayoutPolicy'))

const ADMIN_NAV_ICON_PATHS = {
  dashboard: ['M3 3h8v8H3z', 'M13 3h8v5h-8z', 'M13 10h8v11h-8z', 'M3 13h8v8H3z'],
  products: ['m12 3 9 5-9 5-9-5 9-5Z', 'm3 12 9 5 9-5', 'm3 16 9 5 9-5'],
  addProduct: ['M12 5v14', 'M5 12h14'],
  categories: ['M3 4h8v7H3z', 'M13 4h8v7h-8z', 'M3 13h8v7H3z', 'M13 13h8v7h-8z'],
  brands: ['M3 3h8l10 10-8 8L3 11V3Z', 'M7.5 7.5h.01'],
  tags: ['M20 13 13 20 3 10V3h7l10 10Z', 'M7.5 7.5h.01'],
  attributes: ['M4 5h16', 'M4 12h16', 'M4 19h16', 'M8 3v4', 'M15 10v4', 'M11 17v4'],
  orders: ['M6 3h12l3 3v15H3V3h3Z', 'M7 9h10', 'M7 13h10', 'M7 17h6'],
  customers: ['M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2', 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z', 'M20 21v-2a4 4 0 0 0-3-3.87', 'M16 3.13a4 4 0 0 1 0 7.75'],
  marketplace: ['M3 10h18', 'M5 10v10h14V10', 'M3 10l2-6h14l2 6', 'M9 20v-6h6v6'],
  vendorApplications: ['M8 4h8', 'M9 3h6v3H9z', 'M5 5H4v16h16V5h-1', 'm8 13 2 2 5-5'],
  vendorPayouts: ['M12 2v20', 'M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6'],
  payoutPolicy: ['M12 3v3', 'M12 18v3', 'M4.93 4.93l2.12 2.12', 'm16.95 16.95 2.12 2.12', 'M3 12h3', 'M18 12h3', 'm4.93 19.07 2.12-2.12', 'm16.95 7.05 2.12-2.12', 'M12 8v4l3 2'],
  inventory: ['m12 3 9 5-9 5-9-5 9-5Z', 'M3 12v5l9 5 9-5v-5', 'M12 13v9'],
  coupons: ['M3 8V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v3a3 3 0 0 0 0 6v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-3a3 3 0 0 0 0-6Z', 'M13 5v2', 'M13 11v2', 'M13 17v2'],
  shipping: ['M3 6h11v12H3z', 'M14 10h4l3 3v5h-7z', 'M7 18a2 2 0 1 0 0 .01', 'M18 18a2 2 0 1 0 0 .01'],
  payments: ['M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Z', 'M12 6v12', 'M16 9H9.5a2.5 2.5 0 0 0 0 5H14a2 2 0 0 1 0 4H8'],
  settings: ['M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z', 'M19.4 15a1.7 1.7 0 0 0 .34 1.88l.06.06-1.6 2.77-.08-.02a1.7 1.7 0 0 0-1.7.35l-.07.06h-3.2l-.04-.08a1.7 1.7 0 0 0-1.45-1.05h-.08l-2.77-1.6.02-.08a1.7 1.7 0 0 0-.35-1.7l-.06-.07v-3.2l.08-.04a1.7 1.7 0 0 0 1.05-1.45v-.08l1.6-2.77.08.02a1.7 1.7 0 0 0 1.7-.35l.07-.06h3.2l.04.08a1.7 1.7 0 0 0 1.45 1.05h.08l2.77 1.6-.02.08a1.7 1.7 0 0 0 .35 1.7l.06.07v3.2Z'],
  adminAccount: ['M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2', 'M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z'],
  analytics: ['M3 3v18h18', 'm7 14 4-4 4 3 6-7'],
  reports: ['M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z', 'M14 2v6h6', 'M8 13h8', 'M8 17h8'],
  media: ['M3 4h18v16H3z', 'm3 15 5-5 4 4 3-3 6 6', 'M8.5 8.5h.01'],
  storefront: ['m3 10 9-7 9 7', 'M5 9v11h14V9', 'M9 20v-6h6v6'],
  siteContent: ['M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z', 'M14 2v6h6', 'M8 13h8', 'M8 17h8'],
  gstReports: ['M4 4h16v16H4z', 'M8 8h8', 'M8 12h8', 'M8 16h5'],
  reviews: ['M12 3 15 9l6 1-4.5 4.5L18 21l-6-3.2L6 21l1.5-6.5L3 10l6-1 3-6Z'],
}

function AdminNavIcon({ name }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {(ADMIN_NAV_ICON_PATHS[name] || ADMIN_NAV_ICON_PATHS.dashboard).map((path) => <path d={path} key={path} />)}
    </svg>
  )
}

function formatCurrency(value) {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(value || 0)
}

function formatCount(value) {
  return Number(value || 0).toLocaleString('en-IN')
}

function formatDate(value) {
  return new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(new Date(value))
}

function formatLabel(value) {
  return value.replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase())
}

function DashboardMetric({ label, value, note, tone = 'navy', unavailable = false }) {
  return (
    <article className={`admin-dashboard-metric tone-${tone}${unavailable ? ' is-unavailable' : ''}`}>
      <span>{label}</span>
      <strong>{value}</strong>
      {note && <small>{note}</small>}
    </article>
  )
}

function DashboardContent({ status, dashboard, errorMessage, onRetry, onNavigate, previewMode = false }) {
  if (status === 'loading') {
    return (
      <div className="admin-dashboard-loading" role="status" aria-label="Loading dashboard">
        <span className="admin-loading-line" />
        <div className="admin-stat-grid">{Array.from({ length: 4 }, (_, index) => <span className="admin-stat-skeleton" key={index} />)}</div>
        <div className="admin-dashboard-columns"><span className="admin-section-skeleton" /></div>
        <span className="admin-loading-caption">Loading your store overview…</span>
      </div>
    )
  }

  if (status === 'error') {
    return (
      <section className="admin-dashboard-error" role="alert">
        <span className="admin-error-icon" aria-hidden="true">!</span>
        <div><h2>Dashboard data couldn’t load</h2><p>{errorMessage || 'Please try again in a moment.'}</p></div>
        <button type="button" className="admin-button admin-button-primary" onClick={onRetry}>Try again</button>
      </section>
    )
  }

  const { summary, recentOrders, lowStockProducts } = dashboard
  const unavailable = 'Unavailable'
  const quickActions = [
    { label: 'Add product', path: '/admin/products/new', icon: '＋' },
    { label: 'View orders', path: '/admin/orders', icon: '▤' },
    { label: 'Manage inventory', path: '/admin/inventory', icon: '▥' },
    { label: 'Create coupon', path: '/admin/coupons/new', icon: '％' },
    { label: 'View GST reports', path: '/admin/reports/gst', icon: '₹' },
    { label: 'Manage store content', path: '/admin/settings', icon: '▧' },
  ]

  return (
    <div className="admin-dashboard">
      <section className="admin-dashboard-section" aria-labelledby="dashboard-today-title">
        <div className="admin-dashboard-section-heading">
          <div><p className="admin-eyebrow">SALES OVERVIEW</p><h2 id="dashboard-today-title">Today’s sales</h2></div>
          <span className="admin-dashboard-period">Gross sales use eligible orders placed today (UTC); refund adjustments aren’t available.</span>
        </div>
        <div className="admin-dashboard-metric-grid is-sales">
          <DashboardMetric
            label="Gross sales"
            value={typeof summary.todaysGrossSales !== 'number' || !Number.isFinite(summary.todaysGrossSales) ? unavailable : formatCurrency(summary.todaysGrossSales)}
            note={typeof summary.todaysGrossSales !== 'number' || !Number.isFinite(summary.todaysGrossSales) ? 'Not provided by the dashboard response' : 'Eligible product subtotal before discounts and shipping; tax-inclusive prices'}
            tone="blue"
            unavailable={typeof summary.todaysGrossSales !== 'number' || !Number.isFinite(summary.todaysGrossSales)}
          />
          <DashboardMetric label="Net sales" value={unavailable} note="Returns and completed refunds aren’t reconciled" tone="gold" unavailable />
          <DashboardMetric label="vs. previous day" value={unavailable} note="Comparison data isn’t provided" tone="navy" unavailable />
        </div>
      </section>

      <section className="admin-dashboard-section" aria-labelledby="dashboard-month-title">
        <div className="admin-dashboard-section-heading">
          <div><p className="admin-eyebrow">MONTHLY PERFORMANCE</p><h2 id="dashboard-month-title">Monthly sales</h2></div>
          <span className="admin-dashboard-period">No current or prior-month totals are available here.</span>
        </div>
        <div className="admin-dashboard-metric-grid is-sales">
          <DashboardMetric label="Current month" value={unavailable} note="Monthly total isn’t provided" tone="blue" unavailable />
          <DashboardMetric label="Previous month" value={unavailable} note="Monthly total isn’t provided" tone="gold" unavailable />
          <DashboardMetric label="Month-over-month" value={unavailable} note="Comparison data isn’t provided" tone="navy" unavailable />
        </div>
      </section>

      <section className="admin-dashboard-section" aria-labelledby="dashboard-orders-title">
        <div className="admin-dashboard-section-heading">
          <div><p className="admin-eyebrow">ORDER ACTIVITY</p><h2 id="dashboard-orders-title">Orders overview</h2></div>
          <button type="button" className="admin-inline-link admin-panel-action-link" onClick={() => onNavigate('/admin/orders')} disabled={previewMode}>View orders →</button>
        </div>
        <div className="admin-dashboard-metric-grid is-orders">
          <DashboardMetric label="Total orders" value={formatCount(summary.totalOrders)} note="All recorded orders" tone="navy" />
          <DashboardMetric label="Today’s orders" value={formatCount(summary.todaysOrders)} note="Orders created today" tone="blue" />
          <DashboardMetric label="Pending orders" value={formatCount(summary.pendingOrders)} note="Current pending status" tone="gold" />
          {[
            ['Confirmed', 'confirmed'],
            ['Processing', 'processing'],
            ['Shipped', 'shipped'],
            ['Delivered', 'delivered'],
            ['Cancelled', 'cancelled'],
            ['Return requests', 'returns'],
            ['Refund pending', 'refunds'],
          ].map(([label]) => <DashboardMetric key={label} label={label} value={unavailable} note="Status count not provided" unavailable />)}
        </div>
      </section>

      <section className="admin-dashboard-section" aria-labelledby="dashboard-metrics-title">
        <div className="admin-dashboard-section-heading">
          <div><p className="admin-eyebrow">STORE HEALTH</p><h2 id="dashboard-metrics-title">Important business metrics</h2></div>
        </div>
        <div className="admin-dashboard-metric-grid">
          <DashboardMetric label="Total products" value={formatCount(summary.totalProducts)} note="Catalog products" tone="blue" />
          <DashboardMetric label="Active products" value={formatCount(summary.activeProducts)} note="Currently active" tone="green" />
          <DashboardMetric label="Customers" value={formatCount(summary.totalCustomers)} note="Customer accounts" tone="navy" />
          <DashboardMetric label="Low-stock products" value={formatCount(summary.lowStockProducts)} note="At or below the existing threshold" tone="gold" />
          <DashboardMetric label="All-time recognized revenue" value={formatCurrency(summary.totalRevenue)} note="Non-cancelled paid orders + delivered COD; not refund-adjusted" tone="green" />
          <DashboardMetric label="Average order value" value={unavailable} note="Not provided by the dashboard response" unavailable />
          <DashboardMetric label="Out-of-stock total" value={unavailable} note="Total count isn’t provided" unavailable />
          <DashboardMetric label="GST collected" value={unavailable} note="Not provided by the dashboard response" unavailable />
          <DashboardMetric label="Pending payments" value={unavailable} note="Not provided by the dashboard response" unavailable />
        </div>
      </section>

      <section className="admin-dashboard-section" aria-labelledby="dashboard-chart-title">
        <div className="admin-dashboard-section-heading">
          <div><p className="admin-eyebrow">REVENUE TREND</p><h2 id="dashboard-chart-title">Sales analytics</h2></div>
          <button type="button" className="admin-inline-link admin-panel-action-link" onClick={() => onNavigate('/admin/analytics')} disabled={previewMode}>Open analytics →</button>
        </div>
        <div className="admin-dashboard-unavailable" role="status">
          <span className="admin-dashboard-unavailable-mark" aria-hidden="true">⌁</span>
          <strong>Chart data unavailable</strong>
          <p>The dashboard response does not include a sales time series. No chart values are inferred or generated here.</p>
        </div>
      </section>

      <section className="admin-dashboard-section admin-data-card admin-orders-card" aria-labelledby="dashboard-recent-orders-title">
        <div className="admin-section-heading">
          <div><p className="admin-eyebrow">LATEST ACTIVITY</p><h2 id="dashboard-recent-orders-title">Recent orders</h2></div>
          <div className="admin-section-actions"><span className="admin-section-count">{recentOrders.length} recent</span><button type="button" className="admin-inline-link admin-panel-action-link" onClick={() => onNavigate('/admin/orders')} disabled={previewMode}>View all orders →</button></div>
        </div>
        {recentOrders.length ? (
          <div className="admin-table-scroll">
            <table className="admin-orders-table admin-dashboard-recent-table">
              <thead><tr><th>Order</th><th>Customer</th><th>Date</th><th>Total</th><th>Payment</th><th>Status</th><th>Details</th></tr></thead>
              <tbody>{recentOrders.map((order) => (
                <tr key={order.id || order.orderNumber}>
                  <td data-label="Order"><button type="button" className="admin-dashboard-order-link" onClick={() => order.id && onNavigate(`/admin/orders/${encodeURIComponent(order.id)}`)} disabled={!order.id} aria-label={`View order ${order.orderNumber}`}>{order.orderNumber}</button></td>
                  <td data-label="Customer">{order.customerName}</td>
                  <td data-label="Date">{formatDate(order.createdAt)}</td>
                  <td data-label="Total" className="admin-order-total">{formatCurrency(order.total)}</td>
                  <td data-label="Payment"><span className={`admin-status-badge payment-${order.paymentStatus}`}>{formatLabel(order.paymentStatus)}</span></td>
                  <td data-label="Status"><span className={`admin-status-badge order-${order.status}`}>{formatLabel(order.status)}</span></td>
                  <td data-label="Details"><button type="button" className="admin-dashboard-order-details" onClick={() => order.id && onNavigate(`/admin/orders/${encodeURIComponent(order.id)}`)} disabled={!order.id || previewMode}>View details</button></td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        ) : (
          <div className="admin-empty-state">
            <span aria-hidden="true">▤</span><strong>No orders yet</strong><p>New customer orders will appear here.</p>
          </div>
        )}
      </section>

      <section className="admin-dashboard-section admin-data-card admin-stock-card" aria-labelledby="dashboard-inventory-title">
        <div className="admin-section-heading">
          <div><p className="admin-eyebrow">STOCK WATCH</p><h2 id="dashboard-inventory-title">Inventory alerts</h2></div>
          <span className="admin-section-count">{formatCount(summary.lowStockProducts)} low-stock (all products)</span>
        </div>
        {lowStockProducts.length ? (
          <ul className="admin-stock-list">
            {lowStockProducts.map((product) => (
              <li key={product.id}>
                <span className="admin-stock-product-icon" aria-hidden="true">◇</span>
                <span className="admin-stock-product-copy"><strong>{product.name}</strong><small>{product.status === 'out-of-stock' ? 'Out of stock' : 'Low stock'}</small></span>
                <span className={`admin-stock-count${product.status === 'out-of-stock' ? ' is-empty' : ''}`}>{formatCount(product.stock)}<small>left</small></span>
              </li>
            ))}
          </ul>
        ) : (
          <div className="admin-empty-state admin-stock-empty">
            <span aria-hidden="true">✓</span><strong>No low-stock products</strong><p>No products were returned in the dashboard’s low-stock list.</p>
          </div>
        )}
        <div className="admin-stock-footer"><p className="admin-stock-note">Threshold: 5 units or fewer; includes inactive products.</p><button type="button" className="admin-inline-link admin-panel-action-link" onClick={() => onNavigate('/admin/inventory')} disabled={previewMode}>Manage inventory →</button></div>
      </section>

      <section className="admin-dashboard-section" aria-labelledby="dashboard-alerts-title">
        <div className="admin-dashboard-section-heading">
          <div><p className="admin-eyebrow">ATTENTION</p><h2 id="dashboard-alerts-title">Business alerts</h2></div>
        </div>
        <div className="admin-dashboard-alert-list">
          <article className="admin-dashboard-alert">
            <span className="admin-dashboard-alert-icon is-amber" aria-hidden="true">◷</span>
            <div><strong>Pending orders</strong><p>{formatCount(summary.pendingOrders)} orders currently have pending status.</p></div>
            <button type="button" className="admin-inline-link admin-panel-action-link" onClick={() => onNavigate('/admin/orders')} disabled={previewMode}>Review orders</button>
          </article>
          <article className="admin-dashboard-alert">
            <span className="admin-dashboard-alert-icon is-blue" aria-hidden="true">◇</span>
            <div><strong>Low-stock products</strong><p>{formatCount(summary.lowStockProducts)} products meet the existing low-stock threshold.</p></div>
            <button type="button" className="admin-inline-link admin-panel-action-link" onClick={() => onNavigate('/admin/inventory')} disabled={previewMode}>Review inventory</button>
          </article>
          <DashboardMetric label="Payment, shipping, return, and refund alerts" value={unavailable} note="These counts are not included in the dashboard response" unavailable />
        </div>
      </section>

      <section className="admin-dashboard-section" aria-labelledby="dashboard-quick-actions-title">
        <div className="admin-dashboard-section-heading">
          <div><p className="admin-eyebrow">SHORTCUTS</p><h2 id="dashboard-quick-actions-title">Quick actions</h2></div>
        </div>
        <div className="admin-dashboard-quick-actions">
          {quickActions.map((action) => (
            <button type="button" className="admin-dashboard-quick-action" key={action.path} onClick={() => onNavigate(action.path)} disabled={previewMode}>
              <span aria-hidden="true">{action.icon}</span>{action.label}<span className="admin-dashboard-quick-arrow" aria-hidden="true">→</span>
            </button>
          ))}
        </div>
      </section>
    </div>
  )
}

export default function AdminPanel({ status, identity, errorMessage, dashboardStatus, dashboard, dashboardError, onRetryDashboard, onLogout, onCredentialsChanged, onOpenStore, path, onNavigate, previewMode = false }) {
  const { brand } = useBrand()
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const menuButtonRef = useRef(null)
  const sidebarRef = useRef(null)
  const page = resolveAdminPage(path)
  const productRoute = page.key === 'products' || page.key === 'addProduct'
  const categoryRoute = page.key === 'categories'
  const orderRoute = page.key === 'orders'
  const customerRoute = page.key === 'customers'
  const vendorApplicationsRoute = page.key === 'vendorApplications'
  const vendorPayoutsRoute = page.key === 'vendorPayouts'
  const payoutPolicyRoute = page.key === 'payoutPolicy'
  const couponRoute = page.key === 'coupons'
  const inventoryRoute = page.key === 'inventory'
  const reviewRoute = page.key === 'reviews'
  const settingsRoute = page.key === 'settings'
  const siteContentRoute = page.key === 'siteContent'
  const adminAccountRoute = page.key === 'adminAccount'
  const analyticsRoute = page.key === 'analytics'
  const gstReportsRoute = page.key === 'gstReports'
  const mediaRoute = page.key === 'media'
  const storefrontRoute = page.key === 'storefront'
  const shippingRoute = page.key === 'shipping'
  const paymentsRoute = page.key === 'payments'
  const productTaxonomyRoute = ['brands', 'tags', 'attributes'].includes(page.key)
  const attributeTermsRoute = /^\/admin\/attributes\/[^/]+\/terms$/.test(path)
  const editingProduct = /^\/admin\/products\/[^/]+\/edit$/.test(path)
  const editingCategory = /^\/admin\/categories\/[^/]+\/edit$/.test(path)
  const viewingOrder = /^\/admin\/orders\/[^/]+$/.test(path)
  const viewingCustomer = /^\/admin\/customers\/[^/]+$/.test(path)
  const editingCoupon = /^\/admin\/coupons\/[^/]+\/edit$/.test(path)
  const addingProduct = path === '/admin/products/new'
  const addingCategory = path === '/admin/categories/new'
  const addingCoupon = path === '/admin/coupons/new'
  const pageTitle = productRoute
    ? editingProduct ? 'Edit product' : addingProduct ? 'Add product' : page.title
    : categoryRoute ? editingCategory ? 'Edit category' : addingCategory ? 'Add category' : page.title
      : orderRoute ? viewingOrder ? 'Order details' : page.title
        : customerRoute ? viewingCustomer ? 'Customer details' : page.title
          : couponRoute ? editingCoupon ? 'Edit coupon' : addingCoupon ? 'Add coupon' : page.title
            : page.title
  useEffect(() => {
    if (!sidebarOpen) return undefined
    const sidebar = sidebarRef.current
    const menuButton = menuButtonRef.current
    const focusableSelector = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
    const getFocusable = () => [...(sidebar?.querySelectorAll(focusableSelector) || [])]
    const focusable = getFocusable()
    ;(focusable[0] || sidebar)?.focus()

    function handleSidebarKeyDown(event) {
      if (event.key === 'Escape') {
        event.preventDefault()
        setSidebarOpen(false)
        return
      }
      if (event.key !== 'Tab') return
      const currentFocusable = getFocusable()
      if (!currentFocusable.length) {
        event.preventDefault()
        sidebar?.focus()
        return
      }
      const first = currentFocusable[0]
      const last = currentFocusable[currentFocusable.length - 1]
      if (event.shiftKey && (document.activeElement === first || !sidebar.contains(document.activeElement))) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && (document.activeElement === last || !sidebar.contains(document.activeElement))) {
        event.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', handleSidebarKeyDown)
    return () => {
      document.removeEventListener('keydown', handleSidebarKeyDown)
      menuButton?.focus()
    }
  }, [sidebarOpen])

  if (status === 'loading') {
    return <main className="admin-gate"><p role="status">Verifying administrator access…</p></main>
  }

  if (status === 'denied' || status === 'error') {
    return (
      <main className="admin-gate">
        <section className="admin-access-card" role={status === 'denied' ? 'alert' : 'status'}>
          <BrandLogo logoUrl={brand.logoUrl} storeName={brand.storeName} variant="compact" />
          <p className="admin-eyebrow">UVS PRIME · ADMIN</p>
          <h1>{status === 'denied' ? 'Access denied' : 'Admin access unavailable'}</h1>
          <p>{status === 'denied'
            ? 'This account does not have administrator access.'
            : errorMessage || 'We could not verify administrator access. Please try again.'}</p>
          <div className="admin-gate-actions">
            <button type="button" className="admin-primary-button" onClick={onOpenStore}>Return to store</button>
            <button type="button" className="admin-secondary-button" onClick={onLogout}>Sign out</button>
          </div>
        </section>
      </main>
    )
  }

  return (
    <div className={`admin-app${previewMode ? ' is-preview' : ''}`}>
      {sidebarOpen && <button type="button" className="admin-sidebar-scrim" aria-label="Close navigation" onClick={() => setSidebarOpen(false)} />}
      <aside ref={sidebarRef} id="admin-sidebar" className={`admin-sidebar${sidebarOpen ? ' is-open' : ''}`} aria-label="Admin workspace navigation">
        {previewMode
          ? <div className="admin-brand admin-brand-preview"><BrandLogo logoUrl={brand.logoUrl} storeName={brand.storeName} variant="admin-sidebar" /><span className="admin-brand-preview-copy"><strong>DEMO PREVIEW</strong></span></div>
          : <a className="admin-brand" href="/" onClick={(event) => { event.preventDefault(); onOpenStore() }}>
              <BrandLogo logoUrl={brand.logoUrl} storeName={brand.storeName} variant="admin-sidebar" />
            </a>}
        <p className="admin-nav-label">WORKSPACE</p>
        <nav className="admin-navigation" aria-label="Admin navigation">
          {ADMIN_NAVIGATION.map((item) => (
            item.children
              ? <div className="admin-nav-group" key={item.key}>
                  <div className="admin-nav-group-label"><span className="admin-nav-icon"><AdminNavIcon name={item.key} /></span><span>{item.label}</span></div>
                  {item.children.map((child) => (
                    <button
                      className={`admin-nav-item admin-nav-child${page.key === child.key ? ' is-current' : ''}`}
                      type="button"
                      key={child.key}
                      aria-current={page.key === child.key ? 'page' : undefined}
                      disabled={previewMode}
                      onClick={() => { onNavigate(child.path); setSidebarOpen(false) }}
                    >
                      <span className="admin-nav-icon"><AdminNavIcon name={child.key} /></span>
                      <span>{child.label}</span>
                    </button>
                  ))}
                </div>
              : <button
                  className={`admin-nav-item${page.key === item.key ? ' is-current' : ''}`}
                  type="button"
                  key={item.key}
                  aria-current={page.key === item.key ? 'page' : undefined}
                  disabled={previewMode}
                  onClick={() => {
                    onNavigate(item.path)
                    setSidebarOpen(false)
                  }}
                >
                  <span className="admin-nav-icon"><AdminNavIcon name={item.key} /></span>
                  <span>{item.label}</span>
                </button>
          ))}
        </nav>
        <div className="admin-sidebar-bottom">
          <div className="admin-user-chip">
            <span className="admin-user-avatar">{identity.name.trim().charAt(0).toUpperCase()}</span>
            <span className="admin-user-copy"><strong>{identity.name}</strong><small>Administrator</small></span>
          </div>
          <button type="button" className="admin-signout" onClick={onLogout} disabled={previewMode}><span aria-hidden="true">↪</span> {previewMode ? 'Preview mode' : 'Sign out'}</button>
        </div>
      </aside>

      <div className="admin-main-column">
        {previewMode && <div className="admin-preview-banner" role="status"><strong>DEMO PREVIEW</strong><span>Fictional sample data only · Admin navigation and actions are disabled</span></div>}
        <header className="admin-topbar">
          <button ref={menuButtonRef} type="button" className="admin-menu-button" onClick={() => setSidebarOpen((open) => !open)} aria-label={previewMode ? (sidebarOpen ? 'Close preview navigation' : 'Open preview navigation; destinations are disabled') : (sidebarOpen ? 'Close admin navigation' : 'Open admin navigation')} aria-controls="admin-sidebar" aria-expanded={sidebarOpen}>☰</button>
          <div className="admin-breadcrumb"><span>Administration</span><span aria-hidden="true">/</span><strong>{pageTitle}</strong></div>
          <AdminGlobalSearch onNavigate={onNavigate} disabled={previewMode} />
          <div className="admin-topbar-actions">
            <span className="admin-secure-label"><span aria-hidden="true">●</span> Secure workspace</span>
          </div>
        </header>
        <main className="admin-content">
          {!attributeTermsRoute && <div className="admin-page-heading">
            <div><p className="admin-eyebrow">{page.eyebrow}</p><h1>{pageTitle}</h1><p>{page.key === 'products' ? 'Manage product details and storefront visibility.' : page.key === 'categories' ? 'Organise visible categories and their hierarchy.' : page.key === 'orders' ? 'Review customer orders, payment and delivery details.' : page.key === 'customers' ? 'Review customer profiles and their order history.' : page.key === 'coupons' ? 'Manage discount codes used by customer checkout.' : page.key === 'inventory' ? 'Monitor availability and update product stock.' : page.key === 'reviews' ? 'Review customer feedback and manage public visibility.' : page.key === 'settings' ? 'Manage supported shipping and checkout configuration.' : page.key === 'analytics' ? 'Explore store performance with reliable historical metrics.' : page.key === 'media' ? 'Preview and safely update product images.' : page.key === 'storefront' ? 'Manage homepage hero content and reuse existing store sections.' : page.description}</p></div>
            {page.key === 'dashboard' && <div className="admin-dashboard-actions"><span className="admin-dashboard-date">{previewMode ? 'DEMO DATE' : new Intl.DateTimeFormat('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }).format(new Date())}</span></div>}
          </div>}
          <Suspense fallback={<div className="admin-page-loading" role="status">Loading page…</div>}>
            {productRoute
              ? <AdminProducts path={path} onNavigate={onNavigate} />
              : categoryRoute
                ? <AdminCategories path={path} onNavigate={onNavigate} />
                : orderRoute
                  ? <AdminOrders path={path} onNavigate={onNavigate} />
                  : customerRoute
                    ? <AdminCustomers path={path} onNavigate={onNavigate} />
                    : couponRoute
                      ? <AdminCoupons path={path} onNavigate={onNavigate} />
                      : vendorApplicationsRoute
                        ? <VendorApplicationsReview />
                        : vendorPayoutsRoute
                          ? <VendorPayoutsReview />
                          : payoutPolicyRoute
                            ? <VendorPayoutPolicy />
                            : inventoryRoute
                            ? <AdminInventory onNavigate={onNavigate} />
                            : reviewRoute
                              ? <AdminReviews />
                              : settingsRoute || siteContentRoute
                                ? <AdminSettings onNavigate={onNavigate} focusSiteContent={siteContentRoute} />
                                : adminAccountRoute
                                  ? <AdminAccountSecurity identity={identity} onCredentialsChanged={onCredentialsChanged} />
                                  : analyticsRoute
                                    ? <AdminAnalytics />
                                    : mediaRoute
                                      ? <AdminMedia />
                                      : storefrontRoute
                                        ? <AdminStorefront onNavigate={onNavigate} />
                                        : gstReportsRoute
                                          ? <AdminGstReports />
                                          : productTaxonomyRoute
                                            ? <AdminProductTaxonomies type={page.key} path={path} onNavigate={onNavigate} />
                                            : page.key === 'dashboard'
                                              ? <DashboardContent status={dashboardStatus} dashboard={dashboard} errorMessage={dashboardError} onRetry={onRetryDashboard} onNavigate={onNavigate} previewMode={previewMode} />
                                              : shippingRoute
                                                ? <AdminShipping onNavigate={onNavigate} />
                                                : paymentsRoute
                                                  ? <AdminPayments onNavigate={onNavigate} />
                                                  : <section className="admin-route-not-found" role="status"><span className="admin-eyebrow">ADMINISTRATION</span><h2>Admin page not found</h2><p>The requested admin page does not exist.</p><button type="button" className="admin-product-button admin-product-button-primary" onClick={() => onNavigate('/admin')}>Return to dashboard</button></section>}
          </Suspense>
          <button type="button" className="admin-store-link" onClick={onOpenStore} disabled={previewMode}>{previewMode ? 'Preview only · no navigation' : '← Return to the storefront'}</button>
        </main>
      </div>
    </div>
  )
}
