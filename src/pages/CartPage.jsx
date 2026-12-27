import { optimizedImageUrl } from '../data/optimized-image'
import { useEffect, useRef, useState } from 'react'
import { formatPrice, productRouteSlug } from '../data/storeUtils'
import { isDemoProduct } from '../data/demo-catalogue'
import { calculateShipping, validateCoupon } from '../api/checkout.api'
import { PageLink, PageHeading, EmptyState } from './PageLayout'

export default function CartPage({ cart, wishlist, currentUser, apiConfigured, demoMode = false, onUpdateQuantity, onRemove, onClearCart, onWishlist, navigate }) {
  const [couponInput, setCouponInput] = useState('')
  const [coupon, setCoupon] = useState('')
  const [couponMessage, setCouponMessage] = useState('')
  const [serverTotalsState, setServerTotalsState] = useState(null)
  const [totalsError, setTotalsError] = useState('')
  const [totalsRetry, setTotalsRetry] = useState(0)
  const [couponLoading, setCouponLoading] = useState(false)
  const [cartBusy, setCartBusy] = useState({})
  const [clearBusy, setClearBusy] = useState(false)
  const cartActionLocks = useRef(new Set())
  const clearActionLock = useRef(false)
  const demoCart = demoMode || cart.some(isDemoProduct)
  const cartItemCount = cart.reduce((count, item) => count + item.quantity, 0)
  const subtotal = cart.reduce((total, item) => total + item.price * item.quantity, 0)
  const cartTotalsKey = JSON.stringify([subtotal, coupon])
  const serverTotals = serverTotalsState?.key === cartTotalsKey ? serverTotalsState.data : null
  const apiCheckout = apiConfigured && currentUser && !demoCart
  const totalsLoading = Boolean(apiCheckout && !serverTotals && !totalsError)
  const shipping = apiCheckout ? serverTotals?.shipping : undefined
  const discount = demoCart ? 0 : serverTotals?.discount ?? 0
  const total = demoCart ? subtotal : apiCheckout ? serverTotals?.total ?? null : null
  useEffect(() => {
    if (!apiConfigured || !currentUser || demoCart) return undefined
    let active = true
    calculateShipping({ deliveryMethod: 'standard', ...(coupon ? { couponCode: coupon } : {}) })
      .then((totals) => { if (active) { setServerTotalsState({ key: cartTotalsKey, data: totals }); setTotalsError('') } })
      .catch((error) => {
        if (active) {
          if (coupon) {
            setCoupon('')
            setCouponMessage(error.message)
          } else {
            setTotalsError(error.message || 'Order totals could not be loaded.')
          }
        }
      })
    return () => { active = false }
  }, [apiConfigured, currentUser, cartTotalsKey, subtotal, coupon, totalsRetry, demoCart])
  async function applyCoupon(event) {
    event.preventDefault()
    setCouponLoading(true)
    if (demoCart) {
      setCoupon('')
      setCouponMessage('DEMO ONLY · Coupon codes are not validated for sample products.')
      setCouponLoading(false)
    } else if (apiConfigured && currentUser) {
      try {
        const totals = await validateCoupon({ code: couponInput })
        const normalizedCoupon = couponInput.trim().toUpperCase()
        setCoupon(normalizedCoupon)
        setServerTotalsState({ key: JSON.stringify([subtotal, normalizedCoupon]), data: totals })
        setTotalsError('')
        setCouponMessage(`Your discount of ${formatPrice(totals.discount)} is applied.`)
      } catch (error) {
        setCoupon('')
        setServerTotalsState(null)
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
  async function changeQuantity(item, change) {
    if (clearActionLock.current || cartActionLocks.current.has(item.id)) return
    cartActionLocks.current.add(item.id)
    setCartBusy((current) => ({ ...current, [item.id]: true }))
    try {
      await onUpdateQuantity(item.id, change)
    } finally {
      cartActionLocks.current.delete(item.id)
      setCartBusy((current) => ({ ...current, [item.id]: false }))
    }
  }
  async function removeItem(item) {
    if (clearActionLock.current || cartActionLocks.current.has(item.id)) return
    cartActionLocks.current.add(item.id)
    setCartBusy((current) => ({ ...current, [item.id]: true }))
    try {
      await onRemove(item.id)
    } finally {
      cartActionLocks.current.delete(item.id)
      setCartBusy((current) => ({ ...current, [item.id]: false }))
    }
  }
  async function clearBag() {
    if (clearActionLock.current || cartActionLocks.current.size > 0) return
    clearActionLock.current = true
    setClearBusy(true)
    try {
      await onClearCart()
    } finally {
      clearActionLock.current = false
      setClearBusy(false)
    }
  }
  function removeCoupon() {
    setCoupon('')
    setCouponInput('')
    setCouponMessage('Coupon removed.')
    setServerTotalsState(null)
  }
  return <main className={`page-shell cart-page${cart.length ? ' cart-page--populated' : ' cart-page--empty'}`}><div className="breadcrumbs"><PageLink to="/" navigate={navigate}>Home</PageLink><span>/</span><span aria-current="page">Your bag</span></div><PageHeading eyebrow={demoCart ? 'DEMO BAG' : 'YOUR GOOD FINDS'} title="Your shopping bag." description={demoCart ? 'Fictional sample products and prices for testing only. No real stock is represented.' : 'Review your picks before bringing them home.'}><span className="cart-item-count" aria-live="polite">{cartItemCount} {cartItemCount === 1 ? 'item' : 'items'}</span></PageHeading>
    {!cart.length ? <EmptyState title="Your bag is taking a little break." description="Find something lovely to bring home." action="Explore the collection" navigate={navigate} /> : <div className="cart-page-layout"><section className="cart-list" aria-label="Items in your bag" aria-busy={clearBusy || Object.values(cartBusy).some(Boolean)}>
      <div className="cart-list-header"><h2>Items in your bag</h2><span>{cartItemCount} {cartItemCount === 1 ? 'item' : 'items'}</span></div>
      {cart.map((item) => <article className={`cart-page-item${cartBusy[item.id] ? ' is-busy' : ''}`} key={item.id} aria-busy={Boolean(cartBusy[item.id])}><button className="cart-page-image" type="button" onClick={() => navigate(`/product/${productRouteSlug(item)}`)} aria-label={`View ${item.name}`}>{item.image ? <img src={optimizedImageUrl(item.image)} alt={item.name} loading="lazy" decoding="async" /> : <span className="product-image-placeholder" aria-hidden="true">NO IMAGE</span>}</button><div className="cart-page-item-copy"><PageLink to={`/product/${productRouteSlug(item)}`} navigate={navigate} className="cart-product-name">{item.name}</PageLink>{item.variantLabel && <span className="cart-item-variant">{item.variantLabel}</span>}<span className="cart-item-unit-price">{isDemoProduct(item) ? 'DEMO PRICE · ' : 'Unit price: '}{formatPrice(item.price)}</span><div className="cart-page-actions"><div className="quantity-control" aria-label={`${item.name} quantity`}><button type="button" disabled={Boolean(cartBusy[item.id]) || item.quantity <= 1} onClick={() => changeQuantity(item, -1)} aria-label={`Decrease ${item.name} quantity`}>−</button><span aria-live="polite">{item.quantity}</span><button type="button" disabled={Boolean(cartBusy[item.id]) || (isDemoProduct(item) && Number.isSafeInteger(item.demoStock) && item.quantity >= item.demoStock)} onClick={() => changeQuantity(item, 1)} aria-label={`Increase ${item.name} quantity`}>+</button></div>{cartBusy[item.id] && <span role="status">Updating…</span>}<button className="text-button" type="button" disabled={Boolean(cartBusy[item.id])} onClick={() => { if (!wishlist.includes(item.id)) onWishlist(item.id); removeItem(item) }}>{wishlist.includes(item.id) ? 'In wishlist' : 'Move to wishlist'}</button><button className="text-button remove-action" type="button" disabled={Boolean(cartBusy[item.id])} onClick={() => removeItem(item)}>{cartBusy[item.id] ? 'Removing…' : 'Remove'}</button></div></div><strong className="cart-page-item-total" aria-label={`${isDemoProduct(item) ? 'Demo ' : ''}line total ${formatPrice(item.price * item.quantity)}`}>{isDemoProduct(item) ? 'DEMO · ' : ''}{formatPrice(item.price * item.quantity)}</strong></article>)}
      <div className="cart-list-footer"><PageLink className="continue-shopping" to="/products" navigate={navigate}>← Continue shopping</PageLink><button className="text-button remove-action" type="button" onClick={clearBag} disabled={clearBusy}>{clearBusy ? 'Clearing…' : 'Clear bag'}</button></div></section>
      <aside className="order-summary">
        <h2>Order summary</h2>
        <form className="coupon-form" onSubmit={applyCoupon}>
          <label htmlFor="cart-coupon">Have a coupon?</label>
          <div>
            <input id="cart-coupon" value={couponInput} onChange={(event) => setCouponInput(event.target.value)} placeholder="Enter code" disabled={couponLoading} />
            <button type="submit" disabled={couponLoading}>{couponLoading ? 'Checking…' : 'Apply'}</button>
          </div>
          {coupon && <button className="text-button remove-action" type="button" onClick={removeCoupon} disabled={couponLoading}>Remove {coupon}</button>}
          {couponMessage && <small role={coupon ? 'status' : 'alert'}>{couponMessage}</small>}
        </form>
        {totalsLoading && <p role="status">Calculating your order totals…</p>}
        {totalsError && <div className="form-feedback error" role="alert"><p>{totalsError}</p><button className="text-button" type="button" onClick={() => { setTotalsError(''); setTotalsRetry((retry) => retry + 1) }}>Retry totals</button></div>}
        <div className="summary-line"><span>Subtotal</span><span>{demoCart ? `DEMO · ${formatPrice(subtotal)}` : apiCheckout ? serverTotals ? formatPrice(serverTotals.subtotal) : 'Calculating…' : formatPrice(subtotal)}</span></div>
        <div className="summary-line"><span>Delivery</span><span>{demoCart ? 'Not calculated (demo)' : totalsLoading ? 'Calculating…' : shipping === undefined ? apiConfigured ? 'Sign in to calculate' : 'Unavailable' : shipping ? formatPrice(shipping) : 'Complimentary'}</span></div>
        {discount > 0 && <div className="summary-line summary-discount"><span>Discount</span><span>−{formatPrice(discount)}</span></div>}
        <div className="summary-total"><strong>Total</strong><strong>{total === null ? 'Calculating…' : `${demoCart ? 'DEMO · ' : ''}${formatPrice(total)}`}</strong></div>
        <p className="tax-note">{demoCart ? 'Demo-only subtotal. Delivery, taxes, discounts, orders, and payments are not processed.' : apiCheckout ? 'Final shipping and order totals are confirmed at checkout.' : apiConfigured ? 'Sign in to calculate delivery, taxes, and discounts.' : 'Checkout totals are unavailable because the store service is not connected.'}</p>
        {apiConfigured || demoCart
          ? <PageLink className="button button-primary checkout-link" to="/checkout" navigate={navigate}>{demoCart ? 'Open demo checkout preview' : 'Proceed to checkout'}</PageLink>
          : <button className="button button-primary checkout-link" type="button" disabled>Checkout unavailable</button>}
      </aside></div>}
  </main>
}
