import { apiRequest } from './client'

export function submitVendorApplication(application) {
  return apiRequest('/vendor/applications', {
    method: 'POST',
    body: application,
  })
}

export function getMyVendorApplication() {
  return apiRequest('/vendor/applications/me')
}

export function resubmitVendorApplication(applicationId, application) {
  return apiRequest(`/vendor/applications/${encodeURIComponent(applicationId)}/resubmit`, {
    method: 'PUT',
    body: application,
  })
}

export function getVendorApplications({ status, page = 1, limit = 20 } = {}) {
  const query = new URLSearchParams({
    page: String(page),
    limit: String(limit),
  })
  if (status) query.set('status', status)
  return apiRequest(`/marketplace/vendor-applications?${query.toString()}`)
}

export function decideVendorApplication(applicationId, decision, reason) {
  return apiRequest(`/marketplace/vendor-applications/${encodeURIComponent(applicationId)}/decision`, {
    method: 'POST',
    body: { decision, reason },
  })
}
