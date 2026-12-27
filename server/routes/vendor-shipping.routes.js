import { Router } from 'express'
import { createVendorShippingController } from '../controllers/vendor-shipping.controller.js'

function asyncRoute(handler) {
  return (request, response, next) => Promise.resolve(handler(request, response, next)).catch(next)
}

export function createVendorShippingRouter({ prisma, authenticate, authorizeVendor }) {
  const router = Router()
  const controller = createVendorShippingController({ prisma })
  router.use(authenticate, authorizeVendor)
  router.get('/', asyncRoute(controller.getSettings))
  router.put('/', asyncRoute(controller.updateSettings))
  return router
}
