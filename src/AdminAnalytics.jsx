import { useEffect, useState } from 'react'
import { getAdminAnalytics } from './api/admin.api'
import { buildAnalyticsCsv } from './admin-analytics-export'
import './AdminAnalytics.css'

const RANGE_OPTIONS = [
  ['today', 'Today'],
  ['7d', 'Last 7 days'],
  ['30d', 'Last 30 days'],
  ['month', 'This month'],
  ['custom', 'Custom range'],
]

function currency(value) {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(Number(value || 0))
}

function number(value) {
  return Number(value || 0).toLocaleString('en-IN')
}

function label(value) {
  return value.replaceAll('_', ' ').replace(/\b\w/g, (character) => character.toUpperCase())
}

function MetricCard({ title, value, caption, tone }) {
  return (
    <article className="admin-analytics-metric">
      <span className={`admin-analytics-metric-mark is-${tone}`} aria-hidden="true" />
      <div><span>{title}</span><strong>{value}</strong>{caption && <small>{caption}</small>}</div>
    </article>
  )
}

function TrendChart({ points }) {
  const width = 840
  const height = 278
  const left = 54
  const right = 48
  const top = 18
  const bottom = 39
  const plotWidth = width - left - right
  const plotHeight = height - top - bottom
  const maxRevenue = Math.max(1, ...points.map((point) => point.revenue))
  const maxOrders = Math.max(1, ...points.map((point) => point.orders))
  const step = plotWidth / Math.max(points.length, 1)
  const barWidth = Math.max(1, step * 0.58)
  const orderPoints = points.map((point, index) => {
    const x = left + index * step + step / 2
    const y = top + plotHeight - point.orders / maxOrders * plotHeight
    return `${x},${y}`
  }).join(' ')
  const labelStep = Math.max(1, Math.ceil(points.length / 6))

  return (
    <div className="admin-analytics-chart-scroll">
      <svg className="admin-analytics-chart" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Daily recognized revenue and order count">
        <title>Revenue and orders by day</title>
        {[0, 1, 2, 3].map((line) => {
          const y = top + plotHeight * line / 3
          const amount = Math.round(maxRevenue * (1 - line / 3))
          const orderCount = Math.round(maxOrders * (1 - line / 3))
          return <g key={line}><line x1={left} x2={width - right} y1={y} y2={y} className="admin-analytics-gridline" /><text x={left - 8} y={y + 4} textAnchor="end" className="admin-analytics-axis-label">{currency(amount)}</text><text x={width - right + 8} y={y + 4} className="admin-analytics-axis-label">{number(orderCount)}</text></g>
        })}
        {points.map((point, index) => {
          const x = left + index * step + (step - barWidth) / 2
          const barHeight = point.revenue / maxRevenue * plotHeight
          const date = new Date(`${point.date}T00:00:00.000Z`)
          return (
            <g key={point.date}>
              <rect x={x} y={top + plotHeight - barHeight} width={barWidth} height={barHeight} rx="2" className="admin-analytics-revenue-bar">
                <title>{`${point.date}: ${currency(point.revenue)} recognized revenue, ${number(point.orders)} orders`}</title>
              </rect>
              {(index % labelStep === 0 || index === points.length - 1) && <text x={left + index * step + step / 2} y={height - 11} textAnchor="middle" className="admin-analytics-axis-label">{new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(date)}</text>}
            </g>
          )
        })}
        {points.length > 1 && <polyline points={orderPoints} className="admin-analytics-order-line" />}
        {points.length === 1 && <circle cx={left + step / 2} cy={top + plotHeight - points[0].orders / maxOrders * plotHeight} r="4" className="admin-analytics-order-dot" />}
      </svg>
    </div>
  )
}

function AdminAnalytics() {
  const [range, setRange] = useState('7d')
  const [customDates, setCustomDates] = useState({ from: '', to: '' })
  const [query, setQuery] = useState({ range: '7d' })
  const [data, setData] = useState(null)
  const [status, setStatus] = useState('loading')
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    let active = true
    const params = new URLSearchParams(query)
    getAdminAnalytics(params)
      .then((result) => {
        if (!active) return
        setData(result)
        setStatus('ready')
      })
      .catch((requestError) => {
        if (!active) return
        setError(requestError.message)
        setStatus('error')
      })
    return () => { active = false }
  }, [query, retry])

  function selectRange(event) {
    const selected = event.target.value
    setRange(selected)
    setError('')
    if (selected !== 'custom') {
      setStatus('loading')
      setQuery({ range: selected })
    }
  }

  function applyCustomRange(event) {
    event.preventDefault()
    setError('')
    setStatus('loading')
    setQuery({ range: 'custom', from: customDates.from, to: customDates.to })
  }

  function retryLoading() {
    setError('')
    setStatus('loading')
    setRetry((value) => value + 1)
  }

  function downloadAnalytics() {
    const csv = buildAnalyticsCsv(data)
    const objectUrl = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = objectUrl
    link.download = `uvs-prime-analytics-${data.period.startDate}-to-${data.period.endDate}.csv`
    document.body.append(link)
    link.click()
    link.remove()
    URL.revokeObjectURL(objectUrl)
  }

  if (status === 'loading' && !data) {
    return <div className="admin-analytics-feedback" role="status"><span className="admin-product-spinner" />Loading store analytics…</div>
  }

  if (status === 'error' && !data) {
    return <section className="admin-analytics-feedback is-error" role="alert"><strong>Analytics couldn’t load</strong><p>{error}</p><button type="button" className="admin-product-button admin-product-button-muted" onClick={retryLoading}>Try again</button></section>
  }

  if (!data) return null
  const { summary, inventory, orderStatuses, products, trend, period, categories } = data
  const grossSalesAvailable = typeof summary.grossSales === 'number' && Number.isFinite(summary.grossSales)
  const summaryCards = [
    { title: 'Recognized revenue', value: currency(summary.revenue), caption: `${number(summary.revenueOrders)} revenue-eligible orders`, tone: 'green' },
    { title: 'Gross sales (product subtotal)', value: grossSalesAvailable ? currency(summary.grossSales) : 'Unavailable', caption: grossSalesAvailable ? 'Eligible orders; before discount and shipping; tax-inclusive' : 'Not provided by the analytics response', tone: 'navy' },
    { title: 'Orders placed', value: number(summary.totalOrders), caption: `${number(summary.cancelledOrders)} cancelled`, tone: 'blue' },
    { title: 'Average order value', value: summary.revenueOrders ? currency(summary.averageOrderValue) : 'Unavailable', caption: summary.revenueOrders ? 'Recognized revenue ÷ revenue-eligible orders' : 'No revenue-eligible orders in this period', tone: 'gold' },
    { title: 'Products sold', value: number(summary.productsSold), caption: 'From paid or delivered orders', tone: 'navy' },
    { title: 'New customers', value: number(summary.newCustomers), caption: 'Registered in this date range', tone: 'blue' },
    { title: 'Customers with orders', value: number(summary.customersWithOrders), caption: `${number(summary.repeatCustomers)} ordered more than once`, tone: 'violet' },
  ]

  return (
    <section className={`admin-analytics${status === 'loading' ? ' is-refreshing' : ''}`}>
      <div className="admin-analytics-toolbar">
        <label className="admin-analytics-range">
          <span>Date range</span>
          <select value={range} onChange={selectRange}>
            {RANGE_OPTIONS.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
          </select>
        </label>
        {range === 'custom' && (
          <form className="admin-analytics-custom" onSubmit={applyCustomRange}>
            <label><span>From</span><input required type="date" value={customDates.from} max={customDates.to || new Date().toISOString().slice(0, 10)} onChange={(event) => setCustomDates((current) => ({ ...current, from: event.target.value }))} /></label>
            <label><span>To</span><input required type="date" value={customDates.to} min={customDates.from || undefined} max={new Date().toISOString().slice(0, 10)} onChange={(event) => setCustomDates((current) => ({ ...current, to: event.target.value }))} /></label>
            <button type="submit" className="admin-product-button admin-product-button-primary">Apply dates</button>
          </form>
        )}
        <button type="button" className="admin-product-button admin-product-button-muted admin-analytics-export" onClick={downloadAnalytics} disabled={status === 'loading'} aria-label={`Download analytics CSV for ${period.startDate} through ${period.endDate} UTC`}>Download CSV</button>
        <span className="admin-analytics-period">Orders placed: {period.startDate} – {period.endDate} · UTC</span>
      </div>

      {error && <div className="admin-analytics-inline-error" role="alert"><span>{error} Showing the last successfully loaded period: {period.startDate} – {period.endDate} UTC.</span><button type="button" className="admin-product-button admin-product-button-muted" onClick={retryLoading}>Try again</button></div>}
      <div className="admin-analytics-metric-grid">
        {summaryCards.map((card) => <MetricCard key={card.title} {...card} />)}
      </div>

      <article className="admin-analytics-panel">
        <header className="admin-analytics-panel-heading">
          <div><p className="admin-eyebrow">PERIOD PERFORMANCE</p><h2>Revenue & order trend</h2></div>
          <div className="admin-analytics-legend"><span><i className="is-revenue" />Recognized revenue (left axis)</span><span><i className="is-orders" />Orders placed (right axis)</span></div>
        </header>
        {summary.totalOrders ? <TrendChart points={trend} /> : <div className="admin-analytics-empty"><strong>No orders in this period</strong><p>Try a wider date range to see store activity.</p></div>}
      </article>

      <div className="admin-analytics-columns">
        <article className="admin-analytics-panel">
          <header className="admin-analytics-panel-heading"><div><p className="admin-eyebrow">BEST SELLERS</p><h2>Top products</h2></div></header>
          {products.length ? (
            <div className="admin-analytics-table-scroll"><table className="admin-analytics-table">
              <thead><tr><th>Product snapshot</th><th>Units</th><th>Item sales</th></tr></thead>
              <tbody>{products.map((product) => <tr key={product.id}><td><strong>{product.name}</strong></td><td>{number(product.units)}</td><td>{currency(product.revenue)}</td></tr>)}</tbody>
            </table></div>
          ) : <div className="admin-analytics-empty"><strong>No recognized product sales</strong><p>Sales appear after payment or COD delivery is confirmed.</p></div>}
          <p className="admin-analytics-note">Item sales are line totals on eligible orders, before order-level discounts, shipping, or return/refund adjustments.</p>
          {!categories.available && <p className="admin-analytics-note">Category rankings are omitted because order items do not preserve the category assigned at purchase.</p>}
        </article>

        <article className="admin-analytics-panel">
          <header className="admin-analytics-panel-heading"><div><p className="admin-eyebrow">ORDER LIFECYCLE</p><h2>Orders by status</h2></div></header>
          {orderStatuses.length ? <ul className="admin-analytics-status-list">{orderStatuses.map((item) => <li key={item.status}><span>{label(item.status)}</span><strong>{number(item.count)}</strong></li>)}</ul> : <div className="admin-analytics-empty"><strong>No orders in this period</strong></div>}
        </article>
      </div>

      <div className="admin-analytics-columns">
        <article className="admin-analytics-panel">
          <header className="admin-analytics-panel-heading"><div><p className="admin-eyebrow">PAYMENTS</p><h2>Payment summary</h2></div></header>
          <dl className="admin-analytics-detail-grid">
            <div><dt>Paid orders</dt><dd>{number(summary.paidOrders)}</dd></div>
            <div><dt>Online orders</dt><dd>{number(summary.onlineOrders)}</dd></div>
            <div><dt>COD orders</dt><dd>{number(summary.codOrders)}</dd></div>
            <div><dt>Paid amount</dt><dd>{currency(summary.paidAmount)}</dd></div>
            <div><dt>Pending amount</dt><dd>{currency(summary.pendingAmount)}</dd></div>
            <div><dt>Orders with failed payment status</dt><dd>{number(summary.failedPayments)}</dd></div>
          </dl>
          <p className="admin-analytics-note">Orders are grouped by creation date (UTC). Recognized revenue sums order totals for non-cancelled paid orders and delivered COD orders; delivered COD is counted without separate cash-settlement evidence. Totals include shipping and are not adjusted for refunds or returns. Average order value is recognized revenue divided by revenue-eligible orders. Paid amount includes non-cancelled orders with paid status; pending excludes delivered COD orders. Failed payment status counts orders, not individual payment attempts.</p>
        </article>

        <article className="admin-analytics-panel">
          <header className="admin-analytics-panel-heading"><div><p className="admin-eyebrow">PROMOTIONS</p><h2>Coupon performance</h2></div></header>
          <dl className="admin-analytics-detail-grid">
            <div><dt>Orders with a coupon</dt><dd>{number(summary.couponOrders)}</dd></div>
            <div><dt>Discount applied</dt><dd>{currency(summary.couponDiscount)}</dd></div>
            <div className="is-wide"><dt>Most used coupon</dt><dd>{summary.mostUsedCoupon ? `${summary.mostUsedCoupon.code} · ${number(summary.mostUsedCoupon.orders)} orders` : 'No coupon use'}</dd></div>
          </dl>
          <p className="admin-analytics-note">Coupon totals include non-cancelled orders regardless of payment status in the selected order-created period; records are read-only.</p>
        </article>
      </div>

      <article className="admin-analytics-panel">
        <header className="admin-analytics-panel-heading"><div><p className="admin-eyebrow">CURRENT CATALOGUE</p><h2>Inventory health</h2></div><span className="admin-analytics-threshold">Low stock: {inventory.lowStockThreshold} units or fewer</span></header>
        <div className="admin-analytics-inventory-grid">
          <MetricCard title="Active products" value={number(inventory.activeProducts)} tone="blue" />
          <MetricCard title="In stock" value={number(inventory.inStockProducts)} tone="green" />
          <MetricCard title="Low stock" value={number(inventory.lowStockProducts)} tone="gold" />
          <MetricCard title="Out of stock" value={number(inventory.outOfStockProducts)} tone="red" />
        </div>
      </article>
    </section>
  )
}

export default AdminAnalytics
