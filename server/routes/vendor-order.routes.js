import { Router } from 'express'
import { createVendorOrderController } from '../controllers/vendor-order.controller.js'

function asyncRoute(handler) {
  return (request, response, next) => Promise.resolve(handler(request, response, next)).catch(next)
}

export function createVendorOrderRouter({ prisma, authenticate, authorizeVendor }) {
  const router = Router()
  const controller = createVendorOrderController({ prisma })

  router.use(authenticate, authorizeVendor)
  router.get('/', asyncRoute(controller.listOrders))
  router.get('/:id', asyncRoute(controller.getOrder))
  router.put('/:id/status', asyncRoute(controller.updateStatus))
  return router
}
