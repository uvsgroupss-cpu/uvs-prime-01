import { apiRequest, apiUploadFile } from './client'

export function getVendorProducts({ page = 1, limit = 20 } = {}) {
  const query = new URLSearchParams({
    page: String(page),
    limit: String(limit),
  })
  return apiRequest(`/vendor/products?${query.toString()}`)
}

export function createVendorProduct(product) {
  return apiRequest('/vendor/products', {
    method: 'POST',
    headers: { 'Idempotency-Key': crypto.randomUUID() },
    body: product,
  })
}

export function updateVendorProduct(productId, product) {
  return apiRequest(`/vendor/products/${encodeURIComponent(productId)}`, {
    method: 'PUT',
    headers: { 'Idempotency-Key': crypto.randomUUID() },
    body: product,
  })
}

export function uploadVendorProductMedia(file, onProgress) {
  return apiUploadFile('/vendor/products/media/upload', file, 'image', onProgress)
}
