

export function triggerDownload({ blob, filename }) {
  const objectUrl = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = objectUrl
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000)
}

export function getPaymentStatusLabel(status) {
  const normalizedStatus = String(status || '').toLowerCase()
  if (normalizedStatus === 'paid') return 'Successful'
  if (normalizedStatus === 'pending' || normalizedStatus === 'created') return 'Pending'
  if (normalizedStatus === 'processing') return 'Processing'
  if (normalizedStatus === 'failed') return 'Failed'
  if (normalizedStatus === 'cancelled') return 'Cancelled'
  if (normalizedStatus === 'refunded') return 'Refunded'
  return status || 'Unknown'
}
