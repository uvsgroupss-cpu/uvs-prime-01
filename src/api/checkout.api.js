import { apiRequest } from './client'

export function getCheckoutOptions({ addressId, pincode } = {}, requestOptions = {}) {
  const query = new URLSearchParams()
  if (addressId) query.set('addressId', addressId)
  if (pincode) query.set('pincode', pincode)
  const search = query.toString()
  return apiRequest(`/checkout/options${search ? `?${search}` : ''}`, { timeoutMs: 15000, ...requestOptions })
}

export function getShippingServiceability(pincode, requestOptions = {}) {
  return apiRequest(`/shipping/serviceability?pincode=${encodeURIComponent(pincode)}`, { timeoutMs: 15000, ...requestOptions })
}

export function calculateShipping(body, requestOptions = {}) {
  return apiRequest('/shipping/calculate', { method: 'POST', body, timeoutMs: 15000, ...requestOptions })
}

export function validateCoupon(body, requestOptions = {}) {
  return apiRequest('/coupons/validate', { method: 'POST', body, timeoutMs: 15000, ...requestOptions })
}

export function createOrder(body, requestOptions = {}) {
  return apiRequest('/orders', { method: 'POST', body, timeoutMs: 25000, ...requestOptions })
}

export function retryPayment(orderId, requestOptions = {}) {
  return apiRequest(`/orders/${encodeURIComponent(orderId)}/payment/retry`, { method: 'POST', body: {}, timeoutMs: 25000, ...requestOptions })
}

export function verifyPayment(orderId, body, requestOptions = {}) {
  return apiRequest(`/orders/${encodeURIComponent(orderId)}/payment/verify`, { method: 'POST', body, timeoutMs: 25000, ...requestOptions })
}

export function reportPaymentFailure(orderId, body, requestOptions = {}) {
  return apiRequest(`/orders/${encodeURIComponent(orderId)}/payment/failure`, { method: 'POST', body, timeoutMs: 25000, ...requestOptions })
}

export function submitMockPaymentResult(orderId, body, requestOptions = {}) {
  return apiRequest(`/orders/${encodeURIComponent(orderId)}/payment/mock-result`, { method: 'POST', body, timeoutMs: 25000, ...requestOptions })
}
