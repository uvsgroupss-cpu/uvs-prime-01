export const CART_STORAGE_KEY = 'uvsprime_cart'
export const WISHLIST_STORAGE_KEY = 'uvsprime_wishlist'
export const DEMO_CART_STORAGE_KEY = 'uvsprime_demo_cart'
export const DEMO_WISHLIST_STORAGE_KEY = 'uvsprime_demo_wishlist'
export const PENDING_GUEST_CART_STORAGE_KEY = 'uvsprime_pending_guest_cart'

function isProductId(value) {
  return typeof value === 'string'
    && value.length > 0
    && value.length <= 200
    && /^[A-Za-z0-9][A-Za-z0-9._:-]*$/.test(value)
}

function safeImage(value) {
  if (typeof value !== 'string' || value.length > 2048) return false
  if (value.startsWith('/') && !value.startsWith('//')) return true
  try {
    return ['http:', 'https:'].includes(new URL(value).protocol)
  } catch {
    return false
  }
}

function safeVariantAttributes(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const entries = Object.entries(value)
  if (!entries.length || entries.length > 20) return null
  const attributes = {}
  for (const [key, attributeValue] of entries) {
    if (!key.trim() || key.length > 80
      || (typeof attributeValue !== 'string' && typeof attributeValue !== 'number')
      || (typeof attributeValue === 'number' && !Number.isFinite(attributeValue))
      || String(attributeValue).length > 200) return null
    attributes[key] = String(attributeValue)
  }
  return attributes
}

export function validateStoredCart(value) {
  if (!Array.isArray(value)) {
    if (value != null) console.warn('Ignoring invalid saved cart data.')
    return []
  }
  const validItems = value.flatMap((item) => {
    if (!item || typeof item !== 'object'
      || !isProductId(item.id)
      || !isProductId(item.productId)
      || (item.variantId != null && !isProductId(item.variantId))
      || typeof item.name !== 'string'
      || !item.name.trim()
      || item.name.length > 500
      || typeof item.price !== 'number'
      || !Number.isFinite(item.price)
      || item.price > Number.MAX_SAFE_INTEGER
      || item.price < 0
      || !Number.isSafeInteger(item.quantity)
      || item.quantity > 1_000_000
      || item.quantity < 1
      || (item.image != null && !safeImage(item.image))
      || (item.variantLabel != null && (typeof item.variantLabel !== 'string' || item.variantLabel.length > 500))
      || (item.variantAttributes != null && !safeVariantAttributes(item.variantAttributes))) {
      return []
    }
    return [{
      id: item.id,
      productId: item.productId,
      variantId: item.variantId || null,
      variantLabel: item.variantLabel || '',
      ...(item.variantAttributes ? { variantAttributes: safeVariantAttributes(item.variantAttributes) } : {}),
      name: item.name,
      price: item.price,
      ...(item.image ? { image: item.image } : {}),
      ...(Number.isSafeInteger(item.demoStock) && item.demoStock >= 0 ? { demoStock: item.demoStock } : {}),
      quantity: item.quantity,
    }]
  })
  if (validItems.length !== value.length) console.warn('Ignoring invalid saved cart items.')
  return validItems
}

export function validateStoredWishlist(value) {
  if (!Array.isArray(value)) {
    if (value != null) console.warn('Ignoring invalid saved wishlist data.')
    return []
  }
  const validIds = value.filter(isProductId)
  if (validIds.length !== value.length) console.warn('Ignoring invalid saved wishlist product IDs.')
  return [...new Set(validIds)]
}

function readStoredValue(key, storageOwner) {
  try {
    const stored = storageOwner.localStorage.getItem(key)
    return stored ? JSON.parse(stored) : []
  } catch (error) {
    console.error(`Unable to read ${key} from local storage.`, error)
    return []
  }
}

function writeStoredValue(key, value, storageOwner) {
  try {
    storageOwner.localStorage.setItem(key, JSON.stringify(value))
  } catch (error) {
    console.error(`Unable to write ${key} to local storage.`, error)
  }
}

export function readOfflineCart(storageOwner = globalThis) {
  return validateStoredCart(readStoredValue(CART_STORAGE_KEY, storageOwner))
}

export function readOfflineWishlist(storageOwner = globalThis) {
  return validateStoredWishlist(readStoredValue(WISHLIST_STORAGE_KEY, storageOwner))
}

export function readDemoCart(storageOwner = globalThis) {
  return validateStoredCart(readStoredValue(DEMO_CART_STORAGE_KEY, storageOwner))
    .filter((item) => item.id.startsWith('demo-') && item.productId.startsWith('demo-'))
}

export function readDemoWishlist(storageOwner = globalThis) {
  return validateStoredWishlist(readStoredValue(DEMO_WISHLIST_STORAGE_KEY, storageOwner))
    .filter((productId) => productId.startsWith('demo-'))
}

export function writeOfflineCart(cart, storageOwner = globalThis) {
  writeStoredValue(CART_STORAGE_KEY, validateStoredCart(cart), storageOwner)
}

export function writePendingGuestCart(ownerId, cart, storageOwner = globalThis) {
  const validatedCart = validateStoredCart(cart)
  if (!ownerId || !Array.isArray(cart) || validatedCart.length !== cart.length) {
    throw new TypeError('The saved bag contains invalid data and could not be synchronized.')
  }
  storageOwner.localStorage.setItem(PENDING_GUEST_CART_STORAGE_KEY, JSON.stringify({ ownerId, items: validatedCart }))
}

export function readPendingGuestCart(ownerId, storageOwner = globalThis) {
  try {
    const stored = storageOwner.localStorage.getItem(PENDING_GUEST_CART_STORAGE_KEY)
    if (!stored) throw new Error('The saved bag is missing.')
    const snapshot = JSON.parse(stored)
    const validatedCart = validateStoredCart(snapshot?.items)
    if (snapshot?.ownerId !== ownerId
      || !Array.isArray(snapshot.items)
      || validatedCart.length !== snapshot.items.length) {
      throw new Error('The saved bag does not match the pending account.')
    }
    return validatedCart
  } catch (error) {
    console.error('Unable to restore the pending guest bag.', error)
    throw new Error('The saved bag could not be restored for synchronization.')
  }
}

export function clearPendingGuestCart(storageOwner = globalThis) {
  try {
    storageOwner.localStorage.removeItem(PENDING_GUEST_CART_STORAGE_KEY)
    return true
  } catch (error) {
    console.error('Unable to clear the pending guest bag snapshot.', error)
    return false
  }
}

export function writeOfflineWishlist(wishlist, storageOwner = globalThis) {
  writeStoredValue(WISHLIST_STORAGE_KEY, validateStoredWishlist(wishlist), storageOwner)
}

export function writeDemoCart(cart, storageOwner = globalThis) {
  writeStoredValue(DEMO_CART_STORAGE_KEY, validateStoredCart(cart)
    .filter((item) => item.id.startsWith('demo-') && item.productId.startsWith('demo-')), storageOwner)
}

export function writeDemoWishlist(wishlist, storageOwner = globalThis) {
  writeStoredValue(DEMO_WISHLIST_STORAGE_KEY, validateStoredWishlist(wishlist)
    .filter((productId) => productId.startsWith('demo-')), storageOwner)
}
