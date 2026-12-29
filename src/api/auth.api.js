import { apiRequest } from './client'

export function loginCustomer(body) {
  return apiRequest('/auth/login', { method: 'POST', body })
}

export function registerCustomer(body) {
  return apiRequest('/auth/register', { method: 'POST', body })
}

export function loginWithGoogle(credential) {
  return apiRequest('/auth/google', { method: 'POST', body: { credential } })
}

export function loginAdmin(body) {
  return apiRequest('/auth/admin-login', { method: 'POST', body })
}

export function requestPasswordReset(email, { adminRecovery = false } = {}) {
  const path = adminRecovery ? '/auth/admin-forgot-password' : '/auth/forgot-password'
  return apiRequest(path, { method: 'POST', body: { email } })
}

export function resetPassword(body) {
  return apiRequest('/auth/reset-password', { method: 'POST', body })
}

export function getCurrentUser(options) {
  return apiRequest('/auth/me', options)
}

export function updateCurrentUser(body) {
  return apiRequest('/auth/me', { method: 'PATCH', body })
}

export function changeCurrentPassword(body) {
  return apiRequest('/auth/change-password', { method: 'POST', body })
}

export function logoutCustomer() {
  return apiRequest('/auth/logout', { method: 'POST' })
}
