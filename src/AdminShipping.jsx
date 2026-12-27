import { useEffect, useMemo, useState } from 'react'
import { listAdminShipping, updateAdminOrderShipping } from './api/admin-orders.api'
import { getAdminShippingProviders, updateAdminShippingProviders } from './api/admin.api'
import AdminShippingPolicies from './AdminShippingPolicies'
import AdminVendorShipments from './AdminVendorShipments'

const SHIPMENT_OPTIONS = [
  ['pending_dispatch', 'Pending dispatch'],
  ['created', 'Created'],
  ['in_transit', 'In transit'],
  ['out_for_delivery', 'Out for delivery'],
  ['failed', 'Failed'],
  ['cancelled', 'Cancelled'],
  ['returned', 'Returned'],
]

function formatDate(value) {
  if (!value) return '—'
  return new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(value))
}

function label(value) {
  if (!value) return '—'
  return value.replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase())
}

function statusClass(value) {
  if (!value) return 'admin-order-badge shipment-unknown'
  const normalized = value.toLowerCase()
  if (['delivered'].includes(normalized)) return 'admin-order-badge shipment-delivered'
  if (['in_transit', 'out_for_delivery'].includes(normalized)) return 'admin-order-badge shipment-in_transit'
  if (['cancelled', 'returned'].includes(normalized)) return 'admin-order-badge shipment-cancelled'
  if (['failed'].includes(normalized)) return 'admin-order-badge shipment-failed'
  return 'admin-order-badge shipment-created'
}

function SummaryCard({ title, value, hint, tone = 'blue' }) {
  return (
    <article className="admin-analytics-metric">
      <span className={`admin-analytics-metric-mark is-${tone}`} aria-hidden="true" />
      <div>
        <span>{title}</span>
        <strong>{value}</strong>
        {hint && <small>{hint}</small>}
      </div>
    </article>
  )
}

export default function AdminShipping({ onNavigate }) {
  const [page, setPage] = useState(1)
  const [limit] = useState(10)
  const [statusFilter, setStatusFilter] = useState('')
  const [search, setSearch] = useState('')
  const [loadRequestKey, setLoadRequestKey] = useState(null)
  const [summary, setSummary] = useState(null)
  const [items, setItems] = useState([])
  const [pagination, setPagination] = useState({ page: 1, limit: 10, total: 0, pages: 0 })
  const [status, setStatus] = useState('loading')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [refreshKey, setRefreshKey] = useState(0)
  const [editingId, setEditingId] = useState(null)
  const [draft, setDraft] = useState({ shipmentStatus: '', courierName: '', awbCode: '', trackingUrl: '', courierMethod: '', dispatchDate: '', deliveryConfirmed: false })
  const [providers, setProviders] = useState(null)
  const [providerStatus, setProviderStatus] = useState('loading')
  const [providerError, setProviderError] = useState('')
  const [providerNotice, setProviderNotice] = useState('')

  const params = useMemo(() => {
    const query = new URLSearchParams({ page: String(page), limit: String(limit) })
    if (statusFilter) query.set('status', statusFilter)
    if (search.trim()) query.set('q', search.trim())
    return query.toString()
  }, [page, limit, search, statusFilter])
  const requestKey = `${params}:${refreshKey}`

  useEffect(() => {
    let active = true
    listAdminShipping(params)
      .then((result) => {
        if (!active) return
        setSummary(result.summary || null)
        setItems(result.items || [])
        setPagination(result.pagination || { page, limit, total: 0, pages: 0 })
        setLoadRequestKey(requestKey)
        setError('')
        setStatus('ready')
      })
      .catch((requestError) => {
        if (!active) return
        setLoadRequestKey(requestKey)
        setStatus('error')
        setError(requestError.message)
      })
    return () => { active = false }
  }, [params, page, limit, refreshKey, requestKey])

  useEffect(() => {
    let active = true
    getAdminShippingProviders()
      .then((result) => {
        if (!active) return
        setProviders(result)
        setProviderStatus('ready')
      })
      .catch((requestError) => {
        if (!active) return
        setProviderError(requestError.message)
        setProviderStatus('error')
      })
    return () => { active = false }
  }, [])

  const requestStatus = loadRequestKey === requestKey ? status : 'loading'
  const requestError = loadRequestKey === requestKey ? error : ''
  const freeShippingThresholdSummary = Array.isArray(summary?.freeShippingThresholds)
    ? summary.freeShippingThresholds.map((rule) => {
      const region = rule.regionCode === 'TN' ? 'TN' : rule.regionCode === 'IN:*' ? 'Rest of India' : rule.regionCode
      return `${region}: ${rule.threshold === null ? 'none' : `₹${Number(rule.threshold).toLocaleString('en-IN')}`}`
    }).join(' · ')
    : ''

  function openEditor(order) {
    setEditingId(order.id)
    const initialDraft = {
      shipmentStatus: order.shipmentStatus || '',
      courierName: order.courierName || '',
      awbCode: order.awbCode || '',
      trackingUrl: order.trackingUrl || '',
      courierMethod: order.courierMethod || 'shiprocket',
      dispatchDate: '',
      deliveryConfirmed: false,
    }
    setDraft(initialDraft)
    setNotice('')
    setError('')
  }

  async function submitUpdate(event) {
    event.preventDefault()
    if (!editingId) return
    setStatus('saving')
    setError('')
    setNotice('')

    try {
      const payload = {
        ...(draft.shipmentStatus ? { shipmentStatus: draft.shipmentStatus } : {}),
        ...(draft.courierName !== '' ? { courierName: draft.courierName } : {}),
        ...(draft.awbCode !== '' ? { awbCode: draft.awbCode } : {}),
        ...(draft.trackingUrl !== '' ? { trackingUrl: draft.trackingUrl } : {}),
        ...(draft.dispatchDate ? { dispatchDate: draft.dispatchDate } : {}),
        ...(draft.deliveryConfirmed ? { shipmentStatus: 'delivered', deliveryConfirmed: true } : {}),
      }
      if (!Object.keys(payload).length) {
        setError('Choose at least one shipment field to update.')
        setStatus('ready')
        return
      }
      await updateAdminOrderShipping(editingId, payload)
      setNotice('Shipment details updated successfully.')
      setEditingId(null)
      setPage(1)
      setRefreshKey((current) => current + 1)
      setStatus('loading')
    } catch (requestError) {
      setError(requestError.message)
      setStatus('ready')
    }
  }

  async function saveProviders(event) {
    event.preventDefault()
    if (!providers) return
    setProviderStatus('saving')
    setProviderError('')
    setProviderNotice('')
    try {
      const saved = await updateAdminShippingProviders({
        shiprocketEnabled: providers.shiprocketEnabled,
        manualCourierEnabled: providers.manualCourierEnabled,
      })
      setProviders(saved)
      setProviderStatus('ready')
      setProviderNotice('Shipping provider settings saved.')
    } catch (requestError) {
      setProviderStatus('ready')
      setProviderError(requestError.message)
    }
  }

  if (!summary && requestStatus === 'loading') {
    return <div className="admin-product-feedback" role="status"><span className="admin-product-spinner" />Loading shipping overview…</div>
  }

  return (
    <section className="admin-orders">
      {requestError && <div className="admin-product-feedback is-error" role="alert"><strong>Shipping couldn’t load</strong><p>{requestError}</p></div>}
      {notice && <div className="admin-settings-feedback is-success" role="status">{notice}</div>}
      <section className="admin-settings-card" aria-labelledby="shipping-providers-heading">
        <header className="admin-settings-card-heading">
          <div><p className="admin-eyebrow">COURIER PROVIDERS</p><h2 id="shipping-providers-heading">Enabled shipping methods</h2><p>These controls affect new checkout availability. Existing orders retain their selected method.</p></div>
        </header>
        {providerError && <p className="admin-settings-feedback is-error" role="alert">{providerError}</p>}
        {providerNotice && <p className="admin-settings-feedback is-success" role="status">{providerNotice}</p>}
        {providerStatus === 'loading' && <p role="status">Loading shipping provider settings…</p>}
        {providerStatus === 'error' && <p>Provider controls could not be loaded. Check the Admin permissions and server error above, then retry.</p>}
        {providers && <form onSubmit={saveProviders}>
          <div className="admin-settings-fields">
            <label><span><input type="checkbox" checked={providers.shiprocketEnabled} onChange={(event) => setProviders((current) => ({ ...current, shiprocketEnabled: event.target.checked }))} disabled={providerStatus === 'saving'} /> Enable Shiprocket</span><small>{providers.shiprocketConfigurationReady ? 'Credentials, mode and pickup location are configured; checkout still checks live PIN serviceability and provider rates.' : `Runtime mode: ${providers.providerMode}. Credentials: ${providers.shiprocketCredentialsConfigured ? 'configured' : 'missing'}; pickup location: ${providers.shiprocketPickupLocationConfigured ? 'configured' : 'missing'}.`}</small></label>
            <label><span><input type="checkbox" checked={providers.manualCourierEnabled} onChange={(event) => setProviders((current) => ({ ...current, manualCourierEnabled: event.target.checked }))} disabled={providerStatus === 'saving'} /> Enable Manual Courier</span><small>{providers.manualCourierReady ? 'An India-wide standard rate is configured.' : 'Manual checkout also requires a configured India-wide standard rate. No automated serviceability result or estimate is provided; Admin tracking details are required after dispatch.'}</small></label>
          </div>
          {providers.manualCourierEnabled && providers.manualCourierReady && (
            <p className="checkout-loading-note" role="status">Manual Courier is ready for prepaid checkout. Enter the courier name and tracking number when dispatching each order. COD requires a configured Shiprocket service.</p>
          )}
          {!providers.manualCourierEnabled && !providers.shiprocketConfigurationReady && (
            <p className="admin-settings-feedback">For prepaid checkout, configure the India-wide standard rate in Shipping Policies and enable Manual Courier. Save courier settings to apply it to new orders.</p>
          )}
          {providers.readinessIssues?.length > 0 && <div className="admin-product-feedback is-error" role="alert"><strong>Shipping configuration requirements</strong><ul>{providers.readinessIssues.map((issue) => <li key={issue}>{issue}</li>)}</ul></div>}
          <div className="admin-settings-actions"><button type="submit" className="admin-product-button admin-product-button-primary" disabled={providerStatus === 'saving'}>{providerStatus === 'saving' ? 'Saving…' : 'Save courier settings'}</button></div>
        </form>}
      </section>

      {summary && (
        <>
        <p className="admin-summary-scope-note">Store-wide shipping summary; filters below only affect the orders table.</p>
        <div className="admin-analytics-metric-grid" style={{ marginBottom: '1rem' }}>
          <SummaryCard title="Pending dispatch" value={summary.pendingDispatch} hint="Awaiting fulfilment" tone="amber" />
          <SummaryCard title="Shipped / in transit" value={summary.shippedInTransit} hint="Movements active" tone="blue" />
          <SummaryCard title="Delivered" value={summary.delivered} hint="Completed" tone="green" />
          <SummaryCard title="Cancelled / returned" value={summary.cancelledReturned} hint="Needs review" tone="red" />
          <SummaryCard title="Free-shipping thresholds" value={freeShippingThresholdSummary || 'Unavailable'} hint="Regional policy; applied per vendor group" tone="navy" />
          <SummaryCard title="Provider mode" value={summary.providerMode || 'Unavailable'} hint={summary.providerAvailable ? 'Available' : 'Unavailable'} tone="gold" />
        </div>
        </>
      )}

      <AdminShippingPolicies />
      <AdminVendorShipments />

      <div className="admin-orders-toolbar" style={{ marginBottom: '1rem' }}>
        <form className="admin-orders-filters" onSubmit={(event) => { event.preventDefault(); setPage(1) }}>
          <label className="admin-order-search">
            <span className="admin-order-sr-only">Search shipments</span>
            <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search order or customer" />
          </label>
          <label>
            <span className="admin-order-sr-only">Shipment status</span>
            <select value={statusFilter} onChange={(event) => { setStatusFilter(event.target.value); setPage(1) }}>
              <option value="">All shipment statuses</option>
              {SHIPMENT_OPTIONS.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
            </select>
          </label>
          <button type="button" className="admin-product-button admin-product-button-muted" onClick={() => { setSearch(''); setStatusFilter(''); setPage(1) }}>Reset</button>
        </form>
      </div>

      {requestStatus === 'ready' && !items.length && (
        <div className="admin-product-feedback is-empty"><span aria-hidden="true">▤</span><strong>No shipment updates pending</strong><p>Current filters do not match any orders.</p></div>
      )}

      {requestStatus === 'ready' && items.length > 0 && (
        <div className="admin-order-table-wrap">
          <table className="admin-order-table">
            <thead>
              <tr>
                <th>Order</th>
                <th>Customer</th>
                <th>Address</th>
                <th>Courier</th>
                <th>AWB / tracking</th>
                <th>Status</th>
                <th>Updated</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {items.map((order) => (
                <tr key={order.id}>
                  <td>
                    <button type="button" className="admin-dashboard-order-link" onClick={() => onNavigate(`/admin/orders/${encodeURIComponent(order.id)}`)}>{order.orderNumber}</button>
                  </td>
                  <td><strong>{order.customerName}</strong></td>
                  <td>{order.address ? `${order.address.city || ''} ${order.address.state || ''}`.trim() || '—' : '—'}</td>
                  <td>{order.courierName || '—'}<small>{order.courierMethod === 'manual' ? 'Manual Courier' : 'Shiprocket'}</small></td>
                  <td>
                    <div>{order.awbCode || '—'}</div>
                    {order.trackingUrl ? <a href={order.trackingUrl} target="_blank" rel="noreferrer">Track</a> : null}
                  </td>
                  <td><span className={statusClass(order.shipmentStatus)}>{label(order.shipmentStatus)}</span></td>
                  <td>{formatDate(order.updatedAt)}</td>
                  <td>
                    <button type="button" className="admin-order-view" onClick={() => openEditor(order)}>Update</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {editingId && (
        <div className="admin-settings-card" style={{ marginTop: '1rem' }}>
          <header className="admin-settings-card-heading">
            <div><p className="admin-eyebrow">SHIPMENT UPDATE</p><h2>Update delivery status</h2></div>
          </header>
          <form onSubmit={submitUpdate} className="admin-settings-fields">
            <label>
              <span>Shipment status</span>
              <select value={draft.shipmentStatus} onChange={(event) => setDraft((current) => ({ ...current, shipmentStatus: event.target.value }))}>
                <option value="">Keep current</option>
                {SHIPMENT_OPTIONS
                  .filter(([option]) => option !== 'pending_dispatch' && (option !== 'delivered' || draft.courierMethod === 'manual'))
                  .map(([value, text]) => <option key={value} value={value}>{text}</option>)}
              </select>
            </label>
            <label>
              <span>Courier name</span>
              <input value={draft.courierName} onChange={(event) => setDraft((current) => ({ ...current, courierName: event.target.value }))} placeholder="Bluedart, Delhivery, etc." />
            </label>
            <label>
              <span>AWB / tracking number</span>
              <input value={draft.awbCode} onChange={(event) => setDraft((current) => ({ ...current, awbCode: event.target.value }))} placeholder="Enter tracking number" />
            </label>
            <label>
              <span>Tracking URL</span>
              <input value={draft.trackingUrl} onChange={(event) => setDraft((current) => ({ ...current, trackingUrl: event.target.value }))} placeholder="https://example.com/track" />
            </label>
            {draft.courierMethod === 'manual' && <>
              <label><span>Dispatch date</span><input type="date" value={draft.dispatchDate} onChange={(event) => setDraft((current) => ({ ...current, dispatchDate: event.target.value }))} /></label>
              <label><span><input type="checkbox" checked={draft.deliveryConfirmed} onChange={(event) => setDraft((current) => ({ ...current, deliveryConfirmed: event.target.checked }))} /> Confirm delivery</span><small>Delivery confirmation uses the current server time.</small></label>
            </>}
            <div className="admin-settings-actions">
              <button type="submit" className="admin-product-button admin-product-button-primary">Save shipment update</button>
              <button type="button" className="admin-product-button admin-product-button-muted" onClick={() => setEditingId(null)}>Cancel</button>
            </div>
          </form>
        </div>
      )}

      {pagination.pages > 1 && (
        <div className="admin-product-pagination" style={{ marginTop: '1rem' }}>
          <span>{pagination.total} orders</span>
          <div>
            <button type="button" disabled={page <= 1} onClick={() => setPage((current) => Math.max(1, current - 1))}>Previous</button>
            <span>Page {page} of {pagination.pages}</span>
            <button type="button" disabled={page >= pagination.pages} onClick={() => setPage((current) => Math.min(pagination.pages, current + 1))}>Next</button>
          </div>
        </div>
      )}
    </section>
  )
}
