import { apiRequest } from './client'

export function getVendorSalesReport({ from, to, page = 1, limit = 50 }) {
  const query = new URLSearchParams({
    from,
    to,
    page: String(page),
    limit: String(limit),
  })
  return apiRequest(`/vendor/reports/sales?${query.toString()}`)
}
