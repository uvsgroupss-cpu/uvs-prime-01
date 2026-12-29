import { apiDownload, apiRequest } from './client'

export function getOrderHistory(page = 1, limit = 12) {
  return apiRequest(`/orders?page=${page}&limit=${limit}`, { includeMetadata: true })
}

export function getOrderDetails(orderId) {
  return apiRequest(`/orders/${encodeURIComponent(orderId)}`)
}

export function getOrderTracking(orderId) {
  return apiRequest(`/orders/${encodeURIComponent(orderId)}/tracking`)
}

export function requestOrderCancellation(orderId, body) {
  return apiRequest(`/orders/${encodeURIComponent(orderId)}/cancellation-request`, { method: 'POST', body })
}

export function requestOrderReturn(orderId, body) {
  return apiRequest(`/orders/${encodeURIComponent(orderId)}/return-request`, { method: 'POST', body })
}

export function retryOrderShipment(orderId) {
  return apiRequest(`/orders/${encodeURIComponent(orderId)}/shipment/retry`, { method: 'POST', body: {} })
}

export function downloadOrderInvoice(orderId) {
  return apiDownload(`/orders/${encodeURIComponent(orderId)}/invoice`)
}
