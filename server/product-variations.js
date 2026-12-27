import { createHash } from 'node:crypto'
import { z } from 'zod'

export const MAX_VARIATION_COMBINATIONS = 100

function invalidVariation(message) {
  const error = new Error(message)
  error.status = 400
  return error
}

const optionSchema = z.string().trim().min(1).max(80)
const variantMetadataSchema = z.object({
  description: z.string().max(5000).default(''),
}).strict().default({})

function isSafeMediaUrl(value) {
  if (/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(value)) {
    return value.length <= 3_000_000
  }
  if (value.includes('\\') || value.split('').some((character) => {
    const code = character.charCodeAt(0)
    return code < 32 || code === 127
  })) return false
  if (value.startsWith('/')) {
    const path = value.split(/[?#]/, 1)[0]
    return !value.startsWith('//')
      && !/%(?:2e|2f|5c)/i.test(path)
      && path.split('/').every((segment) => segment !== '.' && segment !== '..')
  }
  try {
    const url = new URL(value)
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password
  } catch {
    return false
  }
}

const attributeSchema = z.object({
  name: z.string().trim().min(1).max(80),
  values: z.array(optionSchema).min(1).max(20),
  variation: z.boolean().default(true),
  visibleOnProductPage: z.boolean().default(true),
}).strict()

const variantSchema = z.object({
  id: z.string().trim().min(1).max(191).optional(),
  sku: z.string().trim().min(1).max(80).regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/),
  attributes: z.record(z.string(), optionSchema),
  price: z.number().finite().min(0).max(99999999.99),
  originalPrice: z.number().finite().min(0).max(99999999.99).nullable(),
  stock: z.number().int().min(0).max(2147483647),
  weight: z.number().finite().min(0).max(100000).nullable().default(null),
  length: z.number().finite().min(0).max(100000).nullable().default(null),
  breadth: z.number().finite().min(0).max(100000).nullable().default(null),
  height: z.number().finite().min(0).max(100000).nullable().default(null),
  image: z.string().trim().max(3_000_000).nullable().default(null).refine((value) => value === null || isSafeMediaUrl(value), 'Image must be a safe uploaded URL, image data URL, or site-relative path.'),
  gallery: z.array(z.string().trim().min(1).max(3_000_000).refine(isSafeMediaUrl, 'Gallery images must be safe HTTP(S) URLs, image data URLs, or site-relative paths.')).max(20).default([]),
  videoUrl: z.string().trim().max(2048).nullable().default(null).refine((value) => value === null || isSafeMediaUrl(value), 'Video must use a safe HTTP(S) URL or site-relative path.'),
  commerceMetadata: variantMetadataSchema,
  isActive: z.boolean().default(true),
}).strict().refine((variant) => variant.originalPrice === null || variant.originalPrice >= variant.price, {
  path: ['originalPrice'],
  message: 'Original price must be at least the variant price.',
})

function normalizedAttributes(attributes) {
  return Object.fromEntries(Object.entries(attributes)
    .map(([name, value]) => [name.trim(), value.trim()])
    .sort(([left], [right]) => left.localeCompare(right)))
}

export function variationCombinationKey(attributes) {
  return createHash('sha256')
    .update(JSON.stringify(Object.entries(normalizedAttributes(attributes))
      .map(([name, value]) => [name.toLowerCase(), value.toLowerCase()])))
    .digest('hex')
}

export function validateVariationAttributes(input) {
  const attributes = z.array(attributeSchema).max(8).parse(input)
  const names = new Set()
  for (const attribute of attributes) {
    const name = attribute.name.toLowerCase()
    if (names.has(name)) throw invalidVariation('Attribute names must be unique.')
    names.add(name)
    const values = new Set()
    for (const value of attribute.values) {
      const normalized = value.toLowerCase()
      if (values.has(normalized)) throw invalidVariation(`Values for ${attribute.name} must not be duplicated.`)
      values.add(normalized)
    }
  }
  const defining = attributes.filter((attribute) => attribute.variation)
  const count = defining.reduce((total, attribute) => total * attribute.values.length, 1)
  if (defining.length && count > MAX_VARIATION_COMBINATIONS) {
    throw invalidVariation(`Generating ${count} variations exceeds the ${MAX_VARIATION_COMBINATIONS}-combination limit. Reduce the selected options and try again.`)
  }
  return attributes
}

export function generateVariationCombinations(input) {
  const attributes = validateVariationAttributes(input).filter((attribute) => attribute.variation)
  if (!attributes.length) throw invalidVariation('Select at least one variation-defining attribute.')
  return attributes.reduce((combinations, attribute) => combinations.flatMap((combination) =>
    attribute.values.map((value) => ({ ...combination, [attribute.name]: value }))), [{}])
}

export function validateProductVariants(input, variationAttributes) {
  const variants = z.array(variantSchema).min(1).max(MAX_VARIATION_COMBINATIONS).parse(input)
  const defining = validateVariationAttributes(variationAttributes).filter((attribute) => attribute.variation)
  const validValues = new Map(defining.map((attribute) => [attribute.name, new Set(attribute.values)]))
  const combinations = new Set()
  const skus = new Set()

  for (const variant of variants) {
    const attributes = normalizedAttributes(variant.attributes)
    if (Object.keys(attributes).length !== defining.length
      || Object.keys(attributes).some((name) => !validValues.has(name) || !validValues.get(name).has(attributes[name]))) {
      throw invalidVariation('Each variation must use exactly one valid value for every variation-defining attribute.')
    }
    const key = variationCombinationKey(attributes)
    if (combinations.has(key)) throw invalidVariation('Variation combinations must be unique.')
    combinations.add(key)
    const sku = variant.sku.toLowerCase()
    if (skus.has(sku)) throw invalidVariation('Variant SKUs must be unique.')
    skus.add(sku)
  }
  return variants.map((variant) => ({
    ...variant,
    attributes: normalizedAttributes(variant.attributes),
    combinationKey: variationCombinationKey(variant.attributes),
  }))
}

export function resolveVariantPrice(variant) {
  return Number(variant.price)
}

export function resolveVariantStock(variant) {
  if (!Number.isInteger(variant.stock) || variant.stock < 0) {
    throw invalidVariation('Variant stock must be a non-negative integer.')
  }
  return variant.stock
}

export function resolveVariation(variants, variationAttributes, selection) {
  if (!selection || typeof selection !== 'object' || Array.isArray(selection)) return null
  const expected = validateVariationAttributes(variationAttributes)
    .filter((attribute) => attribute.variation)
    .map((attribute) => attribute.name.toLowerCase())
    .sort()
  const chosen = Object.fromEntries(Object.entries(selection).map(([name, value]) => [
    name.trim().toLowerCase(), String(value).trim().toLowerCase(),
  ]))
  const chosenNames = Object.keys(chosen).sort()
  if (chosenNames.length !== expected.length || chosenNames.some((name, index) => name !== expected[index])) return null
  return variants.find((variant) => {
    if (!variant.isActive) return false
    const attributes = Object.fromEntries(Object.entries(variant.attributes || {}).map(([name, value]) => [
      name.trim().toLowerCase(), String(value).trim().toLowerCase(),
    ]))
    const names = Object.keys(attributes).sort()
    return names.length === expected.length
      && names.every((name, index) => name === expected[index] && attributes[name] === chosen[name])
  }) || null
}
