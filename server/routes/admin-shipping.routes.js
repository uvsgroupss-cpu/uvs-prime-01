import { Router } from 'express'
import { createAdminVendorShipmentController } from '../controllers/admin-vendor-shipment.controller.js'

function asyncRoute(handler) {
  return (request, response, next) => Promise.resolve(handler(request, response, next)).catch(next)
}

export function createAdminShippingRouter({ handlers, prisma }) {
  const router = Router()
  const shipments = createAdminVendorShipmentController({ prisma })
  router.get('/shipping', handlers['GET /shipping'])
  router.patch('/orders/:id/shipping', handlers['PATCH /orders/:id/shipping'])
  router.get('/shipping/vendor-shipments', asyncRoute(shipments.list))
  router.patch('/shipping/vendor-shipments/:id', asyncRoute(shipments.update))

  return router
}
