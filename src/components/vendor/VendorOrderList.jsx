import { useEffect, useState } from 'react'
import { apiConfigured } from '../../api/client'
import { getVendorOrders } from '../../api/vendor-orders.api'
import './VendorOrders.css'

const PAGE_SIZE = 20
const PRICE_FORMATTER = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' })
const DATE_FORMATTER = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' })

function formatDate(value) {
  const date = value ? new Date(value) : null
  return date && !Number.isNaN(date.getTime()) ? DATE_FORMATTER.format(date) : 'Not available'
}

export default function VendorOrderList({ navigate, locationSearch = '' }) {
  const [orders, setOrders] = useState([])
  const [pagination, setPagination] = useState({ page: 1, pages: 0, total: 0 })
  const [page, setPage] = useState(1)
  const [filters, setFilters] = useState(() => ({
    status: ['PENDING', 'PROCESSING', 'SHIPPED', 'DELIVERED'].includes(new URLSearchParams(locationSearch).get('status'))
      ? new URLSearchParams(locationSearch).get('status')
      : '',
    q: '',
  }))
  const [submittedFilters, setSubmittedFilters] = useState(() => ({
    status: ['PENDING', 'PROCESSING', 'SHIPPED', 'DELIVERED'].includes(new URLSearchParams(locationSearch).get('status'))
      ? new URLSearchParams(locationSearch).get('status')
      : '',
    q: '',
  }))
  const [reload, setReload] = useState(0)
  const [status, setStatus] = useState('loading')
  const [error, setError] = useState('')

  useEffect(() => {
    if (!apiConfigured) return undefined
    let active = true
    getVendorOrders({ page, limit: PAGE_SIZE, ...submittedFilters })
      .then((result) => {
        if (!active) return
        if (!Array.isArray(result?.items) || !result.pagination) {
          setError('The vendor order service returned an invalid response.')
          setStatus('error')
          return
        }
        setOrders(result.items)
        setPagination(result.pagination)
        setStatus('ready')
      })
      .catch((requestError) => {
        if (!active) return
        setError(requestError.message || 'Vendor orders could not be loaded.')
        setStatus('error')
      })
    return () => { active = false }
  }, [page, reload, submittedFilters])

  function reloadOrders() {
    setError('')
    setStatus('loading')
    setReload((current) => current + 1)
  }

  function changePage(nextPage) {
    setError('')
    setStatus('loading')
    setPage(nextPage)
  }

  function applyFilters(event) {
    event.preventDefault()
    setPage(1)
    setStatus('loading')
    setError('')
    setSubmittedFilters(filters)
  }

  if (!apiConfigured) {
    return <main className="vendor-workspace"><p className="vendor-workspace-error" role="alert">The vendor service is not connected right now.</p></main>
  }

  return (
    <main className="vendor-workspace">
      <header className="vendor-workspace-header vendor-order-list-header">
        <div>
          <span className="vendor-workspace-eyebrow">FULFILLMENT</span>
          <h1>Vendor orders</h1>
          <p>Review and fulfill only the items routed to your vendor account.</p>
        </div>
        <button type="button" className="vendor-workspace-link" disabled={status === 'loading'} onClick={reloadOrders}>Refresh</button>
      </header>

      <form className="vendor-order-filters" onSubmit={applyFilters}>
        <label>Order number
          <input maxLength="120" value={filters.q} onChange={(event) => setFilters({ ...filters, q: event.target.value })} />
        </label>
        <label>Fulfillment status
          <select value={filters.status} onChange={(event) => setFilters({ ...filters, status: event.target.value })}>
            <option value="">All statuses</option>
            <option value="PENDING">Pending</option>
            <option value="PROCESSING">Processing</option>
            <option value="SHIPPED">Shipped</option>
            <option value="DELIVERED">Delivered</option>
          </select>
        </label>
        <button type="submit" className="vendor-workspace-button">Apply filters</button>
      </form>

      {status === 'loading' && <p role="status">Loading vendor orders…</p>}
      {status === 'error' && (
        <div className="vendor-workspace-error" role="alert">
          <p>{error}</p>
          <button type="button" className="vendor-workspace-button" onClick={reloadOrders}>Try again</button>
        </div>
      )}
      {status === 'ready' && orders.length === 0 && (
        <section className="vendor-product-empty" role="status">
          <h2>No vendor orders yet</h2>
          <p>Orders containing your products will appear here.</p>
        </section>
      )}
      {status === 'ready' && orders.length > 0 && (
        <>
          <div className="vendor-order-table-wrap">
            <table className="vendor-order-table">
              <thead>
                <tr>
                  <th scope="col">Order</th>
                  <th scope="col">Items</th>
                  <th scope="col">Vendor total</th>
                  <th scope="col">Payment</th>
                  <th scope="col">Fulfillment</th>
                  <th scope="col">After-sales</th>
                  <th scope="col">Details</th>
                </tr>
              </thead>
              <tbody>
                {orders.map((order) => (
                  <tr key={order.id}>
                    <td>
                      <strong>{order.orderNumber}</strong>
                      <span className="vendor-order-secondary">{formatDate(order.orderCreatedAt)}</span>
                    </td>
                    <td>
                      <strong>{order.itemCount} units</strong>
                      {order.items.map((item) => (
                        <span className="vendor-order-secondary" key={item.id}>{item.productName} × {item.quantity}</span>
                      ))}
                    </td>
                    <td>{PRICE_FORMATTER.format(order.vendorTotal)}</td>
                    <td>
                      <span>{order.paymentMethod}</span>
                      <span className="vendor-order-secondary">{order.paymentStatus}</span>
                    </td>
                    <td><span className={`vendor-order-status vendor-order-status-${order.status.toLowerCase()}`}>{order.status}</span></td>
                    <td>
                      {[
                        order.afterSales?.cancellationStatus && `Cancellation: ${order.afterSales.cancellationStatus}`,
                        order.afterSales?.returnStatus && `Return: ${order.afterSales.returnStatus}`,
                        ...(order.afterSales?.refunds || []).map((refund) => `Refund: ${refund.status}`),
                      ].filter(Boolean).join(' · ') || 'None'}
                    </td>
                    <td>
                      <button type="button" className="vendor-workspace-link" onClick={() => navigate(`/vendor/orders/${encodeURIComponent(order.id)}`)}>
                        View order
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <nav className="vendor-order-pagination" aria-label="Vendor order pages">
            <span>{pagination.total} {pagination.total === 1 ? 'order' : 'orders'}</span>
            <div>
              <button type="button" className="vendor-workspace-link" disabled={page <= 1 || status === 'loading'} onClick={() => changePage(Math.max(1, page - 1))}>Previous</button>
              <span>Page {pagination.page || page} of {Math.max(1, pagination.pages || 1)}</span>
              <button type="button" className="vendor-workspace-link" disabled={page >= pagination.pages || status === 'loading'} onClick={() => changePage(page + 1)}>Next</button>
            </div>
          </nav>
        </>
      )}
    </main>
  )
}
