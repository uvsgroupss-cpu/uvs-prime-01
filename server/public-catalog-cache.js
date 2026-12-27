const MAX_CACHE_ENTRIES = 200
const cache = new Map()
const pendingLoads = new Map()
let cacheGeneration = 0

export async function getPublicCatalog(key, ttlMs, load) {
  const cached = cache.get(key)
  if (cached && cached.expiresAt > Date.now()) return cached.value
  if (cached) cache.delete(key)

  const pending = pendingLoads.get(key)
  if (pending) return pending

  const generation = cacheGeneration
  let loadPromise
  loadPromise = Promise.resolve()
    .then(load)
    .then((value) => {
      if (value !== null && generation === cacheGeneration) {
        cache.delete(key)
        cache.set(key, { value, expiresAt: Date.now() + ttlMs })
        while (cache.size > MAX_CACHE_ENTRIES) {
          cache.delete(cache.keys().next().value)
        }
      }
      return value
    })
    .finally(() => {
      if (pendingLoads.get(key) === loadPromise) pendingLoads.delete(key)
    })

  pendingLoads.set(key, loadPromise)
  return loadPromise
}

export function invalidatePublicCatalogCache() {
  cacheGeneration += 1
  cache.clear()
  pendingLoads.clear()
}
