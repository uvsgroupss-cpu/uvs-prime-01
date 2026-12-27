import assert from 'node:assert/strict'
import test from 'node:test'
import {
  generateVariationCombinations,
  MAX_VARIATION_COMBINATIONS,
  resolveVariantPrice,
  resolveVariantStock,
  resolveVariation,
  validateProductVariants,
  validateVariationAttributes,
  variationCombinationKey,
} from './product-variations.js'

const attributes = [
  { name: 'Color', values: ['Black', 'White'], variation: true },
  { name: 'Size', values: ['S', 'M', 'L'], variation: true },
]

test('variation generation returns every Cartesian combination once', () => {
  const combinations = generateVariationCombinations(attributes)
  assert.equal(combinations.length, 6)
  assert.deepEqual(combinations[0], { Color: 'Black', Size: 'S' })
  assert.deepEqual(combinations.at(-1), { Color: 'White', Size: 'L' })
  assert.equal(new Set(combinations.map(variationCombinationKey)).size, 6)
})

test('attributes reject blank and duplicate values and cap combinations', () => {
  assert.throws(() => validateVariationAttributes([{ name: 'Color', values: ['Black', ' black '] }]), /must not be duplicated/)
  assert.throws(() => validateVariationAttributes([{ name: 'Color', values: [''] }]))
  assert.throws(() => generateVariationCombinations([
    { name: 'Color', values: Array.from({ length: 11 }, (_, index) => `C${index}`) },
    { name: 'Size', values: Array.from({ length: 10 }, (_, index) => `S${index}`) },
  ]), new RegExp(`${MAX_VARIATION_COMBINATIONS}-combination limit`))
})

test('variant validation rejects duplicate combinations, duplicate SKUs, and invalid price or stock', () => {
  const valid = {
    sku: 'SHIRT-BLACK-S',
    attributes: { Color: 'Black', Size: 'S' },
    price: 20,
    originalPrice: null,
    stock: 4,
  }
  assert.equal(validateProductVariants([valid], attributes)[0].combinationKey, variationCombinationKey(valid.attributes))
  assert.throws(() => validateProductVariants([valid, { ...valid, sku: 'SHIRT-BLACK-S2' }], attributes), /combinations must be unique/)
  assert.throws(() => validateProductVariants([valid, { ...valid, attributes: { Color: 'White', Size: 'S' } }], attributes), /SKUs must be unique/)
  assert.throws(() => validateProductVariants([{ ...valid, price: -1 }], attributes))
  assert.throws(() => validateProductVariants([{ ...valid, stock: -1 }], attributes))
  assert.throws(() => validateProductVariants([{ ...valid, stock: 2147483648 }], attributes))
  assert.equal(validateProductVariants([{ ...valid, stock: 2147483647 }], attributes)[0].stock, 2147483647)
  assert.throws(() => validateProductVariants([{ ...valid, originalPrice: 10 }], attributes), /Original price/)
})

test('variant price resolution and stock validation use variant values', () => {
  assert.equal(resolveVariantPrice({ price: '149.50' }), 149.5)
  assert.equal(resolveVariantStock({ stock: 0 }), 0)
  assert.throws(() => resolveVariantStock({ stock: -1 }), /non-negative integer/)
})

test('variant selection resolves only an active exact attribute combination', () => {
  const variants = [
    { id: 'black-s', isActive: true, attributes: { Color: 'Black', Size: 'S' }, price: 10, stock: 2 },
    { id: 'white-s', isActive: false, attributes: { Color: 'White', Size: 'S' }, price: 12, stock: 2 },
  ]
  assert.equal(resolveVariation(variants, attributes, { Color: 'Black', Size: 'S' })?.id, 'black-s')
  assert.equal(resolveVariation(variants, attributes, { Color: 'White', Size: 'S' }), null)
  assert.equal(resolveVariation(variants, attributes, { Color: 'Black' }), null)
  assert.equal(resolveVariantPrice(resolveVariation(variants, attributes, { Color: 'Black', Size: 'S' })), 10)
})
