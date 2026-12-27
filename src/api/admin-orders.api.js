import { apiRequest } from './client'

export function listAdminOrders(query) {
  return apiRequest(`/admin/orders?${query}`)
}

export function getAdminOrderLifecycleRequests() {
  return apiRequest('/admin/orders/lifecycle-requests')
}

export function getAdminOrder(orderId) {
  return apiRequest(`/admin/orders/${encodeURIComponent(orderId)}`)
}

export function markAdminOrderProcessing(orderId) {
  return apiRequest(`/admin/orders/${encodeURIComponent(orderId)}/status`, {
    method: 'PATCH',
    body: { status: 'processing' },
  })
}

export function submitAdminOrderAction(orderId, path, method, body) {
  return apiRequest(`/admin/orders/${encodeURIComponent(orderId)}${path}`, { method, body })
}

export function listAdminShipping(params) {
  return apiRequest(`/admin/shipping?${params}`)
}

export function updateAdminOrderShipping(orderId, body) {
  return apiRequest(`/admin/orders/${encodeURIComponent(orderId)}/shipping`, { method: 'PATCH', body })
}

export function listAdminVendorShipments(query) {
  return apiRequest(`/admin/shipping/vendor-shipments?${query}`)
}

export function updateAdminVendorShipment(shipmentId, body) {
  return apiRequest(`/admin/shipping/vendor-shipments/${encodeURIComponent(shipmentId)}`, { method: 'PATCH', body })
}

export function listAdminPayments(params, options) {
  return apiRequest(`/admin/payments?${params}`, options)
}

export function getAdminOutboxManualReview(page, limit) {
  return apiRequest(`/admin/outbox-manual-review?page=${page}&limit=${limit}`)
}

export function getAdminEmailOutcomeReview(page, limit) {
  return apiRequest(`/admin/email-outcome-review?page=${page}&limit=${limit}`)
}

export function getAdminPaymentReconciliation() {
  return apiRequest('/admin/payment-reconciliation')
}

export function reconcileAdminPaymentAttempt(attemptId, body) {
  return apiRequest(`/admin/payment-reconciliation/attempts/${encodeURIComponent(attemptId)}/attach-provider-order`, {
    method: 'POST',
    body,
  })
}

export function reprocessAdminWebhook(eventId) {
  return apiRequest(`/admin/payment-reconciliation/webhooks/${encodeURIComponent(eventId)}/reprocess`, {
    method: 'POST',
  })
}
