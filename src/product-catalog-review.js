export function catalogReviewFields(product) {
  const metadata = product.commerceMetadata || {}
  const dimensions = metadata.dimensions || {}
  const positive = (value) => Number.isFinite(Number(value)) && Number(value) > 0
  const fields = []
  if (!product.image) fields.push('Main image')
  if (product.gstRate === null || product.gstRate === undefined) fields.push('GST rate')
  if (!positive(metadata.weight)) fields.push('Package weight')
  if (!['length', 'width', 'height'].every((key) => positive(dimensions[key]))) fields.push('Package dimensions')
  return fields
}
