import { optimizedImageUrl } from '../data/optimized-image'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { getOrCreateCheckoutRequestId, resolveCheckoutTotalsState, resolveCodEligibility, resolvePaymentSelection } from '../checkout-state.js'
import ConfirmationDialog from '../ConfirmationDialog'
import { formatPrice } from '../data/storeUtils'
import { isDemoProduct } from '../data/demo-catalogue'
import { calculateDemoCheckout } from '../data/demo-checkout'
import { apiRequest } from '../api/client'
import { requestReference } from '../api/request-reference.js'
import { calculateShipping, createOrder, getCheckoutOptions, reportPaymentFailure, retryPayment as retryPaymentRequest, submitMockPaymentResult, validateCoupon, verifyPayment } from '../api/checkout.api'
import { paymentFailureOutcome, paymentVerificationOutcome } from '../payment-status'
import BrandLogo from '../BrandLogo'
import { PageLink, PageHeading, EmptyState } from './PageLayout'
import { AddressForm } from './AddressForm'
import { loadRazorpayCheckout } from './paymentDialog'

export default function CheckoutPage({ cart, currentUser, apiConfigured, demoMode = false, onUpdateQuantity, onRemove, onOrderCreated, navigate }) {
  const [coupon, setCoupon] = useState('')
  const [couponInput, setCouponInput] = useState('')
  const [couponMessage, setCouponMessage] = useState('')
  const [deliveryMethod, setDeliveryMethod] = useState('standard')
  const [courierMethod, setCourierMethod] = useState('')
  const [paymentMethod, setPaymentMethod] = useState('online')
  const [codConfirmationOpen, setCodConfirmationOpen] = useState(false)
  const [addresses, setAddresses] = useState([])
  const [selectedAddressId, setSelectedAddressId] = useState('')
  const [addressesStatus, setAddressesStatus] = useState(apiConfigured && currentUser ? 'loading' : 'ready')
  const [apiTotalsState, setApiTotalsState] = useState(null)
  const [codQuoteState, setCodQuoteState] = useState(null)
  const [totalsErrorState, setTotalsErrorState] = useState(null)
  const [totalsRetry, setTotalsRetry] = useState(0)
  const [optionsRetry, setOptionsRetry] = useState(0)
  const [addressesRetry, setAddressesRetry] = useState(0)
  const [couponLoading, setCouponLoading] = useState(false)
  const [pincode, setPincode] = useState('')
  const [orderError, setOrderError] = useState('')
  const [placingOrder, setPlacingOrder] = useState(false)
  const [paymentOptions, setPaymentOptions] = useState({ onlinePaymentAvailable: false, codAvailable: false, courierMethods: [], shippingMethods: [], freeShippingThreshold: null, shippingConfigurationError: null, expressShippingConfigurationError: null, shippingFees: { standard: null, express: null } })
  const [optionsStatus, setOptionsStatus] = useState(apiConfigured ? 'loading' : 'ready')
  const [addressForm, setAddressForm] = useState(null)
  const [addressBusy, setAddressBusy] = useState(false)
  const [addressError, setAddressError] = useState('')
  const [pendingOrderId, setPendingOrderId] = useState('')
  const [retryingPayment, setRetryingPayment] = useState(false)
  const [paymentSession, setPaymentSession] = useState(null)
  const submitInFlightRef = useRef(false)
  const optionsCacheRef = useRef(new Map())
  const hasDemoProducts = cart.some(isDemoProduct)
  const demoCheckout = demoMode || hasDemoProducts
  const demoCheckoutView = useMemo(() => calculateDemoCheckout(cart), [cart])
  const subtotal = cart.reduce((total, item) => total + item.price * item.quantity, 0)
  const checkoutItemCount = cart.reduce((count, item) => count + item.quantity, 0)
  const selectedAddress = addresses.find((address) => address.id === selectedAddressId)
  const deliveryPincode = selectedAddress?.pincode || pincode
  const totalsKey = JSON.stringify([subtotal, deliveryMethod, courierMethod, paymentMethod, coupon, deliveryPincode, selectedAddressId])
  const codQuoteKey = JSON.stringify([
    cart.map((item) => [item.id, item.productId, item.quantity, item.price]),
    deliveryMethod,
    coupon,
    deliveryPincode,
    selectedAddress?.state,
    selectedAddressId,
  ])
  const apiTotals = apiTotalsState?.key === totalsKey ? apiTotalsState.data : null
  const codQuote = paymentMethod === 'cod'
    ? (apiTotals ? { key: codQuoteKey, data: apiTotals } : null)
    : (codQuoteState?.key === codQuoteKey ? codQuoteState : null)
  const totalsError = totalsErrorState?.key === totalsKey ? totalsErrorState.error : ''
  const totalsState = resolveCheckoutTotalsState({
    totals: apiTotals,
    error: totalsError,
    pincode: deliveryPincode,
  })
  const totalsLoading = Boolean(apiConfigured && currentUser && totalsState.loading)
  const codEligibility = resolveCodEligibility({
    codAvailable: paymentOptions.codAvailable,
    codUnavailableReason: paymentOptions.codUnavailableReason,
    pincode: deliveryPincode,
    quote: codQuote?.data,
    error: codQuote?.error || '',
    checking: Boolean(paymentOptions.codAvailable
      && /^\d{6}$/.test(deliveryPincode)
      && !codQuote),
  })
  const checkoutTotalsBlocked = Boolean(apiConfigured && currentUser && (
    totalsLoading
    || totalsError
    || !apiTotals
    || !/^\d{6}$/.test(deliveryPincode)
    || (apiTotals.serviceability?.configured && apiTotals.serviceability.serviceable !== true)
    || !paymentOptions.courierMethods?.includes(courierMethod)
    || (paymentMethod === 'cod' && (!codEligibility.eligible || apiTotals.codEligibility?.eligible !== true))
    || (paymentMethod === 'cod' && !apiTotals.courierOptions?.some((option) => option.method === courierMethod && option.supportsCod))
    || Boolean(apiTotals.courierOptions?.length && !apiTotals.courierOptions.some((option) => option.method === courierMethod && option.serviceable))
  ))
  useEffect(() => {
    if (!apiConfigured || demoCheckout || (deliveryPincode && !/^\d{6}$/.test(deliveryPincode))) return undefined
    const cacheKey = `${currentUser?.id || 'guest'}|${selectedAddressId}|${deliveryPincode}`
    const cached = optionsRetry === 0 ? optionsCacheRef.current.get(cacheKey) : null
    if (cached && (Date.now() - cached.ts) < 15000) {
      const options = cached.data
      setPaymentOptions(options)
      setDeliveryMethod((current) => options.shippingMethods?.includes(current)
        ? current
        : options.shippingMethods?.[0] || 'standard')
      setCourierMethod((current) => options.courierMethods?.includes(current)
        ? current
        : options.courierMethods?.[0] || '')
      setOptionsStatus('ready')
      return undefined
    }
    const controller = new AbortController()
    let active = true
    getCheckoutOptions({
      ...(selectedAddressId ? { addressId: selectedAddressId } : {}),
      ...(deliveryPincode ? { pincode: deliveryPincode } : {}),
    }, { signal: controller.signal })
      .then((options) => {
        if (!active) return
        optionsCacheRef.current.set(cacheKey, { ts: Date.now(), data: options })
        setPaymentOptions(options)
        setDeliveryMethod((current) => options.shippingMethods?.includes(current)
          ? current
          : options.shippingMethods?.[0] || 'standard')
        setCourierMethod((current) => options.courierMethods?.includes(current)
          ? current
          : options.courierMethods?.[0] || '')
        setOptionsStatus('ready')
      })
      .catch((error) => {
        if (!active || error?.name === 'AbortError' || controller.signal.aborted) return
        setOrderError(error.message)
        setOptionsStatus('error')
      })
    return () => {
      active = false
      controller.abort()
    }
  }, [apiConfigured, currentUser?.id, optionsRetry, demoCheckout, selectedAddressId, deliveryPincode])
  useEffect(() => {
    if (!currentUser || !apiConfigured || demoCheckout) return undefined
    const controller = new AbortController()
    let active = true
    apiRequest('/addresses', { signal: controller.signal, timeoutMs: 15000 })
      .then((data) => {
        if (!active) return
        setAddresses(data)
        setSelectedAddressId(data.find((address) => address.isDefault)?.id || data[0]?.id || '')
        setAddressesStatus('ready')
      })
      .catch((error) => {
        if (!active || error?.name === 'AbortError' || controller.signal.aborted) return
        setOrderError(error.message)
        setAddressesStatus('error')
      })
    return () => {
      active = false
      controller.abort()
    }
  }, [currentUser, apiConfigured, addressesRetry, demoCheckout])
  useEffect(() => {
    if (!currentUser
      || !apiConfigured
      || demoCheckout
      || addressesStatus === 'loading'
      || !/^\d{6}$/.test(deliveryPincode)) return undefined
    const controller = new AbortController()
    let active = true
    const timer = window.setTimeout(() => {
      calculateShipping({
        deliveryMethod,
        ...(courierMethod ? { courierMethod } : {}),
        paymentMethod,
        ...(coupon ? { couponCode: coupon } : {}),
        pincode: deliveryPincode,
        ...(selectedAddressId ? { addressId: selectedAddressId } : {}),
      }, { signal: controller.signal })
        .then((totals) => {
          if (!active) return
          setApiTotalsState({ key: totalsKey, data: totals })
          const selectedOption = totals.courierOptions?.find((option) => option.method === courierMethod)
          if (selectedOption && !selectedOption.serviceable) {
            const fallback = totals.courierOptions.find((option) => option.serviceable)
            if (fallback) setCourierMethod(fallback.method)
          }
        })
        .catch((error) => {
          if (!active || error?.name === 'AbortError' || controller.signal.aborted) return
          setTotalsErrorState({ key: totalsKey, error: error.message })
        })
    }, totalsRetry > 0 ? 0 : 250)
    return () => {
      active = false
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [currentUser, apiConfigured, addressesStatus, totalsKey, deliveryMethod, courierMethod, paymentMethod, subtotal, coupon, deliveryPincode, selectedAddressId, totalsRetry, demoCheckout])
  useEffect(() => {
    if (!currentUser
      || !apiConfigured
      || demoCheckout
      || optionsStatus !== 'ready'
      || !paymentOptions.codAvailable
      || paymentMethod === 'cod'
      || !/^\d{6}$/.test(deliveryPincode)) return undefined
    const controller = new AbortController()
    let active = true
    const timer = window.setTimeout(() => {
      calculateShipping({
        deliveryMethod,
        courierMethod: 'shiprocket',
        paymentMethod: 'cod',
        ...(coupon ? { couponCode: coupon } : {}),
        pincode: deliveryPincode,
        ...(selectedAddressId ? { addressId: selectedAddressId } : {}),
      }, { signal: controller.signal })
        .then((data) => {
          if (active) setCodQuoteState({ key: codQuoteKey, data })
        })
        .catch((error) => {
          if (!active || error?.name === 'AbortError' || controller.signal.aborted) return
          setCodQuoteState({ key: codQuoteKey, error: error.message })
        })
    }, 250)
    return () => {
      active = false
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [currentUser, apiConfigured, demoCheckout, optionsStatus, paymentOptions.codAvailable, paymentMethod, deliveryMethod, coupon, deliveryPincode, selectedAddressId, codQuoteKey])
  const delivery = apiTotals?.shipping
  const discount = apiTotals?.discount ?? 0
  const total = apiTotals?.total ?? null
  const dismissCodConfirmation = useCallback(() => setCodConfirmationOpen(false), [])
  const chooseOnlinePayment = useCallback(() => {
    const selection = resolvePaymentSelection(paymentMethod, 'confirm-online', paymentOptions.onlinePaymentAvailable)
    setCodConfirmationOpen(selection.codConfirmationOpen)
    setOrderError('')
    setPaymentMethod(selection.paymentMethod)
  }, [paymentMethod, paymentOptions.onlinePaymentAvailable])
  const chooseCodPayment = useCallback(() => {
    if (!codEligibility.eligible) {
      setCodConfirmationOpen(false)
      setOrderError(codEligibility.reason)
      return
    }
    const selection = resolvePaymentSelection(paymentMethod, 'confirm-cod', paymentOptions.onlinePaymentAvailable)
    setCodConfirmationOpen(selection.codConfirmationOpen)
    setOrderError('')
    setPendingOrderId('')
    setCourierMethod('shiprocket')
    setPaymentMethod(selection.paymentMethod)
  }, [codEligibility.eligible, codEligibility.reason, paymentMethod, paymentOptions.onlinePaymentAvailable])
  function requestPaymentMethod(requestedPaymentMethod) {
    const selection = resolvePaymentSelection(
      paymentMethod,
      requestedPaymentMethod,
      paymentOptions.onlinePaymentAvailable,
    )
    if (selection.codConfirmationOpen) {
      setCodConfirmationOpen(true)
      return
    }
    setCodConfirmationOpen(false)
    setPaymentMethod(selection.paymentMethod)
    if (requestedPaymentMethod === 'cod' && paymentOptions.courierMethods.includes('shiprocket')) {
      setCourierMethod('shiprocket')
    }
  }
  async function saveCheckoutAddress(event) {
    event.preventDefault()
    if (demoCheckout) {
      setAddressError('Demo checkout cannot save a delivery address.')
      return
    }
    const data = new FormData(event.currentTarget)
    const editing = addressForm?.id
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
    setAddressBusy(true)
    setAddressError('')
    try {
      const saved = await apiRequest(editing ? `/addresses/${encodeURIComponent(editing)}` : '/addresses', {
        method: editing ? 'PUT' : 'POST',
        body: input,
      })
      setAddresses((current) => {
        const next = editing
          ? current.map((address) => address.id === saved.id ? saved : { ...address, isDefault: saved.isDefault ? false : address.isDefault })
          : [...current, saved]
        return next.sort((left, right) => Number(right.isDefault) - Number(left.isDefault) || new Date(right.createdAt) - new Date(left.createdAt))
      })
      setSelectedAddressId(saved.id)
      optionsCacheRef.current.clear()
      setAddressForm(null)
    } catch (error) {
      setAddressError(error.message || 'The address could not be saved. Please try again.')
    } finally {
      setAddressBusy(false)
    }
  }
  async function deleteCheckoutAddress(address) {
    if (demoCheckout) {
      setAddressError('Demo checkout cannot remove a delivery address.')
      return
    }
    if (!address?.id || addressBusy) return
    setAddressBusy(true)
    setAddressError('')
    try {
      await apiRequest(`/addresses/${encodeURIComponent(address.id)}`, { method: 'DELETE' })
      const remaining = addresses.filter((item) => item.id !== address.id)
      setAddresses(remaining)
      if (selectedAddressId === address.id) setSelectedAddressId(remaining.find((item) => item.isDefault)?.id || remaining[0]?.id || '')
      setAddressForm(null)
    } catch (error) {
      setAddressError(error.message || 'The address could not be removed. Please try again.')
    } finally {
      setAddressBusy(false)
    }
  }
  async function setCheckoutAddressDefault(address) {
    if (demoCheckout) {
      setAddressError('Demo checkout cannot change delivery addresses.')
      return
    }
    if (!address?.id || addressBusy) return
    setAddressBusy(true)
    setAddressError('')
    try {
      const updated = await apiRequest(`/addresses/${encodeURIComponent(address.id)}/default`, { method: 'POST' })
      setAddresses((current) => current.map((item) => ({ ...item, isDefault: item.id === updated.id })))
    } catch (error) {
      setAddressError(error.message || 'The default address could not be changed. Please try again.')
    } finally {
      setAddressBusy(false)
    }
  }
  async function openPaymentCheckout(payment, orderId) {
    if (demoCheckout) {
      setOrderError('Demo products cannot start a payment.')
      return
    }
    setPendingOrderId(orderId)
    if (payment.provider === 'mock') {
      setPaymentSession({ payment, orderId })
      setPlacingOrder(false)
      setRetryingPayment(false)
      return
    }
    await loadRazorpayCheckout()
    let handled = false
    const checkout = new window.Razorpay({
      key: payment.keyId,
      amount: payment.amount,
      currency: payment.currency,
      name: 'UVS Prime',
      description: `Order ${payment.orderNumber}`,
      order_id: payment.razorpayOrderId,
      prefill: { name: currentUser?.name || '', email: currentUser?.email || '' },
      notes: { order_number: payment.orderNumber },
      theme: { color: '#0873df' },
      modal: {
        ondismiss: () => {
          if (!handled) {
            setPendingOrderId('')
            setOrderError('Payment status may still be processing. Your order is saved; do not retry until its status is confirmed.')
            setPlacingOrder(false)
            setRetryingPayment(false)
          }
        },
      },
      handler: async (gatewayResponse) => {
        if (handled) return
        handled = true
        try {
          const verified = await verifyPayment(orderId, {
            attemptId: payment.attemptId,
            razorpay_order_id: gatewayResponse.razorpay_order_id,
            razorpay_payment_id: gatewayResponse.razorpay_payment_id,
            razorpay_signature: gatewayResponse.razorpay_signature,
          })
          const verificationOutcome = paymentVerificationOutcome(verified)
          if (verificationOutcome === 'failed') {
            setOrderError('The payment provider confirmed that payment failed. You may retry payment.')
            setPlacingOrder(false)
            setRetryingPayment(false)
            return
          }
          if (verificationOutcome === 'authorization_pending') {
            setPendingOrderId('')
            setOrderError('Payment is authorized and awaiting capture. Your order remains unconfirmed; do not retry payment yet.')
            setPlacingOrder(false)
            setRetryingPayment(false)
            return
          }
          if (verificationOutcome === 'reconciliation_required') {
            setPendingOrderId('')
            setOrderError(`Payment status could not be confirmed. Your order is not confirmed; do not retry yet.${requestReference(verified)}`)
            setPlacingOrder(false)
            setRetryingPayment(false)
            return
          }
          onOrderCreated(verified)
        } catch (error) {
          setPendingOrderId('')
          setOrderError(`Payment confirmation could not be completed. Your order is saved; do not retry until its status is confirmed.${requestReference(error)}`)
          setPlacingOrder(false)
          setRetryingPayment(false)
        }
      },
    })
    checkout.on('payment.failed', (event) => {
      if (handled) return
      handled = true
      const paymentId = event.error?.metadata?.payment_id
      if (paymentId) {
        reportPaymentFailure(orderId, { attemptId: payment.attemptId, razorpay_payment_id: paymentId })
          .then((updated) => {
            const failureOutcome = paymentFailureOutcome(updated)
            if (failureOutcome === 'paid') {
              setPendingOrderId('')
              setOrderError('Payment is confirmed. Your order may require a separate fulfilment review; do not retry payment.')
            } else if (failureOutcome === 'authorization_pending') {
              setPendingOrderId('')
              setOrderError('Payment is authorized and awaiting capture. Your order is not confirmed; do not retry.')
            } else if (failureOutcome === 'failed') {
              setOrderError('The payment provider confirmed that payment failed. You may retry payment.')
            } else {
              setPendingOrderId('')
              setOrderError('Payment status could not be confirmed. Your order is saved; do not retry yet.')
            }
          })
          .catch((error) => {
            setPendingOrderId('')
            setOrderError(`Payment status could not be confirmed. Your order is saved; do not retry yet.${requestReference(error)}`)
          })
      } else {
        setPendingOrderId('')
        setOrderError('Payment status could not be confirmed. Your order is saved; do not retry yet.')
      }
      submitInFlightRef.current = false
      setPlacingOrder(false)
      setRetryingPayment(false)
    })
    checkout.open()
  }
  async function completeMockPayment(outcome) {
    if (demoCheckout) {
      setOrderError('Demo products cannot confirm a payment.')
      return
    }
    if (!paymentSession) return
    setPlacingOrder(true)
    setOrderError('')
    try {
      const order = await submitMockPaymentResult(paymentSession.orderId, {
        attemptId: paymentSession.payment.attemptId,
        outcome,
      })
      setPaymentSession(null)
      if (order.paymentStatus === 'paid') {
        onOrderCreated(order)
        return
      }
      setOrderError(outcome === 'cancelled'
        ? 'Payment was cancelled. Your order is saved; you can retry payment.'
        : 'Payment could not be completed. Your order is saved; you can retry payment.')
    } catch (error) {
      setOrderError(error.message)
    } finally {
      setPlacingOrder(false)
      setRetryingPayment(false)
    }
  }
  async function retryPayment() {
    if (demoCheckout) {
      setOrderError('Demo products cannot retry a payment.')
      return
    }
    if (!pendingOrderId || submitInFlightRef.current || placingOrder || retryingPayment) return
    submitInFlightRef.current = true
    setOrderError('')
    setRetryingPayment(true)
    setPlacingOrder(true)
    try {
      const result = await retryPaymentRequest(pendingOrderId)
      await openPaymentCheckout(result.payment, pendingOrderId)
    } catch (error) {
      setOrderError(`${error.message}${requestReference(error)}`)
      submitInFlightRef.current = false
      setPlacingOrder(false)
      setRetryingPayment(false)
    } finally {
      submitInFlightRef.current = false
    }
  }
  async function applyCoupon(event) {
    event.preventDefault()
    if (demoCheckout) {
      setCoupon('')
      setCouponMessage('DEMO ONLY · Coupon codes are not validated for sample products.')
      return
    }
    if (couponLoading || !couponInput.trim()) return
    setCouponLoading(true)
    if (apiConfigured && currentUser) {
      try {
        const result = await validateCoupon({
          code: couponInput,
          deliveryMethod,
          courierMethod,
          paymentMethod,
          ...(selectedAddressId ? { addressId: selectedAddressId } : {}),
        })
        const normalizedCoupon = couponInput.trim().toUpperCase()
        setCoupon(normalizedCoupon)
        setApiTotalsState(null)
        setTotalsErrorState(null)
        setCouponMessage(`Your discount of ${formatPrice(result.discount)} is applied.`)
      } catch (error) {
        setCoupon('')
        setCouponMessage(error.message)
      } finally {
        setCouponLoading(false)
      }
      return
    }
    setCoupon('')
    setCouponMessage(apiConfigured ? 'Sign in to validate a coupon.' : 'Coupon validation is unavailable because the store service is not connected.')
    setCouponLoading(false)
  }
  function removeCoupon() {
    setCoupon('')
    setCouponInput('')
    setCouponMessage('Coupon removed.')
    setApiTotalsState(null)
  }
  async function placeOrder(event) {
    event.preventDefault()
    if (submitInFlightRef.current || placingOrder || retryingPayment) return
    if (demoCheckout || cart.some(isDemoProduct)) {
      setOrderError('DEMO ONLY · Sample products cannot create an order or start a payment.')
      return
    }
    if (!cart.length) return
    if (!apiConfigured) {
      setOrderError('Checkout is unavailable because the UVS Prime store service is not connected. Your bag has not been submitted.')
      return
    }
    if (checkoutTotalsBlocked) {
      setOrderError(totalsError || 'Confirm delivery availability and order totals before placing your order.')
      return
    }
    const data = new FormData(event.currentTarget)
    setOrderError('')
    if (apiConfigured && currentUser) {
      submitInFlightRef.current = true
      setPlacingOrder(true)
      try {
        let addressId = selectedAddressId
        if (!addressId) {
          const address = await apiRequest('/addresses', {
            method: 'POST',
            body: {
              fullName: String(data.get('fullName')).trim(),
              phone: String(data.get('phone')).trim(),
              line1: String(data.get('address')).trim(),
              locality: String(data.get('locality')).trim(),
              city: String(data.get('city')).trim(),
              state: String(data.get('state')).trim(),
              pincode: String(data.get('pincode')).trim(),
              isDefault: addresses.length === 0,
            },
          })
          addressId = address.id
        }
        const result = await createOrder({
          addressId,
          email: String(data.get('email')).trim(),
          phone: String(data.get('phone')).trim(),
          deliveryMethod,
          ...(courierMethod ? { courierMethod } : {}),
          paymentMethod,
          requestId: getOrCreateCheckoutRequestId(sessionStorage, {
            paymentMethod,
            courierMethod,
            cart,
          }),
          ...(coupon ? { couponCode: coupon } : {}),
        })
        if (paymentMethod === 'online') {
          if (result.order.paymentStatus === 'paid') {
            onOrderCreated(result.order)
          } else if (result.paymentPending) {
            setPendingOrderId('')
            setOrderError('Payment is authorized and awaiting capture. Your order remains unconfirmed; do not retry payment yet.')
            setPlacingOrder(false)
          } else if (result.retryPayment) {
            setPendingOrderId(result.order.id)
            const retry = await retryPaymentRequest(result.order.id)
            await openPaymentCheckout(retry.payment, result.order.id)
          } else {
            await openPaymentCheckout(result.payment, result.order.id)
          }
        } else {
          onOrderCreated(result.order)
        }
      } catch (error) {
        setOrderError(`${error.message}${requestReference(error)}`)
        if (error.details?.orderId) setPendingOrderId(error.details.orderId)
        setPlacingOrder(false)
      } finally {
        submitInFlightRef.current = false
        if (paymentMethod === 'cod') setPlacingOrder(false)
      }
      return
    }
  }
  if (demoCheckout) return <main className="page-shell checkout-page checkout-page--demo">
    <div className="breadcrumbs"><PageLink to="/" navigate={navigate}>Home</PageLink><span>/</span><PageLink to="/cart" navigate={navigate}>Demo bag</PageLink><span>/</span><span>Demo checkout</span></div>
    <PageHeading eyebrow="DEMO CHECKOUT PREVIEW" title="No order will be placed." description="This preview is for checking the checkout layout only. It does not collect address or payment details." />
    <section className="demo-checkout-notice" role="note"><strong>DEMO ONLY · NO ORDER OR PAYMENT</strong><p>Sample products cannot reach order creation, payment providers, or inventory systems.</p></section>
    {demoCheckoutView.isEmpty
      ? <section className="demo-checkout-empty" aria-labelledby="demo-checkout-empty-title">
        <BrandLogo className="demo-checkout-empty-mark" variant="compact" decorative />
        <span className="demo-checkout-product-label">DEMO BAG EMPTY</span>
        <h2 id="demo-checkout-empty-title">Your sample bag is empty.</h2>
        <p>There are no demo products to preview right now.</p>
        <PageLink className="button button-primary" to="/products" navigate={navigate}>Continue Shopping</PageLink>
      </section>
      : <>
        <div className="demo-checkout-layout">
          <section className="demo-checkout-items" aria-label="Demo products">
            <header className="demo-checkout-items-header"><div><span>DEMO ORDER PREVIEW</span><h2>Your sample items</h2></div><span className="demo-checkout-badge">DEMO ONLY</span></header>
            <div className="demo-checkout-product-list">
              {demoCheckoutView.items.map((item) => {
                const hasStockLimit = Number.isSafeInteger(item.demoStock) && item.demoStock >= 1
                return <article className="demo-checkout-product" key={item.id}>
                  <div className={`demo-checkout-product-image${item.image ? '' : ' is-image-missing'}`}>
                    {item.image && <img src={optimizedImageUrl(item.image)} alt={item.name} loading="lazy" decoding="async" onError={(event) => { event.currentTarget.hidden = true; event.currentTarget.parentElement?.classList.add('is-image-missing') }} />}
                    <span className="demo-checkout-placeholder" aria-hidden="true"><BrandLogo className="demo-checkout-placeholder-logo" variant="compact" decorative /><small>DEMO PRODUCT</small></span>
                  </div>
                  <div className="demo-checkout-product-details">
                    <span className="demo-checkout-product-label">DEMO PRODUCT</span>
                    <h3>{item.name}</h3>
                    <div className="demo-checkout-quantity">
                      <span>Quantity</span>
                      <div className="demo-checkout-quantity-controls" aria-label={`Quantity controls for ${item.name}`}>
                        <button type="button" aria-label={`Decrease ${item.name} quantity`} disabled={item.quantity <= 1 || !onUpdateQuantity} onClick={() => onUpdateQuantity?.(item.id, -1)}>−</button>
                        <span aria-live="polite" aria-atomic="true">{item.quantity}</span>
                        <button type="button" aria-label={`Increase ${item.name} quantity`} disabled={!hasStockLimit || item.quantity >= item.demoStock || !onUpdateQuantity} onClick={() => onUpdateQuantity?.(item.id, 1)}>+</button>
                      </div>
                    </div>
                    <div className="demo-checkout-product-prices"><span><small>DEMO UNIT PRICE</small><strong>{item.unitPrice === null ? 'Unavailable' : formatPrice(item.unitPrice)}</strong></span><span><small>DEMO LINE TOTAL</small><strong>{item.lineTotal === null ? 'Unavailable' : formatPrice(item.lineTotal)}</strong></span></div>
                    <button className="demo-checkout-remove" type="button" disabled={!onRemove} onClick={() => onRemove?.(item.id)}>Remove item</button>
                  </div>
                </article>
              })}
            </div>
          </section>
          <aside className="demo-checkout-summary" aria-label="Demo order summary">
            <span className="demo-checkout-summary-eyebrow">DEMO SUMMARY</span>
            <h2>Order summary</h2>
            <div className="demo-checkout-summary-row"><span>DEMO SUBTOTAL · {demoCheckoutView.itemCount} {demoCheckoutView.itemCount === 1 ? 'item' : 'items'}</span><strong>{demoCheckoutView.subtotal === null ? 'Unavailable' : formatPrice(demoCheckoutView.subtotal)}</strong></div>
            <div className="demo-checkout-summary-row"><span>Shipping</span><strong>Not calculated</strong></div>
            <div className="demo-checkout-summary-row"><span>Taxes</span><strong>Not calculated</strong></div>
            <div className="demo-checkout-grand-total"><span><strong>DEMO TOTAL</strong><small>Excludes uncalculated shipping and taxes</small></span><strong>{demoCheckoutView.subtotal === null ? 'Unavailable' : formatPrice(demoCheckoutView.subtotal)}</strong></div>
            <p>Delivery and taxes are not calculated. No delivery estimate, payment success, or order confirmation is represented.</p>
          </aside>
        </div>
        <button className="button button-primary demo-checkout-return" type="button" onClick={() => navigate('/cart')}>Return to demo bag</button>
      </>}
  </main>
  if (!cart.length) return <main className="page-shell checkout-page checkout-page--empty"><div className="breadcrumbs"><PageLink to="/" navigate={navigate}>Home</PageLink><span>/</span><span>Checkout</span></div><PageHeading eyebrow="CHECKOUT" title="You’re almost there." description="Your bag is empty right now." /><EmptyState title="Add something lovely to get started." description="Your selected finds will be waiting here." action="Browse products" navigate={navigate} /></main>
  if (!apiConfigured) return <main className="page-shell checkout-page checkout-page--unavailable"><div className="breadcrumbs"><PageLink to="/" navigate={navigate}>Home</PageLink><span>/</span><PageLink to="/cart" navigate={navigate}>Your bag</PageLink><span>/</span><span>Checkout</span></div><PageHeading eyebrow="CHECKOUT UNAVAILABLE" title="The store service isn’t connected." description="Your bag is safe, but this preview cannot place or confirm an order." /><EmptyState title="No order has been placed." description="Connect the existing store service to validate delivery, calculate your final total, and complete checkout." action="Return to your bag" to="/cart" navigate={navigate} /></main>
  if (apiConfigured && !currentUser) return <main className="page-shell checkout-page checkout-page--sign-in"><div className="breadcrumbs"><PageLink to="/" navigate={navigate}>Home</PageLink><span>/</span><span>Checkout</span></div><PageHeading eyebrow="CHECKOUT" title="Sign in to complete your order." description="Your guest bag is saved. Sign in or create an account to continue with checkout." /><EmptyState title="Your bag is ready when you are." description="Sign in to save your order and delivery details to your account." action="Sign in" onClick={() => { sessionStorage.setItem('uvsprime_checkout_return', '/checkout'); navigate('/login') }} /><p className="auth-switch"><button className="text-button" type="button" onClick={() => { sessionStorage.setItem('uvsprime_checkout_return', '/checkout'); navigate('/register') }}>Create an account</button></p></main>
  return <main className="page-shell checkout-page checkout-page--form">
    <div className="breadcrumbs"><PageLink to="/" navigate={navigate}>Home</PageLink><span>/</span><PageLink to="/cart" navigate={navigate}>Your bag</PageLink><span>/</span><span>Checkout</span></div>
    <PageHeading eyebrow="A FEW MORE DETAILS" title="Let’s get it to you." description="Review your address, delivery and payment details before placing your order." />
    <div className="checkout-trust">Order totals are confirmed before an order is placed.</div>
    <form className="checkout-layout" onSubmit={placeOrder}>
      <div className="checkout-sections">
        <section className="checkout-section"><span className="checkout-step">01</span><div><h2>Contact information</h2><div className="checkout-fields"><label>Email address<input type="email" name="email" required autoComplete="email" defaultValue={currentUser?.email || ''} placeholder="you@example.com" /></label><label>Phone number<input type="tel" name="phone" required pattern="\+?[0-9]{10,14}" autoComplete="tel" defaultValue={currentUser?.phone || ''} placeholder="+919876543210" /></label></div></div></section>
        <section className="checkout-section"><span className="checkout-step">02</span><div><h2>Delivery address</h2>
          {addressesStatus === 'loading' && <p className="checkout-loading-note" role="status">Loading saved addresses…</p>}
          {addressesStatus === 'error' && <div className="form-feedback error" role="alert"><p>{orderError}</p><button className="text-button" type="button" onClick={() => { setAddressesStatus('loading'); setAddressesRetry((retry) => retry + 1) }}>Retry loading addresses</button></div>}
          {currentUser && addresses.length > 0 && <label className="saved-address-select">Saved address<select value={selectedAddressId} onChange={(event) => setSelectedAddressId(event.target.value)} aria-label="Select a saved delivery address"><option value="">Enter a new address</option>{addresses.map((address) => <option key={address.id} value={address.id}>{address.fullName}{address.isDefault ? ' · Default' : ''} · {address.line1}, {address.city}</option>)}</select></label>}
          {selectedAddress && <div className="checkout-selected-address"><strong>{selectedAddress.fullName}{selectedAddress.isDefault ? ' · Default' : ''}</strong><span>{selectedAddress.line1}, {selectedAddress.locality}</span><span>{selectedAddress.city}, {selectedAddress.state} {selectedAddress.pincode}</span><span>{selectedAddress.phone}</span><div className="checkout-address-actions"><button className="text-button" type="button" onClick={() => setAddressForm(selectedAddress)} disabled={addressBusy}>Edit</button><button className="text-button remove-action" type="button" onClick={() => deleteCheckoutAddress(selectedAddress)} disabled={addressBusy}>{addressBusy ? 'Please wait…' : 'Delete'}</button>{!selectedAddress.isDefault && <button className="text-button" type="button" onClick={() => setCheckoutAddressDefault(selectedAddress)} disabled={addressBusy}>Set as default</button>}</div></div>}
          {currentUser && !addressForm && <button className="text-button checkout-add-address" type="button" onClick={() => setAddressForm({})}>+ Add delivery address</button>}
          {(!currentUser || !selectedAddressId) && <div className="checkout-fields"><label className="field-full">Full name<input name="fullName" required autoComplete="name" placeholder="Name on delivery" /></label><label className="field-full">Street address<input name="address" required autoComplete="street-address" placeholder="House number and street" /></label><label>Locality<input name="locality" required placeholder="Area or locality" /></label><label>City<input name="city" required autoComplete="address-level2" placeholder="City" /></label><label>State<input name="state" required placeholder="State" /></label><label>PIN code<input name="pincode" required pattern="[0-9]{6}" inputMode="numeric" autoComplete="postal-code" placeholder="6-digit PIN" value={pincode} onChange={(event) => setPincode(event.target.value.replace(/\D/g, '').slice(0, 6))} /></label></div>}
          {addressError && <p className="form-feedback error" role="alert">{addressError}</p>}
          {apiConfigured && currentUser && deliveryPincode && apiTotals?.serviceability?.configured && <p className={`checkout-serviceability${apiTotals.serviceability.serviceable ? ' is-serviceable' : ' is-unserviceable'}`} role="status">{apiTotals.serviceability.serviceable ? 'Delivery is available to this PIN code.' : 'Delivery is not available to this PIN code.'}</p>}
          {apiConfigured && currentUser && totalsError && <div className="form-feedback error" role="alert"><p>{totalsError}</p><button className="text-button" type="button" onClick={() => { setTotalsErrorState(null); setTotalsRetry((retry) => retry + 1); setOptionsRetry((retry) => retry + 1) }}>Retry delivery calculation</button></div>}
        </div></section>
        <section className="checkout-section"><span className="checkout-step">03</span><div><h2>Delivery method</h2>{optionsStatus === 'loading' ? <p role="status">Checking configured delivery options…</p> : paymentOptions.shippingMethods?.length ? <div className="checkout-choice-list">{paymentOptions.shippingMethods.map((method) => <label key={method}><input type="radio" name="delivery" checked={deliveryMethod === method} disabled={optionsStatus !== 'ready'} onChange={() => setDeliveryMethod(method)} /><span><strong>{method === 'standard' ? 'Standard delivery' : 'Express delivery'}</strong><small>Availability and the vendor-wise charge are confirmed for your delivery address before order placement.</small></span><b>{apiTotals && deliveryMethod === method ? (apiTotals.shipping === 0 ? 'Free' : formatPrice(apiTotals.shipping)) : deliveryMethod === method && totalsLoading ? 'Calculating…' : 'Select to calculate'}</b></label>)}</div> : <p className="form-feedback error" role="alert">{paymentOptions.shippingConfigurationError || 'No delivery option is available until an explicit shipping fee is configured. Contact the store administrator.'}</p>}{paymentOptions.shippingMethods?.includes('standard') === false && paymentOptions.shippingConfigurationError && paymentOptions.shippingMethods?.length > 0 && <p className="form-feedback error" role="alert">{paymentOptions.shippingConfigurationError}</p>}{paymentOptions.expressShippingConfigurationError && paymentOptions.shippingMethods?.includes('express') === false && <p className="checkout-loading-note" role="status">Express delivery is unavailable: {paymentOptions.expressShippingConfigurationError}</p>}</div></section>
        {paymentOptions.courierMethods?.length > 0 && <section className="checkout-section"><span className="checkout-step">04</span><div><h2>Courier service</h2><div className="checkout-choice-list">{(apiTotals?.courierOptions?.length ? apiTotals.courierOptions : paymentOptions.courierMethods.map((method) => ({ method, serviceable: null }))).map((option) => <label key={option.method}><input type="radio" name="courier" checked={courierMethod === option.method} disabled={option.serviceable === false || optionsStatus !== 'ready' || (paymentMethod === 'cod' && option.method !== 'shiprocket')} onChange={() => setCourierMethod(option.method)} /><span><strong>{option.method === 'manual' ? 'Manual Courier' : 'Shiprocket'}</strong><small>{option.method === 'manual' ? 'The seller will dispatch manually. No automated delivery estimate is available.' : option.courier ? `Courier · ${option.courier}${option.estimatedDeliveryDays ? ` · estimated ${option.estimatedDeliveryDays} days` : ''}` : option.serviceable === false ? 'Not serviceable for this PIN code' : 'Serviceability is checked for your PIN code.'}</small></span></label>)}</div></div></section>}
        <section className="checkout-section"><span className="checkout-step">05</span><div><h2>Payment method</h2><div className="checkout-choice-list"><label><input type="radio" name="payment" checked={paymentMethod === 'cod'} disabled={optionsStatus !== 'ready' || !codEligibility.eligible || codEligibility.checking} onChange={() => requestPaymentMethod('cod')} /><span><strong>Cash on delivery</strong><small>{optionsStatus === 'loading' ? 'Loading payment options…' : optionsStatus === 'error' ? 'Unavailable' : codEligibility.eligible ? (paymentOptions.codSimulation ? 'Local test only · no real delivery or collection' : 'Pay when your order arrives') : codEligibility.reason}</small></span></label><label><input type="radio" name="payment" checked={paymentMethod === 'online'} disabled={optionsStatus !== 'ready' || !paymentOptions.onlinePaymentAvailable} onChange={() => requestPaymentMethod('online')} /><span><strong>Online payment</strong><small>{optionsStatus === 'loading' ? 'Loading payment options…' : optionsStatus === 'error' ? 'Unavailable' : paymentOptions.onlinePaymentAvailable ? 'Continue to the configured payment provider' : paymentOptions.onlinePaymentUnavailableReason || 'Online payment is not configured'}</small></span></label></div></div></section>
      </div>
      <aside className="order-summary checkout-summary" aria-busy={totalsLoading || couponLoading || placingOrder}><div className="checkout-summary-heading"><h2>Your order</h2><span>{checkoutItemCount} {checkoutItemCount === 1 ? 'item' : 'items'}</span></div>{cart.map((item) => <div className="checkout-item" key={item.id}>{item.image ? <img src={optimizedImageUrl(item.image)} alt="" loading="lazy" decoding="async" /> : <span className="checkout-item-image-placeholder" aria-hidden="true">NO IMAGE</span>}<div><strong>{item.name}</strong>{item.variantLabel && <small>{item.variantLabel}</small>}<small>Qty {item.quantity} · {formatPrice(item.price)}</small><div className="quantity-control"><button type="button" disabled={placingOrder || item.quantity <= 1} onClick={() => onUpdateQuantity(item.id, -1)} aria-label={`Decrease ${item.name} quantity`}>−</button><span>{item.quantity}</span><button type="button" disabled={placingOrder} onClick={() => onUpdateQuantity(item.id, 1)} aria-label={`Increase ${item.name} quantity`}>+</button></div></div><b>{formatPrice(item.price * item.quantity)}</b></div>)}
        <div className="coupon-form"><label htmlFor="checkout-coupon">Coupon code</label><div><input id="checkout-coupon" value={couponInput} onChange={(event) => setCouponInput(event.target.value)} placeholder="Enter code" disabled={couponLoading || placingOrder} /><button type="button" onClick={applyCoupon} disabled={couponLoading || placingOrder || !couponInput.trim()}>{couponLoading ? 'Checking…' : 'Apply'}</button></div>{coupon && <button className="text-button remove-action" type="button" onClick={removeCoupon} disabled={placingOrder}>Remove {coupon}</button>}{couponMessage && <small role={coupon ? 'status' : 'alert'}>{couponMessage}</small>}</div>
        {orderError && optionsStatus !== 'error' && <p className="form-feedback error" role="alert">{orderError}</p>}
        {optionsStatus === 'ready' && apiConfigured && !paymentOptions.courierMethods?.length && (
          <div className="form-feedback error" role="alert">
            <p>Delivery is currently unavailable for this order. Please contact the store for help before placing your order.</p>
          </div>
        )}
        {optionsStatus === 'error' && <div className="form-feedback error" role="alert"><p>{orderError || 'Checkout options could not be loaded.'}</p><button className="text-button" type="button" onClick={() => { setOptionsStatus('loading'); setOptionsRetry((retry) => retry + 1) }}>Retry checkout setup</button></div>}
        {paymentSession && <section className="checkout-payment-session" aria-label="Online payment" aria-busy={placingOrder}><h3>{placingOrder ? 'Verifying payment' : 'Payment confirmation pending'}</h3><p role={placingOrder ? 'status' : undefined}>{placingOrder ? 'Waiting for the store to confirm this payment…' : `Order ${paymentSession.payment.orderNumber} · ${formatPrice(paymentSession.payment.amount / 100)}`}</p><button className="button button-primary" type="button" onClick={() => completeMockPayment('success')} disabled={placingOrder}>{placingOrder ? 'Verifying…' : 'Continue payment verification'}</button>{import.meta.env.DEV && <div className="checkout-payment-test-actions"><button type="button" onClick={() => completeMockPayment('failure')} disabled={placingOrder}>Simulate payment failure</button><button type="button" onClick={() => completeMockPayment('cancelled')} disabled={placingOrder}>Cancel payment</button><button type="button" onClick={() => completeMockPayment('invalid_response')} disabled={placingOrder}>Test invalid response</button><button type="button" onClick={() => completeMockPayment('invalid_signature')} disabled={placingOrder}>Test invalid signature</button></div>}</section>}
        {pendingOrderId && paymentMethod === 'online' && !paymentSession && <button className="button button-outline checkout-link" type="button" onClick={retryPayment} disabled={placingOrder}>{retryingPayment ? 'Opening payment…' : 'Retry payment'}</button>}
        <div className="summary-line"><span>Subtotal</span><span>{apiConfigured && currentUser ? formatPrice(apiTotals?.subtotal ?? subtotal) : formatPrice(subtotal)}</span></div>{apiTotals && <div className="summary-line"><span>Included GST</span><span>{apiTotals.taxAmount === null ? 'Breakdown unavailable' : formatPrice(apiTotals.taxAmount)}</span></div>}<div className="summary-line"><span>Delivery</span><span>{totalsLoading ? 'Calculating…' : delivery === 0 ? 'Complimentary' : delivery === undefined ? 'Unavailable' : formatPrice(delivery)}</span></div>{apiTotals?.shippingBreakdown?.length > 1 && <div className="checkout-shipping-breakdown" aria-label="Shipping by vendor">{apiTotals.shippingBreakdown.map((group) => <div className="summary-line" key={group.vendorId || 'uvs-prime'}><span>{group.vendorName}</span><span>{group.shipping === 0 ? 'Free' : formatPrice(group.shipping)}</span></div>)}</div>}{paymentMethod === 'cod' && Number(apiTotals?.codFee) > 0 && <div className="summary-line"><span>COD Fee</span><span>{formatPrice(apiTotals.codFee)}</span></div>}{discount > 0 && <div className="summary-line summary-discount"><span>Discount</span><span>−{formatPrice(discount)}</span></div>}
        <div className="summary-total"><strong>Total</strong><strong>{total !== null ? formatPrice(total) : totalsLoading ? 'Calculating…' : 'Unavailable'}</strong></div>
        <button className="button button-primary checkout-link" type="submit" disabled={placingOrder || Boolean(paymentSession) || optionsStatus !== 'ready' || addressesStatus === 'loading' || checkoutTotalsBlocked || (paymentMethod === 'online' && !paymentOptions.onlinePaymentAvailable) || (paymentMethod === 'cod' && apiConfigured && !paymentOptions.codAvailable)}>{placingOrder ? 'Processing…' : paymentMethod === 'online' ? `Pay now${total === null ? '' : ` · ${formatPrice(total)}`}` : `Place COD order${total === null ? '' : ` · ${formatPrice(total)}`}`}</button>
        <p className="checkout-disclaimer">{apiConfigured && currentUser ? 'Order totals and availability are confirmed by the store before submission.' : 'Frontend preview only. Orders and payments are not processed.'}</p>
      </aside>
    </form>
    {addressForm && <AddressForm address={addressForm.id ? addressForm : null} busy={addressBusy} onCancel={() => setAddressForm(null)} onSubmit={saveCheckoutAddress} />}
    {codConfirmationOpen && <ConfirmationDialog
      title="Prefer a More Convenient Checkout?"
      description="Choose online payment for a smoother checkout experience. Cash on Delivery may involve additional collection and handling charges from our delivery partner."
      confirmLabel="Continue with Online Payment"
      confirmDisabled={!paymentOptions.onlinePaymentAvailable}
      confirmUnavailableMessage={!paymentOptions.onlinePaymentAvailable
        ? paymentOptions.onlinePaymentUnavailableReason || 'Online payment is currently unavailable. You can continue with Cash on Delivery if eligible.'
        : ''}
      cancelLabel=""
      secondaryLabel="Continue with Cash on Delivery"
      secondaryDisabled={!codEligibility.eligible}
      recommendation="Pay Online"
      trustMessage="Secure payments. Transparent pricing. A seamless shopping experience."
      additionalMessage={Number(codQuote?.data?.codFee) > 0
        ? `Configured COD charge: ${formatPrice(codQuote.data.codFee)}. Included only in the Cash on Delivery total.`
        : ''}
      className="confirmation-dialog--cod"
      backdropClassName="confirmation-dialog-backdrop--cod"
      closeLabel="Close Cash on Delivery information"
      dismissOnBackdrop={false}
      initialFocus="confirm"
      hideIcon
      tone="primary"
      onCancel={dismissCodConfirmation}
      onConfirm={chooseOnlinePayment}
      onSecondary={chooseCodPayment}
    />}
  </main>
}
