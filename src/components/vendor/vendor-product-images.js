export const MAX_VENDOR_IMAGE_BYTES = 2 * 1024 * 1024
export const MAX_COMPRESSED_VENDOR_IMAGE_BYTES = 200 * 1024
export const MAX_VENDOR_GALLERY_IMAGES = 8
export const MAX_VENDOR_VARIANT_IMAGES = 20

const SUPPORTED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp'])
const SUPPORTED_IMAGE_EXTENSION = /\.(jpe?g|png|webp)$/i

export function validateVendorImageFiles(fileList, { existingCount = 0, maxFiles = 1 } = {}) {
  const files = Array.from(fileList || [])
  if (!files.length) return { files: [], error: '' }

  if (files.length + existingCount > maxFiles) {
    return { files: [], error: `Choose no more than ${maxFiles} image${maxFiles === 1 ? '' : 's'}.` }
  }

  for (const file of files) {
    const type = file.type?.toLowerCase() || ''
    const validType = type ? SUPPORTED_IMAGE_TYPES.has(type) : SUPPORTED_IMAGE_EXTENSION.test(file.name)
    if (!validType) {
      return { files: [], error: 'Use a JPG, PNG, or WebP image.' }
    }
    if (file.size <= 0) {
      return { files: [], error: `${file.name} is empty.` }
    }
    if (file.size > MAX_VENDOR_IMAGE_BYTES) {
      return { files: [], error: `${file.name} exceeds the 2 MB per-image limit.` }
    }
  }

  return { files, error: '' }
}
