import { useEffect, useState } from 'react'
import { getAdminCustomer, listAdminCustomers } from './api/admin.api'
import './AdminCustomers.css'

function currency(value) {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
  }).format(value || 0)
}

function date(value) {
  if (!value) return '—'
  return new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(value))
}

function dateTime(value) {
  if (!value) return '—'
  return new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(value))
}

function formatLabel(value) {
  return value ? value.replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase()) : '—'
}

function CustomerList({ onNavigate }) {
  const [customers, setCustomers] = useState([])
  const [pagination, setPagination] = useState({ page: 1, limit: 20, total: 0, pages: 0 })
  const [searchInput, setSearchInput] = useState('')
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState('loading')
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)

  useEffect(() => {
    let active = true
    const parameters = new URLSearchParams({ page: String(pagination.page), limit: String(pagination.limit) })
    if (query) parameters.set('q', query)
    listAdminCustomers(parameters)
      .then((result) => {
        if (!active) return
        setCustomers(result.items)
        setPagination(result.pagination)
        setStatus('ready')
        setError('')
      })
      .catch((requestError) => {
        if (!active) return
        setStatus('error')
        setError(requestError.message)
      })
    return () => { active = false }
  }, [pagination.page, pagination.limit, query, reload])

  function search(event) {
    event.preventDefault()
    const normalized = searchInput.trim()
    if (normalized === query && pagination.page === 1) return
    setStatus('loading')
    setError('')
    setPagination((current) => ({ ...current, page: 1 }))
    setQuery(normalized)
  }

  const range = pagination.total
    ? `${(pagination.page - 1) * pagination.limit + 1}–${Math.min(pagination.page * pagination.limit, pagination.total)} of ${pagination.total} customers`
    : '0 customers'

  return (
    <section className="admin-customers">
      <form className="admin-customers-toolbar" onSubmit={search}>
        <label className="admin-customer-search">
          <span className="admin-customer-sr-only">Search customers</span>
          <input value={searchInput} onChange={(event) => setSearchInput(event.target.value)} placeholder="Search by customer name or email" />
        </label>
        <button type="submit" className="admin-product-button admin-product-button-muted">Search</button>
      </form>

      {status === 'loading' && <div className="admin-product-feedback" role="status"><span className="admin-product-spinner" />Loading customers…</div>}
      {status === 'error' && <div className="admin-product-feedback is-error" role="alert"><strong>Customers couldn’t load</strong><p>{error}</p><button type="button" className="admin-product-button admin-product-button-muted" onClick={() => { setStatus('loading'); setError(''); setReload((current) => current + 1) }}>Try again</button></div>}
      {status === 'ready' && !customers.length && <div className="admin-product-feedback is-empty"><span aria-hidden="true">♙</span><strong>{query ? 'No customers match this search' : 'No customers yet'}</strong><p>{query ? 'Try a different name or email address.' : 'New customer accounts will appear here.'}</p></div>}
      {status === 'ready' && customers.length > 0 && (
        <>
          <div className="admin-customer-table-wrap">
            <table className="admin-customer-table">
              <thead><tr><th>Customer</th><th>Registered</th><th>Account</th><th>Orders</th><th>Recognized order total</th><th>Last order</th><th><span className="admin-customer-sr-only">Actions</span></th></tr></thead>
              <tbody>{customers.map((customer) => (
                <tr key={customer.id}>
                  <td><span className="admin-customer-identity"><span className="admin-customer-avatar" aria-hidden="true">{customer.name.trim().charAt(0).toUpperCase()}</span><span><strong>{customer.name}</strong><small>{customer.email}</small></span></span></td>
                  <td>{date(customer.registeredAt)}</td>
                  <td><span className="admin-product-status is-active">Registered</span></td>
                  <td>{customer.orderCount.toLocaleString('en-IN')}</td>
                  <td><strong className="admin-customer-spent">{currency(customer.totalSpent)}</strong><small>Recognized order total</small></td>
                  <td>{date(customer.lastOrderAt)}</td>
                  <td><button type="button" className="admin-customer-view" onClick={() => onNavigate(`/admin/customers/${encodeURIComponent(customer.id)}`)}>View</button></td>
                </tr>
              ))}</tbody>
            </table>
          </div>
          <div className="admin-product-pagination">
            <span>{range}</span>
            <div><button type="button" disabled={pagination.page <= 1} onClick={() => { setStatus('loading'); setPagination((current) => ({ ...current, page: current.page - 1 })) }}>Previous</button><span>Page {pagination.page} of {Math.max(1, pagination.pages)}</span><button type="button" disabled={pagination.page >= pagination.pages} onClick={() => { setStatus('loading'); setPagination((current) => ({ ...current, page: current.page + 1 })) }}>Next</button></div>
          </div>
        </>
      )}
    </section>
  )
}

function CustomerDetails({ customerId, onNavigate }) {
  const [customer, setCustomer] = useState(null)
  const [status, setStatus] = useState('loading')
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    getAdminCustomer(customerId)
      .then((result) => {
        if (!active) return
        setCustomer(result)
        setStatus('ready')
      })
      .catch((requestError) => {
        if (!active) return
        setError(requestError.message)
        setStatus('error')
      })
    return () => { active = false }
  }, [customerId])

  if (status === 'loading') return <div className="admin-product-feedback" role="status"><span className="admin-product-spinner" />Loading customer…</div>
  if (status === 'error') return <div className="admin-product-feedback is-error" role="alert"><strong>Customer couldn’t load</strong><p>{error}</p><button type="button" className="admin-product-button admin-product-button-muted" onClick={() => onNavigate('/admin/customers')}>Back to customers</button></div>

  const defaultAddress = (address) => address.isDefault
  return (
    <section className="admin-customer-details">
      <div className="admin-customer-detail-heading">
        <button type="button" className="admin-customer-back" onClick={() => onNavigate('/admin/customers')}>← All customers</button>
        <div className="admin-customer-profile-title">
          <span className="admin-customer-avatar is-large" aria-hidden="true">{customer.name.trim().charAt(0).toUpperCase()}</span>
          <span><h2>{customer.name}</h2><small>Customer since {date(customer.registeredAt)}</small></span>
        </div>
        <span className="admin-product-status is-active">Registered</span>
      </div>

      <div className="admin-customer-stats">
        <article><span>Total orders</span><strong>{customer.orderCount.toLocaleString('en-IN')}</strong></article>
        <article><span>Recognized order total</span><strong>{currency(customer.totalSpent)}</strong></article>
        <article><span>Last order</span><strong>{date(customer.lastOrderAt)}</strong></article>
        <p className="admin-customer-spend-note">Non-cancelled paid orders plus delivered COD orders; not adjusted for refunds or returns. Delivered COD is not independently cash-settled here.</p>
      </div>

      <div className="admin-customer-detail-grid">
        <article className="admin-customer-panel">
          <div className="admin-customer-panel-heading"><h3>Profile</h3></div>
          <dl className="admin-customer-facts">
            <div><dt>Name</dt><dd>{customer.name}</dd></div>
            <div><dt>Email</dt><dd><a href={`mailto:${encodeURIComponent(customer.email)}`}>{customer.email}</a></dd></div>
            <div><dt>Phone</dt><dd>{customer.phone || 'Not provided'}</dd></div>
            <div><dt>Registered</dt><dd>{dateTime(customer.registeredAt)}</dd></div>
            <div><dt>Account state</dt><dd>Registered; access managed by authentication</dd></div>
          </dl>
        </article>

        <article className="admin-customer-panel">
          <div className="admin-customer-panel-heading"><h3>Saved addresses</h3><span>{customer.addresses.length}</span></div>
          {customer.addresses.length ? customer.addresses.map((address) => (
            <address className="admin-customer-address" key={address.id}>
              <strong>{address.fullName}{defaultAddress(address) && <span>Default</span>}</strong>
              {address.phone && <span>{address.phone}</span>}
              <span>{address.line1}</span>
              <span>{address.locality}</span>
              <span>{[address.city, address.state, address.pincode].filter(Boolean).join(', ')}</span>
              {address.landmark && <small>Landmark: {address.landmark}</small>}
            </address>
          )) : <p className="admin-customer-empty">No saved addresses.</p>}
        </article>

        <article className="admin-customer-panel admin-customer-history">
          <div className="admin-customer-panel-heading"><h3>Order history</h3><span>Latest {customer.orders.length} of {customer.orderCount}</span></div>
          {customer.orders.length ? (
            <div className="admin-customer-order-wrap">
              <table className="admin-customer-order-table">
                <thead><tr><th>Order</th><th>Date</th><th>Total</th><th>Payment</th><th>Status</th><th><span className="admin-customer-sr-only">Details</span></th></tr></thead>
                <tbody>{customer.orders.map((order) => (
                  <tr key={order.id}>
                    <td><strong>{order.orderNumber}</strong></td>
                    <td>{date(order.createdAt)}</td>
                    <td>{currency(order.total)}</td>
                    <td><span className={`admin-order-badge payment-${order.paymentStatus}`}>{formatLabel(order.paymentStatus)}</span></td>
                    <td><span className={`admin-order-badge order-${order.status}`}>{formatLabel(order.status)}</span></td>
                    <td><button type="button" className="admin-customer-view" onClick={() => onNavigate(`/admin/orders/${encodeURIComponent(order.id)}`)}>View</button></td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          ) : <p className="admin-customer-empty">This customer has not placed an order.</p>}
        </article>
      </div>
    </section>
  )
}

export default function AdminCustomers({ path, onNavigate }) {
  const detailMatch = path.match(/^\/admin\/customers\/([^/]+)$/)
  return detailMatch
    ? <CustomerDetails customerId={decodeURIComponent(detailMatch[1])} onNavigate={onNavigate} />
    : <CustomerList onNavigate={onNavigate} />
}
