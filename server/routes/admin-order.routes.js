import { Router } from 'express'
import { createOrderController } from '../controllers/order.controller.js'

function asyncRoute(handler) {
  return (request, response, next) => Promise.resolve(handler(request, response, next)).catch(next)
}

export function createAdminOrderRouter({ prisma, controller = createOrderController({ prisma }) }) {
  const router = Router()
  router.patch('/orders/:id/status', asyncRoute(controller.updateAdminOrderStatus))
  return router
}
