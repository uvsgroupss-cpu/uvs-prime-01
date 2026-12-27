const REQUEST_ID_PATTERN = /^[0-9a-f-]{36}$/i

export function isValidRequestId(requestId) {
  return typeof requestId === 'string' && REQUEST_ID_PATTERN.test(requestId)
}

export function requestReference(error) {
  return isValidRequestId(error?.requestId) ? ` Reference: ${error.requestId}.` : ''
}
