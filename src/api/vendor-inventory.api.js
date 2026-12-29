import { apiRequest } from './client'

function queryString(query) {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(query)) {
    if (value !== '' && value !== undefined && value !== null) params.set(key, String(value))
  }
  return params.toString()
}

export function getVendorInventory(query = {}) {
  return apiRequest(`/vendor/inventory?${queryString(query)}`)
}

export function getVendorInventoryMovements(query = {}) {
  return apiRequest(`/vendor/inventory/movements?${queryString(query)}`)
}

export function updateVendorInventory(productId, stock, note, variantId) {
  const path = variantId
    ? `/vendor/inventory/${encodeURIComponent(productId)}/variants/${encodeURIComponent(variantId)}`
    : `/vendor/inventory/${encodeURIComponent(productId)}`
  return apiRequest(path, {
    method: 'PATCH',
    headers: { 'Idempotency-Key': crypto.randomUUID() },
    body: { stock, note },
  })
}
