import { Router } from 'express'
import { createVendorProfileController } from '../controllers/vendor-profile.controller.js'

function asyncRoute(handler) {
  return (request, response, next) => Promise.resolve(handler(request, response, next)).catch(next)
}

export function createVendorProfileRouter({ prisma, authenticate, authorizeVendor }) {
  const router = Router()
  const controller = createVendorProfileController({ prisma })
  router.use(authenticate, authorizeVendor)
  router.get('/', asyncRoute(controller.getProfile))
  router.put('/', asyncRoute(controller.updateProfile))
  return router
}
