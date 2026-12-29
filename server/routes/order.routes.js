import { Router } from 'express'
import { createOrderController } from '../controllers/order.controller.js'

function asyncRoute(handler) {
  return (request, response, next) => Promise.resolve(handler(request, response, next)).catch(next)
}

export function createOrderRouter({ prisma, authenticate, controller = createOrderController({ prisma }) }) {
  const router = Router()

  router.get('/cart', authenticate, asyncRoute(controller.getCart))
  router.post('/cart/items', authenticate, asyncRoute(controller.addCartItem))
  router.patch('/cart/items/:productId', authenticate, asyncRoute(controller.updateCartItem))
  router.put('/cart/items/:productId', authenticate, asyncRoute(controller.updateCartItem))
  router.delete('/cart/items/:productId', authenticate, asyncRoute(controller.removeCartItem))
  router.delete('/cart', authenticate, asyncRoute(controller.clearCart))

  router.post('/orders', authenticate, asyncRoute(controller.placeOrder))
  router.get('/orders', authenticate, asyncRoute(controller.listOrders))
  router.get('/orders/:id', authenticate, asyncRoute(controller.getOrder))

  return router
}
