import { apiRequest } from './client'

export function getCart() {
  return apiRequest('/cart')
}

export function addCartItem(body) {
  return apiRequest('/cart/items', { method: 'POST', body })
}

export function updateCartItem(cartItemId, quantity) {
  const path = `/cart/items/${encodeURIComponent(cartItemId)}`
  return quantity
    ? apiRequest(path, { method: 'PATCH', body: { quantity } })
    : apiRequest(path, { method: 'DELETE' })
}

export function removeCartItem(cartItemId) {
  return apiRequest(`/cart/items/${encodeURIComponent(cartItemId)}`, { method: 'DELETE' })
}

export function clearCart() {
  return apiRequest('/cart', { method: 'DELETE' })
}

export function getWishlist() {
  return apiRequest('/wishlist')
}

export function addWishlistItem(productId) {
  return apiRequest(`/wishlist/${encodeURIComponent(productId)}`, { method: 'POST' })
}

export function removeWishlistItem(productId) {
  return apiRequest(`/wishlist/${encodeURIComponent(productId)}`, { method: 'DELETE' })
}
