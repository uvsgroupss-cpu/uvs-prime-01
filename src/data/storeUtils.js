export function formatPrice(price) {
  return `₹${Number(price || 0).toLocaleString('en-IN')}`
}

function priceAmount(value) {
  if (typeof value === 'number') return value
  if (typeof value !== 'string') return Number.NaN
  const normalized = value.replace(/[^\d.-]/g, '')
  return normalized ? Number(normalized) : Number.NaN
}

export function hasGenuineDiscount(product) {
  const currentPrice = priceAmount(product.numericPrice ?? product.price)
  const originalPrice = priceAmount(product.originalPrice ?? product.original)
  return Number.isFinite(currentPrice) && Number.isFinite(originalPrice)
    && currentPrice >= 0 && originalPrice > currentPrice
}

export function hasKnownStock(stock) {
  if (typeof stock !== 'number' && typeof stock !== 'string') return false
  return (typeof stock !== 'string' || stock.trim() !== '') && Number.isFinite(Number(stock))
}

export function productSlug(product) {
  return product.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '')
}

export function productRouteSlug(product) {
  return product.slug || productSlug(product)
}
