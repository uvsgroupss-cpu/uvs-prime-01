import { apiRequest } from './client'

export function getVendorDashboardSummary() {
  return apiRequest('/vendor/dashboard/summary')
}
