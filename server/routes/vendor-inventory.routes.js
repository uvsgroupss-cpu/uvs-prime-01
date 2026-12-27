import { Router } from 'express'
import { createVendorInventoryController } from '../controllers/vendor-inventory.controller.js'

function asyncRoute(handler) {
  return (request, response, next) => Promise.resolve(handler(request, response, next)).catch(next)
}

export function createVendorInventoryRouter({ prisma, authenticate, authorizeVendor }) {
  const router = Router()
  const controller = createVendorInventoryController({ prisma })
  router.use(authenticate, authorizeVendor)
  router.get('/', asyncRoute(controller.listInventory))
  router.get('/movements', asyncRoute(controller.listMovements))
  router.patch('/:productId/variants/:variantId', asyncRoute(controller.adjustStock))
  router.patch('/:productId', asyncRoute(controller.adjustStock))
  return router
}
