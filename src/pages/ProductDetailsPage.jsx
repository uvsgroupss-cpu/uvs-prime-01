import { optimizedImageUrl, responsiveImageProps } from '../data/optimized-image'
import { useEffect, useRef, useState } from 'react'
import ProductBadge from '../ProductBadge'
import ProductPriceHistory from '../ProductPriceHistory'
import { formatPrice, hasKnownStock } from '../data/storeUtils'
import { isDemoProduct } from '../data/demo-catalogue'
import { apiConfigured as configuredApi, getAuthToken } from '../api/client'
import { getProductReviews, getRelatedProducts, submitProductReview } from '../api/products.api'
import { getCheckoutOptions, getShippingServiceability } from '../api/checkout.api'
import StorefrontLoadingState from '../StorefrontLoadingState'
import { DEFAULT_BADGE_DESCRIPTIONS, RETURN_POLICY_OPTIONS, SAVED_TRUST_BADGE_SVGS, WARRANTY_POLICY_OPTIONS } from '../trustBadgeIcons'
import { PageLink, EmptyState } from './PageLayout'
import { ProductGrid } from './ProductGrid'

const RECENTLY_VIEWED_KEY = 'uvsprime_recently_viewed'

const REVIEW_RATING_LABELS = {
  1: 'Poor',
  2: 'Fair',
  3: 'Good',
  4: 'Very good',
  5: 'Excellent',
}

export default function ProductDetailsPage({ product, products = [], currentUser, wishlist, onWishlist, onAdd, onShare, onOpen, navigate, loadStatus = 'ready', loadError = '', onRetry }) {
  const demoProduct = isDemoProduct(product)
  const [quantityState, setQuantityState] = useState({ productId: product?.id, value: 1 })
  const [attributeSelection, setAttributeSelection] = useState({ productId: product?.id, values: {} })
  const [gallerySelection, setGallerySelection] = useState({ productId: null, variantId: null, image: null })
  const [purchaseAction, setPurchaseAction] = useState('')
  const [purchaseError, setPurchaseError] = useState('')
  const [relatedProducts, setRelatedProducts] = useState([])
  const [relatedStatus, setRelatedStatus] = useState(configuredApi && !demoProduct ? 'loading' : 'ready')
  const [relatedError, setRelatedError] = useState('')
  const [relatedRetry, setRelatedRetry] = useState(0)
  const [reviews, setReviews] = useState([])
  const [reviewsStatus, setReviewsStatus] = useState(configuredApi && !demoProduct ? 'loading' : 'ready')
  const [reviewsError, setReviewsError] = useState('')
  const [reviewsPage, setReviewsPage] = useState(1)
  const [reviewsTotal, setReviewsTotal] = useState(0)
  const [reviewsRetry, setReviewsRetry] = useState(0)
  const [activeDetailTab, setActiveDetailTab] = useState('description')
  const [pincode, setPincode] = useState('')
  const [serviceability, setServiceability] = useState({ status: 'idle', message: '' })
  const [reviewSubmission, setReviewSubmission] = useState({ status: 'idle', message: '' })
  const [reviewRating, setReviewRating] = useState(0)
  const [reviewBody, setReviewBody] = useState('')
  const reviewSubmitLock = useRef(false)
  const [shippingThreshold, setShippingThreshold] = useState(null)
  const [codAvailable, setCodAvailable] = useState(false)
  const [activeTrustBadge, setActiveTrustBadge] = useState('')
  const trustBadgeDialogRef = useRef(null)
  const trustStripRef = useRef(null)
  const [recentlyViewed] = useState(() => {
    try { return JSON.parse(localStorage.getItem(RECENTLY_VIEWED_KEY) || '[]') } catch (error) {
      console.error('Unable to read recently viewed products.', error)
      return []
    }
  })
  useEffect(() => {
    if (!activeTrustBadge) return undefined
    const dialog = trustBadgeDialogRef.current
    if (!dialog) return undefined
    const previousFocus = document.activeElement
    const focusableSelector = 'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
    const getFocusable = () => [...dialog.querySelectorAll(focusableSelector)]
    const focusable = getFocusable()
    ;(focusable[0] || dialog).focus()

    function keepFocusInDialog(event) {
      if (event.key === 'Escape') {
        event.preventDefault()
        setActiveTrustBadge('')
        return
      }
      if (event.key !== 'Tab') return
      const currentFocusable = getFocusable()
      if (!currentFocusable.length) {
        event.preventDefault()
        dialog.focus()
        return
      }
      const first = currentFocusable[0]
      const last = currentFocusable[currentFocusable.length - 1]
      if (event.shiftKey && (document.activeElement === first || !dialog.contains(document.activeElement))) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && (document.activeElement === last || !dialog.contains(document.activeElement))) {
        event.preventDefault()
        first.focus()
      }
    }

    document.addEventListener('keydown', keepFocusInDialog)
    return () => {
      document.removeEventListener('keydown', keepFocusInDialog)
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus()
    }
  }, [activeTrustBadge])
  const quantity = quantityState.productId === product?.id ? quantityState.value : 1
  function setQuantity(next) {
    const currentValue = quantityState.productId === product?.id ? quantityState.value : 1
    setQuantityState({ productId: product?.id, value: typeof next === 'function' ? next(currentValue) : next })
  }
  useEffect(() => {
    if (!product) return
    try {
      const viewed = JSON.parse(localStorage.getItem(RECENTLY_VIEWED_KEY) || '[]')
      localStorage.setItem(RECENTLY_VIEWED_KEY, JSON.stringify([product.id, ...viewed.filter((id) => id !== product.id)].slice(0, 5)))
    } catch (error) {
      console.error('Unable to save recently viewed products.', error)
    }
  }, [product])

  useEffect(() => {
    if (!product || demoProduct || loadStatus !== 'ready' || !configuredApi) return undefined
    let active = true
    getRelatedProducts(product.slug || product.id)
      .then((items) => {
        if (!active) return
        setRelatedProducts(Array.isArray(items) ? items : [])
        setRelatedStatus('ready')
      })
      .catch((error) => {
        if (!active) return
        setRelatedError(error.message || 'Related products could not be loaded.')
        setRelatedStatus('error')
      })
    return () => { active = false }
  }, [product, demoProduct, loadStatus, relatedRetry, products])

  useEffect(() => {
    if (!product || demoProduct || loadStatus !== 'ready' || !configuredApi) return undefined
    let active = true
    getProductReviews(product.slug || product.id, reviewsPage, 5)
      .then((result) => {
        if (!active) return
        const items = Array.isArray(result?.data) ? result.data : []
        setReviews((current) => reviewsPage === 1 ? items : [...current, ...items])
        setReviewsTotal(result?.meta?.total ?? items.length)
        setReviewsStatus('ready')
      })
      .catch((error) => {
        if (!active) return
        setReviewsError(error.message || 'Reviews could not be loaded.')
        setReviewsStatus('error')
      })
    return () => { active = false }
  }, [product, demoProduct, loadStatus, reviewsPage, reviewsRetry])

  useEffect(() => {
    if (!product || demoProduct || loadStatus !== 'ready' || !configuredApi) return undefined
    let active = true
    getCheckoutOptions()
      .then((options) => {
        if (!active) return
        if (options.freeShippingThreshold !== null && options.freeShippingThreshold !== undefined
          && Number.isFinite(Number(options.freeShippingThreshold)) && Number(options.freeShippingThreshold) > 0) {
          setShippingThreshold(Number(options.freeShippingThreshold))
        }
        if (typeof options.codAvailable === 'boolean') setCodAvailable(options.codAvailable)
      })
      .catch((error) => {
        if (active) console.error('Unable to load storefront delivery options.', error)
      })
    return () => { active = false }
  }, [product, demoProduct, loadStatus])

  if (loadStatus === 'loading') return <main className="page-shell detail-loading" aria-busy="true"><StorefrontLoadingState compact>Loading product details…</StorefrontLoadingState><div className="detail-loading-placeholder" /></main>
  if (loadStatus === 'error') return <main className="page-shell"><div className="detail-load-error" role="alert"><h1>This product could not be loaded</h1><p>{loadError}</p>{onRetry && <button type="button" className="button button-primary" onClick={onRetry}>Try again</button>}</div></main>
  if (loadStatus === 'not-found' || !product) return <main className="page-shell"><EmptyState title="We couldn’t find that product" description="It may have moved, but there are plenty of good finds to explore." action="Browse products" navigate={navigate} /></main>

  const recentProducts = recentlyViewed.map((id) => products.find((item) => item.id === id)).filter((item) => item && item.id !== product.id).slice(0, 4)
  const selectedAttributes = attributeSelection.productId === product.id ? attributeSelection.values : {}
  const selectedVariant = product.productType === 'variable'
    ? (product.variants || []).find((variant) => variant.isActive &&
      Object.entries(selectedAttributes).length === (product.variationAttributes || []).filter((attribute) => attribute.variation).length &&
      Object.entries(variant.attributes || {}).every(([name, value]) => selectedAttributes[name] === value))
    : null
  const hasActiveVariants = product.productType === 'variable' && (product.variants || []).some((variant) => variant.isActive)
  const productGalleryImages = [...new Set([
    product.image,
    ...(product.gallery || []),
    ...(product.images || []),
  ].filter(Boolean))]
  const selectedVariantGalleryImages = selectedVariant ? [...new Set([
    ...(selectedVariant.image && selectedVariant.image !== product.image ? [selectedVariant.image] : []),
    ...(selectedVariant.gallery || []),
  ].filter(Boolean))] : []
  const galleryImages = selectedVariantGalleryImages.length ? selectedVariantGalleryImages : productGalleryImages
  const selectedGalleryImage = gallerySelection.productId === product.id
    && gallerySelection.variantId === (selectedVariant?.id || null)
    && galleryImages.includes(gallerySelection.image)
    ? gallerySelection.image
    : galleryImages[0]
  const displayPrice = selectedVariant?.price ?? product.numericPrice
  const originalPrice = selectedVariant?.originalPrice ?? Number(product.originalPrice ?? String(product.original || '').replace(/[^\d.]/g, ''))
  const discount = originalPrice > displayPrice ? Math.round((1 - displayPrice / originalPrice) * 100) : 0
  const selectedItem = selectedVariant || product
  const stockValue = selectedItem.maxOrderQuantity ?? selectedItem.stock
  const hasStockValue = hasKnownStock(stockValue)
  const stock = hasStockValue ? Number(stockValue) : Number.NaN
  const outOfStock = product.productType === 'variable'
    ? !selectedVariant || (hasStockValue && stock <= 0)
    : product.inStock === false || (product.inStock !== true && hasStockValue && stock <= 0)
  const maximumQuantity = hasStockValue ? Math.min(50, Math.max(stock, 1)) : 50
  const reviewCount = Number.parseInt(String(product.reviews || '').replace(/\D/g, ''), 10) || 0
  const commerceMetadata = product.commerceMetadata || {}
  const productHighlights = product.highlights || commerceMetadata.highlights
  const returnPolicyOption = RETURN_POLICY_OPTIONS.find((option) => option.value === commerceMetadata.returnPolicy)
  const legacyReturnPolicyLabels = {
    '7_day_return': '7 Days Return',
    '7_day_replacement': '7 Days Replacement',
    '10_day_return_replacement': '10 Days Return & Replacement',
  }
  const returnPolicy = commerceMetadata.isReturnable === false
    ? 'Non-Returnable'
    : returnPolicyOption?.value !== 'none'
      ? returnPolicyOption?.label || legacyReturnPolicyLabels[commerceMetadata.returnPolicy] || ''
      : ''
  const warrantyOption = WARRANTY_POLICY_OPTIONS.find((option) => option.value === commerceMetadata.warrantyPolicy)
  const warrantyPolicy = commerceMetadata.warrantyPolicy === 'brand_warranty'
    ? 'Brand Warranty'
    : warrantyOption?.value !== 'none' ? warrantyOption?.label || '' : ''
  const trustBadges = [
    ...((returnPolicy && (commerceMetadata.returnPolicy !== 'none' || commerceMetadata.isReturnable === false)) ? [{
      id: 'return',
      icon: commerceMetadata.returnPolicy === 'non_returnable' || commerceMetadata.isReturnable === false
        ? 'non_returnable' : 'return_box',
      label: returnPolicy,
      title: returnPolicy === 'Non-Returnable' ? 'Non-returnable product' : returnPolicy,
      description: commerceMetadata.returnPolicyDesc || commerceMetadata.returnPolicyDetails
        || (returnPolicy === 'Non-Returnable' ? DEFAULT_BADGE_DESCRIPTIONS.non_returnable : DEFAULT_BADGE_DESCRIPTIONS.return),
    }] : []),
    ...((commerceMetadata.freeDelivery || (configuredApi && shippingThreshold !== null)) ? [{
      id: 'delivery',
      icon: 'free_delivery',
      label: 'Free Delivery',
      title: 'Free delivery',
      description: commerceMetadata.freeDelivery
        ? DEFAULT_BADGE_DESCRIPTIONS.free_delivery
        : `Free doorstep delivery is available on eligible orders above ${formatPrice(shippingThreshold)}.`,
    }] : []),
    ...(warrantyPolicy && commerceMetadata.warrantyPolicy !== 'none' ? [{
      id: 'warranty',
      icon: commerceMetadata.warrantyPolicy === 'no_warranty' ? 'no_warranty' : 'warranty_shield',
      label: warrantyPolicy,
      title: 'Warranty policy',
      description: commerceMetadata.warrantyPolicyDesc || commerceMetadata.warrantyPolicyDetails
        || (commerceMetadata.warrantyPolicy === 'no_warranty' ? DEFAULT_BADGE_DESCRIPTIONS.no_warranty : DEFAULT_BADGE_DESCRIPTIONS.warranty),
    }] : []),
    ...(codAvailable ? [{
      id: 'cod',
      icon: 'pay_on_delivery',
      label: 'Pay on Delivery',
      title: 'Pay on delivery',
      description: DEFAULT_BADGE_DESCRIPTIONS.pay_on_delivery,
    }] : []),
    ...(commerceMetadata.showSecureBadge === true ? [{
      id: 'verified',
      icon: 'secure_transaction',
      label: 'Secure Transaction',
      title: 'Secure transaction',
      description: DEFAULT_BADGE_DESCRIPTIONS.secure_transaction,
    }] : []),
  ]
  const activeSku = selectedVariant?.sku || commerceMetadata.sku || product.skuPrefix || ''
  const stockLabel = outOfStock
    ? 'Out of stock'
    : hasStockValue && stock <= 5 ? 'Low stock'
      : hasStockValue || product.inStock === true ? 'In stock'
        : 'Availability not provided'
  const categoryLink = product.categorySlug ? `/products?category=${encodeURIComponent(product.categorySlug)}` : '/products'
  const shownRelatedProducts = configuredApi && !demoProduct
    ? relatedProducts
    : products.filter((item) => item.id !== product.id && item.category === product.category).slice(0, 8)
  function variationOptionAvailable(attributeName, value) {
    const required = { ...selectedAttributes, [attributeName]: value }
    return (product.variants || []).some((variant) => variant.isActive &&
      Object.entries(required).every(([name, selectedValue]) => variant.attributes?.[name] === selectedValue))
  }
  async function handlePurchase(action) {
    if (outOfStock || purchaseAction) return
    setPurchaseAction(action)
    setPurchaseError('')
    try {
      const added = await onAdd(selectedVariant
        ? {
          ...product,
          variantId: selectedVariant.id,
          variantAttributes: selectedVariant.attributes,
          sku: selectedVariant.sku,
          image: selectedVariant.image || product.image,
          numericPrice: selectedVariant.price,
        }
        : product, quantity)
      if (added && action === 'buy') navigate('/checkout')
    } catch (error) {
      setPurchaseError(error.message || 'Your cart could not be updated. Please try again.')
    } finally {
      setPurchaseAction('')
    }
  }

  async function checkDelivery(event) {
    event.preventDefault()
    if (demoProduct) {
      setServiceability({ status: 'unavailable', message: 'DEMO ONLY · Delivery availability is not checked.' })
      return
    }
    if (!/^\d{6}$/.test(pincode)) {
      setServiceability({ status: 'error', message: 'Enter a valid 6-digit PIN code.' })
      return
    }
    if (!getAuthToken()) {
      setServiceability({ status: 'error', message: 'Sign in to check delivery serviceability for this PIN code.' })
      return
    }
    setServiceability({ status: 'loading', message: '' })
    try {
      const result = await getShippingServiceability(pincode)
      setServiceability({
        status: result.configured && result.serviceable ? 'available' : 'unavailable',
        message: result.configured
          ? result.serviceable ? 'Delivery is available to this PIN code.' : 'Delivery is not available to this PIN code.'
          : 'PIN-code serviceability checks are not configured right now.',
      })
    } catch (error) {
      setServiceability({ status: 'error', message: error.message || 'Delivery serviceability could not be checked.' })
    }
  }

  async function submitReview(event) {
    event.preventDefault()
    if (reviewSubmitLock.current || reviewSubmission.status === 'loading') return
    if (demoProduct) {
      setReviewSubmission({ status: 'error', message: 'DEMO ONLY · Ratings and reviews are not submitted.' })
      return
    }
    if (!getAuthToken()) {
      setReviewSubmission({ status: 'error', message: 'Sign in with a customer account to submit a review.' })
      return
    }
    const body = reviewBody.trim()
    if (!reviewRating) {
      setReviewSubmission({ status: 'error', message: 'Choose a star rating to continue.' })
      return
    }
    if (!body) {
      setReviewSubmission({ status: 'error', message: 'Add a short comment about your experience.' })
      return
    }
    reviewSubmitLock.current = true
    setReviewSubmission({ status: 'loading', message: '' })
    try {
      await submitProductReview(product.slug || product.id, {
        rating: reviewRating,
        body,
      })
      setReviewRating(0)
      setReviewBody('')
      setReviewSubmission({ status: 'success', message: 'Thank you. Your review was submitted and is awaiting moderation.' })
    } catch (error) {
      setReviewSubmission({ status: 'error', message: error.message || 'Your review could not be submitted.' })
    } finally {
      reviewSubmitLock.current = false
    }
  }

  return (
    <main className="page-shell detail-page">
      <nav className="breadcrumbs detail-breadcrumbs" aria-label="Breadcrumb">
        <PageLink to="/" navigate={navigate}>Home</PageLink>
        <span aria-hidden="true">/</span>
        <PageLink to={categoryLink} navigate={navigate}>{product.category || 'Shop'}</PageLink>
        <span aria-hidden="true">/</span>
        <span aria-current="page">{product.name}</span>
      </nav>
      <div className="detail-layout">
        <div className="detail-gallery">
          <div className="detail-image">
            {discount > 0 && <span className="detail-image-discount">{demoProduct ? 'DEMO OFFER · ' : ''}{discount}% OFF</span>}
            <div className="detail-image-tools">
              <button type="button" className={`icon-button${wishlist.includes(product.id) ? ' is-wished' : ''}`} onClick={() => onWishlist(product.id)} aria-label={wishlist.includes(product.id) ? 'Remove from wishlist' : 'Add to wishlist'} aria-pressed={wishlist.includes(product.id)}>{wishlist.includes(product.id) ? '♥' : '♡'}</button>
              <button type="button" className="icon-button" onClick={() => onShare(product)} aria-label={`Share ${product.name}`}>↗</button>
            </div>
            {selectedGalleryImage || product.image
              ? <img {...responsiveImageProps(selectedGalleryImage || product.image, '(max-width: 768px) 100vw, 50vw')} alt={product.name} loading="eager" decoding="async" fetchPriority="high" />
              : <div className="product-image-placeholder detail-image-placeholder" aria-label="No product image available">IMAGE UNAVAILABLE</div>}
          </div>
          {galleryImages.length > 1 && (
            <div className="detail-thumbnails" role="group" aria-label="Product images">
              {galleryImages.map((image, index) => (
                <button
                  type="button"
                  className={`detail-thumbnail${selectedGalleryImage === image ? ' is-active' : ''}`}
                  key={image}
                  onClick={() => setGallerySelection({ productId: product.id, variantId: selectedVariant?.id || null, image })}
                  aria-label={`View image ${index + 1} of ${product.name}`}
                  aria-pressed={selectedGalleryImage === image}
                >
                  <img src={optimizedImageUrl(image)} alt="" loading="lazy" decoding="async" />
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="detail-copy">
          <div className="detail-heading">
            <div className="detail-heading-top">
              {product.category && <span className="eyebrow detail-category">{product.category}</span>}
              {product.badgeEnabled !== false && product.badge && <ProductBadge badge={product.badge} badgeClass={product.badgeClass} badgeEnabled={product.badgeEnabled} className="is-inline" />}
              {product.brand && <span className="detail-brand">{product.brand}</span>}
            </div>
            <h1>{product.name}</h1>
            {(product.shortDescription || product.description) && <p className="detail-short-description">{product.shortDescription || product.description}</p>}
            {Array.isArray(productHighlights) && productHighlights.length > 0 && <ul className="detail-key-highlights">{productHighlights.map((highlight) => <li key={highlight}>{highlight}</li>)}</ul>}
            <div className="detail-rating-stock-row">
              {reviewCount > 0 && Number(product.rating) > 0 && (
                <div className="detail-rating" aria-label={`${product.rating} out of 5 stars, ${reviewCount} reviews`}>
                <span aria-hidden="true">★</span>
                <strong>{Number(product.rating).toFixed(1)}</strong>
                <a className="review-count" href="#product-reviews" onClick={() => setActiveDetailTab('reviews')}>{reviewCount} {reviewCount === 1 ? 'review' : 'reviews'}</a>
                </div>
              )}
              <p className={`detail-stock${outOfStock ? ' is-out-of-stock' : stockLabel === 'Low stock' ? ' is-low-stock' : ''}`} role="status">{demoProduct ? `DEMO STOCK · ${product.demoStock} simulated units (not real inventory)` : product.productType === 'variable' && !hasActiveVariants ? 'Out of stock' : product.productType === 'variable' && !selectedVariant ? 'Choose options to see availability' : stockLabel}{activeSku && !demoProduct && !product.productType?.includes('variable') ? ` · SKU ${activeSku}` : ''}</p>
            </div>
          </div>
          <div className="detail-price">
            {demoProduct && <small className="demo-content-label">DEMO PRICE · FICTIONAL SAMPLE</small>}
            <strong>{formatPrice(displayPrice)}</strong>
            {originalPrice > displayPrice && <><del>{demoProduct ? 'DEMO COMPARISON PRICE ' : 'MRP '}{formatPrice(originalPrice)}</del><span>{demoProduct ? 'DEMO OFFER · ' : ''}{discount}% OFF — You save {formatPrice(originalPrice - displayPrice)}</span></>}
            {product.productType !== 'variable' && <ProductPriceHistory history={product.priceHistory} currentPrice={product.numericPrice} />}
            <small>{demoProduct ? 'DEMO ONLY · Taxes and delivery are not calculated.' : `${product.gstRate ? `GST ${product.gstRate}% · ` : ''}${configuredApi ? 'Final tax and delivery details are confirmed at checkout.' : 'Tax and delivery details are unavailable in this preview.'}`}</small>
          </div>
          {product.productType === 'variable' && <div className="detail-variation-options">
            {(product.variationAttributes || []).filter((attribute) => attribute.variation).map((attribute) => (
              <fieldset className="detail-variation-selector" key={attribute.name}>
                <legend>{attribute.name}{selectedAttributes[attribute.name] ? `: ${selectedAttributes[attribute.name]}` : ''}</legend>
                <div className="detail-variation-pills">{attribute.values.map((value) => (
                  <button
                    type="button"
                    key={value}
                    className={selectedAttributes[attribute.name] === value ? 'is-selected' : ''}
                    aria-pressed={selectedAttributes[attribute.name] === value}
                    disabled={!variationOptionAvailable(attribute.name, value)}
                    onClick={() => {
                setAttributeSelection((current) => {
                  const next = current.productId === product.id ? { ...current.values } : {}
                  if (next[attribute.name] === value) delete next[attribute.name]
                  else next[attribute.name] = value
                  return { productId: product.id, values: next }
                })
                setQuantity(1)
                    }}
                  >{value}</button>
                ))}</div>
              </fieldset>
            ))}
            {selectedVariant?.commerceMetadata?.description && <p className="detail-variant-description">{selectedVariant.commerceMetadata.description}</p>}
            {activeSku && <p className="detail-variant-sku">SKU: {activeSku}</p>}
          </div>}
          <div className="detail-purchase-panel">
            <div className="detail-purchase-row">
              <div className="quantity-control" aria-label="Quantity selector">
                <button type="button" onClick={() => setQuantity((current) => Math.max(1, current - 1))} aria-label="Decrease quantity" disabled={quantity <= 1}>−</button>
                <span aria-live="polite" aria-label={`Quantity ${quantity}`}>{quantity}</span>
                <button type="button" onClick={() => setQuantity((current) => Math.min(maximumQuantity, current + 1))} aria-label="Increase quantity" disabled={quantity >= maximumQuantity || outOfStock}>+</button>
              </div>
              <button className="button button-outline" type="button" onClick={() => handlePurchase('cart')} disabled={outOfStock || Boolean(purchaseAction)}>{purchaseAction === 'cart' ? 'Adding…' : 'Add to Cart'}</button>
              <button className="button button-primary" type="button" onClick={() => handlePurchase('buy')} disabled={outOfStock || Boolean(purchaseAction)}>{purchaseAction === 'buy' ? 'Please wait…' : 'Buy Now'}</button>
            </div>
          </div>
          {purchaseError && <p className="detail-purchase-error" role="alert">{purchaseError}</p>}
          {demoProduct ? <div className="delivery-check demo-delivery-note"><strong>DEMO ONLY</strong><small>No delivery estimates or serviceability checks are available for sample products.</small></div> : <form className="delivery-check" onSubmit={checkDelivery}>
            <label htmlFor="detail-pincode">DELIVERY OPTIONS</label>
            <div className="detail-pincode-control"><input id="detail-pincode" inputMode="numeric" autoComplete="postal-code" maxLength="6" pattern="[0-9]{6}" value={pincode} onChange={(event) => setPincode(event.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="Enter 6-digit PIN code" /><button type="submit" disabled={serviceability.status === 'loading'}>{serviceability.status === 'loading' ? 'Checking…' : 'Check'}</button></div>
            {serviceability.message && <small className={serviceability.status === 'available' ? 'is-available' : serviceability.status === 'unavailable' || serviceability.status === 'error' ? 'is-unavailable' : ''} role="status">{serviceability.message}</small>}
            <small>{commerceMetadata.freeDelivery
              ? 'Free delivery is listed for this product.'
              : shippingThreshold !== null
                ? `Free delivery is available on eligible orders above ${formatPrice(shippingThreshold)}.`
                : 'Delivery charges and availability are shown when the store service is connected.'}</small>
          </form>}
          <div className="uvs-trust-row">
            <div className="uvs-trust-strip" ref={trustStripRef} aria-label="Shopping assurances">
              {trustBadges.map((badge) => (
                <button
                  type="button"
                  className={`uvs-trust-item${activeTrustBadge === badge.id ? ' is-active' : ''}`}
                  key={badge.id}
                  aria-expanded={activeTrustBadge === badge.id}
                  aria-controls="uvs-trust-detail"
                  onClick={() => setActiveTrustBadge((current) => current === badge.id ? '' : badge.id)}
                >
                  <span className="uvs-trust-icon">{SAVED_TRUST_BADGE_SVGS[badge.icon]}</span>
                  <span className="uvs-trust-label">{badge.label}</span>
                </button>
              ))}
            </div>
            <button className="uvs-trust-scroll" type="button" aria-label="Scroll shopping assurances right" onClick={() => trustStripRef.current?.scrollBy({ left: 180, behavior: 'smooth' })}>&gt;</button>
          </div>
          {activeTrustBadge && <div className="uvs-badge-modal-overlay" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setActiveTrustBadge('') }}>
            <section ref={trustBadgeDialogRef} className="uvs-badge-modal" id="uvs-trust-detail" role="dialog" aria-modal="true" aria-labelledby="uvs-badge-modal-title" tabIndex={-1}>
              <button type="button" className="uvs-badge-modal-close" aria-label="Close policy details" onClick={() => setActiveTrustBadge('')}>×</button>
              <span className="uvs-badge-modal-icon">{SAVED_TRUST_BADGE_SVGS[trustBadges.find((badge) => badge.id === activeTrustBadge)?.icon]}</span>
              <h2 id="uvs-badge-modal-title">{trustBadges.find((badge) => badge.id === activeTrustBadge)?.title}</h2>
              <p>{trustBadges.find((badge) => badge.id === activeTrustBadge)?.description}</p>
            </section>
          </div>}
        </div>
      </div>
      <section className="detail-information">
        <div className="detail-tabs" role="tablist" aria-label="Product information">
          {[
            ['description', 'Description'],
            ['specifications', 'Specifications / Additional Information'],
            ['reviews', 'Customer Reviews'],
          ].map(([id, label]) => <button type="button" role="tab" key={id} id={`detail-tab-${id}`} aria-selected={activeDetailTab === id} aria-controls={id === 'reviews' ? 'product-reviews' : `detail-panel-${id}`} onClick={() => setActiveDetailTab(id)}>{label}</button>)}
        </div>
        {activeDetailTab === 'description' && <div className="detail-tab-panel detail-description-section" role="tabpanel" id="detail-panel-description" aria-labelledby="detail-tab-description"><h2>Description</h2><p>{product.description || product.shortDescription || 'Product details will be added soon.'}</p></div>}
        {activeDetailTab === 'specifications' && <div className="detail-tab-panel" role="tabpanel" id="detail-panel-specifications" aria-labelledby="detail-tab-specifications"><h2>Specifications / Additional Information</h2><dl className="detail-specifications">
          {[
            ['Brand', product.brand],
            ['Category', product.category],
            ['SKU', activeSku],
            ['GTIN', commerceMetadata.gtin],
            ['Weight', selectedVariant?.weight ? `${selectedVariant.weight} kg` : commerceMetadata.weight],
            ['Dimensions', [selectedVariant?.length, selectedVariant?.breadth, selectedVariant?.height].every((value) => value != null) ? `${selectedVariant.length} × ${selectedVariant.breadth} × ${selectedVariant.height} cm` : commerceMetadata.dimensions],
            ...(product.variationAttributes || []).flatMap((attribute) => (attribute.values || []).length ? [[attribute.name, attribute.values.join(', ')]] : []),
          ].filter(([, value]) => value).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
        </dl></div>}
        {activeDetailTab === 'reviews' && <section className="detail-tab-panel detail-reviews" role="tabpanel" id="product-reviews" aria-labelledby="detail-tab-reviews"><div className="detail-section-heading"><div><span className="eyebrow">CUSTOMER FEEDBACK</span><h2 id="product-reviews-heading">Reviews</h2></div>{reviewCount > 0 && <span>{product.rating} / 5 · {reviewCount} reviews</span>}</div>
        {reviewsStatus === 'loading' && <StorefrontLoadingState compact>Loading reviews…</StorefrontLoadingState>}
        {reviewsStatus === 'error' && <div className="detail-inline-error" role="alert"><p>{reviewsError}</p><button type="button" className="text-button" onClick={() => { setReviewsStatus('loading'); setReviewsRetry((retry) => retry + 1) }}>Try again</button></div>}
        {reviewsStatus === 'ready' && reviews.length === 0 && <p className="detail-reviews-empty">{demoProduct ? 'DEMO CATALOGUE · No ratings or reviews are provided for sample products.' : 'There are no published reviews for this product yet.'}</p>}
        {reviews.map((review) => <article className="detail-review" key={review.id}><div className="detail-review-meta"><strong>{review.customerName}</strong><span aria-label={`${review.rating} out of 5 stars`}>{'★'.repeat(review.rating)}{'☆'.repeat(5 - review.rating)}</span><time dateTime={review.createdAt}>{new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium' }).format(new Date(review.createdAt))}</time></div>{review.title && <h3>{review.title}</h3>}<p>{review.body}</p></article>)}
        {reviewsStatus === 'ready' && reviews.length < reviewsTotal && <button type="button" className="button button-outline detail-reviews-more" onClick={() => { setReviewsPage((page) => page + 1); setReviewsStatus('loading') }}>Load more reviews</button>}
        {!demoProduct && <form className="detail-review-form" onSubmit={submitReview} aria-busy={reviewSubmission.status === 'loading'}>
          <div className="detail-review-form-heading">
            <h3>Write a review</h3>
            <p>Your honest feedback helps other shoppers.</p>
          </div>
          <fieldset className="detail-review-rating">
            <legend>Star rating</legend>
            <div className="detail-review-stars" role="group" aria-label="Choose a rating from 1 to 5 stars">
              {[1, 2, 3, 4, 5].map((rating) => (
                <button
                  type="button"
                  key={rating}
                  className={rating <= reviewRating ? 'is-selected' : ''}
                  aria-label={`${rating} ${rating === 1 ? 'star' : 'stars'}`}
                  aria-pressed={reviewRating === rating}
                  disabled={reviewSubmission.status === 'loading'}
                  onClick={() => {
                    setReviewRating(rating)
                    if (reviewSubmission.status === 'error') setReviewSubmission({ status: 'idle', message: '' })
                  }}
                >{rating <= reviewRating ? '★' : '☆'}</button>
              ))}
            </div>
            <span className="detail-review-rating-label" aria-live="polite">
              {reviewRating ? `${reviewRating} out of 5 · ${REVIEW_RATING_LABELS[reviewRating]}` : 'Choose a rating'}
            </span>
          </fieldset>
          <label className="detail-review-comment">Review comment
            <textarea
              name="body"
              rows="4"
              maxLength="5000"
              required
              value={reviewBody}
              placeholder="Share your experience with this product..."
              onChange={(event) => {
                setReviewBody(event.target.value)
                if (reviewSubmission.status === 'error') setReviewSubmission({ status: 'idle', message: '' })
              }}
            />
            <span className="detail-review-character-count">{reviewBody.length}/5000</span>
          </label>
          <p className="detail-review-author" aria-live="polite">
            {currentUser?.name?.trim()
              ? <>Posting as <strong>{currentUser.name.trim()}</strong></>
              : currentUser ? 'Your account name will be used automatically.' : 'Sign in with a customer account to submit a review.'}
          </p>
          <button className="button button-primary" type="submit" disabled={reviewSubmission.status === 'loading'}>
            {reviewSubmission.status === 'loading' ? 'Submitting…' : 'Submit review'}
          </button>
          {reviewSubmission.message && <p className={`detail-review-feedback ${reviewSubmission.status}`} role={reviewSubmission.status === 'error' ? 'alert' : 'status'}>{reviewSubmission.message}</p>}
        </form>}
        </section>}
      </section>
      {relatedStatus === 'loading' && <section className="related-section" aria-busy="true"><p role="status">Finding similar products…</p></section>}
      {relatedStatus === 'error' && <section className="related-section"><div className="detail-inline-error" role="alert"><p>{relatedError}</p><button type="button" className="text-button" onClick={() => { setRelatedStatus('loading'); setRelatedRetry((retry) => retry + 1) }}>Try again</button></div></section>}
      {relatedStatus === 'ready' && shownRelatedProducts.length > 0 && <section className="related-section"><div className="related-heading"><div><span className="eyebrow">MORE GOOD FINDS</span><h2>You may also love.</h2></div><PageLink to={categoryLink} navigate={navigate}>View category →</PageLink></div><ProductGrid products={shownRelatedProducts.slice(0, 4)} wishlist={wishlist} onWishlist={onWishlist} onAdd={(item) => onAdd(item, 1)} onBuy={async (item) => { if (await onAdd(item, 1)) navigate('/checkout') }} onOpen={onOpen} /></section>}
      {recentProducts.length > 0 && <section className="related-section recently-viewed"><div className="related-heading"><div><span className="eyebrow">A LITTLE LOOK BACK</span><h2>Recently viewed.</h2></div></div><ProductGrid products={recentProducts} wishlist={wishlist} onAdd={(item) => onAdd(item, 1)} onWishlist={onWishlist} onBuy={async (item) => { if (await onAdd(item, 1)) navigate('/checkout') }} onOpen={onOpen} /></section>}
    </main>
  )
}
