import { Router } from 'express'
import { createProductController } from '../controllers/product.controller.js'
import { createProductImageUploadMiddleware } from '../middlewares/upload.middleware.js'

function asyncRoute(handler) {
  return (request, response, next) => Promise.resolve(handler(request, response, next)).catch(next)
}

export function createAdminProductRouter({ prisma }) {
  const router = Router()
  const controller = createProductController({ prisma })
  const uploadProductImage = createProductImageUploadMiddleware()

  router.get('/products', asyncRoute(controller.listAdminProducts))
  router.post('/products', uploadProductImage, asyncRoute(controller.createAdminProduct))
  router.get('/products/:id', asyncRoute(controller.getAdminProduct))
  router.patch('/products/:id', uploadProductImage, asyncRoute(controller.updateAdminProduct))
  router.delete('/products/:id', asyncRoute(controller.deactivateAdminProduct))

  return router
}
