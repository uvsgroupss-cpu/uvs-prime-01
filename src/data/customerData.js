export function shouldMergeGuestData(ownerId, allowGuestMerge, userId) {
  return (allowGuestMerge && !ownerId) || Boolean(userId && ownerId === `pending:${userId}`)
}

function sameAttributes(left, right) {
  if (!left || !right || typeof left !== 'object' || typeof right !== 'object') return false
  const leftEntries = Object.entries(left)
  const rightEntries = Object.entries(right)
  return leftEntries.length > 0
    && leftEntries.length === rightEntries.length
    && leftEntries.every(([key, value]) => right[key] === value)
}

export async function mergeGuestCart(guestItems, initialCart, { addItem, updateItem }) {
  if (!Array.isArray(guestItems)) throw new TypeError('The saved bag is invalid and could not be synchronized.')
  if (!initialCart || !Array.isArray(initialCart.items)) {
    throw new TypeError('The account bag could not be loaded for synchronization.')
  }
  let cart = initialCart
  for (const guestItem of guestItems) {
    const productId = guestItem?.productId || guestItem?.id
    const variantId = guestItem?.variantId
      || (guestItem?.productId && guestItem.id !== guestItem.productId ? guestItem.id : null)
    const selection = !variantId && guestItem?.variantAttributes
      ? guestItem.variantAttributes
      : undefined
    const quantity = guestItem?.quantity
    if (typeof productId !== 'string'
      || !productId
      || !Number.isSafeInteger(quantity)
      || quantity < 1) {
      throw new TypeError('A saved bag item is invalid and could not be synchronized.')
    }

    const existing = (cart?.items || []).find((item) => {
      if (item.productId !== productId) return false
      if (variantId) return item.variantId === variantId
      if (selection) return sameAttributes(selection, item.variantAttributes)
      return !item.variantId
    })
    if (existing) {
      const nextQuantity = Math.max(existing.quantity, quantity)
      if (nextQuantity !== existing.quantity) {
        cart = await updateItem(existing.id, nextQuantity)
      }
    } else {
      cart = await addItem({
        productId,
        ...(variantId ? { variantId } : {}),
        ...(selection ? { selection } : {}),
        quantity,
      })
    }
  }
  return cart
}

export async function loadNextOrderPage(state, requestPage) {
  if (state.loadingMore || !state.meta || state.meta.page >= state.meta.pages) return state
  const requestedPage = state.meta.page + 1
  try {
    const result = await requestPage(requestedPage, state.meta.limit)
    if (!Array.isArray(result?.data)
      || !Number.isInteger(result?.meta?.page)
      || result.meta.page !== requestedPage
      || !Number.isInteger(result.meta.pages)
      || !Number.isInteger(result.meta.limit)) {
      throw new Error('The order service returned invalid pagination details.')
    }
    const seen = new Set(state.data.map((order) => order.id || order.orderNumber))
    const data = [...state.data]
    for (const order of result.data) {
      const key = order.id || order.orderNumber
      if (!key || seen.has(key)) continue
      seen.add(key)
      data.push(order)
    }
    return { ...state, data, meta: result.meta, loadingMore: false, pageError: '' }
  } catch (error) {
    return {
      ...state,
      loadingMore: false,
      pageError: error?.message || 'Older orders could not be loaded. Please try again.',
    }
  }
}

export async function logoutCustomerSession({ revokeSession, clearToken }) {
  let serverStatus = 'not-configured'
  let error = null
  let tokenClearError = null
  if (revokeSession) {
    try {
      await revokeSession()
      serverStatus = 'revoked'
    } catch (requestError) {
      serverStatus = requestError?.status === 401 ? 'expired' : 'unknown'
      if (serverStatus === 'unknown') error = requestError
    }
  }
  try {
    clearToken()
  } catch (requestError) {
    tokenClearError = requestError
  }
  return { serverStatus, error, tokenClearError }
}
