import { apiRequest } from './client'

export function getVendorProfile() {
  return apiRequest('/vendor/profile')
}

export function updateVendorProfile(profile) {
  return apiRequest('/vendor/profile', {
    method: 'PUT',
    body: profile,
  })
}
