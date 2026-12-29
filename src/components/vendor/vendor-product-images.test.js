import assert from 'node:assert/strict'
import test from 'node:test'
import {
  MAX_VENDOR_IMAGE_BYTES,
  validateVendorImageFiles,
} from './vendor-product-images.js'

function imageFile(name, type, size = 100) {
  return { name, type, size }
}

test('vendor image selection accepts JPG, PNG, and WebP up to the 2 MB limit', () => {
  for (const [name, type] of [
    ['product.jpg', 'image/jpeg'],
    ['product.png', 'image/png'],
    ['product.webp', 'image/webp'],
  ]) {
    const file = imageFile(name, type, MAX_VENDOR_IMAGE_BYTES)
    assert.deepEqual(validateVendorImageFiles([file]).files, [file])
  }
})

test('vendor image selection rejects unsupported formats, empty files, and oversized files', () => {
  assert.match(validateVendorImageFiles([imageFile('product.gif', 'image/gif')]).error, /JPG, PNG, or WebP/)
  assert.match(validateVendorImageFiles([imageFile('product.png', 'image/png', 0)]).error, /empty/)
  assert.match(validateVendorImageFiles([imageFile('product.png', 'image/png', MAX_VENDOR_IMAGE_BYTES + 1)]).error, /2 MB/)
})

test('vendor image selection enforces the requested total file count', () => {
  const files = [imageFile('one.jpg', 'image/jpeg'), imageFile('two.png', 'image/png')]
  assert.match(validateVendorImageFiles(files, { existingCount: 1, maxFiles: 2 }).error, /no more than 2/)
})
