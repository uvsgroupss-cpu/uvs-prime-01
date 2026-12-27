import { optimizedImageUrl } from './data/optimized-image'
import { useEffect, useRef, useState } from 'react'
import './App.css'
import ProductBadge from './ProductBadge'
import { formatPrice, hasGenuineDiscount, hasKnownStock, productRouteSlug } from './data/storeUtils'

export default function ProductCard({ product, wished, wishlistActionLabel = '', onWishlist, onAdd, onBuy, onOpen, onShare, previewMode = false, previewOffer = null }) {
  const [cartAction, setCartAction] = useState('idle')
  const [wishlistAction, setWishlistAction] = useState('idle')
  const [wishlistPulseKey, setWishlistPulseKey] = useState(0)
  const cartActionPending = useRef(false)
  const wishlistActionPending = useRef(false)
  const cartFeedbackTimer = useRef(null)
  const hasStockCount = hasKnownStock(product.stock)
  const hasAvailability = typeof product.inStock === 'boolean' || hasStockCount
  const outOfStock = product.inStock === false || (product.inStock !== true && hasStockCount && Number(product.stock) <= 0)
  const hasDiscount = hasGenuineDiscount(product)
  const reviewCount = Number(product.reviewCount ?? String(product.reviews || '').replace(/[^\d]/g, ''))
  const hasRating = Number(product.rating) > 0 && reviewCount > 0
  const productHref = `/product/${productRouteSlug(product)}`
  useEffect(() => () => window.clearTimeout(cartFeedbackTimer.current), [])

  async function addProductToCart() {
    if (previewMode || outOfStock || cartActionPending.current || !onAdd) return
    cartActionPending.current = true
    window.clearTimeout(cartFeedbackTimer.current)
    setCartAction('loading')
    try {
      const succeeded = await onAdd(product)
      if (!succeeded) {
        setCartAction('error')
        return
      }
      setCartAction('success')
      cartFeedbackTimer.current = window.setTimeout(() => setCartAction('idle'), 1600)
    } catch {
      setCartAction('error')
    } finally {
      cartActionPending.current = false
    }
  }

  async function toggleProductWishlist() {
    if (previewMode || wishlistActionPending.current || !onWishlist) return
    wishlistActionPending.current = true
    setWishlistAction('loading')
    try {
      const succeeded = await onWishlist(product.id)
      if (succeeded === false) {
        setWishlistAction('error')
        return
      }
      setWishlistAction('success')
      setWishlistPulseKey((key) => key + 1)
    } catch {
      setWishlistAction('error')
    } finally {
      wishlistActionPending.current = false
    }
  }

  function openProduct(event) {
    if (previewMode) {
      event.preventDefault()
      return
    }
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    onOpen(product)
  }
  return (
    <article className="product-card">
      <div className="product-image-wrap">
        <a className="product-image-button" href={previewMode ? undefined : productHref} onClick={openProduct} aria-label={`View ${product.name}`} tabIndex={previewMode ? -1 : undefined}>
          {previewMode && !product.image
            ? <span className="product-card-preview-placeholder" aria-hidden="true">Product image preview</span>
            : product.image ? <img src={optimizedImageUrl(product.image)} alt={product.name} loading="lazy" /> : <span className="product-image-placeholder" aria-label="No product image available">IMAGE UNAVAILABLE</span>}
        </a>
        <ProductBadge badge={product.badge} badgeClass={product.badgeClass} badgeEnabled={product.badgeEnabled && (product.badgeClass !== 'discount' || hasDiscount)} />
        <div className="product-tools">
          {onShare && !previewMode && <button type="button" className="icon-button" onClick={() => onShare(product)} aria-label={`Share ${product.name}`}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="18" cy="5" r="3" />
              <circle cx="6" cy="12" r="3" />
              <circle cx="18" cy="19" r="3" />
              <path d="m8.7 10.6 6.6-4.1m-6.6 7 6.6 4" />
            </svg>
          </button>}
          <button type="button" className={`icon-button wishlist-button${wished ? ' is-wished' : ''}${wishlistActionLabel ? ' has-action-label' : ''}`} onClick={toggleProductWishlist} disabled={previewMode || !onWishlist || wishlistAction === 'loading'} aria-label={wishlistAction === 'loading' ? `Updating wishlist for ${product.name}` : wished ? `Remove ${product.name} from wishlist` : `Add ${product.name} to wishlist`} aria-pressed={wished} aria-busy={wishlistAction === 'loading'}>
            <span key={wishlistPulseKey} className={`wishlist-heart${wishlistPulseKey ? ' is-pulsing' : ''}`} aria-hidden="true">{wished ? '♥' : '♡'}</span>{wished && wishlistActionLabel ? ` ${wishlistActionLabel}` : ''}
          </button>
          <span className="product-action-status" role="status" aria-live="polite">{wishlistAction === 'error' ? `${product.name} could not be updated in your wishlist. Try again.` : ''}</span>
        </div>
      </div>
      <div className="product-copy">
        <a className="product-card-link" href={previewMode ? undefined : productHref} onClick={openProduct} aria-label={`View ${product.name}`} tabIndex={previewMode ? -1 : undefined}>
          {product.demoOnly
            ? <span className="product-stock-state demo-stock-label">DEMO STOCK · {product.demoStock} simulated units</span>
            : hasAvailability && <span className={`product-stock-state${outOfStock ? ' is-out-of-stock' : ''}`}>{outOfStock ? 'Out of stock' : 'In stock'}</span>}
          {hasRating && <div className="product-rating"><span aria-hidden="true">★</span> {product.rating} <span className="review-count">{product.reviews || `(${reviewCount})`}</span></div>}
          <span className="product-title">{product.name}</span>
          <p className="product-description">{product.description}</p>
          <div className="product-price">
            {product.demoOnly && <small className="demo-content-label">DEMO PRICE</small>}
            <strong>{product.price}</strong>
            {hasDiscount && <span>{product.demoOnly ? 'DEMO COMPARISON · ' : ''}{product.original || formatPrice(product.originalPrice)}</span>}
          </div>
          {product.demoOnly && hasDiscount && <small className="demo-content-label">DEMO OFFER · NOT A REAL DISCOUNT</small>}
          {previewMode && previewOffer?.discountPercent > 0 && (
            <small className="product-card-preview-offer">
              {previewOffer.discountLabel}% OFF · Save {previewOffer.savings}
            </small>
          )}
        </a>
        <div className="product-actions">
          {product.productType === 'variable'
            ? <><button type="button" className="button button-outline" onClick={() => { if (!previewMode) onOpen?.(product) }} disabled={previewMode || outOfStock}>Choose options</button><button type="button" className="button button-primary" onClick={() => { if (!previewMode) onOpen?.(product) }} disabled={previewMode || outOfStock}>View product</button></>
            : <><button type="button" className={`button button-outline product-add-button${cartAction === 'success' ? ' is-success' : ''}${cartAction === 'error' ? ' is-error' : ''}`} onClick={addProductToCart} disabled={previewMode || outOfStock || cartAction === 'loading'} aria-busy={cartAction === 'loading'} aria-label={cartAction === 'success' ? `${product.name} added to cart` : cartAction === 'error' ? `Retry adding ${product.name} to cart` : `Add ${product.name} to cart`}>
              {cartAction === 'loading' ? <><span className="product-action-spinner" aria-hidden="true" />Adding…</> : cartAction === 'success' ? <><svg className="product-action-check" viewBox="0 0 16 16" aria-hidden="true"><path d="m3 8 3.2 3.2L13 4.5" /></svg>Added</> : cartAction === 'error' ? 'Try again' : 'Add to Cart'}
            </button><button type="button" className="button button-primary" onClick={() => { if (!previewMode) onBuy?.(product) }} disabled={previewMode || outOfStock}>Buy Now</button>
            <span className="product-action-status" role="status" aria-live="polite">{cartAction === 'success' ? `${product.name} added to cart.` : cartAction === 'error' ? `${product.name} could not be added to cart. Try again.` : ''}</span></>}
        </div>
      </div>
    </article>
  )
}
