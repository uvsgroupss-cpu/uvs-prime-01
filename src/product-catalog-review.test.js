import test from 'node:test'
import assert from 'node:assert/strict'
import { catalogReviewFields } from './product-catalog-review.js'

test('catalog review identifies missing shipping and tax details', () => {
  assert.deepEqual(catalogReviewFields({}), ['Main image', 'GST rate', 'Package weight', 'Package dimensions'])
})

test('zero GST is valid and complete package measurements need no review', () => {
  assert.deepEqual(catalogReviewFields({
    image: '/image.webp',
    gstRate: 0,
    commerceMetadata: { weight: 0.5, dimensions: { length: 10, width: 8, height: 4 } },
  }), [])
})

test('partial or zero dimensions remain visible for review', () => {
  assert.deepEqual(catalogReviewFields({
    image: '/image.webp', gstRate: 18,
    commerceMetadata: { weight: 1, dimensions: { length: 10, width: 0 } },
  }), ['Package dimensions'])
})
