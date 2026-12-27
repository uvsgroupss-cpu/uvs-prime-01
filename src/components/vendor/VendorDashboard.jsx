import { useEffect, useState } from 'react'
import { apiConfigured } from '../../api/client'
import { getVendorDashboardSummary } from '../../api/vendor-dashboard.api'
import './VendorProducts.css'
import './VendorOrders.css'

const PRICE_FORMATTER = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' })
const DATE_FORMATTER = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' })

export default function VendorDashboard({ currentUser, navigate }) {
  const [summary, setSummary] = useState(null)
  const [status, setStatus] = useState('loading')
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    if (!apiConfigured) return undefined
    let active = true
    getVendorDashboardSummary()
      .then((result) => {
        if (!active) return
        if (!Number.isInteger(result?.productCount)
          || !Number.isInteger(result.pendingOrderCount)
          || !Array.isArray(result.recentOrders)) {
          setError('The vendor service returned an invalid response.')
          setStatus('error')
          return
        }
        setSummary(result)
        setStatus('ready')
      })
      .catch((requestError) => {
        if (!active) return
        setError(requestError.message || 'Vendor access could not be verified.')
        setStatus('error')
      })
    return () => { active = false }
  }, [retry])

  return (
    <main className="vendor-workspace">
      <header className="vendor-workspace-header">
        <span className="vendor-workspace-eyebrow">UVS PRIME VENDOR PORTAL</span>
        <h1>Welcome{currentUser?.name ? `, ${currentUser.name}` : ''}</h1>
        <p>Manage your product listings and keep your vendor catalogue up to date.</p>
      </header>

      {!apiConfigured && <p className="vendor-workspace-error" role="alert">The vendor service is not connected right now.</p>}
      {status === 'loading' && apiConfigured && <p role="status">Verifying vendor access…</p>}
      {status === 'error' && apiConfigured && (
        <div className="vendor-workspace-error" role="alert">
          <p>{error}</p>
          <button type="button" className="vendor-workspace-button" onClick={() => setRetry((value) => value + 1)}>Try again</button>
          <button type="button" className="vendor-workspace-link" onClick={() => navigate('/vendor/apply')}>Vendor applications</button>
        </div>
      )}
      {status === 'ready' && (
        <>
          <section className="vendor-dashboard-metrics" aria-label="Vendor summary">
            <article><span>Product listings</span><strong>{summary.productCount}</strong><button type="button" onClick={() => navigate('/vendor/products')}>Manage products</button></article>
            <article><span>Low-stock products</span><strong>{summary.lowStockCount}</strong><button type="button" onClick={() => navigate('/vendor/inventory?stockStatus=low-stock')}>Review stock</button></article>
            <article><span>Out of stock</span><strong>{summary.outOfStockCount}</strong><button type="button" onClick={() => navigate('/vendor/inventory?stockStatus=out-of-stock')}>Manage inventory</button></article>
            <article><span>Pending orders</span><strong>{summary.pendingOrderCount}</strong><button type="button" onClick={() => navigate('/vendor/orders?status=PENDING')}>View orders</button></article>
          </section>
          <section className="vendor-dashboard-recent" aria-labelledby="vendor-dashboard-recent-title">
            <header><div><span className="vendor-workspace-eyebrow">LATEST ACTIVITY</span><h2 id="vendor-dashboard-recent-title">Recent vendor orders</h2></div><button type="button" className="vendor-workspace-link" onClick={() => navigate('/vendor/orders')}>All orders</button></header>
            {summary.recentOrders.length === 0
              ? <p role="status">Orders containing your products will appear here.</p>
              : <ul>{summary.recentOrders.map((order) => (
                <li key={order.id}>
                  <div><strong>{order.orderNumber}</strong><span>{DATE_FORMATTER.format(new Date(order.orderCreatedAt))} · {order.itemCount} units</span></div>
                  <span className={`vendor-order-status vendor-order-status-${order.status.toLowerCase()}`}>{order.status}</span>
                  <strong>{PRICE_FORMATTER.format(order.vendorTotal)}</strong>
                  <button type="button" className="vendor-workspace-link" onClick={() => navigate(`/vendor/orders/${encodeURIComponent(order.id)}`)}>View</button>
                </li>
              ))}</ul>}
          </section>
          <div className="vendor-workspace-summary-actions">
            <button type="button" className="vendor-workspace-link" onClick={() => navigate('/vendor/finance')}>View earnings</button>
            <button type="button" className="vendor-workspace-link" onClick={() => navigate('/vendor/profile')}>Store profile</button>
            <button type="button" className="vendor-workspace-link" onClick={() => navigate('/vendor/reports')}>Reports</button>
          </div>
        </>
      )}
    </main>
  )
}
