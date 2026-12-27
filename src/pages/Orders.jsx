import { optimizedImageUrl } from '../data/optimized-image'
import { useEffect, useState } from 'react'
import { formatPrice } from '../data/storeUtils'
import { isDemoProduct } from '../data/demo-catalogue'
import { apiConfigured as configuredApi } from '../api/client'
import { downloadOrderInvoice as downloadOrderInvoiceFile, getOrderDetails, getOrderTracking, requestOrderCancellation, requestOrderReturn } from '../api/orders.api'
import StorefrontLoadingState from '../StorefrontLoadingState'
import { PageLink, PageHeading } from './PageLayout'
import { triggerDownload, getPaymentStatusLabel } from './orderUtils'

const SHIPPING_NOTICE_KEY = 'uvsprime_order'

function trackingStage(value) {
  const normalized = String(value || '').toLowerCase().replace(/[_-]+/g, ' ')
  if (/\b(delivered|delivery complete)\b/.test(normalized)) return 4
  if (/\bout for delivery\b/.test(normalized)) return 3
  if (/\b(shipped|in transit|picked up|pickup completed|dispatched)\b/.test(normalized)) return 2
  if (/\b(processing|created|packed|manifest|ready to ship|pickup scheduled)\b/.test(normalized)) return 1
  return null
}

function trackingEventStage(event) {
  return trackingStage(event.status) ?? trackingStage(event.description)
}

function OrderProgress({ status, order, tracking }) {
  const normalizedStatus = String(status || '').toLowerCase()
  const cancelled = normalizedStatus === 'cancelled'
  const labels = ['Ordered', 'Processing', 'Shipped', 'Out for delivery', 'Delivered']
  const orderStage = {
    pending: 0,
    confirmed: 0,
    processing: 1,
    shipped: 2,
    delivered: 4,
  }[normalizedStatus]
  const shipmentStage = trackingStage(tracking?.status)
  const events = Array.isArray(tracking?.events) ? tracking.events : []
  const sortedEvents = [...events].sort((left, right) => (
    new Date(left.occurredAt || 0).getTime() - new Date(right.occurredAt || 0).getTime()
  ))
  const eventStages = events.map(trackingEventStage).filter((value) => value !== null)
  const stage = Math.max(orderStage ?? 0, shipmentStage ?? 0, ...eventStages)
  const orderedAt = tracking?.milestones?.orderedAt || order?.createdAt
  const milestoneDate = (key, step) => {
    const storedDate = tracking?.milestones?.[key] || order?.[key]
    if (storedDate) return storedDate
    const event = sortedEvents.find((item) => trackingEventStage(item) === step && item.occurredAt)
    if (event) return event.occurredAt
    return key === 'processingAt' ? tracking?.milestones?.processingAt : undefined
  }
  const dates = [
    orderedAt,
    milestoneDate('processingAt', 1),
    milestoneDate('shippedAt', 2),
    milestoneDate('outForDeliveryAt', 3),
    milestoneDate('deliveredAt', 4),
  ]
  return cancelled
    ? <p className="order-cancelled-state" role="status">This order was cancelled.</p>
    : <ol className="order-milestone-stepper" aria-label={`Order progress: ${labels[stage]}`}>
      {labels.map((label, index) => {
        const date = dates[index]
        const validDate = date && !Number.isNaN(new Date(date).getTime())
        const state = index < stage ? 'is-complete' : index === stage ? 'is-current' : ''
        return <li key={label} className={`${state}${index < stage ? ' is-connected' : ''}`}>
          <span className="order-milestone-dot" aria-hidden="true">{index < stage ? '✓' : ''}</span>
          <strong aria-current={index === stage ? 'step' : undefined}>{label}</strong>
          <small>{validDate
            ? <time dateTime={new Date(date).toISOString()}>{new Date(date).toLocaleString()}</time>
            : index === stage ? 'In progress' : index < stage ? 'Update time unavailable' : 'Awaiting update'}</small>
        </li>
      })}
    </ol>
}

function customerOrderItem(item) {
  const quantity = Number(item.quantity || 0)
  const unitPrice = Number(item.unitPrice ?? item.price ?? 0)
  return {
    id: item.id || item.productId,
    productName: item.productName || item.name || 'Product',
    image: item.image,
    sku: item.sku || null,
    variantAttributes: item.variantAttributes || null,
    freeDelivery: typeof item.freeDelivery === 'boolean' ? item.freeDelivery : null,
    quantity,
    unitPrice,
    lineTotal: Number(item.lineTotal ?? unitPrice * quantity),
  }
}

function hasDemoOrderItems(order) {
  return Array.isArray(order?.items) && order.items.some(isDemoProduct)
}

export function OrderSuccessPage({ navigate, apiConfigured = configuredApi, authLoading = false, currentUser }) {
  const [orderSnapshot] = useState(() => {
    try { return JSON.parse(localStorage.getItem(SHIPPING_NOTICE_KEY) || 'null') } catch { return null }
  })
  const snapshotHasDemoItems = hasDemoOrderItems(orderSnapshot)
  const [order, setOrder] = useState(orderSnapshot)
  const [orderStatus, setOrderStatus] = useState(apiConfigured && orderSnapshot?.id && !snapshotHasDemoItems ? 'loading' : 'ready')
  const [orderRetry, setOrderRetry] = useState(0)
  const [orderError, setOrderError] = useState('')
  const [tracking, setTracking] = useState(null)
  const [trackingStatus, setTrackingStatus] = useState(apiConfigured && orderSnapshot?.id && !snapshotHasDemoItems ? 'loading' : 'idle')
  const [trackingError, setTrackingError] = useState('')
  const [invoiceLoading, setInvoiceLoading] = useState(false)
  const [invoiceError, setInvoiceError] = useState('')
  const currentUserId = currentUser?.id
  useEffect(() => {
    if (!apiConfigured || snapshotHasDemoItems || authLoading || !currentUserId || !orderSnapshot?.id) return undefined
    let active = true
    getOrderDetails(orderSnapshot.id)
      .then((result) => {
        if (!active) return
        if (hasDemoOrderItems(result)) {
          setOrderError('Demo products cannot appear in real order confirmation.')
          setOrderStatus('not-found')
          return
        }
        setOrder({ ...result, number: result.orderNumber, userId: orderSnapshot.userId })
        setOrderStatus('ready')
      })
      .catch((error) => {
        if (!active) return
        setOrderError(error.status === 404 ? 'This order is not available in your account.' : error.message)
        setOrderStatus(error.status === 404 ? 'not-found' : 'error')
      })
    return () => { active = false }
  }, [apiConfigured, snapshotHasDemoItems, authLoading, currentUserId, orderSnapshot?.id, orderSnapshot?.userId, orderRetry])
  const [trackingRetry, setTrackingRetry] = useState(0)
  useEffect(() => {
    if (!apiConfigured || snapshotHasDemoItems || hasDemoOrderItems(order) || orderStatus !== 'ready' || !order?.id || !currentUserId) return undefined
    let active = true
    getOrderTracking(order.id)
      .then((result) => {
        if (!active) return
        setTracking(result)
        setTrackingStatus('ready')
      })
      .catch((error) => {
        if (!active) return
        setTrackingError(error.message)
        setTrackingStatus('error')
      })
    return () => { active = false }
  }, [apiConfigured, snapshotHasDemoItems, order, orderStatus, currentUserId, trackingRetry])
  function retryTracking() {
    setTrackingError('')
    setTrackingStatus('loading')
    setTrackingRetry((retry) => retry + 1)
  }
  async function downloadInvoice() {
    if (snapshotHasDemoItems || hasDemoOrderItems(order)) {
      setInvoiceError('Demo products do not have a real order invoice.')
      return
    }
    setInvoiceError('')
    setInvoiceLoading(true)
    try {
      triggerDownload(await downloadOrderInvoiceFile(order.id))
    } catch (error) {
      setInvoiceError(error.message || 'The invoice could not be downloaded. Please try again.')
    } finally {
      setInvoiceLoading(false)
    }
    if (snapshotHasDemoItems || hasDemoOrderItems(order)) return <main className="page-shell order-success-page"><span className="eyebrow">DEMO CATALOGUE</span><h1>No real order was placed.</h1><p className="success-intro">Demo products cannot enter order confirmation or payment flows.</p><button className="button button-primary" type="button" onClick={() => navigate('/cart')}>Return to demo bag</button></main>
  }
  if (apiConfigured && (authLoading || (!currentUser && orderSnapshot?.id))) return <main className="page-shell order-success-page"><p role="status">{authLoading ? 'Restoring your account…' : 'Sign in to view this order confirmation.'}</p>{!authLoading && <button className="button button-primary" type="button" onClick={() => navigate('/login')}>Sign in</button>}</main>
  if (!apiConfigured || !orderSnapshot?.id) return <main className="page-shell order-success-page"><span className="eyebrow">ORDER CONFIRMATION</span><h1>No confirmed order to show.</h1><p className="success-intro">{apiConfigured ? 'Your orders are available from your account.' : 'The store service is not connected, so no order can be confirmed in this preview.'}</p><button className="button button-primary" type="button" onClick={() => navigate(apiConfigured ? '/account?section=Orders' : '/cart')}>{apiConfigured ? 'View orders' : 'Return to your bag'}</button></main>
  if (orderStatus === 'loading') return <main className="page-shell order-success-page"><StorefrontLoadingState compact>Loading your order confirmation…</StorefrontLoadingState></main>
  if (!orderSnapshot) return <main className="page-shell order-success-page"><span className="eyebrow">ORDER CONFIRMATION</span><h1>No recent order to show.</h1><p className="success-intro">Your orders are available from your account.</p><button className="button button-primary" type="button" onClick={() => navigate('/account?section=Orders')}>View orders</button></main>
  if (orderStatus === 'not-found') return <main className="page-shell order-success-page"><span className="eyebrow">ORDER CONFIRMATION</span><h1>We couldn’t load this order.</h1><p className="form-feedback error" role="alert">{orderError}</p><button className="button button-primary" type="button" onClick={() => navigate('/account?section=Orders')}>View orders</button></main>
  if (orderStatus === 'error') return <main className="page-shell order-success-page"><span className="eyebrow">ORDER CONFIRMATION</span><h1>Your order is saved.</h1><p className="form-feedback error" role="alert">{orderError}</p><button className="button button-outline" type="button" onClick={() => { setOrderError(''); setOrderStatus('loading'); setOrderRetry((retry) => retry + 1) }}>Retry</button></main>
  const items = (order?.items || []).map(customerOrderItem)
  const displayNumber = order?.orderNumber || order?.number
  const normalizedOrderStatus = String(order.status || '').toLowerCase()
  const normalizedPaymentStatus = String(order.paymentStatus || '').toLowerCase()
  const paymentUnconfirmed = order.paymentMethod === 'online' && normalizedPaymentStatus !== 'paid'
  const cancelled = normalizedOrderStatus === 'cancelled'
  const orderConfirmed = ['confirmed', 'processing', 'shipped', 'delivered'].includes(normalizedOrderStatus)
  const paymentNeedsAttention = ['failed', 'cancelled'].includes(normalizedPaymentStatus)
  const confirmationPending = !cancelled && (!orderConfirmed || paymentUnconfirmed || paymentNeedsAttention)
  const confirmationClass = cancelled
    ? 'order-success-page--cancelled'
    : confirmationPending
      ? `order-success-page--pending${normalizedPaymentStatus === 'failed' ? ' order-success-page--payment-failed' : normalizedPaymentStatus === 'cancelled' ? ' order-success-page--payment-cancelled' : normalizedPaymentStatus === 'processing' ? ' order-success-page--payment-processing' : ''}`
      : 'order-success-page--confirmed'
  const confirmationTitle = cancelled
    ? 'Order status updated.'
    : normalizedPaymentStatus === 'failed'
      ? 'Payment failed.'
      : normalizedPaymentStatus === 'cancelled'
        ? 'Payment was cancelled.'
        : normalizedPaymentStatus === 'processing'
          ? 'Payment is processing.'
          : paymentUnconfirmed
            ? 'Payment confirmation pending.'
            : !orderConfirmed
              ? 'Order confirmation pending.'
              : 'Your order is confirmed.'
  const confirmationMessage = cancelled
    ? 'This order was cancelled. Its latest payment status is shown below.'
    : normalizedPaymentStatus === 'failed'
      ? 'The payment was not completed. Check the latest status below or visit your orders for available next steps.'
      : normalizedPaymentStatus === 'cancelled'
        ? 'The payment was cancelled and has not been confirmed. Visit your orders for available next steps.'
        : normalizedPaymentStatus === 'processing'
          ? 'The payment is still processing. The order and payment statuses below reflect the latest available information.'
          : paymentUnconfirmed
            ? 'Your order details are shown below. Payment has not been confirmed.'
            : !orderConfirmed
              ? 'Your order details are shown below. The current order status is shown here.'
              : 'Your order details are shown below.'
  return <main className={`page-shell order-success-page ${confirmationClass}`}>
    <div className="success-icon" aria-hidden="true">{cancelled ? '×' : confirmationPending ? '!' : '✓'}</div><span className="eyebrow">ORDER UPDATE</span>
    <h1>{confirmationTitle}</h1><p className="success-intro">{confirmationMessage}</p>
    <section className={`success-next-step${confirmationPending || cancelled ? ' is-pending' : ''}`} aria-label="Next steps">
      <strong>{cancelled ? 'Order update' : confirmationPending ? 'What happens next' : 'Your order details'}</strong>
      <p>{cancelled
        ? 'Review the latest order and payment status below. Your account orders contain any available follow-up actions.'
        : confirmationPending
          ? 'The order is not confirmed as complete yet. Check the statuses below and use your account orders for any available follow-up actions.'
          : tracking?.trackingUrl
            ? 'Your order is confirmed. Use the tracking link below for delivery updates, or view the full order details.'
            : 'Your order is confirmed. View the full order details for updates when they become available.'}</p>
    </section>
    <div className="success-order-card">
      <div className="success-order-heading"><div><span>ORDER NUMBER</span><strong>{displayNumber}</strong></div><span className="order-status" data-status={normalizedOrderStatus || 'unknown'}>{order.status}</span></div>
      <OrderProgress status={order.status} order={order} tracking={tracking} />
      {order.paymentMethod && <div className="summary-line payment-status-line" data-status={String(order.paymentStatus || 'unknown').toLowerCase()}><span>Payment</span><span>{order.paymentMethod === 'cod' ? 'Cash on Delivery' : 'Online'} · {getPaymentStatusLabel(order.paymentStatus)}</span></div>}
      {trackingStatus === 'loading' && <p role="status">Loading tracking information…</p>}
      {trackingStatus === 'ready' && tracking?.status && <div className="summary-line"><span>Shipment</span><span>{tracking.status}{tracking.courier ? ` · ${tracking.courier}` : ''}</span></div>}
      {trackingStatus === 'ready' && !tracking?.status && !tracking?.shipments?.length && <p className="tracking-unavailable">Tracking not available yet.</p>}
      {tracking?.shipments?.map((shipment) => <div className="summary-line" key={shipment.id}><span>{shipment.vendorName} · {shipment.method === 'manual' ? 'Manual Courier' : 'Shiprocket'}</span><span>{shipment.status?.replaceAll('_', ' ') || 'pending dispatch'}{shipment.courier ? ` · ${shipment.courier}` : ''}{shipment.trackingNumber ? ` · ${shipment.trackingNumber}` : ''}</span>{shipment.trackingUrl && <a className="text-button" href={shipment.trackingUrl} target="_blank" rel="noreferrer">Track</a>}</div>)}
      {trackingStatus === 'error' && <div className="form-feedback error" role="alert"><p>{trackingError}</p><button className="text-button" type="button" onClick={retryTracking}>Retry tracking</button></div>}
      {(tracking?.awbCode || order.awbCode) && <div className="summary-line"><span>Tracking reference</span><span>{tracking?.awbCode || order.awbCode}</span></div>}
      {tracking?.events?.length > 0 && <section className="success-tracking" role="list" aria-label="Shipment tracking"><h2>Delivery updates</h2>{tracking.events.map((event, index) => <div className="success-tracking-event" role="listitem" key={`${event.status}-${event.occurredAt}-${index}`}><span className="success-tracking-dot" aria-hidden="true" /><div><strong>{event.status.replaceAll('_', ' ')}</strong><time dateTime={event.occurredAt}>{event.location ? `${event.location} · ` : ''}{new Date(event.occurredAt).toLocaleString()}</time></div></div>)}</section>}
      {(tracking?.trackingUrl || order.trackingUrl) && <a className="text-button" href={tracking?.trackingUrl || order.trackingUrl} target="_blank" rel="noreferrer">Track your shipment</a>}
      {items.map((item) => <div className="success-order-item" key={item.id}><img src={optimizedImageUrl(item.image || '')} alt="" loading="lazy" decoding="async" /><span>{item.productName} <small>× {item.quantity}{item.variantAttributes ? ` · ${Object.values(item.variantAttributes).join(' / ')}` : ''}{item.sku ? ` · SKU ${item.sku}` : ''}</small>{typeof item.freeDelivery === 'boolean' && <small>{item.freeDelivery ? 'Free Delivery' : 'Paid Delivery'}</small>}</span><strong>{formatPrice(item.lineTotal)}</strong></div>)}
      {order.shippingAddress ? <div className="success-delivery"><strong>Delivering to</strong><span>{[order.shippingAddress.fullName, order.shippingAddress.line1, order.shippingAddress.locality, order.shippingAddress.city, order.shippingAddress.state, order.shippingAddress.pincode].filter(Boolean).join(', ')}</span></div> : order.address && <div className="success-delivery"><strong>Delivering to</strong><span>{order.address}</span></div>}
      <div className="summary-line"><span>Subtotal</span><span>{formatPrice(order.subtotal)}</span></div>
      {Number(order.discount) > 0 && <div className="summary-line summary-discount"><span>Discount{order.couponCode ? ` · ${order.couponCode}` : ''}</span><span>−{formatPrice(order.discount)}</span></div>}
      <div className="summary-line"><span>Shipping</span><span>{Number(order.shipping) ? formatPrice(order.shipping) : 'Complimentary'}</span></div>
      {order.paymentMethod === 'cod' && Number(order.codFee) > 0 && <div className="summary-line"><span>COD Fee</span><span>{formatPrice(order.codFee)}</span></div>}
      <div className="summary-total"><strong>Order total</strong><strong>{formatPrice(order.total)}</strong></div>
    </div>
    {invoiceError && <p className="form-feedback error" role="alert">{invoiceError}</p>}
    <div className="success-actions">{order?.id && order.userId && !authLoading && order.userId === currentUser?.id && apiConfigured && <PageLink className="button button-outline" to={`/account/orders/${encodeURIComponent(order.id)}`} navigate={navigate}>View order details</PageLink>}{order?.id && order.userId && !authLoading && order.userId === currentUser?.id && apiConfigured && <button className="button button-outline" type="button" disabled={invoiceLoading} onClick={downloadInvoice}>{invoiceLoading ? 'Preparing invoice…' : 'Download Invoice'}</button>}<button className="button button-primary" type="button" onClick={() => navigate('/products')}>Continue shopping</button><button className="button button-outline" type="button" onClick={() => navigate('/account?section=Orders')}>View orders</button></div>
  </main>
}

export function OrderDetailsPage({ orderKey, currentUser, authLoading, apiConfigured, navigate }) {
  const [order, setOrder] = useState(null)
  const [status, setStatus] = useState('loading')
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  const [tracking, setTracking] = useState(null)
  const [trackingStatus, setTrackingStatus] = useState('loading')
  const [trackingError, setTrackingError] = useState('')
  const [trackingRetry, setTrackingRetry] = useState(0)
  const [lifecycleBusy, setLifecycleBusy] = useState(false)
  const [lifecycleError, setLifecycleError] = useState('')
  const [lifecycleMessage, setLifecycleMessage] = useState('')
  const [cancellationReason, setCancellationReason] = useState('')
  const [returnReason, setReturnReason] = useState('')
  const [returnQuantities, setReturnQuantities] = useState({})
  const returnableItemIds = new Set((order?.items || [])
    .filter((item) => item.returnPolicyDisposition !== 'not_returnable')
    .map((item) => item.id))
  let orderId = ''
  try { orderId = decodeURIComponent(orderKey) } catch { /* invalid URL encoding */ }
  const currentUserId = currentUser?.id

  useEffect(() => {
    if (authLoading || !currentUserId || !apiConfigured || !orderId) return undefined
    let active = true
    getOrderDetails(orderId)
      .then((result) => {
        if (!active) return
        setOrder(result)
        setError('')
        setStatus('ready')
      })
      .catch((requestError) => {
        if (!active) return
        setError(requestError.status === 404 ? 'This order could not be found in your account.' : requestError.message)
        setStatus(requestError.status === 404 ? 'not-found' : 'error')
      })
    return () => { active = false }
  }, [orderId, authLoading, currentUserId, apiConfigured, retry])

  useEffect(() => {
    if (status !== 'ready' || !order?.id) return undefined
    let active = true
    getOrderTracking(order.id)
      .then((result) => {
        if (!active) return
        setTracking(result)
        setTrackingStatus('ready')
      })
      .catch((requestError) => {
        if (!active) return
        setTrackingError(requestError.message)
        setTrackingStatus('error')
      })
    return () => { active = false }
  }, [status, order?.id, trackingRetry])

  async function submitCancellationRequest(event) {
    event.preventDefault()
    setLifecycleBusy(true)
    setLifecycleError('')
    setLifecycleMessage('')
    try {
      const request = await requestOrderCancellation(order.id, { reason: cancellationReason })
      setOrder((current) => ({ ...current, cancellationRequest: request }))
      setCancellationReason('')
      setLifecycleMessage('Your cancellation request was submitted for review. The order is not cancelled unless its status updates.')
    } catch (requestError) {
      setLifecycleError(requestError.message)
    } finally {
      setLifecycleBusy(false)
    }
  }

  async function submitReturnRequest(event) {
    event.preventDefault()
    const selectedItems = Object.entries(returnQuantities)
      .filter(([orderItemId, quantity]) => returnableItemIds.has(orderItemId)
        && Number.isInteger(Number(quantity)) && Number(quantity) > 0)
      .map(([orderItemId, quantity]) => ({ orderItemId, quantity: Number(quantity) }))
    setLifecycleBusy(true)
    setLifecycleError('')
    setLifecycleMessage('')
    try {
      const request = await requestOrderReturn(order.id, { reason: returnReason, items: selectedItems })
      setOrder((current) => ({ ...current, returnRequest: request }))
      setReturnReason('')
      setReturnQuantities({})
      setLifecycleMessage('Your return request was submitted. Eligibility and next steps will be confirmed by UVS Prime.')
    } catch (requestError) {
      setLifecycleError(requestError.message)
    } finally {
      setLifecycleBusy(false)
    }
  }

  if (authLoading) return <main className="page-shell order-details-page order-details-state"><StorefrontLoadingState compact>Restoring your account…</StorefrontLoadingState></main>
  if (!currentUser) return <main className="page-shell order-details-page order-details-state"><PageHeading eyebrow="YOUR ORDERS" title="Sign in to view this order." description="Order details are only available to the signed-in customer." /><button className="button button-primary" type="button" onClick={() => navigate('/login')}>Sign in</button></main>
  if (!apiConfigured) return <main className="page-shell order-details-page order-details-state"><PageHeading eyebrow="YOUR ORDERS" title="Order details are unavailable." description="Connect to your UVS Prime account service to view order records." /></main>
  if (!orderId || status === 'not-found') return <main className="page-shell order-details-page order-details-state"><PageHeading eyebrow="YOUR ORDERS" title="Order not found." description={error || 'This order is not available in your account.'} /><PageLink className="button button-primary" to="/account?section=Orders" navigate={navigate}>Back to my orders</PageLink></main>
  if (status === 'loading') return <main className="page-shell order-details-page order-details-state"><StorefrontLoadingState compact>Loading order details…</StorefrontLoadingState></main>
  if (status === 'error') return <main className="page-shell order-details-page order-details-state"><PageHeading eyebrow="YOUR ORDERS" title="Order details could not be loaded." description={error || 'Please try again.'} /><div className="success-actions"><button className="button button-outline" type="button" onClick={() => { setStatus('loading'); setRetry((value) => value + 1) }}>Try again</button><PageLink className="button button-primary" to="/account?section=Orders" navigate={navigate}>Back to my orders</PageLink></div></main>

  const items = (order.items || []).map(customerOrderItem)
  const address = order.shippingAddress || {}
  const canRequestCancellation = !order.cancellationRequest
    && !order.shippedAt
    && ['pending', 'confirmed', 'processing'].includes(String(order.status || '').toLowerCase())
  const canRequestReturn = !order.returnRequest && String(order.status || '').toLowerCase() === 'delivered'
  const selectedReturnItems = Object.entries(returnQuantities)
    .filter(([orderItemId, quantity]) => returnableItemIds.has(orderItemId)
      && Number.isInteger(Number(quantity)) && Number(quantity) > 0)
  return <main className="page-shell order-details-page">
    <div className="breadcrumbs"><PageLink to="/" navigate={navigate}>Home</PageLink><span>/</span><PageLink to="/account?section=Orders" navigate={navigate}>My orders</PageLink><span>/</span><span>{order.orderNumber}</span></div>
    <PageHeading eyebrow="YOUR UVS PRIME ORDER" title="Order details." description={`Placed ${new Date(order.createdAt).toLocaleString()}.`} />
    <section className="order-details-card">
      <div className="success-order-heading"><div><span>ORDER NUMBER</span><strong>{order.orderNumber}</strong></div><span className="order-status" data-status={String(order.status || 'unknown').toLowerCase()}>{order.status || 'Unknown status'}</span></div>
      <OrderProgress status={order.status} order={order} tracking={tracking} />
      <section className={`order-details-next-step${String(order.status || '').toLowerCase() === 'cancelled' ? ' is-cancelled' : ''}`} aria-label="Order next steps">
        <strong>{String(order.status || '').toLowerCase() === 'cancelled' ? 'Order update' : 'Tracking information'}</strong>
        <p>{String(order.status || '').toLowerCase() === 'cancelled'
          ? 'This order is cancelled. The order and payment summaries below show the latest information available.'
          : 'Follow each milestone below as your order is packed, dispatched, and delivered. Exact update times appear as the carrier reports them.'}</p>
      </section>
      <div className="order-details-section"><h2>Items ({items.reduce((count, item) => count + item.quantity, 0)})</h2>
        {items.map((item) => <div className="success-order-item" key={item.id}>{item.image ? <img src={optimizedImageUrl(item.image)} alt="" loading="lazy" decoding="async" /> : <span className="product-image-placeholder" aria-hidden="true">NO IMAGE</span>}<span>{item.productName}<small>Qty {item.quantity} · {formatPrice(item.unitPrice)} each{item.variantAttributes ? ` · ${Object.values(item.variantAttributes).join(' / ')}` : ''}{item.sku ? ` · SKU ${item.sku}` : ''}</small>{typeof item.freeDelivery === 'boolean' && <small>{item.freeDelivery ? 'Free Delivery' : 'Paid Delivery'}</small>}</span><strong>{formatPrice(item.lineTotal)}</strong></div>)}
      </div>
      <div className="order-details-section order-details-totals"><h2>Payment summary</h2>
        <div className="summary-line"><span>Subtotal</span><span>{formatPrice(order.subtotal)}</span></div>
        {Number(order.discount) > 0 && <div className="summary-line summary-discount"><span>Discount{order.couponCode ? ` · ${order.couponCode}` : ''}</span><span>−{formatPrice(order.discount)}</span></div>}
        <div className="summary-line"><span>Shipping</span><span>{Number(order.shipping) > 0 ? formatPrice(order.shipping) : 'Complimentary'}</span></div>
        {order.paymentMethod === 'cod' && Number(order.codFee) > 0 && <div className="summary-line"><span>COD Fee</span><span>{formatPrice(order.codFee)}</span></div>}
        <div className="summary-total"><strong>Order total</strong><strong>{formatPrice(order.total)}</strong></div>
        <div className="summary-line"><span>Payment method</span><span>{order.paymentMethod === 'cod' ? 'Cash on Delivery' : 'Online'}</span></div>
        <div className="summary-line payment-status-line" data-status={String(order.paymentStatus || 'unknown').toLowerCase()}><span>Payment status</span><span>{getPaymentStatusLabel(order.paymentStatus)}</span></div>
      </div>
      <div className="order-details-section"><h2>Shipping address</h2>{Object.keys(address).length ? <address>{[address.fullName, address.line1, address.locality, address.landmark, address.city, address.state, address.pincode, address.phone].filter(Boolean).join(', ')}</address> : <p>Shipping address unavailable.</p>}</div>
      <div className="order-details-section order-shipment-section" aria-busy={trackingStatus === 'loading'}><h2>Shipment tracking</h2>
        {trackingStatus === 'loading' && <p className="tracking-loading" role="status">Loading tracking information…</p>}
        {trackingStatus === 'ready' && !tracking?.status && !tracking?.shipments?.length && <p className="tracking-unavailable" role="status">Tracking not available yet.</p>}
        {trackingStatus === 'ready' && tracking?.status && <><div className="shipment-status-summary" data-status={String(tracking.status).toLowerCase()}><span>Current shipment status</span><strong>{tracking.status}</strong>{tracking.courier && <span>Courier · {tracking.courier}</span>}{tracking.awbCode && <span>Tracking reference · {tracking.awbCode}</span>}</div>{tracking.trackingUrl && <a className="text-button" href={tracking.trackingUrl} target="_blank" rel="noreferrer">Track shipment</a>}</>}
        {tracking?.shipments?.length > 0 && <div className="customer-vendor-shipments" aria-label="Vendor shipment tracking">{tracking.shipments.map((shipment) => <article className="shipment-status-summary" key={shipment.id} data-status={String(shipment.status || 'pending_dispatch').toLowerCase()}><span>{shipment.vendorName}</span><strong>{String(shipment.status || 'pending_dispatch').replaceAll('_', ' ')}</strong><span>{shipment.method === 'manual' ? 'Manual Courier' : 'Shiprocket'}</span>{shipment.courier && <span>Courier · {shipment.courier}</span>}{shipment.trackingNumber && <span>Tracking number · {shipment.trackingNumber}</span>}{shipment.dispatchDate && <time dateTime={shipment.dispatchDate}>Dispatched {new Date(shipment.dispatchDate).toLocaleString()}</time>}{shipment.deliveredAt && <time dateTime={shipment.deliveredAt}>Delivered {new Date(shipment.deliveredAt).toLocaleString()}</time>}{shipment.trackingUrl && <a className="text-button" href={shipment.trackingUrl} target="_blank" rel="noreferrer">Track shipment</a>}{shipment.events?.length > 0 && <div className="success-tracking" role="list" aria-label={`${shipment.vendorName} shipment events`}>{shipment.events.map((event, index) => <div className="success-tracking-event" role="listitem" key={`${event.status}-${event.occurredAt}-${index}`}><span className="success-tracking-dot" aria-hidden="true" /><div><strong>{event.status.replaceAll('_', ' ')}</strong><time dateTime={event.occurredAt}>{event.location ? `${event.location} · ` : ''}{new Date(event.occurredAt).toLocaleString()}</time></div></div>)}</div>}</article>)}</div>}
        {trackingStatus === 'error' && <div className="form-feedback error" role="alert"><p>{trackingError}</p><button className="text-button" type="button" onClick={() => { setTrackingError(''); setTrackingStatus('loading'); setTrackingRetry((value) => value + 1) }}>Retry tracking</button></div>}
        {tracking?.events?.length > 0 && <div className="success-tracking" role="list" aria-label="Shipment tracking timeline">{tracking.events.map((event, index) => <div className="success-tracking-event" role="listitem" key={`${event.status}-${event.occurredAt}-${index}`}><span className="success-tracking-dot" aria-hidden="true" /><div><strong>{event.status.replaceAll('_', ' ')}</strong><time dateTime={event.occurredAt}>{event.location ? `${event.location} · ` : ''}{new Date(event.occurredAt).toLocaleString()}</time></div></div>)}</div>}
      </div>
      {(canRequestCancellation || order.cancellationRequest || canRequestReturn || order.returnRequest || order.refundReviews?.length > 0) && <section className="order-details-section order-lifecycle-section">
        <h2>Cancellation, returns &amp; refunds</h2>
        {lifecycleError && <p className="order-lifecycle-feedback is-error" role="alert">{lifecycleError}</p>}
        {lifecycleMessage && <p className="order-lifecycle-feedback" role="status">{lifecycleMessage}</p>}
        {order.cancellationRequest && <div className="order-lifecycle-record">
          <strong>Cancellation request · {String(order.cancellationRequest.status).replaceAll('_', ' ')}</strong>
          <p>{order.cancellationRequest.status === 'shipment_cancellation_pending'
            ? 'The courier shipment must be cancelled and confirmed before this order can be marked cancelled.'
            : order.cancellationRequest.status === 'shipment_cancellation_failed'
              ? 'Courier cancellation has not been confirmed. The order remains active; contact support for next steps.'
              : order.cancellationRequest.status === 'requested'
                ? 'Your request is awaiting admin review. The order is not cancelled yet.'
                : order.cancellationRequest.status === 'cancelled'
                  ? 'Order cancellation is confirmed. Any captured online payment remains subject to a separate manual refund review.'
                  : order.cancellationRequest.decisionNote || 'This request has been reviewed.'}</p>
          {order.cancellationRequest.shipmentCancellationReference && <small>Courier reference · {order.cancellationRequest.shipmentCancellationReference}</small>}
        </div>}
        {canRequestCancellation && <form className="order-lifecycle-form" onSubmit={submitCancellationRequest}>
          <p>Request cancellation before shipment. An administrator reviews each request; submitting it does not cancel the order automatically.</p>
          <label htmlFor="order-cancellation-reason">Reason for cancellation</label>
          <textarea id="order-cancellation-reason" value={cancellationReason} onChange={(event) => setCancellationReason(event.target.value)} minLength={5} maxLength={2000} required rows={3} />
          <button className="button button-outline" type="submit" disabled={lifecycleBusy || cancellationReason.trim().length < 5}>{lifecycleBusy ? 'Submitting…' : 'Request cancellation'}</button>
        </form>}
        {order.returnRequest && <div className="order-lifecycle-record">
          <strong>Return request · {String(order.returnRequest.status).replaceAll('_', ' ')}</strong>
          <p>{order.returnRequest.status === 'approved'
            ? 'The return request was approved for manual follow-up. This does not confirm that the item was received or a refund was transferred.'
            : order.returnRequest.status === 'rejected'
              ? order.returnRequest.decisionNote || 'The return request was not approved.'
              : order.returnRequest.eligibility === 'review_required'
                ? 'The saved policy or delivery evidence needs administrator review. This request is not automatically approved.'
                : 'The saved product policy permits a request; an administrator must still review it.'}</p>
          {order.returnRequest.items?.map((returnItem) => {
            const orderItem = order.items.find((item) => item.id === returnItem.orderItemId)
            return <small key={returnItem.orderItemId}>{orderItem?.productName || 'Order item'} · quantity {returnItem.quantity}</small>
          })}
          {order.returnRequest.decisionNote && <small>{order.returnRequest.decisionNote}</small>}
        </div>}
        {canRequestReturn && <form className="order-lifecycle-form" onSubmit={submitReturnRequest}>
          <p>Returns are accepted for review only within 48 hours of confirmed delivery. Eligibility uses the policy snapshot saved with this order; missing historical data requires review.</p>
          <fieldset>
            <legend>Choose items and quantities</legend>
            {(order.items || []).map((item) => {
              const isReturnable = item.returnPolicyDisposition !== 'not_returnable'
              const selected = returnQuantities[item.id] !== undefined
              return <div className="order-return-item" key={item.id}>
                <label><input type="checkbox" checked={isReturnable && selected} disabled={!isReturnable} onChange={(event) => setReturnQuantities((current) => {
                  if (!event.target.checked) {
                    const next = { ...current }
                    delete next[item.id]
                    return next
                  }
                  return { ...current, [item.id]: '1' }
                })} /><span>{item.productName} <small>{isReturnable ? `Ordered quantity ${item.quantity}` : 'Not eligible under the saved return policy.'}</small></span></label>
                <input aria-label={`Return quantity for ${item.productName}`} type="number" min="1" max={item.quantity} step="1" disabled={!isReturnable || !selected} value={returnQuantities[item.id] || ''} onChange={(event) => setReturnQuantities((current) => ({ ...current, [item.id]: event.target.value }))} />
              </div>
            })}
          </fieldset>
          <label htmlFor="order-return-reason">Reason for return</label>
          <textarea id="order-return-reason" value={returnReason} onChange={(event) => setReturnReason(event.target.value)} minLength={5} maxLength={2000} required rows={3} />
          <button className="button button-outline" type="submit" disabled={lifecycleBusy || returnReason.trim().length < 5 || !selectedReturnItems.length}>{lifecycleBusy ? 'Submitting…' : 'Submit return request'}</button>
        </form>}
        {order.refundReviews?.map((review) => <div className="order-lifecycle-record" key={review.id}>
          <strong>Refund review · {String(review.status).replaceAll('_', ' ')}</strong>
          <p>{formatPrice(Number(review.requestedAmount))} is recorded for manual review. A review or approval for manual processing does not confirm that money has been transferred.</p>
          {review.reviewNote && <small>{review.reviewNote}</small>}
        </div>)}
      </section>}
    </section>
    <div className="success-actions"><PageLink className="button button-outline" to="/account?section=Orders" navigate={navigate}>Back to my orders</PageLink><button className="button button-primary" type="button" onClick={() => navigate('/products')}>Continue shopping</button></div>
  </main>
}
