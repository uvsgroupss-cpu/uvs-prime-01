import { Router } from 'express'
import express from 'express'
import { createSupabaseMediaStorage } from '../media-storage.js'
import { createVendorProductController } from '../controllers/vendor-product.controller.js'

const MAX_VENDOR_IMAGE_BYTES = 200 * 1024

function asyncRoute(handler) {
  return (request, response, next) => Promise.resolve(handler(request, response, next)).catch(next)
}

function isWebpImage(buffer) {
  return Buffer.isBuffer(buffer)
    && buffer.length >= 12
    && buffer.toString('ascii', 0, 4) === 'RIFF'
    && buffer.toString('ascii', 8, 12) === 'WEBP'
}

export function createVendorProductRouter({
  prisma,
  authenticate,
  authorizeVendor,
  mediaStorage = createSupabaseMediaStorage(),
}) {
  const router = Router()
  const controller = createVendorProductController({ prisma })

  router.use(authenticate, authorizeVendor)
  router.post('/media/upload', express.raw({
    type: 'application/octet-stream',
    limit: MAX_VENDOR_IMAGE_BYTES,
  }), asyncRoute(async (request, response) => {
    if (mediaStorage.getStatus().uploadAvailable !== true) {
      throw Object.assign(new Error('Supabase Storage is unavailable. Image uploads are disabled.'), { status: 503 })
    }
    if (!isWebpImage(request.body)) {
      throw Object.assign(new Error('Upload a compressed WebP image.'), { status: 415 })
    }
    const uploaded = await mediaStorage.upload({ buffer: request.body, kind: 'image' })
    if (uploaded.mimeType !== 'image/webp') {
      throw Object.assign(new Error('The image could not be verified as WebP.'), { status: 415 })
    }
    response.status(201).json({ data: uploaded })
  }))
  router.get('/', asyncRoute(controller.listProducts))
  router.post('/', asyncRoute(controller.createProduct))
  router.put('/:productId', asyncRoute(controller.updateProduct))
  return router
}
