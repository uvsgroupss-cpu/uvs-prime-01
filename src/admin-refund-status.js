const REFUND_STATUSES = {
  manual_review: {
    label: 'Refund under review',
    note: 'Request is recorded for admin review. No refund transaction is recorded.',
    className: 'refund-under-review',
  },
  approved_for_manual_processing: {
    label: 'Refund approved',
    note: 'Approved for manual processing. No money transfer or settlement is recorded.',
    className: 'refund-approved',
  },
  rejected: {
    label: 'Refund rejected',
    note: 'Admin rejection is recorded. No refund settlement is recorded.',
    className: 'refund-rejected',
  },
}

export function refundStatusDetails(status) {
  const statusLabel = typeof status === 'string' ? status.replaceAll('_', ' ') : ''
  return REFUND_STATUSES[status] || {
    label: statusLabel ? `Unverified refund status: ${statusLabel}` : 'Refund status unavailable',
    note: 'The available record does not verify refund processing or settlement.',
    className: 'refund-unverified',
  }
}
