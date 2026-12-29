import { apiRequest, apiUploadFile } from './client'

export function listAdminProducts(query) {
  return apiRequest(`/admin/products?${query}`)
}

export function getAdminProductCategories() {
  return apiRequest('/admin/products/categories')
}

export function getAdminProductBrandTaxonomy() {
  return apiRequest('/admin/product-taxonomies/brand')
}

export function createAdminProduct(body) {
  return apiRequest('/admin/products', { method: 'POST', body })
}

export function getAdminProduct(productId, request = apiRequest) {
  return request(`/admin/products/${encodeURIComponent(productId)}`)
}

export function updateAdminProduct(productId, body) {
  return apiRequest(`/admin/products/${encodeURIComponent(productId)}`, { method: 'PATCH', body })
}

export function saveAdminProduct(productId, body, idempotencyKey, request = apiRequest) {
  return request(
    productId ? `/admin/products/${encodeURIComponent(productId)}` : '/admin/products',
    {
      method: productId ? 'PATCH' : 'POST',
      headers: { 'Idempotency-Key': idempotencyKey },
      body,
    },
  )
}

export function deleteAdminProduct(productId) {
  return apiRequest(`/admin/products/${encodeURIComponent(productId)}`, { method: 'DELETE' })
}

export function listAdminCategories(query) {
  return apiRequest(`/admin/categories?${query}`)
}

export function getAdminCategoryOptions() {
  return apiRequest('/admin/categories/options')
}

export function getAdminCategory(categoryId) {
  return apiRequest(`/admin/categories/${encodeURIComponent(categoryId)}`)
}

export function saveAdminCategory(categoryId, body) {
  return apiRequest(
    categoryId ? `/admin/categories/${encodeURIComponent(categoryId)}` : '/admin/categories',
    { method: categoryId ? 'PATCH' : 'POST', body },
  )
}

export function deleteAdminCategory(categoryId) {
  return apiRequest(`/admin/categories/${encodeURIComponent(categoryId)}`, { method: 'DELETE' })
}

export function getAdminAttributes(request = apiRequest) {
  return request('/admin/attributes')
}

export function saveAdminAttribute(attributeId, body) {
  return apiRequest(
    attributeId ? `/admin/attributes/${encodeURIComponent(attributeId)}` : '/admin/attributes',
    { method: attributeId ? 'PATCH' : 'POST', body },
  )
}

export function deleteAdminAttribute(attributeId) {
  return apiRequest(`/admin/attributes/${encodeURIComponent(attributeId)}`, { method: 'DELETE' })
}

export function addAdminAttributeTerm(attributeSlug, body, request = apiRequest) {
  return request(`/admin/attributes/${encodeURIComponent(attributeSlug)}/terms`, { method: 'POST', body })
}

export function getAdminAttributeTerms(attributeSlug, query) {
  const search = query ? `?q=${encodeURIComponent(query)}` : ''
  return apiRequest(`/admin/attributes/${encodeURIComponent(attributeSlug)}/terms${search}`)
}

export function saveAdminAttributeTerm(attributeSlug, termId, body) {
  const path = `/admin/attributes/${encodeURIComponent(attributeSlug)}/terms${termId ? `/${encodeURIComponent(termId)}` : ''}`
  return apiRequest(path, { method: termId ? 'PATCH' : 'POST', body })
}

export function deleteAdminAttributeTerm(attributeSlug, termId) {
  return apiRequest(`/admin/attributes/${encodeURIComponent(attributeSlug)}/terms/${encodeURIComponent(termId)}`, { method: 'DELETE' })
}

export function bulkDeleteAdminAttributeTerms(attributeSlug, termIds) {
  return apiRequest(`/admin/attributes/${encodeURIComponent(attributeSlug)}/terms/bulk-delete`, {
    method: 'POST',
    body: { termIds },
  })
}

export function reorderAdminAttributeTerms(attributeSlug, termIds) {
  return apiRequest(`/admin/attributes/${encodeURIComponent(attributeSlug)}/terms/reorder`, {
    method: 'PATCH',
    body: { termIds },
  })
}

export function getAdminTaxonomyItems(type) {
  return apiRequest(`/admin/${encodeURIComponent(type)}`)
}

export function saveAdminTaxonomyItem(type, itemId, body) {
  const path = `/admin/${encodeURIComponent(type)}${itemId ? `/${encodeURIComponent(itemId)}` : ''}`
  return apiRequest(path, { method: itemId ? 'PATCH' : 'POST', body })
}

export function deleteAdminTaxonomyItem(type, itemId) {
  return apiRequest(`/admin/${encodeURIComponent(type)}/${encodeURIComponent(itemId)}`, { method: 'DELETE' })
}

export function updateAdminInventory(productId, body, idempotencyKey) {
  return apiRequest(`/admin/inventory/${encodeURIComponent(productId)}`, {
    method: 'PATCH',
    headers: { 'Idempotency-Key': idempotencyKey },
    body,
  })
}

export function getAdminInventoryMovements(query) {
  return apiRequest(`/admin/inventory-movements?${query}`)
}

export function listAdminInventory(query) {
  return apiRequest(`/admin/inventory?${query}`)
}

export function listAdminMedia(params) {
  return apiRequest(`/admin/media?${params}`)
}

export function updateAdminMedia(productId, body) {
  return apiRequest(`/admin/media/${encodeURIComponent(productId)}`, { method: 'PATCH', body })
}

export function uploadAdminMedia(file, kind, onProgress) {
  return apiUploadFile('/admin/media/upload', file, kind, onProgress)
}

export function getAdminMediaStorageStatus(request = apiRequest) {
  return request('/admin/media/storage')
}

export function createAdminProductAttribute(body, request = apiRequest) {
  return request('/admin/product-attributes', { method: 'POST', body })
}
