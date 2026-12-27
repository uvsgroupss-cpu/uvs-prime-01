export function paymentVerificationOutcome(result) {
  if (result?.paymentStatus === 'failed') return 'failed'
  if (result?.authorizationPending) return 'authorization_pending'
  if (result?.reconciliationRequired || result?.paymentStatus !== 'paid') {
    return 'reconciliation_required'
  }
  return 'paid'
}

export function paymentFailureOutcome(result) {
  if (result?.paymentStatus === 'paid') return 'paid'
  if (result?.authorizationPending) return 'authorization_pending'
  if (result?.paymentStatus === 'failed') return 'failed'
  return 'reconciliation_required'
}
