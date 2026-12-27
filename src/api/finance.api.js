import { apiRequest } from './client'

export function getVendorEarnings() {
  return apiRequest('/vendor/finance/earnings')
}

export function getMarketplacePayouts({ page = 1, limit = 20 } = {}) {
  const query = new URLSearchParams({
    page: String(page),
    limit: String(limit),
  })
  return apiRequest(`/marketplace/finance/payouts?${query.toString()}`)
}

export function getMarketplacePayoutBatches({ page = 1, limit = 20 } = {}) {
  const query = new URLSearchParams({
    page: String(page),
    limit: String(limit),
  })
  return apiRequest(`/marketplace/finance/payout-batches?${query.toString()}`)
}

export function prepareMarketplacePayout(vendorId) {
  return apiRequest(`/marketplace/finance/payouts/${encodeURIComponent(vendorId)}/prepare`, {
    method: 'POST',
    body: {},
  })
}

export function approveMarketplacePayout(payoutId) {
  return apiRequest(`/marketplace/finance/payout-batches/${encodeURIComponent(payoutId)}/approve`, {
    method: 'POST',
    body: {},
  })
}

export function recordMarketplacePayout(payoutId, referenceNumber) {
  return apiRequest(`/marketplace/finance/payout-batches/${encodeURIComponent(payoutId)}/record`, {
    method: 'POST',
    body: { referenceNumber },
  })
}

export function reconcileMarketplacePayout(payoutId, reconciliation) {
  return apiRequest(`/marketplace/finance/payout-batches/${encodeURIComponent(payoutId)}/reconcile`, {
    method: 'POST',
    body: reconciliation,
  })
}

export function getMarketplacePayoutPolicy() {
  return apiRequest('/marketplace/finance/payout-policy')
}

export function createMarketplacePayoutPolicy(policy) {
  return apiRequest('/marketplace/finance/payout-policy', {
    method: 'POST',
    body: policy,
  })
}
