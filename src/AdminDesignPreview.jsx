import { useState } from 'react'
import BrandLogo from './BrandLogo'
import './AdminDesignPreview.css'

const RANGE_OPTIONS = ['Today', '7 Days', '30 Days', 'Monthly', 'Yearly']

const DEMO_CHART_DATA = {
  Today: [18, 24, 21, 34, 29, 42, 38, 51, 45, 59, 54, 72],
  '7 Days': [32, 48, 41, 63, 56, 76, 68],
  '30 Days': [28, 36, 31, 48, 44, 58, 52, 69, 61, 77, 72, 86],
  Monthly: [39, 48, 44, 62, 57, 72, 68, 84, 76, 92, 87, 100],
  Yearly: [25, 32, 29, 41, 38, 49, 45, 61, 55, 70, 65, 82],
}

const RECENT_ORDERS = [
  { id: 'DEMO-24081', customer: 'Aarav Sharma', date: '30 Oct 2026', products: 'Cotton T-shirt · 2 items', amount: 2498, method: 'Prepaid', payment: 'Paid', status: 'Processing' },
  { id: 'DEMO-24080', customer: 'Diya Patel', date: '30 Oct 2026', products: 'Ceramic mug · 1 item', amount: 899, method: 'COD', payment: 'Pending', status: 'Pending' },
  { id: 'DEMO-24079', customer: 'Ishaan Rao', date: '29 Oct 2026', products: 'Canvas tote · 1 item', amount: 1299, method: 'Prepaid', payment: 'Paid', status: 'Shipped' },
  { id: 'DEMO-24078', customer: 'Meera Nair', date: '29 Oct 2026', products: 'Gift set · 3 items', amount: 3499, method: 'COD', payment: 'Pending', status: 'Delivered' },
]

const INVENTORY_ALERTS = [
  { name: 'Classic Cotton T-shirt', sku: 'DEMO-TS-014', quantity: 3, status: 'Low stock' },
  { name: 'Everyday Canvas Tote', sku: 'DEMO-BG-006', quantity: 1, status: 'Low stock' },
  { name: 'Minimal Ceramic Mug', sku: 'DEMO-MG-002', quantity: 0, status: 'Out of stock' },
]

const QUICK_ACTIONS = [
  'Add Product',
  'View Orders',
  'Manage Inventory',
  'Create Coupon',
  'GST Reports',
  'Store Content',
]

const NAV_ITEMS = [
  ['Overview', 'Dashboard'],
  ['Catalog', 'Products', 'Categories', 'Brands', 'Inventory', 'Media'],
  ['Orders', 'All Orders', 'Returns & Refunds', 'Shipping & Tracking'],
  ['Customers', 'Customers', 'Reviews'],
  ['Finance', 'Payments', 'GST Reports', 'Analytics'],
  ['Store', 'Storefront', 'Content Management', 'Settings'],
]

function currency(value) {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(value)
}

function MetricCard({ label, value, note, tone = 'navy' }) {
  return (
    <article className={`preview-metric is-${tone}`}>
      <span>{label}</span>
      <strong>{value}</strong>
      {note && <small>{note}</small>}
    </article>
  )
}

function SectionHeading({ eyebrow, title, aside }) {
  return (
    <div className="preview-section-heading">
      <div>
        <p>{eyebrow}</p>
        <h2>{title}</h2>
      </div>
      {aside}
    </div>
  )
}

function SalesChart({ range }) {
  const values = DEMO_CHART_DATA[range]
  const width = 760
  const height = 240
  const left = 72
  const right = 18
  const top = 14
  const bottom = 30
  const plotWidth = width - left - right
  const plotHeight = height - top - bottom
  const max = Math.max(...values)
  const step = plotWidth / values.length
  const points = values.map((value, index) => {
    const x = left + index * step + step / 2
    const y = top + plotHeight - (value / max) * plotHeight
    return `${x},${y}`
  }).join(' ')

  return (
    <svg className="preview-chart" viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`${range} fictional demo sales trend`}>
      <title>{range} demo sales trend — fictional values</title>
      {[0, 1, 2, 3].map((line) => {
        const y = top + plotHeight * line / 3
        const amount = Math.round(max * (1 - line / 3) * 1000)
        return (
          <g key={line}>
            <line x1={left} x2={width - right} y1={y} y2={y} className="preview-chart-gridline" />
            <text x={left - 8} y={y + 3} textAnchor="end" className="preview-chart-label">{currency(amount)}</text>
          </g>
        )
      })}
      <polygon points={`${left},${top + plotHeight} ${points} ${width - right},${top + plotHeight}`} className="preview-chart-area" />
      <polyline points={points} className="preview-chart-line" />
      {values.map((value, index) => {
        const x = left + index * step + step / 2
        const y = top + plotHeight - (value / max) * plotHeight
        return <circle key={`${range}-${index}`} cx={x} cy={y} r="3.5" className="preview-chart-dot"><title>{`Demo point ${index + 1}: ${currency(value * 1000)} fictional sales`}</title></circle>
      })}
      <text x={left} y={height - 7} className="preview-chart-label">{range === 'Today' ? '12 AM' : range === 'Yearly' ? 'JAN' : 'START'}</text>
      <text x={width - right} y={height - 7} textAnchor="end" className="preview-chart-label">{range === 'Today' ? '11 PM' : range === 'Yearly' ? 'DEC' : 'END'}</text>
    </svg>
  )
}

function StatusBadge({ children }) {
  const tone = children.toLowerCase().replaceAll(' ', '-')
  return <span className={`preview-badge is-${tone}`}>{children}</span>
}

export default function AdminDesignPreview() {
  const [chartRange, setChartRange] = useState('7 Days')

  return (
    <div className="admin-preview">
      <aside className="preview-sidebar" aria-label="Demo navigation">
        <div className="preview-brand">
          <BrandLogo variant="admin-sidebar" />
          <span className="preview-brand-caption">ADMIN PREVIEW</span>
        </div>
        <p className="preview-nav-title">WORKSPACE · DEMO</p>
        <nav className="preview-nav">
          {NAV_ITEMS.map(([group, ...items]) => (
            <section className="preview-nav-group" key={group}>
              <p>{group}</p>
              {items.map((item) => (
                <span className={`preview-nav-item${item === 'Dashboard' ? ' is-active' : ''}`} key={`${group}-${item}`}>
                  {item === 'Dashboard' && <span className="preview-nav-indicator" aria-hidden="true" />}
                  {item}
                </span>
              ))}
            </section>
          ))}
        </nav>
        <div className="preview-user">
          <span className="preview-avatar">D</span>
          <span><strong>Demo Administrator</strong><small>Preview account · fictional</small></span>
        </div>
      </aside>

      <div className="preview-main">
        <div className="preview-notice" role="status">
          <strong>DEMO DATA — NOT REAL SALES</strong>
          <span>All figures, orders, customers, and inventory below are fictional examples.</span>
        </div>
        <header className="preview-topbar">
          <div className="preview-breadcrumb"><span>Administration</span><span aria-hidden="true">/</span><strong>Sales Dashboard</strong></div>
          <span className="preview-admin-chip"><span aria-hidden="true">●</span> Demo preview only</span>
        </header>

        <main className="preview-content">
          <div className="preview-page-heading">
            <div><p>STORE OVERVIEW · DEMO</p><h1>Sales Dashboard</h1><span>Fictional dashboard data for design preview only.</span></div>
            <span className="preview-date-chip">DEMO DATE · 30 OCT 2026</span>
          </div>

          <section className="preview-section" aria-labelledby="preview-sales-title">
            <SectionHeading eyebrow="PERFORMANCE SNAPSHOT" title="Sales Overview" aside={<span className="preview-period">Fictional sample period</span>} />
            <div className="preview-grid preview-grid-sales">
              <MetricCard label="Today’s Sales" value={currency(28450)} note="Demo · 30 Oct" tone="blue" />
              <MetricCard label="Yesterday’s Sales" value={currency(26180)} note="Demo · 29 Oct" tone="navy" />
              <MetricCard label="Monthly Sales" value={currency(684320)} note="Demo · October" tone="gold" />
              <MetricCard label="Previous Month Sales" value={currency(612450)} note="Demo · September" tone="navy" />
              <MetricCard label="Monthly Sales Growth" value="+11.7%" note="Versus previous month · demo" tone="green" />
              <MetricCard label="Total Revenue" value={currency(4287350)} note="Fictional all-time total" tone="gold" />
            </div>
          </section>

          <section className="preview-section" aria-labelledby="preview-breakdown-title">
            <SectionHeading eyebrow="PAYMENT MIX · DEMO" title="Sales Breakdown" />
            <div className="preview-grid preview-grid-breakdown">
              <MetricCard label="Prepaid Sales" value={currency(19450)} note="Today · demo" tone="blue" />
              <MetricCard label="COD Sales" value={currency(9000)} note="Today · demo" tone="gold" />
              <MetricCard label="Paid Orders" value="18" note="Demo count" tone="green" />
              <MetricCard label="Delivered COD Orders" value="7" note="Demo count" tone="navy" />
              <MetricCard label="Pending Payments" value="4" note="Demo count" tone="amber" />
            </div>
          </section>

          <section className="preview-section" aria-labelledby="preview-orders-title">
            <SectionHeading eyebrow="ORDER ACTIVITY · DEMO" title="Orders Overview" />
            <div className="preview-grid preview-grid-orders">
              {[
                ['Total Orders', '1,284', 'navy'],
                ['New Orders', '24', 'blue'],
                ['Pending', '18', 'amber'],
                ['Processing', '32', 'blue'],
                ['Shipped', '46', 'blue'],
                ['Delivered', '1,102', 'green'],
                ['Cancelled', '38', 'red'],
                ['Return Requests', '9', 'gold'],
                ['Refund Pending', '5', 'amber'],
              ].map(([label, value, tone]) => <MetricCard key={label} label={label} value={value} tone={tone} />)}
            </div>
          </section>

          <section className="preview-section" aria-labelledby="preview-metrics-title">
            <SectionHeading eyebrow="STORE HEALTH · DEMO" title="Business Metrics" />
            <div className="preview-grid preview-grid-metrics">
              <MetricCard label="Total Products" value="486" note="Demo catalog" tone="blue" />
              <MetricCard label="Active Products" value="452" note="Demo catalog" tone="green" />
              <MetricCard label="Total Customers" value="3,842" note="Demo accounts" tone="navy" />
              <MetricCard label="Average Order Value" value={currency(3340)} note="Fictional demo value" tone="gold" />
              <MetricCard label="Low Stock" value="12" note="Demo products" tone="amber" />
              <MetricCard label="Out of Stock" value="4" note="Demo products" tone="red" />
              <MetricCard label="Demo GST Summary" value={currency(104620)} note="Illustrative demo total · not a tax report" tone="gold" />
            </div>
          </section>

          <section className="preview-section preview-chart-panel" aria-labelledby="preview-chart-title">
            <SectionHeading eyebrow="SALES TREND · DEMO DATA" title="Sales Analytics" aside={<span className="preview-chart-note">Illustrative values only</span>} />
            <div className="preview-chart-toolbar" role="group" aria-label="Demo chart range">
              {RANGE_OPTIONS.map((range) => (
                <button type="button" className={chartRange === range ? 'is-selected' : ''} aria-pressed={chartRange === range} onClick={() => setChartRange(range)} key={range}>{range}</button>
              ))}
            </div>
            <SalesChart range={chartRange} />
            <div className="preview-chart-legend"><span aria-hidden="true" /> Fictional demo sales trend</div>
          </section>

          <section className="preview-section preview-panel" aria-labelledby="preview-recent-title">
            <SectionHeading eyebrow="LATEST ACTIVITY · DEMO" title="Recent Orders" aside={<span className="preview-record-count">4 demo orders</span>} />
            <div className="preview-table-wrap">
              <table className="preview-orders-table">
                <thead><tr><th>Order ID</th><th>Customer</th><th>Date</th><th>Products</th><th>Amount</th><th>Payment method</th><th>Payment status</th><th>Order status</th></tr></thead>
                <tbody>{RECENT_ORDERS.map((order) => (
                  <tr key={order.id}>
                    <td data-label="Order ID"><strong>{order.id}</strong></td>
                    <td data-label="Customer">{order.customer}</td>
                    <td data-label="Date">{order.date}</td>
                    <td data-label="Products">{order.products}</td>
                    <td data-label="Amount" className="preview-amount">{currency(order.amount)}</td>
                    <td data-label="Payment method">{order.method}</td>
                    <td data-label="Payment status"><StatusBadge>{order.payment}</StatusBadge></td>
                    <td data-label="Order status"><StatusBadge>{order.status}</StatusBadge></td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          </section>

          <section className="preview-section preview-panel" aria-labelledby="preview-inventory-title">
            <SectionHeading eyebrow="STOCK WATCH · DEMO" title="Inventory Alerts" aside={<span className="preview-record-count">3 demo items</span>} />
            <div className="preview-table-wrap">
              <table className="preview-inventory-table">
                <thead><tr><th>Product</th><th>SKU</th><th>Stock status</th><th>Available quantity</th></tr></thead>
                <tbody>{INVENTORY_ALERTS.map((item) => (
                  <tr key={item.sku}>
                    <td data-label="Product">{item.name}</td>
                    <td data-label="SKU"><strong>{item.sku}</strong></td>
                    <td data-label="Stock status"><StatusBadge>{item.status}</StatusBadge></td>
                    <td data-label="Available quantity">{item.quantity}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          </section>

          <section className="preview-section" aria-labelledby="preview-alerts-title">
            <SectionHeading eyebrow="ATTENTION · DEMO" title="Business Alerts" />
            <div className="preview-grid preview-grid-alerts">
              {[
                ['Pending orders', '18 orders need review', 'is-amber'],
                ['Payment issues', '4 demo payments pending', 'is-red'],
                ['Return requests', '9 demo requests awaiting review', 'is-blue'],
                ['Refund reviews', '5 demo reviews awaiting action', 'is-gold'],
                ['Inventory alerts', '16 demo products need attention', 'is-amber'],
              ].map(([label, detail, tone]) => (
                <article className={`preview-alert ${tone}`} key={label}><span aria-hidden="true">!</span><div><strong>{label}</strong><p>{detail}</p></div><span className="preview-alert-tag">DEMO</span></article>
              ))}
            </div>
          </section>

          <section className="preview-section" aria-labelledby="preview-actions-title">
            <SectionHeading eyebrow="PREVIEW ONLY · NO ACTIONS" title="Quick Actions" />
            <div className="preview-grid preview-grid-actions">
              {QUICK_ACTIONS.map((action) => <button type="button" className="preview-action" disabled title="Disabled in demo preview" key={action}><span aria-hidden="true">↗</span>{action}<small>Preview only</small></button>)}
            </div>
          </section>
          <footer className="preview-footer">DEMO DATA — NOT REAL SALES · No real records, APIs, or administrative actions are used in this preview.</footer>
        </main>
      </div>
    </div>
  )
}
