import { apiRequest } from './client'

export function getVendorShippingSettings() {
  return apiRequest('/vendor/shipping')
}

export function updateVendorShippingSettings(body) {
  return apiRequest('/vendor/shipping', { method: 'PUT', body })
}
