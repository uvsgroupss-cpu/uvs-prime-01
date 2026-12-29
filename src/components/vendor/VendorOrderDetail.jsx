import { useEffect, useState } from 'react'
import { apiConfigured } from '../../api/client'
import { getVendorOrder, updateVendorOrderStatus } from '../../api/vendor-orders.api'
import './VendorOrders.css'

const PRICE_FORMATTER = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' })
const DATE_FORMATTER = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })

function formatDate(value) {
  const date = value ? new Date(value) : null
  return date && !Number.isNaN(date.getTime()) ? DATE_FORMATTER.format(date) : 'Not available'
}

function formatVariantAttributes(attributes) {
  if (!attributes || typeof attributes !== 'object' || Array.isArray(attributes)) return ''
  return Object.entries(attributes).map(([name, value]) => `${name}: ${value}`).join(', ')
}

export default function VendorOrderDetail({ orderId, navigate }) {
  const [order, setOrder] = useState(null)
  const [status, setStatus] = useState('loading')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [updating, setUpdating] = useState(false)
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    if (!apiConfigured) return undefined
    let active = true
    getVendorOrder(orderId)
      .then((result) => {
        if (!active) return
        if (!result || !Array.isArray(result.items)) {
          setError('The vendor order service returned an invalid response.')
          setStatus('error')
          return
        }
        setOrder(result)
        setStatus('ready')
      })
      .catch((requestError) => {
        if (!active) return
        setError(requestError.message || 'Vendor order details could not be loaded.')
        setStatus('error')
      })
    return () => { active = false }
  }, [orderId, retry])

  async function advanceStatus(nextStatus) {
    setUpdating(true)
    setError('')
    try {
      await updateVendorOrderStatus(orderId, nextStatus)
      setNotice(`Vendor order marked ${nextStatus.toLowerCase()}.`)
      setStatus('loading')
      setRetry((current) => current + 1)
    } catch (requestError) {
      setError(requestError.message || 'The vendor order status could not be updated.')
    } finally {
      setUpdating(false)
    }
  }

  if (!apiConfigured) {
    return <main className="vendor-workspace"><p className="vendor-workspace-error" role="alert">The vendor service is not connected right now.</p></main>
  }

  const nextStatus = order?.status === 'PENDING'
    ? 'PROCESSING'
    : order?.status === 'PROCESSING' ? 'SHIPPED' : null

  return (
    <main className="vendor-workspace">
      <button type="button" className="vendor-workspace-link vendor-order-back" onClick={() => navigate('/vendor/orders')}>Back to vendor orders</button>
      {notice && <p className="vendor-workspace-notice" role="status">{notice}</p>}
      {status === 'loading' && <p role="status">Loading order details…</p>}
      {status === 'error' && (
        <div className="vendor-workspace-error" role="alert">
          <p>{error}</p>
          <button type="button" className="vendor-workspace-button" onClick={() => { setError(''); setStatus('loading'); setRetry((current) => current + 1) }}>Try again</button>
        </div>
      )}
      {status === 'ready' && order && (
        <>
          <header className="vendor-workspace-header vendor-order-detail-header">
            <div>
              <span className="vendor-workspace-eyebrow">VENDOR ORDER</span>
              <h1>{order.orderNumber}</h1>
              <p>Placed {formatDate(order.orderCreatedAt)}</p>
            </div>
            <span className={`vendor-order-status vendor-order-status-${order.status.toLowerCase()}`}>{order.status}</span>
          </header>

          {error && <p className="vendor-workspace-error" role="alert">{error}</p>}
          <div className="vendor-order-detail-grid">
            <section className="vendor-order-panel" aria-labelledby="vendor-order-items-title">
              <h2 id="vendor-order-items-title">Your items</h2>
              {order.items.map((item) => (
                <article className="vendor-order-item" key={item.id}>
                  <img src={item.image} alt="" loading="lazy" decoding="async" />
                  <div>
                    <h3>{item.productName}</h3>
                    {formatVariantAttributes(item.variantAttributes) && <p>{formatVariantAttributes(item.variantAttributes)}</p>}
                    {item.sku && <p>SKU: {item.sku}</p>}
                    {typeof item.freeDelivery === 'boolean' && <p>{item.freeDelivery ? 'Free Delivery' : 'Paid Delivery'}</p>}
                    <p>{item.quantity} × {PRICE_FORMATTER.format(item.unitPrice)}</p>
                  </div>
                  <strong>{PRICE_FORMATTER.format(item.lineTotal)}</strong>
                </article>
              ))}
              <div className="vendor-order-total">
                <span>Your items subtotal</span>
                <strong>{PRICE_FORMATTER.format(order.vendorTotal)}</strong>
              </div>
            </section>
            <aside className="vendor-order-panel">
              <h2>Delivery details</h2>
              {order.shippingAddress ? (
                <address className="vendor-order-address">
                  {order.shippingAddress.fullName}<br />
                  {order.shippingAddress.line1 && <>{order.shippingAddress.line1}<br /></>}
                  {order.shippingAddress.locality && <>{order.shippingAddress.locality}<br /></>}
                  {[order.shippingAddress.city, order.shippingAddress.state, order.shippingAddress.pincode].filter(Boolean).join(', ')}
                  {(order.shippingAddress.phone || order.contactPhone) && <><br />{order.shippingAddress.phone || order.contactPhone}</>}
                </address>
              ) : <p>Delivery address is unavailable.</p>}
              <p><strong>Payment:</strong> {order.paymentMethod} / {order.paymentStatus}</p>
              <p><strong>Platform order:</strong> {order.orderStatus}</p>
              <h2>Returns and refunds</h2>
              <p><strong>Cancellation:</strong> {order.afterSales?.cancellationStatus || 'None'}</p>
              {order.afterSales?.shipmentCancellationStatus && <p><strong>Shipment cancellation:</strong> {order.afterSales.shipmentCancellationStatus}</p>}
              <p><strong>Return:</strong> {order.afterSales?.returnStatus || 'None'}</p>
              {order.afterSales?.refunds?.length > 0
                ? order.afterSales.refunds.map((refund) => <p key={`${refund.source}-${refund.createdAt}`}><strong>{refund.source} refund:</strong> {refund.status}</p>)
                : <p><strong>Refund:</strong> None</p>}
            </aside>
          </div>

          <section className="vendor-order-fulfillment">
            <div>
              <h2>Fulfillment status</h2>
              <p>This vendor status is separate from the platform order and Shiprocket tracking.</p>
              {!order.fulfillmentAvailable && <p className="vendor-order-payment-hold">Fulfillment actions are unavailable until payment is confirmed or the order is eligible for COD, and no cancellation is under review.</p>}
            </div>
            {nextStatus && (
              <button
                type="button"
                className="vendor-workspace-button"
                disabled={updating || !order.fulfillmentAvailable}
                onClick={() => advanceStatus(nextStatus)}
              >
                {updating ? 'Updating…' : `Mark ${nextStatus.toLowerCase()}`}
              </button>
            )}
          </section>
          {order.shipment && <section className="vendor-order-fulfillment">
            <div>
              <h2>Shipment tracking</h2>
              <p>{order.shipment.method === 'manual' ? 'Manual Courier' : 'Shiprocket'} · {String(order.shipment.status || 'pending_dispatch').replaceAll('_', ' ')}</p>
              {order.shipment.courierName && <p><strong>Courier:</strong> {order.shipment.courierName}</p>}
              {order.shipment.trackingNumber && <p><strong>Tracking number:</strong> {order.shipment.trackingNumber}</p>}
              {order.shipment.dispatchDate && <p><strong>Dispatched:</strong> {formatDate(order.shipment.dispatchDate)}</p>}
              {order.shipment.deliveredAt && <p><strong>Delivered:</strong> {formatDate(order.shipment.deliveredAt)}</p>}
              {order.shipment.trackingUrl && <a className="vendor-workspace-link" href={order.shipment.trackingUrl} target="_blank" rel="noreferrer">Open tracking</a>}
            </div>
          </section>}
        </>
      )}
    </main>
  )
}
