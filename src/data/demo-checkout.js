export function calculateDemoCheckout(cart) {
  const items = (Array.isArray(cart) ? cart : [])
    .filter((item) => typeof item?.id === 'string' && item.id.startsWith('demo-'))
    .map((item) => {
      const quantity = Number.isSafeInteger(item.quantity) && item.quantity >= 1
        ? item.quantity
        : 1
      const unitPrice = typeof item.price === 'number' && Number.isFinite(item.price) && item.price >= 0
        ? item.price
        : null
      const calculatedLineTotal = unitPrice === null ? null : unitPrice * quantity
      const lineTotal = Number.isFinite(calculatedLineTotal)
        && calculatedLineTotal <= Number.MAX_SAFE_INTEGER
        ? calculatedLineTotal
        : null
      return { ...item, quantity, unitPrice, lineTotal }
    })
  const hasValidLineTotals = items.every((item) => item.lineTotal !== null)
  const subtotal = hasValidLineTotals
    ? items.reduce((total, item) => total + item.lineTotal, 0)
    : null

  return {
    items,
    itemCount: items.reduce((count, item) => count + item.quantity, 0),
    subtotal: Number.isFinite(subtotal) && subtotal <= Number.MAX_SAFE_INTEGER ? subtotal : null,
    isEmpty: items.length === 0,
  }
}

export function updateDemoCheckoutQuantity(cart, productId, change, fallbackStock) {
  const item = Array.isArray(cart) ? cart.find((entry) => entry.id === productId) : null
  const stockLimit = Number.isSafeInteger(item?.demoStock)
    ? item.demoStock
    : fallbackStock
  if (!item || !Number.isSafeInteger(stockLimit) || stockLimit < 1
    || !Number.isSafeInteger(change) || ![-1, 1].includes(change)) {
    return { cart, changed: false, limitReached: false }
  }

  const quantity = Number.isSafeInteger(item.quantity) && item.quantity >= 1
    ? item.quantity
    : 1
  const nextQuantity = Math.min(stockLimit, Math.max(1, quantity + change))
  if (nextQuantity === quantity) {
    return { cart, changed: false, limitReached: change > 0 && quantity >= stockLimit }
  }

  return {
    cart: cart.map((entry) => entry.id === productId ? { ...entry, quantity: nextQuantity } : entry),
    changed: true,
    limitReached: false,
  }
}

export function removeDemoCheckoutItem(cart, productId) {
  if (!Array.isArray(cart) || typeof productId !== 'string' || !productId.startsWith('demo-')) {
    return Array.isArray(cart) ? cart : []
  }
  return cart.filter((item) => item.id !== productId)
}
