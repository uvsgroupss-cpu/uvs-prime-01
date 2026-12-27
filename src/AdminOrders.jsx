import { useEffect, useRef, useState } from 'react'
import {
  getAdminOrder,
  getAdminOrderLifecycleRequests,
  listAdminOrders,
  markAdminOrderProcessing,
  submitAdminOrderAction,
} from './api/admin-orders.api'
import { refundStatusDetails } from './admin-refund-status'
import './AdminOrders.css'

function money(value) {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
  }).format(value || 0)
}

function dateTime(value) {
  return new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(value))
}

function label(value) {
  return value ? value.replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase()) : '—'
}

function OrderBadge({ type, value }) {
  if (!value) return <span className="admin-order-muted">—</span>
  return <span className={`admin-order-badge ${type}-${value}`}>{label(value)}</span>
}

function RefundStatusBadge({ status }) {
  const details = refundStatusDetails(status)
  return <span className={`admin-order-badge ${details.className}`}>{details.label}</span>
}

function OrderList({ onNavigate }) {
  const [items, setItems] = useState([])
  const orderTableWrapRef = useRef(null)
  const [tableOverflows, setTableOverflows] = useState(false)
  const [pagination, setPagination] = useState({ page: 1, limit: 20, total: 0, pages: 0 })
  const [searchInput, setSearchInput] = useState('')
  const [filters, setFilters] = useState({
    q: '',
    status: '',
    paymentStatus: '',
    shipmentStatus: '',
    paymentMethod: '',
    from: '',
    to: '',
  })
  const [status, setStatus] = useState('loading')
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)
  const [lifecycleQueue, setLifecycleQueue] = useState({ cancellations: [], returns: [], refunds: [] })
  const [lifecycleQueueStatus, setLifecycleQueueStatus] = useState('loading')
  const [lifecycleQueueError, setLifecycleQueueError] = useState('')

  useEffect(() => {
    let active = true
    const query = new URLSearchParams({ page: String(pagination.page), limit: String(pagination.limit) })
    Object.entries(filters).forEach(([key, value]) => { if (value) query.set(key, value) })
    listAdminOrders(query)
      .then((result) => {
        if (!active) return
        setItems(result.items)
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
  }, [filters, pagination.page, pagination.limit, reload])

  useEffect(() => {
    const wrapper = orderTableWrapRef.current
    const table = wrapper?.querySelector('table')
    if (!wrapper || !table) {
      setTableOverflows(false)
      return
    }

    function updateOverflow() {
      setTableOverflows(wrapper.scrollWidth > wrapper.clientWidth)
    }

    updateOverflow()
    const resizeObserver = typeof ResizeObserver === 'undefined'
      ? null
      : new ResizeObserver(updateOverflow)
    resizeObserver?.observe(wrapper)
    resizeObserver?.observe(table)
    window.addEventListener('resize', updateOverflow)
    return () => {
      resizeObserver?.disconnect()
      window.removeEventListener('resize', updateOverflow)
    }
  }, [items, status])

  useEffect(() => {
    let active = true
    getAdminOrderLifecycleRequests()
      .then((result) => {
        if (!active) return
        setLifecycleQueue(result)
        setLifecycleQueueStatus('ready')
        setLifecycleQueueError('')
      })
      .catch((requestError) => {
        if (!active) return
        setLifecycleQueueStatus('error')
        setLifecycleQueueError(requestError.message)
      })
    return () => { active = false }
  }, [reload])

  function updateFilter(key, value) {
    setStatus('loading')
    setError('')
    setPagination((current) => ({ ...current, page: 1 }))
    setFilters((current) => ({ ...current, [key]: value }))
  }

  function submitSearch(event) {
    event.preventDefault()
    const q = searchInput.trim()
    if (q === filters.q && pagination.page === 1) return
    setStatus('loading')
    setError('')
    setPagination((current) => ({ ...current, page: 1 }))
    setFilters((current) => ({ ...current, q }))
  }

  const range = pagination.total
    ? `${(pagination.page - 1) * pagination.limit + 1}–${Math.min(pagination.page * pagination.limit, pagination.total)} of ${pagination.total} orders`
    : '0 orders'

  return (
    <section className="admin-orders">
      <section className="admin-lifecycle-queue" aria-label="Cancellation, return, and refund reviews">
        <div className="admin-lifecycle-queue-heading"><h2>Lifecycle reviews</h2><span>Review requests without changing payment or courier systems</span></div>
        {lifecycleQueueStatus === 'loading' && <p role="status">Loading lifecycle reviews…</p>}
        {lifecycleQueueStatus === 'error' && <div className="admin-lifecycle-queue-error" role="alert"><strong>Lifecycle reviews couldn’t load</strong><p>{lifecycleQueueError}</p><button type="button" className="admin-product-button admin-product-button-muted" onClick={() => setReload((current) => current + 1)}>Retry</button></div>}
        {lifecycleQueueStatus === 'ready' && !lifecycleQueue.cancellations.length && !lifecycleQueue.returns.length && !lifecycleQueue.refunds.length && <p>No cancellation, return, or refund reviews are awaiting action.</p>}
        {lifecycleQueueStatus === 'ready' && [...lifecycleQueue.cancellations.map((request) => ({ ...request, kind: 'Cancellation', detail: request.reason })), ...lifecycleQueue.returns.map((request) => ({ ...request, kind: 'Return', detail: `${request.reason}${request.eligibility === 'review_required' ? ' · eligibility review required' : ''}` })), ...lifecycleQueue.refunds.map((request) => ({ ...request, kind: 'Refund review', detail: `${money(request.amount)} · ${request.reason}` }))].map((request) => (
          <article className="admin-lifecycle-queue-item" key={`${request.kind}-${request.id}`}>
            <div><strong>{request.kind} · {request.order.orderNumber}</strong><p>{request.detail}</p><small>{request.order.customer.name} · {dateTime(request.requestedAt)}</small></div>
            {request.kind === 'Refund review'
              ? <RefundStatusBadge status={request.status} />
              : <OrderBadge type="order" value={request.status} />}
            <button type="button" className="admin-order-view" onClick={() => onNavigate(`/admin/orders/${encodeURIComponent(request.order.id)}`)}>Review</button>
          </article>
        ))}
      </section>
      <div className="admin-orders-toolbar">
        <form className="admin-orders-filters" onSubmit={submitSearch}>
          <label className="admin-order-search"><span className="admin-order-sr-only">Search orders</span><input value={searchInput} onChange={(event) => setSearchInput(event.target.value)} placeholder="Order number or customer" /></label>
          <label><span className="admin-order-sr-only">Order status</span><select value={filters.status} onChange={(event) => updateFilter('status', event.target.value)}><option value="">All order statuses</option>{['pending', 'confirmed', 'processing', 'shipped', 'delivered', 'cancelled'].map((value) => <option key={value} value={value}>{label(value)}</option>)}</select></label>
          <label><span className="admin-order-sr-only">Payment status</span><select value={filters.paymentStatus} onChange={(event) => updateFilter('paymentStatus', event.target.value)}><option value="">All payment statuses</option>{['pending', 'processing', 'paid', 'failed', 'cancelled', 'refunded'].map((value) => <option key={value} value={value}>{label(value)}</option>)}</select></label>
          <label><span className="admin-order-sr-only">Shipment status</span><select value={filters.shipmentStatus} onChange={(event) => updateFilter('shipmentStatus', event.target.value)}><option value="">All shipment statuses</option>{['creating', 'created', 'in_transit', 'out_for_delivery', 'delivered', 'failed'].map((value) => <option key={value} value={value}>{label(value)}</option>)}</select></label>
          <label><span className="admin-order-sr-only">Payment method</span><select value={filters.paymentMethod} onChange={(event) => updateFilter('paymentMethod', event.target.value)}><option value="">All methods</option><option value="cod">Cash on delivery</option><option value="online">Online</option></select></label>
          <label><span className="admin-order-sr-only">From date</span><input aria-label="From date" type="date" value={filters.from} onChange={(event) => updateFilter('from', event.target.value)} /></label>
          <label><span className="admin-order-sr-only">To date</span><input aria-label="To date" type="date" value={filters.to} onChange={(event) => updateFilter('to', event.target.value)} /></label>
          <button type="submit" className="admin-product-button admin-product-button-muted">Search</button>
        </form>
      </div>

      {status === 'loading' && <div className="admin-product-feedback" role="status"><span className="admin-product-spinner" />Loading orders…</div>}
      {status === 'error' && <div className="admin-product-feedback is-error" role="alert"><strong>Orders couldn’t load</strong><p>{error}</p><button type="button" className="admin-product-button admin-product-button-muted" onClick={() => { setStatus('loading'); setError(''); setReload((current) => current + 1) }}>Try again</button></div>}
      {status === 'ready' && !items.length && <div className="admin-product-feedback is-empty" role="status"><span aria-hidden="true">▤</span><strong>{pagination.total ? 'No orders match these filters' : 'No orders yet'}</strong><p>{pagination.total ? 'Adjust the search or filters to find an order.' : 'New customer orders will appear here.'}</p></div>}
      {status === 'ready' && items.length > 0 && (
        <>
          <div
            ref={orderTableWrapRef}
            className="admin-order-table-wrap"
            role="region"
            aria-label="Orders table"
            aria-describedby="admin-orders-scroll-instructions"
            tabIndex={tableOverflows ? 0 : undefined}
          >
            <span id="admin-orders-scroll-instructions" className="admin-order-sr-only">Focus this region and use the arrow keys or horizontal scrollbar to view all columns.</span>
            <table className="admin-order-table">
              <caption className="admin-order-sr-only">Orders matching the current search and filters</caption>
              <thead><tr><th scope="col">Order</th><th scope="col">Customer</th><th scope="col">Date</th><th scope="col">Total</th><th scope="col">Method / payment</th><th scope="col">Order status</th><th scope="col">Shipment</th><th scope="col"><span className="admin-order-sr-only">Actions</span></th></tr></thead>
              <tbody>{items.map((order) => (
                <tr key={order.id}>
                  <td><strong className="admin-order-number">{order.orderNumber}</strong></td>
                  <td><span className="admin-order-customer"><strong>{order.customer.name}</strong><small>{order.customer.email}</small></span></td>
                  <td>{dateTime(order.createdAt)}</td>
                  <td><strong>{money(order.total)}</strong></td>
                  <td><span className="admin-order-payment-method">{order.paymentMethod === 'cod' ? 'Cash on delivery' : label(order.paymentMethod)}</span><OrderBadge type="payment" value={order.paymentStatus} /></td>
                  <td><OrderBadge type="order" value={order.status} /></td>
                  <td><OrderBadge type="shipment" value={order.shipmentStatus} /></td>
                  <td><button type="button" className="admin-order-view" onClick={() => onNavigate(`/admin/orders/${encodeURIComponent(order.id)}`)}>View</button></td>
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

function addressLines(address) {
  if (!address || typeof address !== 'object') return []
  return [
    address.fullName,
    address.line1,
    address.locality,
    [address.city, address.state, address.pincode].filter(Boolean).join(', '),
    address.phone,
    address.landmark,
  ].filter(Boolean)
}

function OrderDetails({ orderId, onNavigate }) {
  const [order, setOrder] = useState(null)
  const [status, setStatus] = useState('loading')
  const [error, setError] = useState('')
  const [statusMessage, setStatusMessage] = useState('')
  const [markProcessingBusy, setMarkProcessingBusy] = useState(false)
  const markProcessingInFlight = useRef(false)
  const [lifecycleBusy, setLifecycleBusy] = useState(false)
  const [lifecycleNote, setLifecycleNote] = useState('')
  const [shipmentReference, setShipmentReference] = useState('')
  const [refundAmount, setRefundAmount] = useState('')
  const [verifiedCapturedAmount, setVerifiedCapturedAmount] = useState('')
  const [verificationReference, setVerificationReference] = useState('')
  const [refundReason, setRefundReason] = useState('')

  useEffect(() => {
    let active = true
    getAdminOrder(orderId)
      .then((result) => {
        if (!active) return
        setOrder(result)
        setStatus('ready')
      })
      .catch((requestError) => {
        if (!active) return
        setError(requestError.message)
        setStatus('error')
      })
    return () => { active = false }
  }, [orderId])

  async function markProcessing() {
    if (markProcessingInFlight.current) return
    markProcessingInFlight.current = true
    setMarkProcessingBusy(true)
    setStatusMessage('')
    setError('')
    try {
      const updated = await markAdminOrderProcessing(orderId)
      setOrder(updated)
      setStatusMessage('Order moved to processing.')
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      markProcessingInFlight.current = false
      setMarkProcessingBusy(false)
    }
  }

  async function submitLifecycleAction(path, method, body, message) {
    setLifecycleBusy(true)
    setError('')
    setStatusMessage('')
    try {
      await submitAdminOrderAction(orderId, path, method, body)
      const updated = await getAdminOrder(orderId)
      setOrder(updated)
      setStatusMessage(message)
      return true
    } catch (requestError) {
      setError(requestError.message)
      return false
    } finally {
      setLifecycleBusy(false)
    }
  }

  async function submitManualRefundReview(event) {
    event.preventDefault()
    const body = {
      amount: Number(refundAmount),
      reason: refundReason,
    }
    if (needsManualPaymentEvidence) {
      body.verifiedCapturedAmount = Number(verifiedCapturedAmount)
      body.verificationReference = verificationReference
    }
    const submitted = await submitLifecycleAction('/refund-reviews', 'POST', body, 'Manual refund review created. No money was transferred.')
    if (submitted) {
      setRefundAmount('')
      setVerifiedCapturedAmount('')
      setVerificationReference('')
      setRefundReason('')
    }
  }

  if (status === 'loading') return <div className="admin-product-feedback" role="status"><span className="admin-product-spinner" />Loading order…</div>
  if (status === 'error') return <div className="admin-product-feedback is-error" role="alert"><strong>Order couldn’t load</strong><p>{error}</p><button type="button" className="admin-product-button admin-product-button-muted" onClick={() => onNavigate('/admin/orders')}>Back to orders</button></div>

  const address = addressLines(order.shippingAddress)
  const refundReviewAlreadyExists = order.refundReviews?.some((review) => (
    (review.source === 'cancellation' && review.cancellationRequestId === order.cancellationRequest?.id)
    || (review.source === 'return' && review.returnRequestId === order.returnRequest?.id)
  ))
  const canCreateManualRefund = !refundReviewAlreadyExists
    && (order.cancellationRequest?.status === 'cancelled' || order.returnRequest?.status === 'approved')
    && (order.paymentMethod === 'cod' || order.paymentStatus === 'paid')
  const needsManualPaymentEvidence = order.paymentMethod === 'cod' || !order.hasVerifiedCapturedPayment
  return (
    <section className="admin-order-details">
      <div className="admin-order-detail-heading">
        <button type="button" className="admin-order-back" onClick={() => onNavigate('/admin/orders')}>← All orders</button>
        <div><p className="admin-eyebrow">ORDER PLACED {dateTime(order.createdAt)}</p><h2>{order.orderNumber}</h2></div>
        {order.status === 'confirmed' && <button type="button" className="admin-product-button admin-product-button-primary" disabled={markProcessingBusy} onClick={markProcessing}>Mark processing</button>}
      </div>
      {statusMessage && <p className="admin-order-success" role="status">{statusMessage}</p>}
      {error && <p className="admin-product-form-error" role="alert">{error}</p>}

      <div className="admin-order-detail-grid">
        <article className="admin-order-panel">
          <div className="admin-order-panel-heading"><h3>Order information</h3><OrderBadge type="order" value={order.status} /></div>
          <dl className="admin-order-facts">
            <div><dt>Payment status</dt><dd><OrderBadge type="payment" value={order.paymentStatus} /></dd></div>
            <div><dt>Payment method</dt><dd>{order.paymentMethod === 'cod' ? 'Cash on delivery' : label(order.paymentMethod)}</dd></div>
            <div><dt>Currency</dt><dd>{order.currency}</dd></div>
            <div><dt>Delivery method</dt><dd>{label(order.deliveryMethod)}</dd></div>
          </dl>
          <div className="admin-order-total-list">
            <div><span>Subtotal</span><strong>{money(order.subtotal)}</strong></div>
            <div><span>Discount{order.couponCode ? ` (${order.couponCode})` : ''}</span><strong>−{money(order.discount)}</strong></div>
            <div><span>Shipping</span><strong>{money(order.shipping)}</strong></div>
            {order.paymentMethod === 'cod' && Number(order.codFee) > 0 && <div><span>COD fee</span><strong>{money(order.codFee)}</strong></div>}
            <div className="is-grand-total"><span>Grand total</span><strong>{money(order.total)}</strong></div>
          </div>
          <p className="admin-order-tax-note">Tax/GST is not stored separately for this order.</p>
        </article>

        <article className="admin-order-panel">
          <div className="admin-order-panel-heading"><h3>Customer</h3></div>
          <p className="admin-order-customer-name">{order.customer.name}</p>
          <a href={`mailto:${encodeURIComponent(order.customer.email)}`}>{order.customer.email}</a>
          {order.customer.phone && <a href={`tel:${order.customer.phone}`}>{order.customer.phone}</a>}
        </article>

        <article className="admin-order-panel admin-order-items-panel">
          <div className="admin-order-panel-heading"><h3>Items</h3><span>{order.items.length} {order.items.length === 1 ? 'item' : 'items'}</span></div>
          {order.items.map((item) => (
            <div className="admin-order-item" key={item.id}>
              <img src={item.image} alt="" loading="lazy" decoding="async" />
              <div><strong>{item.name}</strong><small>{item.quantity} × {money(item.unitPrice)}</small>{typeof item.freeDelivery === 'boolean' && <small>{item.freeDelivery ? 'Free Delivery' : 'Paid Delivery'}</small>}</div>
              <strong>{money(item.lineTotal)}</strong>
            </div>
          ))}
        </article>

        <article className="admin-order-panel">
          <div className="admin-order-panel-heading"><h3>Shipping address</h3></div>
          {address.length ? <address>{address.map((line, index) => <span key={`${line}-${index}`}>{line}</span>)}</address> : <p className="admin-order-muted">No address snapshot is available.</p>}
        </article>

        <article className="admin-order-panel admin-order-shipment-panel">
          <div className="admin-order-panel-heading"><h3>Shipment</h3><OrderBadge type="shipment" value={order.shipment.status} /></div>
          <dl className="admin-order-facts">
            <div><dt>Provider / carrier</dt><dd>{order.shipment.courier || (order.shipment.id?.startsWith('mock_shipment_') ? 'Mock shipping' : '—')}</dd></div>
            <div><dt>Shipment reference</dt><dd>{order.shipment.id || '—'}</dd></div>
            <div><dt>AWB / tracking reference</dt><dd>{order.shipment.awbCode || '—'}</dd></div>
            <div><dt>Created</dt><dd>{order.shipment.createdAt ? dateTime(order.shipment.createdAt) : '—'}</dd></div>
          </dl>
          {order.shipment.trackingUrl && <a href={order.shipment.trackingUrl} target="_blank" rel="noreferrer">Open tracking ↗</a>}
          {order.shipment.error && <p className="admin-order-shipment-error">{order.shipment.error}</p>}
        </article>

        {order.cancellationRequest && <article className="admin-order-panel admin-lifecycle-panel">
          <div className="admin-order-panel-heading"><h3>Cancellation review</h3><OrderBadge type="order" value={order.cancellationRequest.status} /></div>
          <p><strong>Customer reason:</strong> {order.cancellationRequest.reason}</p>
          {order.cancellationRequest.decisionNote && <p><strong>Review note:</strong> {order.cancellationRequest.decisionNote}</p>}
          {order.cancellationRequest.status === 'requested' && <>
            <label className="admin-lifecycle-label">Review note<textarea value={lifecycleNote} onChange={(event) => setLifecycleNote(event.target.value)} maxLength={2000} rows={3} /></label>
            <div className="admin-lifecycle-actions">
              <button type="button" className="admin-product-button admin-product-button-primary is-success" disabled={lifecycleBusy} onClick={() => submitLifecycleAction('/cancellation-request', 'PATCH', { decision: 'approved', note: lifecycleNote }, 'Cancellation approved. The order and any refund remain separate states.')}>Approve cancellation</button>
              <button type="button" className="admin-product-button admin-product-button-muted is-danger" disabled={lifecycleBusy} onClick={() => submitLifecycleAction('/cancellation-request', 'PATCH', { decision: 'rejected', note: lifecycleNote }, 'Cancellation request rejected.')}>Reject request</button>
            </div>
          </>}
          {['shipment_cancellation_pending', 'shipment_cancellation_failed'].includes(order.cancellationRequest.status) && <>
            <p className="admin-lifecycle-warning">Use the courier dashboard to cancel the shipment first. Do not mark the order cancelled until the courier confirms it.</p>
            <label className="admin-lifecycle-label">Courier cancellation reference<input value={shipmentReference} onChange={(event) => setShipmentReference(event.target.value)} maxLength={160} /></label>
            <label className="admin-lifecycle-label">Follow-up note<textarea value={lifecycleNote} onChange={(event) => setLifecycleNote(event.target.value)} maxLength={2000} rows={3} /></label>
            <div className="admin-lifecycle-actions">
              <button type="button" className="admin-product-button admin-product-button-primary" disabled={lifecycleBusy || shipmentReference.trim().length < 1} onClick={() => submitLifecycleAction('/cancellation-request/shipment-confirmation', 'POST', { confirmed: true, reference: shipmentReference, note: lifecycleNote }, 'Courier cancellation confirmed and order cancellation recorded.')}>Confirm courier cancellation</button>
              <button type="button" className="admin-product-button admin-product-button-muted" disabled={lifecycleBusy} onClick={() => submitLifecycleAction('/cancellation-request/shipment-confirmation', 'POST', { confirmed: false, reference: shipmentReference, note: lifecycleNote }, 'Courier cancellation failure recorded. The order remains active.')}>Record cancellation not confirmed</button>
            </div>
          </>}
          {order.cancellationRequest.status === 'shipment_cancellation_pending' && <p className="admin-lifecycle-warning">Shipment cancellation is pending manual courier follow-up. Inventory remains reserved and the order is not yet cancelled.</p>}
        </article>}

        {order.returnRequest && <article className="admin-order-panel admin-lifecycle-panel">
          <div className="admin-order-panel-heading"><h3>Return review</h3><OrderBadge type="order" value={order.returnRequest.status} /></div>
          <p><strong>Customer reason:</strong> {order.returnRequest.reason}</p>
          <p><strong>Eligibility:</strong> {order.returnRequest.eligibility === 'eligible' ? 'Policy snapshot permits a request; review still required.' : 'Review required because saved policy or delivery evidence is incomplete.'}</p>
          <ul className="admin-lifecycle-items">{order.returnRequest.items.map((item) => <li key={item.orderItemId}>{item.orderItem?.name || 'Order item'} · quantity {item.quantity}</li>)}</ul>
          {order.returnRequest.status === 'requested' && <>
            <label className="admin-lifecycle-label">Review note<textarea value={lifecycleNote} onChange={(event) => setLifecycleNote(event.target.value)} maxLength={2000} rows={3} /></label>
            <div className="admin-lifecycle-actions">
              <button type="button" className="admin-product-button admin-product-button-primary is-success" disabled={lifecycleBusy} onClick={() => submitLifecycleAction('/return-request', 'PATCH', { decision: 'approved', note: lifecycleNote }, 'Return request approved for manual follow-up. No refund was transferred.')}>Approve return request</button>
              <button type="button" className="admin-product-button admin-product-button-muted is-danger" disabled={lifecycleBusy} onClick={() => submitLifecycleAction('/return-request', 'PATCH', { decision: 'rejected', note: lifecycleNote }, 'Return request rejected.')}>Reject request</button>
            </div>
          </>}
          {order.returnRequest.decisionNote && <p><strong>Review note:</strong> {order.returnRequest.decisionNote}</p>}
          <p className="admin-lifecycle-warning">Return approval records the review decision only. No return shipment or refund is completed by this action.</p>
        </article>}

        {(order.refundReviews || []).length > 0 && <article className="admin-order-panel admin-lifecycle-panel">
          <div className="admin-order-panel-heading"><h3>Refund reviews</h3><span>{order.refundReviews.length} record(s)</span></div>
          {order.refundReviews.map((review) => <div className="admin-lifecycle-record" key={review.id}>
            <div className="admin-refund-record-heading"><RefundStatusBadge status={review.status} /><span>{dateTime(review.requestedAt)}</span></div>
            <p>{refundStatusDetails(review.status).note}</p>
            <dl className="admin-order-facts admin-refund-facts">
              <div><dt>Refund review ID</dt><dd>{review.id}</dd></div>
              <div><dt>Original order ID</dt><dd>{order.id}</dd></div>
              <div><dt>Original payment ID</dt><dd>Unavailable — not exposed in the refund review response</dd></div>
              <div><dt>Payment provider</dt><dd>Unavailable — not exposed in the refund review response</dd></div>
              <div><dt>Payment attempt ID</dt><dd>{review.paymentAttemptId || 'Unavailable'}</dd></div>
              <div><dt>Requested amount</dt><dd>{money(review.requestedAmount)} {review.currency}</dd></div>
              <div><dt>Approved amount</dt><dd>Unavailable — no separate approved amount is recorded</dd></div>
              <div><dt>Processing amount</dt><dd>Unavailable — no refund transaction is recorded</dd></div>
              <div><dt>Actual refunded amount</dt><dd>Unavailable — settlement is not recorded</dd></div>
              <div><dt>Failed amount</dt><dd>Unavailable — no refund transaction failure is recorded</dd></div>
              <div><dt>Provider refund ID</dt><dd>Unavailable — not recorded</dd></div>
              <div><dt>Settlement status</dt><dd>Unverified</dd></div>
              <div><dt>Refund initiated date</dt><dd>Unavailable — no transaction is recorded</dd></div>
              <div><dt>Completed / failed date</dt><dd>Unavailable — not recorded</dd></div>
              <div><dt>Failure reason</dt><dd>Unavailable — no refund failure is recorded</dd></div>
              <div><dt>Verified refundable balance at review</dt><dd>{money(review.verifiedRefundableBalance)} {review.currency}</dd></div>
            </dl>
            <p><strong>Request reason:</strong> {review.reason}</p>
            {review.verificationReference && <small>Payment verification reference · {review.verificationReference}</small>}
            {review.reviewedAt && <p><strong>Admin decision:</strong> {label(review.status)} · {dateTime(review.reviewedAt)}</p>}
            {review.reviewedByUserId && <small>Reviewed by admin ID · {review.reviewedByUserId}</small>}
            {review.reviewNote && <p><strong>Admin decision note:</strong> {review.reviewNote}</p>}
            <ol className="admin-refund-timeline" aria-label="Refund review timeline">
              <li><span>Refund review requested</span><time dateTime={review.requestedAt}>{dateTime(review.requestedAt)}</time></li>
              {review.reviewedAt && <li><span>Admin decision recorded: {label(review.status)}</span><time dateTime={review.reviewedAt}>{dateTime(review.reviewedAt)}</time></li>}
              <li><span>Refund settlement</span><span>Unverified — no provider settlement evidence</span></li>
            </ol>
            {review.status === 'manual_review' && <>
              <label className="admin-lifecycle-label">Review note<textarea value={lifecycleNote} onChange={(event) => setLifecycleNote(event.target.value)} maxLength={2000} rows={3} /></label>
              <div className="admin-lifecycle-actions">
                <button type="button" className="admin-product-button admin-product-button-primary is-success" disabled={lifecycleBusy} onClick={() => submitLifecycleAction(`/refund-reviews/${encodeURIComponent(review.id)}`, 'PATCH', { decision: 'approved_for_manual_processing', note: lifecycleNote }, 'Refund review approved for manual processing. No money was transferred.')}>Approve for manual processing</button>
                <button type="button" className="admin-product-button admin-product-button-muted is-danger" disabled={lifecycleBusy} onClick={() => submitLifecycleAction(`/refund-reviews/${encodeURIComponent(review.id)}`, 'PATCH', { decision: 'rejected', note: lifecycleNote }, 'Refund review rejected.')}>Reject refund review</button>
              </div>
            </>}
          </div>)}
        </article>}
        {(order.refundReviews || []).length === 0 && <article className="admin-order-panel admin-lifecycle-panel">
          <div className="admin-order-panel-heading"><h3>Refund tracking</h3></div>
          <p>No refund review is recorded for this order. Refund settlement is not verified by the available records.</p>
        </article>}

        {canCreateManualRefund && <article className="admin-order-panel admin-lifecycle-panel">
          <div className="admin-order-panel-heading"><h3>Record verified payment for refund review</h3></div>
          <p className="admin-lifecycle-warning">{needsManualPaymentEvidence
            ? 'Verify the actual captured/COD payment and remaining refundable balance using the payment or courier records. This creates a manual review only; it does not contact a payment provider or transfer money.'
            : 'A captured online payment is recorded. Enter the refund amount after policy review; the server caps it at the remaining verified capture. This does not contact a payment provider or transfer money.'}</p>
          <form className="admin-lifecycle-form" onSubmit={submitManualRefundReview}>
            <label className="admin-lifecycle-label">Requested refund amount<input type="number" min="0.01" step="0.01" required value={refundAmount} onChange={(event) => setRefundAmount(event.target.value)} /></label>
            {needsManualPaymentEvidence && <>
              <label className="admin-lifecycle-label">Verified captured amount<input type="number" min="0.01" step="0.01" required value={verifiedCapturedAmount} onChange={(event) => setVerifiedCapturedAmount(event.target.value)} /></label>
              <label className="admin-lifecycle-label">Payment verification reference<input minLength={3} maxLength={200} required value={verificationReference} onChange={(event) => setVerificationReference(event.target.value)} /></label>
            </>}
            <label className="admin-lifecycle-label">Reason<textarea minLength={5} maxLength={2000} required rows={3} value={refundReason} onChange={(event) => setRefundReason(event.target.value)} /></label>
            <button type="submit" className="admin-product-button admin-product-button-primary" disabled={lifecycleBusy}>Create manual refund review</button>
          </form>
        </article>}
      </div>
    </section>
  )
}

export default function AdminOrders({ path, onNavigate }) {
  const detailMatch = path.match(/^\/admin\/orders\/([^/]+)$/)
  return detailMatch
    ? <OrderDetails orderId={decodeURIComponent(detailMatch[1])} onNavigate={onNavigate} />
    : <OrderList onNavigate={onNavigate} />
}
