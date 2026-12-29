import multer from 'multer'
import { createSupabaseMediaStorage, getMediaUploadLimits } from '../media-storage.js'

const PRODUCT_PHOTOS_BUCKET = 'product-photos'

export function createProductImageStorage(options = {}) {
  const env = options.env || process.env
  const bucket = env.SUPABASE_MEDIA_BUCKET?.trim()
  return createSupabaseMediaStorage({
    ...options,
    env: bucket ? { ...env, SUPABASE_MEDIA_BUCKET: bucket } : env,
  })
}

export async function uploadProductImage(buffer, storage = createProductImageStorage()) {
  const uploaded = await storage.upload({ buffer, kind: 'image' })
  return uploaded.url
}

export function createProductImageUploadMiddleware({
  env = process.env,
  storage = createProductImageStorage({ env }),
} = {}) {
  const parseMultipart = multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: getMediaUploadLimits(env).image,
      files: 1,
      fields: 100,
      parts: 101,
      fieldSize: 64 * 1024,
    },
  }).single('image')

  return (request, response, next) => {
    parseMultipart(request, response, (error) => {
      if (error) {
        if (error instanceof multer.MulterError) {
          const tooLarge = error.code === 'LIMIT_FILE_SIZE'
          return next(Object.assign(
            new Error(tooLarge ? 'Product image exceeds the upload size limit.' : 'Invalid product image upload.'),
            { status: tooLarge ? 413 : 400 },
          ))
        }
        return next(error)
      }

      if (!request.file) return next()
      request.body = request.body || {}
      uploadProductImage(request.file.buffer, storage)
        .then((url) => {
          request.body.image = url
          next()
        })
        .catch(next)
    })
  }
}
