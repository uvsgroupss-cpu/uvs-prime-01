import { apiRequest } from './client'

export function getProductDiscovery(params) {
  return apiRequest(`/products/discovery?${params}`)
}

export function getProducts() {
  return apiRequest('/products?limit=48')
}

export function getCategories() {
  return apiRequest('/categories')
}

export function getProductBySlug(slug) {
  return apiRequest(`/products/${encodeURIComponent(slug)}`)
}

export function getRelatedProducts(slug) {
  return apiRequest(`/products/${encodeURIComponent(slug)}/related`)
}

export function getProductReviews(slug, page, limit) {
  return apiRequest(
    `/products/${encodeURIComponent(slug)}/reviews?page=${page}&limit=${limit}`,
    { includeMetadata: true },
  )
}

export function submitProductReview(slug, body) {
  return apiRequest(`/products/${encodeURIComponent(slug)}/reviews`, {
    method: 'POST',
    body,
  })
}
