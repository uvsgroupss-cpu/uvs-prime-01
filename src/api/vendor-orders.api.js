import { apiRequest } from './client'

export function getVendorOrders({ page = 1, limit = 20, status, q } = {}) {
  const query = new URLSearchParams({ page: String(page), limit: String(limit) })
  if (status) query.set('status', status)
  if (q) query.set('q', q)
  return apiRequest(`/vendor/orders?${query.toString()}`)
}

export function getVendorOrder(orderId) {
  return apiRequest(`/vendor/orders/${encodeURIComponent(orderId)}`)
}

export function updateVendorOrderStatus(orderId, status) {
  return apiRequest(`/vendor/orders/${encodeURIComponent(orderId)}/status`, {
    method: 'PUT',
    headers: { 'Idempotency-Key': crypto.randomUUID() },
    body: { status },
  })
}
