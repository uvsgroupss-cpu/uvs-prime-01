import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { getPublicCatalog, invalidatePublicCatalogCache } from './public-catalog-cache.js'

afterEach(() => {
  invalidatePublicCatalogCache()
})

test('reuses public catalogue data until its TTL expires', async () => {
  let loads = 0
  const load = async () => {
    loads += 1
    return { version: loads }
  }

  const first = await getPublicCatalog('products:/products', 20, load)
  const second = await getPublicCatalog('products:/products', 20, load)

  assert.deepEqual(first, { version: 1 })
  assert.deepEqual(second, first)
  assert.equal(loads, 1)

  await new Promise((resolve) => setTimeout(resolve, 30))
  const refreshed = await getPublicCatalog('products:/products', 20, load)

  assert.deepEqual(refreshed, { version: 2 })
  assert.equal(loads, 2)
})

test('does not cache failed or not-found loads', async () => {
  let loads = 0
  const load = async () => {
    loads += 1
    return null
  }

  assert.equal(await getPublicCatalog('product:missing', 1000, load), null)
  assert.equal(await getPublicCatalog('product:missing', 1000, load), null)
  assert.equal(loads, 2)
})

test('invalidates cached and in-flight catalogue loads', async () => {
  let releaseLoad
  const firstLoad = getPublicCatalog(
    'categories',
    1000,
    () => new Promise((resolve) => { releaseLoad = resolve }),
  )

  await Promise.resolve()
  invalidatePublicCatalogCache()
  releaseLoad(['stale'])

  assert.deepEqual(await firstLoad, ['stale'])
  assert.deepEqual(await getPublicCatalog('categories', 1000, async () => ['fresh']), ['fresh'])
})
