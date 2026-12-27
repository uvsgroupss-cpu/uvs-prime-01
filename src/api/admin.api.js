import { apiDownload, apiRequest, apiUploadFile } from './client'

export function getAdminIdentity() {
  return apiRequest('/admin/me')
}

export function updateAdminAccount(body) {
  return apiRequest('/auth/admin/account', { method: 'PATCH', body })
}

export function changeAdminPassword(body) {
  return apiRequest('/auth/admin/change-password', { method: 'POST', body })
}

export function getAdminDashboard() {
  return apiRequest('/admin/dashboard')
}

export function searchAdminGlobal(query, options) {
  return apiRequest(`/admin/global-search?q=${encodeURIComponent(query)}`, options)
}

export function getAdminAnalytics(params) {
  return apiRequest(`/admin/analytics?${params}`)
}

export function getAdminGstReport(params, options) {
  return apiRequest(`/admin/gst-reports?${params}`, options)
}

export function downloadAdminGstReport(params) {
  return apiDownload(`/admin/gst-reports.xlsx?${params}`, 'UVS-Prime-GST-Report.xlsx')
}

export function getAdminSiteContent(options) {
  return apiRequest('/admin/site-content', options)
}

export function updateAdminSiteContent(body) {
  return apiRequest('/admin/site-content', { method: 'PUT', body })
}

export function getAdminSettings() {
  return apiRequest('/admin/settings')
}

export function updateAdminSettings(body) {
  return apiRequest('/admin/settings', { method: 'PATCH', body })
}

export function getAdminShippingPolicies() {
  return apiRequest('/admin/shipping/policies')
}

export function saveAdminShippingPolicies(body) {
  return apiRequest('/admin/shipping/policies', { method: 'PUT', body })
}

export function getAdminShippingProviders() {
  return apiRequest('/admin/shipping/providers')
}

export function updateAdminShippingProviders(body) {
  return apiRequest('/admin/shipping/providers', { method: 'PUT', body })
}

export function updateAdminBrandSettings(body) {
  return apiRequest('/admin/settings/brand', { method: 'PATCH', body })
}

export function uploadAdminBrandLogo(file, onProgress) {
  return apiUploadFile('/admin/settings/brand/logo', file, 'image', onProgress)
}

export function getAdminStorefront() {
  return apiRequest('/admin/storefront')
}

export function saveAdminHeroSlide(slideId, body) {
  return apiRequest(
    slideId ? `/admin/storefront/hero/${encodeURIComponent(slideId)}` : '/admin/storefront/hero',
    { method: slideId ? 'PATCH' : 'POST', body },
  )
}

export function updateAdminHeroSlide(slideId, body) {
  return apiRequest(`/admin/storefront/hero/${encodeURIComponent(slideId)}`, { method: 'PATCH', body })
}

export function listAdminCoupons(query) {
  return apiRequest(`/admin/coupons?${query}`)
}

export function getAdminCoupon(couponId) {
  return apiRequest(`/admin/coupons/${encodeURIComponent(couponId)}`)
}

export function saveAdminCoupon(couponId, body) {
  return apiRequest(
    couponId ? `/admin/coupons/${encodeURIComponent(couponId)}` : '/admin/coupons',
    { method: couponId ? 'PATCH' : 'POST', body },
  )
}

export function deleteAdminCoupon(couponId) {
  return apiRequest(`/admin/coupons/${encodeURIComponent(couponId)}`, { method: 'DELETE' })
}

export function listAdminCustomers(parameters) {
  return apiRequest(`/admin/customers?${parameters}`)
}

export function getAdminCustomer(customerId) {
  return apiRequest(`/admin/customers/${encodeURIComponent(customerId)}`)
}

export function listAdminReviews(query) {
  return apiRequest(`/admin/reviews?${query}`)
}

export function getAdminReviewProducts() {
  return apiRequest('/admin/reviews/products')
}

export function updateAdminReviewStatus(reviewId, status) {
  return apiRequest(`/admin/reviews/${encodeURIComponent(reviewId)}/status`, {
    method: 'PATCH',
    body: { status },
  })
}
