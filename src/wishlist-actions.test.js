import assert from 'node:assert/strict'
import test from 'node:test'
import { buyWishlistItem } from './wishlist-actions.js'

test('wishlist Buy Now navigates to checkout only after the item is added', async () => {
  const item = { id: 'product-1' }
  const addedItems = []
  const routes = []

  await buyWishlistItem(
    item,
    async (product) => {
      addedItems.push(product)
      return true
    },
    (route) => routes.push(route),
  )

  assert.deepEqual(addedItems, [item])
  assert.deepEqual(routes, ['/checkout'])
})

test('wishlist Buy Now stays on the page when adding the item fails', async () => {
  const item = { id: 'product-1' }
  const routes = []

  await buyWishlistItem(item, async () => false, (route) => routes.push(route))

  assert.deepEqual(routes, [])
})
