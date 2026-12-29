const CART_P2028_MESSAGE = 'Your cart could not be processed safely. Please try again.'
const PAYMENT_P2028_MESSAGE = 'Payment or checkout could not be safely confirmed. Check order status before trying again.'

export function p2028CustomerMessage(route) {
  const apiPath = typeof route === 'string' ? route.replace(/^\/api(?=\/)/, '') : ''
  if (apiPath === '/cart' || apiPath.startsWith('/cart/')) return CART_P2028_MESSAGE
  return PAYMENT_P2028_MESSAGE
}

export function p2028FailureResponse(error, route) {
  const status = error?.status === 503 ? 503 : 409
  const message = status === 503 && typeof error.message === 'string'
    ? error.message
    : p2028CustomerMessage(route)
  return { status, message }
}
