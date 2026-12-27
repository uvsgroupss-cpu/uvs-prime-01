import { useEffect, useState } from 'react'
import { listAdminVendorShipments, updateAdminVendorShipment } from './api/admin-orders.api'

const STATUSES = [
  'pending_dispatch',
  'created',
  'in_transit',
  'out_for_delivery',
  'failed',
  'cancelled',
  'returned',
]

function formatStatus(value) {
  return String(value || 'pending_dispatch').replaceAll('_', ' ')
}

export default function AdminVendorShipments() {
  const [items, setItems] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [editing, setEditing] = useState(null)
  const [saving, setSaving] = useState(false)
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    let active = true
    listAdminVendorShipments('page=1&limit=100')
      .then((result) => {
        if (!active) return
        setItems(result.items || [])
        setLoading(false)
        setError('')
      })
      .catch((requestError) => {
        if (!active) return
        setError(requestError.message)
        setLoading(false)
      })
    return () => { active = false }
  }, [retry])

  function startEdit(shipment) {
    setEditing({
      ...shipment,
      dispatchDate: shipment.dispatchDate ? new Date(shipment.dispatchDate).toISOString().slice(0, 10) : '',
      deliveryConfirmed: false,
    })
    setError('')
    setNotice('')
  }

  async function submit(event) {
    event.preventDefault()
    if (!editing) return
    setSaving(true)
    setError('')
    setNotice('')
    const body = {
      status: editing.deliveryConfirmed ? 'delivered' : editing.status,
      courierName: editing.courierName,
      trackingNumber: editing.trackingNumber,
      trackingUrl: editing.trackingUrl || null,
      ...(editing.dispatchDate ? { dispatchDate: editing.dispatchDate } : {}),
      ...(editing.deliveryConfirmed ? { deliveryConfirmed: true } : {}),
    }
    try {
      await updateAdminVendorShipment(editing.id, body)
      setEditing(null)
      setNotice('Vendor shipment updated.')
      setLoading(true)
      setRetry((value) => value + 1)
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="admin-settings-card" aria-labelledby="admin-vendor-shipments-title">
      <header className="admin-settings-card-heading">
        <div><p className="admin-eyebrow">MULTI-VENDOR FULFILLMENT</p><h2 id="admin-vendor-shipments-title">Vendor shipments</h2><p>Each vendor shipment has independent courier details and delivery status.</p></div>
      </header>
      {notice && <p className="admin-settings-feedback is-success" role="status">{notice}</p>}
      {error && <p className="admin-settings-feedback is-error" role="alert">{error}</p>}
      {loading && <p role="status">Loading vendor shipments…</p>}
      {!loading && !items.length && <p>No vendor shipments are available.</p>}
      {!loading && items.length > 0 && <div className="admin-order-table-wrap">
        <table className="admin-order-table">
          <thead><tr><th>Order</th><th>Vendor</th><th>Method</th><th>Courier / tracking</th><th>Status</th><th>Dispatch</th><th>Delivery</th><th>Action</th></tr></thead>
          <tbody>{items.map((shipment) => <tr key={shipment.id}>
            <td>{shipment.order.orderNumber}<small>{shipment.order.customerName}</small></td>
            <td>{shipment.vendor.name}</td>
            <td>{shipment.method === 'manual' ? 'Manual Courier' : 'Shiprocket'}</td>
            <td>{shipment.courierName || '—'}<small>{shipment.trackingNumber || '—'}</small>{shipment.trackingUrl && <a href={shipment.trackingUrl} target="_blank" rel="noreferrer">Track</a>}</td>
            <td>{formatStatus(shipment.status)}</td>
            <td>{shipment.dispatchDate ? new Date(shipment.dispatchDate).toLocaleDateString() : '—'}</td>
            <td>{shipment.deliveredAt ? new Date(shipment.deliveredAt).toLocaleString() : '—'}</td>
            <td><button type="button" className="admin-order-view" onClick={() => startEdit(shipment)} disabled={shipment.method !== 'manual' || ['delivered', 'cancelled', 'returned'].includes(shipment.status)}>{shipment.method !== 'manual' ? 'Provider tracked' : ['delivered', 'cancelled', 'returned'].includes(shipment.status) ? 'Closed' : 'Update'}</button></td>
          </tr>)}</tbody>
        </table>
      </div>}
      {editing && <form onSubmit={submit} className="admin-settings-fields" style={{ marginTop: '1rem' }}>
        <label><span>Vendor and order</span><input value={`${editing.vendor.name} · ${editing.order.orderNumber}`} readOnly /></label>
        <label><span>Shipment status</span><select value={editing.status} onChange={(event) => setEditing((current) => ({ ...current, status: event.target.value }))}>{STATUSES.map((status) => <option key={status} value={status}>{formatStatus(status)}</option>)}</select></label>
        <label><span>Courier company</span><input required maxLength="120" value={editing.courierName || ''} onChange={(event) => setEditing((current) => ({ ...current, courierName: event.target.value }))} /></label>
        <label><span>Tracking number</span><input required maxLength="120" value={editing.trackingNumber || ''} onChange={(event) => setEditing((current) => ({ ...current, trackingNumber: event.target.value }))} /></label>
        <label><span>Tracking URL (optional)</span><input type="url" maxLength="2048" value={editing.trackingUrl || ''} onChange={(event) => setEditing((current) => ({ ...current, trackingUrl: event.target.value }))} /></label>
        <label><span>Dispatch date</span><input type="date" value={editing.dispatchDate || ''} onChange={(event) => setEditing((current) => ({ ...current, dispatchDate: event.target.value }))} /></label>
        <label><span><input type="checkbox" checked={editing.deliveryConfirmed} onChange={(event) => setEditing((current) => ({ ...current, deliveryConfirmed: event.target.checked }))} /> Confirm delivery now</span><small>Delivery confirmation records the current server time.</small></label>
        <div className="admin-settings-actions"><button type="submit" className="admin-product-button admin-product-button-primary" disabled={saving}>{saving ? 'Saving…' : 'Save vendor shipment'}</button><button type="button" className="admin-product-button admin-product-button-muted" onClick={() => setEditing(null)} disabled={saving}>Cancel</button></div>
      </form>}
    </section>
  )
}
