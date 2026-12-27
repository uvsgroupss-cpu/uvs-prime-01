import { useEffect, useRef, useState } from 'react'
import { formatPrice } from '../data/storeUtils'
import { apiRequest } from '../api/client'
import { requestReference } from '../api/request-reference.js'
import { reportPaymentFailure, retryPayment as retryPaymentRequest, submitMockPaymentResult, verifyPayment } from '../api/checkout.api'
import { downloadOrderInvoice as downloadOrderInvoiceFile, getOrderHistory, retryOrderShipment as retryOrderShipmentRequest } from '../api/orders.api'
import { changeCurrentPassword, updateCurrentUser } from '../api/auth.api'
import useConfirmation from '../useConfirmation'
import StorefrontLoadingState from '../StorefrontLoadingState'
import { getBrowserNotificationPermission, requestBrowserNotificationPermission } from '../notification-permission'
import { loadNextOrderPage } from '../data/customerData'
import { paymentFailureOutcome, paymentVerificationOutcome } from '../payment-status'
import { PageLink, PageHeading, EmptyState } from './PageLayout'
import { AddressForm } from './AddressForm'
import { loadRazorpayCheckout } from './paymentDialog'
import { triggerDownload, getPaymentStatusLabel } from './orderUtils'

export default function AccountPage({ locationSearch, wishlist, products, currentUser, apiConfigured, onLogout, onPasswordChanged, onProfileUpdated, navigate }) {
  const [sectionState, setSectionState] = useState(() => ({
    locationSearch,
    section: new URLSearchParams(locationSearch).get('section') === 'Orders' ? 'Orders' : 'Profile',
  }))
  const urlSection = new URLSearchParams(locationSearch).get('section') === 'Orders' ? 'Orders' : 'Profile'
  const section = sectionState.locationSearch === locationSearch ? sectionState.section : urlSection
  function setSection(nextSection) {
    setSectionState({ locationSearch, section: nextSection })
  }
  const [remoteResponse, setRemoteResponse] = useState({ section: '', data: [], error: '', meta: null })
  const [refreshKey, setRefreshKey] = useState(0)
  const [ordersMoreLoading, setOrdersMoreLoading] = useState(false)
  const [ordersMoreError, setOrdersMoreError] = useState('')
  const ordersPageLoadingRef = useRef(false)
  const ordersRequestVersionRef = useRef(0)
  const [accountFeedback, setAccountFeedback] = useState('')
  const [accountError, setAccountError] = useState('')
  const [accountBusy, setAccountBusy] = useState(false)
  const [addressForm, setAddressForm] = useState(null)
  const [addressBusy, setAddressBusy] = useState(false)
  const { requestConfirmation, confirmationDialog } = useConfirmation()
  const [activePaymentSession, setActivePaymentSession] = useState(null)
  const [invoiceDownloadId, setInvoiceDownloadId] = useState('')
  const [notificationPermission, setNotificationPermission] = useState(() => getBrowserNotificationPermission())
  const [notificationResponse, setNotificationResponse] = useState({ userId: '', items: [], unreadCount: 0, loaded: false, error: '' })
  const notificationLoadedUser = useRef('')
  const sections = ['Profile', 'Orders', 'Notifications', 'Addresses', 'Wishlist', 'Account settings']
  const savedCount = products.filter((product) => wishlist.includes(product.id)).length
  const needsRemoteData = currentUser && apiConfigured && ['Orders', 'Addresses'].includes(section)
  const loading = Boolean(needsRemoteData && remoteResponse.section !== section)
  const remoteData = remoteResponse.section === section ? remoteResponse.data : []
  const remoteError = remoteResponse.section === section ? remoteResponse.error : ''
  const remoteMeta = remoteResponse.section === section ? remoteResponse.meta : null
  const profileInitial = String(currentUser?.name || currentUser?.email || 'U').trim().charAt(0).toUpperCase()
  const ownedNotificationResponse = notificationResponse.userId === currentUser.id
    ? notificationResponse
    : { items: [], unreadCount: 0, loaded: false }
  async function downloadOrderInvoice(orderId) {
    setAccountError('')
    setInvoiceDownloadId(orderId)
    try {
      triggerDownload(await downloadOrderInvoiceFile(orderId))
    } catch (error) {
      setAccountError(error.message || 'The invoice could not be downloaded. Please try again.')
    } finally {
      setInvoiceDownloadId('')
    }
  }
  useEffect(() => {
    if (!currentUser || !apiConfigured || !['Orders', 'Addresses'].includes(section)) return undefined
    let active = true
    if (section === 'Orders') {
      ordersRequestVersionRef.current += 1
      getOrderHistory(1, 12)
        .then((result) => {
          if (!active) return
          if (!Array.isArray(result?.data) || !result?.meta) {
            throw new Error('The order service returned an invalid response.')
          }
          setRemoteResponse({ section, data: result.data, error: '', meta: result.meta })
        })
        .catch((error) => { if (active) setRemoteResponse({ section, data: [], error: error.message, meta: null }) })
    } else {
      apiRequest('/addresses')
        .then((data) => { if (active) setRemoteResponse({ section, data, error: '', meta: null }) })
        .catch((error) => { if (active) setRemoteResponse({ section, data: [], error: error.message, meta: null }) })
    }
    return () => {
      active = false
      if (section === 'Orders') ordersRequestVersionRef.current += 1
    }
  }, [section, currentUser, apiConfigured, refreshKey])
  async function loadOlderOrders() {
    if (ordersPageLoadingRef.current || !remoteMeta || remoteMeta.page >= remoteMeta.pages) return
    ordersPageLoadingRef.current = true
    setOrdersMoreLoading(true)
    setOrdersMoreError('')
    const requestMeta = remoteMeta
    const requestVersion = ordersRequestVersionRef.current
    try {
      const result = await loadNextOrderPage({
        data: remoteData,
        meta: requestMeta,
        loadingMore: false,
        pageError: '',
      }, (page, limit) => getOrderHistory(page, limit))
      if (result.pageError) {
        if (ordersRequestVersionRef.current === requestVersion) setOrdersMoreError(result.pageError)
        return
      }
      if (ordersRequestVersionRef.current === requestVersion) {
        setRemoteResponse((current) => current.section === 'Orders' && current.meta?.page === requestMeta.page
          ? { ...current, data: result.data, meta: result.meta }
          : current)
      }
    } finally {
      ordersPageLoadingRef.current = false
      setOrdersMoreLoading(false)
    }
  }
  function retryOrders() {
    setOrdersMoreError('')
    setRefreshKey((value) => value + 1)
  }
  useEffect(() => {
    if (!currentUser || !apiConfigured) return undefined
    if (section !== 'Notifications' && notificationLoadedUser.current === currentUser.id) return undefined
    let active = true
    apiRequest('/notifications')
      .then((data) => {
        if (active) {
          notificationLoadedUser.current = currentUser.id
          setNotificationResponse({ userId: currentUser.id, items: data.items, unreadCount: data.unreadCount, loaded: true, error: '' })
        }
      })
      .catch((error) => {
        if (active) {
          notificationLoadedUser.current = currentUser.id
          setNotificationResponse({ userId: currentUser.id, items: [], unreadCount: 0, loaded: true, error: error.message || 'Notifications could not be loaded.' })
        }
      })
    return () => { active = false }
  }, [section, currentUser, apiConfigured, refreshKey])
  function retryNotifications() {
    setNotificationResponse((current) => ({ ...current, loaded: false, error: '' }))
    setRefreshKey((value) => value + 1)
  }
  async function markNotificationRead(notification) {
    if (notification.readAt) {
      if (notification.orderId) setSection('Orders')
      return
    }
    setAccountError('')
    try {
      const updated = await apiRequest(`/notifications/${encodeURIComponent(notification.id)}/read`, { method: 'PATCH' })
      setNotificationResponse((current) => ({
        ...current,
        unreadCount: current.userId === currentUser.id ? Math.max(0, current.unreadCount - 1) : 0,
        items: current.items.map((item) => item.id === notification.id ? { ...item, readAt: updated.readAt } : item),
      }))
      if (notification.orderId) setSection('Orders')
    } catch (error) {
      setAccountError(error.message || 'This notification could not be updated.')
    }
  }
  async function markAllNotificationsRead() {
    setAccountError('')
    try {
      await apiRequest('/notifications/read-all', { method: 'POST', body: {} })
      const readAt = new Date().toISOString()
      setNotificationResponse((current) => ({
        ...current,
        unreadCount: 0,
        items: current.items.map((item) => ({ ...item, readAt: item.readAt || readAt })),
      }))
    } catch (error) {
      setAccountError(error.message || 'Notifications could not be marked as read.')
    }
  }
  async function requestBrowserPermission() {
    setAccountError('')
    try {
      setNotificationPermission(await requestBrowserNotificationPermission())
    } catch {
      setAccountError('Browser notification permission could not be requested.')
    }
  }
  async function saveProfile(event) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    setAccountError('')
    setAccountFeedback('')
    setAccountBusy(true)
    try {
      const updated = await updateCurrentUser({
        name: String(data.get('name')).trim(),
        phone: String(data.get('phone')).trim() || null,
      })
      onProfileUpdated(updated)
      setAccountFeedback('Your profile has been updated.')
    } catch (error) {
      setAccountError(error.message)
    } finally {
      setAccountBusy(false)
    }
  }
  async function changePassword(event) {
    event.preventDefault()
    const form = event.currentTarget
    const data = new FormData(form)
    setAccountError('')
    setAccountFeedback('')
    setAccountBusy(true)
    try {
      const result = await changeCurrentPassword({
        currentPassword: data.get('currentPassword'),
        newPassword: data.get('newPassword'),
      })
      form.reset()
      onPasswordChanged(result.message)
    } catch (error) {
      setAccountError(error.message)
    } finally {
      setAccountBusy(false)
    }
  }
  async function updateAddressDefault(id) {
    setAccountError('')
    setAccountFeedback('')
    setAddressBusy(true)
    try {
      const updated = await apiRequest(`/addresses/${encodeURIComponent(id)}/default`, { method: 'POST' })
      setRemoteResponse((current) => current.section === 'Addresses'
        ? { ...current, data: current.data.map((address) => ({ ...address, isDefault: address.id === updated.id })) }
        : current)
      setRefreshKey((current) => current + 1)
      setAccountFeedback('Default address updated.')
    } catch (error) {
      setAccountError(error.message)
    } finally {
      setAddressBusy(false)
    }
  }
  async function removeAddress(id) {
    setAccountError('')
    setAccountFeedback('')
    setAddressBusy(true)
    try {
      await apiRequest(`/addresses/${encodeURIComponent(id)}`, { method: 'DELETE' })
      setRemoteResponse((current) => current.section === 'Addresses'
        ? { ...current, data: current.data.filter((address) => address.id !== id) }
        : current)
      setRefreshKey((current) => current + 1)
      setAccountFeedback('Address removed.')
    } catch (error) {
      setAccountError(error.message)
    } finally {
      setAddressBusy(false)
    }
  }
  async function confirmRemoveAddress(address) {
    if (!await requestConfirmation({
      title: 'Remove saved address?',
      description: `Remove the address for ${address.fullName}?`,
      confirmLabel: 'Remove address',
    })) return
    await removeAddress(address.id)
  }
  async function saveAddress(event) {
    event.preventDefault()
    const form = event.currentTarget
    const data = new FormData(form)
    const input = {
      fullName: String(data.get('fullName')).trim(),
      phone: String(data.get('phone')).trim(),
      line1: String(data.get('line1')).trim(),
      locality: String(data.get('locality')).trim(),
      city: String(data.get('city')).trim(),
      state: String(data.get('state')).trim(),
      pincode: String(data.get('pincode')).trim(),
      landmark: String(data.get('landmark')).trim() || null,
      isDefault: data.get('isDefault') === 'on',
    }
    setAccountError('')
    setAccountFeedback('')
    setAddressBusy(true)
    try {
      const editing = addressForm?.id
      const result = await apiRequest(editing ? `/addresses/${encodeURIComponent(editing)}` : '/addresses', {
        method: editing ? 'PUT' : 'POST',
        body: input,
      })
      setRemoteResponse((current) => {
        if (current.section !== 'Addresses') return current
        const data = editing
          ? current.data.map((address) => address.id === result.id ? result : { ...address, isDefault: result.isDefault ? false : address.isDefault })
          : [...current.data, result]
        return { ...current, data: data.sort((left, right) => Number(right.isDefault) - Number(left.isDefault) || new Date(right.createdAt) - new Date(left.createdAt)) }
      })
      setAddressForm(null)
      setRefreshKey((current) => current + 1)
      setAccountFeedback(editing ? 'Address updated.' : 'Address added.')
    } catch (error) {
      setAccountError(error.message)
    } finally {
      setAddressBusy(false)
    }
  }
  async function retryOrderPayment(order) {
    setAccountError('')
    setAccountBusy(true)
    try {
      const result = await retryPaymentRequest(order.id)
      if (result.payment.provider === 'mock') {
        setActivePaymentSession({ orderId: order.id, payment: result.payment })
        setAccountBusy(false)
        return
      }
      await loadRazorpayCheckout()
      let handled = false
      const checkout = new window.Razorpay({
        key: result.payment.keyId,
        amount: result.payment.amount,
        currency: result.payment.currency,
        name: 'UVS Prime',
        description: `Order ${order.orderNumber}`,
        order_id: result.payment.razorpayOrderId,
        handler: async (payment) => {
          if (handled) return
          handled = true
          try {
            const verified = await verifyPayment(order.id, {
              attemptId: result.payment.attemptId,
              razorpay_order_id: payment.razorpay_order_id,
              razorpay_payment_id: payment.razorpay_payment_id,
              razorpay_signature: payment.razorpay_signature,
            })
            setRefreshKey((current) => current + 1)
            const verificationOutcome = paymentVerificationOutcome(verified)
            setAccountFeedback(verificationOutcome === 'failed'
              ? 'The payment provider confirmed that payment failed. You may retry from your orders.'
              : verificationOutcome === 'authorization_pending'
                ? 'Payment is authorized and awaiting capture. Your order is not confirmed yet.'
                : verificationOutcome === 'reconciliation_required'
                  ? `Payment status could not be confirmed. Your order is not confirmed; do not retry yet.${requestReference(verified)}`
                  : 'Payment verified and your order is confirmed.')
            setAccountBusy(false)
          } catch (error) {
            setAccountError(`Payment confirmation could not be completed. Do not retry until the order status is confirmed.${requestReference(error)}`)
            setAccountBusy(false)
          }
        },
        modal: {
          ondismiss: () => {
            if (handled) return
            setRefreshKey((current) => current + 1)
            setAccountError('Payment status may still be processing. Do not retry until the order status is confirmed.')
            setAccountBusy(false)
          },
        },
      })
      checkout.on('payment.failed', (event) => {
        if (handled) return
        handled = true
        const paymentId = event.error?.metadata?.payment_id
        if (paymentId) {
          reportPaymentFailure(order.id, { attemptId: result.payment.attemptId, razorpay_payment_id: paymentId })
            .then((updated) => {
              setRefreshKey((current) => current + 1)
              const failureOutcome = paymentFailureOutcome(updated)
              setAccountError(failureOutcome === 'paid'
                ? 'Payment is confirmed. Your order may require a separate fulfilment review; do not retry payment.'
                : failureOutcome === 'authorization_pending'
                  ? 'Payment is authorized and awaiting capture. Your order is not confirmed; do not retry.'
                  : failureOutcome === 'failed'
                    ? 'The payment provider confirmed that payment failed. You may retry from your orders.'
                    : 'Payment status could not be confirmed. Your order is not confirmed; do not retry yet.')
            })
            .catch((error) => {
              setRefreshKey((current) => current + 1)
              setAccountError(`Payment status could not be confirmed. Your order is not confirmed; do not retry yet.${requestReference(error)}`)
            })
        } else {
          setAccountError('Payment status could not be confirmed. Your order is not confirmed; do not retry yet.')
        }
        setAccountBusy(false)
      })
      checkout.open()
    } catch (error) {
      setAccountError(`${error.message}${requestReference(error)}`)
      setAccountBusy(false)
    }
  }
  async function completeAccountMockPayment(outcome) {
    if (!activePaymentSession) return
    setAccountError('')
    setAccountBusy(true)
    try {
      const order = await submitMockPaymentResult(activePaymentSession.orderId, {
        attemptId: activePaymentSession.payment.attemptId,
        outcome,
      })
      setActivePaymentSession(null)
      setRefreshKey((current) => current + 1)
      setAccountFeedback(order.paymentStatus === 'paid'
        ? 'Payment verified and your order is confirmed.'
        : 'Payment was not completed. You can retry from your orders.')
    } catch (error) {
      setAccountError(error.message)
    } finally {
      setAccountBusy(false)
    }
  }
  async function retryOrderShipment(order) {
    setAccountError('')
    setAccountBusy(true)
    try {
      await retryOrderShipmentRequest(order.id)
      setRefreshKey((current) => current + 1)
      setAccountFeedback('The shipment request has been refreshed.')
    } catch (error) {
      setAccountError(error.message)
    } finally {
      setAccountBusy(false)
    }
  }
  const content = !currentUser ? {
    Profile: <div className="account-profile"><span className="account-avatar">G</span><div><h2>Good to have you here.</h2><p>Sign in to manage your personal details and make every visit feel like yours.</p><PageLink className="button button-primary" to="/login" navigate={navigate}>Sign in to your account</PageLink></div></div>,
    Orders: <EmptyState icon="▤" title="Your orders will live here." description="Sign in to see order updates and delivery details." action="Sign in" to="/login" navigate={navigate} />,
    Addresses: <EmptyState icon="⌖" title="No saved addresses yet." description="Sign in to manage delivery addresses." action="Sign in" to="/login" navigate={navigate} />,
    Wishlist: savedCount ? <><p className="account-count">{savedCount} saved {savedCount === 1 ? 'find' : 'finds'}</p><PageLink className="button button-outline" to="/wishlist" navigate={navigate}>View your wishlist</PageLink></> : <EmptyState icon="♡" title="Your wishlist is waiting." description="Save things you love and find them here." action="Explore products" navigate={navigate} />,
    'Account settings': <EmptyState icon="⚙" title="Your settings are ready when you are." description="Sign in to update your account preferences." action="Sign in" to="/login" navigate={navigate} />,
  } : {
    Profile: <><div className="account-profile-summary"><span className="account-avatar" aria-hidden="true">{profileInitial}</span><div><strong>{currentUser.name}</strong><span>{currentUser.email}</span></div></div><form className="account-profile-form" onSubmit={saveProfile} aria-busy={accountBusy}><label>Full name<input name="name" required minLength="2" maxLength="100" autoComplete="name" defaultValue={currentUser.name} /></label><label>Email address<input type="email" value={currentUser.email} readOnly autoComplete="email" /></label><label>Phone number<input name="phone" type="tel" pattern="\+?[0-9]{10,14}" autoComplete="tel" defaultValue={currentUser.phone || ''} /></label><button className="button button-primary" type="submit" disabled={accountBusy}>{accountBusy ? 'Saving profile…' : 'Save profile'}</button></form></>,
    Orders: section !== 'Orders' ? null : loading ? <p role="status">Loading your orders…</p> : remoteError ? <div className="form-feedback error" role="alert"><p>{remoteError}</p><button className="text-button" type="button" onClick={retryOrders}>Try again</button></div> : remoteData.length ? <>
      <p className="account-count">Showing {remoteData.length} of {remoteMeta?.total ?? remoteData.length} orders</p>
      <div className="account-record-list">{remoteData.map((order) => {
      const itemCount = order.items.reduce((count, item) => count + Number(item.quantity || 0), 0)
      return <article className="account-order-card" key={order.id}>
        <div className="account-order-card-heading"><strong>{order.orderNumber}</strong><time dateTime={order.createdAt}>{new Date(order.createdAt).toLocaleDateString()}</time></div>
        <div className="account-order-statuses" aria-label="Order and payment status">
          <span className="order-status" data-status={String(order.status || 'unknown').toLowerCase()}>Order · {order.status}</span>
          <span className="order-status payment-status-badge" data-status={String(order.paymentStatus || 'unknown').toLowerCase()}>Payment · {getPaymentStatusLabel(order.paymentStatus)}</span>
        </div>
        <strong className="account-order-total">{formatPrice(order.total)}</strong>
        <span className="account-order-items">{itemCount} {itemCount === 1 ? 'item' : 'items'} · {order.items.slice(0, 3).map((item) => item.productName).join(', ')}{order.items.length > 3 ? ` and ${order.items.length - 3} more` : ''}</span>
        <div className="account-order-actions"><PageLink className="text-button" to={`/account/orders/${encodeURIComponent(order.id)}`} navigate={navigate}>View order details</PageLink><button className="text-button invoice-download-button" type="button" disabled={Boolean(invoiceDownloadId)} onClick={() => downloadOrderInvoice(order.id)}>{invoiceDownloadId === order.id ? 'Preparing invoice…' : 'Download Invoice'}</button></div>
        {order.shipmentStatus ? <span className="account-order-shipment">Shipment · {order.shipmentStatus}{order.courierName ? ` · ${order.courierName}` : ''}{order.awbCode ? ` · AWB ${order.awbCode}` : ''}</span> : <span className="account-order-shipment tracking-unavailable">Tracking not available yet.</span>}
        {['failed', 'cancelled'].includes(String(order.paymentStatus || '').toLowerCase()) && order.paymentMethod === 'online' && <button className="text-button" type="button" disabled={accountBusy} onClick={() => retryOrderPayment(order)}>{accountBusy ? 'Opening payment…' : 'Retry online payment'}</button>}
        {activePaymentSession?.orderId === order.id && <div className="account-payment-session" aria-busy={accountBusy}><p role={accountBusy ? 'status' : undefined}>{accountBusy ? 'Verifying payment…' : `Payment confirmation pending · ${formatPrice(activePaymentSession.payment.amount / 100)}`}</p><button className="text-button" type="button" disabled={accountBusy} onClick={() => completeAccountMockPayment('success')}>{accountBusy ? 'Verifying…' : 'Continue payment verification'}</button>{import.meta.env.DEV && <><button className="text-button" type="button" disabled={accountBusy} onClick={() => completeAccountMockPayment('failure')}>Simulate payment failure</button><button className="text-button" type="button" disabled={accountBusy} onClick={() => completeAccountMockPayment('cancelled')}>Cancel payment</button></>}</div>}
        {(order.shipmentStatus === 'failed' || (!order.shipmentStatus && (order.paymentMethod === 'cod' || order.paymentStatus === 'paid'))) && <button className="text-button" type="button" disabled={accountBusy} onClick={() => retryOrderShipment(order)}>{accountBusy ? 'Refreshing shipment…' : 'Retry shipment creation'}</button>}
      </article>
      })}</div>
      {ordersMoreError && <div className="form-feedback error" role="alert"><p>{ordersMoreError}</p><button className="text-button" type="button" onClick={loadOlderOrders}>Try again</button></div>}
      {remoteMeta && remoteMeta.page < remoteMeta.pages && !ordersMoreError && <div className="account-order-pagination">
        <button className="button button-outline" type="button" disabled={ordersMoreLoading} onClick={loadOlderOrders}>{ordersMoreLoading ? 'Loading older orders…' : 'Load older orders'}</button>
        {ordersMoreLoading && <span role="status">Loading older orders…</span>}
      </div>}
    </> : <EmptyState icon="▤" title="No orders yet." description="Your placed orders and delivery updates will appear here." action="Explore products" navigate={navigate} />,
    Notifications: <section className="notification-inbox" aria-label="UVS Prime notification inbox">
      <div className="notification-inbox-heading">
        <div><h2>Notifications</h2><p>Order and payment updates from UVS Prime.</p></div>
        {ownedNotificationResponse.unreadCount > 0 && <button className="text-button" type="button" onClick={markAllNotificationsRead}>Mark all as read</button>}
      </div>
      <div className="browser-notification-preference">
        <div><strong>Browser notifications</strong><p>{notificationPermission === 'unsupported'
          ? 'This browser does not support notification permissions.'
          : notificationPermission === 'granted'
            ? 'Permission granted. Browser push is not enabled; updates are available in your inbox.'
            : notificationPermission === 'denied'
              ? 'Permission is blocked in browser settings. Updates are still available in your inbox.'
              : 'Push delivery is not enabled yet. You can set your browser permission now, without subscribing to push.'}</p></div>
        {notificationPermission === 'default' && <button className="button button-outline" type="button" onClick={requestBrowserPermission}>Request permission</button>}
      </div>
      {!apiConfigured ? <p>Sign in with the connected UVS Prime service to view your notifications.</p>
        : !ownedNotificationResponse.loaded ? <p role="status">Loading your notifications…</p>
          : ownedNotificationResponse.error ? <div className="form-feedback error" role="alert"><p>{ownedNotificationResponse.error}</p><button className="text-button" type="button" onClick={retryNotifications}>Try again</button></div>
          : ownedNotificationResponse.items.length ? <div className="notification-list">{ownedNotificationResponse.items.map((notification) => (
            <article className={`notification-card${notification.readAt ? '' : ' is-unread'}`} key={notification.id}>
              <span className="notification-unread-indicator" aria-hidden="true" />
              <div className="notification-card-content">
                <div className="notification-card-heading"><strong>{notification.title}</strong><time dateTime={notification.createdAt}>{new Date(notification.createdAt).toLocaleString()}</time></div>
                <p>{notification.message}</p>
                {notification.orderId && <button className="text-button" type="button" onClick={() => markNotificationRead(notification)}>View orders</button>}
              </div>
              {!notification.readAt && <button className="text-button notification-read-action" type="button" onClick={() => markNotificationRead(notification)}>Mark as read</button>}
            </article>
          ))}</div> : <div className="notification-empty"><strong>You’re all caught up.</strong><p>Order updates from UVS Prime will appear here.</p></div>}
    </section>,
    Addresses: <div className="account-addresses">
      <div className="account-address-heading"><div><h2>Delivery addresses</h2><p>Keep your delivery details ready for a quicker checkout.</p></div>{!addressForm && <button className="button button-primary" type="button" onClick={() => setAddressForm({})}>Add address</button>}</div>
      {loading ? <StorefrontLoadingState compact>Loading your addresses…</StorefrontLoadingState> : remoteError ? <div className="form-feedback error" role="alert"><p>{remoteError}</p><button className="text-button" type="button" onClick={() => setRefreshKey((value) => value + 1)}>Try again</button></div> : remoteData.length ? <div className="account-record-list">{remoteData.map((address) => <article className="account-address-card" key={address.id}><div className="account-address-card-heading"><strong>{address.fullName}</strong>{address.isDefault && <span className="account-default-badge">Default</span>}</div><span>{address.line1}, {address.locality}</span>{address.landmark && <span>Near {address.landmark}</span>}<span>{address.city}, {address.state} {address.pincode}</span><small>{address.phone}</small><div className="account-address-actions">{!address.isDefault && <button className="text-button" type="button" disabled={addressBusy} onClick={() => updateAddressDefault(address.id)}>Set as default</button>}<button className="text-button" type="button" disabled={addressBusy} onClick={() => setAddressForm(address)}>Edit</button><button className="text-button remove-action" type="button" disabled={addressBusy} onClick={() => confirmRemoveAddress(address)}>Delete</button></div></article>)}</div> : !loading && <EmptyState icon="⌖" title="No saved addresses yet." description="Add a delivery address to make your next checkout quicker." />}
      {addressForm && <AddressForm key={addressForm.id || 'new-address'} address={addressForm.id ? addressForm : null} busy={addressBusy} onCancel={() => setAddressForm(null)} onSubmit={saveAddress} />}
    </div>,
    Wishlist: savedCount ? <><p className="account-count">{savedCount} saved {savedCount === 1 ? 'find' : 'finds'}</p><PageLink className="button button-outline" to="/wishlist" navigate={navigate}>View your wishlist</PageLink></> : <EmptyState icon="♡" title="Your wishlist is waiting." description="Save things you love and find them here." action="Explore products" navigate={navigate} />,
    'Account settings': <div><p>Account created {currentUser.createdAt ? new Date(currentUser.createdAt).toLocaleDateString() : 'with UVS Prime'}.</p><form className="account-password-form" onSubmit={changePassword} aria-busy={accountBusy}><label>Current password<input type="password" name="currentPassword" required autoComplete="current-password" /></label><label>New password<input type="password" name="newPassword" required minLength="8" autoComplete="new-password" /></label><button className="button button-outline" type="submit" disabled={accountBusy}>{accountBusy ? 'Updating password…' : 'Change password'}</button></form></div>,
  }
  return (
    <main className="page-shell account-page">
      <div className="breadcrumbs"><PageLink to="/" navigate={navigate}>Home</PageLink><span>/</span><span>My account</span></div>
      <PageHeading eyebrow="YOUR UVS PRIME" title="Your account." description="The details, orders and saved finds that make this yours." />
      {accountError && <p className="form-feedback error" role="alert">{accountError}</p>}
      {accountFeedback && <p className="form-feedback success" role="status">{accountFeedback}</p>}
      <div className="account-layout">
        <nav className="account-nav" aria-label="Account sections">
          {sections.map((item) => {
            const itemId = `account-nav-${item.toLowerCase().replaceAll(' ', '-')}`
            const loadedCount = item === 'Orders' && remoteResponse.section === 'Orders'
              ? remoteResponse.data.length
              : item === 'Addresses' && remoteResponse.section === 'Addresses'
                ? remoteResponse.data.length
                : null
            return <button key={item} id={itemId} className={section === item ? 'is-active' : ''} type="button" aria-current={section === item ? 'page' : undefined} onClick={() => setSection(item)}>
              {item}
              {loadedCount !== null && <span aria-label={`${loadedCount} ${item.toLowerCase()}`}>{loadedCount}</span>}
              {item === 'Wishlist' && <span>{savedCount}</span>}
              {item === 'Notifications' && ownedNotificationResponse.unreadCount > 0 && <span className="notification-nav-count">{ownedNotificationResponse.unreadCount > 99 ? '99+' : ownedNotificationResponse.unreadCount}</span>}
            </button>
          })}
          <button type="button" onClick={() => onLogout()}>{currentUser ? 'Log out' : 'Sign in'}</button>
        </nav>
        <section
          id={`account-panel-${section.toLowerCase().replaceAll(' ', '-')}`}
          className={`account-content account-content--${section.toLowerCase().replaceAll(' ', '-')}`}
          aria-busy={loading || accountBusy || addressBusy || ordersMoreLoading}
          aria-labelledby={`account-nav-${section.toLowerCase().replaceAll(' ', '-')}`}
        >
          <span className="eyebrow">{section.toUpperCase()}</span>
          {content[section]}
        </section>
      </div>
      {confirmationDialog}
    </main>
  )
}
