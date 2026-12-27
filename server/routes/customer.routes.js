import { Router } from 'express'
import { createCustomerController } from '../controllers/customer.controller.js'

function asyncRoute(handler) {
  return (request, response, next) => Promise.resolve(handler(request, response, next)).catch(next)
}

export function createCustomerRouter({ prisma, authenticate }) {
  const router = Router()
  const controller = createCustomerController({ prisma })

  router.get('/notifications', authenticate, asyncRoute(controller.listNotifications))
  router.patch('/notifications/:id/read', authenticate, asyncRoute(controller.markNotificationRead))
  router.post('/notifications/read-all', authenticate, asyncRoute(controller.markAllNotificationsRead))
  router.get('/addresses', authenticate, asyncRoute(controller.listAddresses))
  router.post('/addresses', authenticate, asyncRoute(controller.createAddress))
  router.patch('/addresses/:id', authenticate, asyncRoute(controller.patchAddress))
  router.put('/addresses/:id', authenticate, asyncRoute(controller.replaceAddress))
  router.delete('/addresses/:id', authenticate, asyncRoute(controller.deleteAddress))
  router.post('/addresses/:id/default', authenticate, asyncRoute(controller.setDefaultAddress))
  router.get('/wishlist', authenticate, asyncRoute(controller.listWishlist))
  router.get('/wishlist/:productId', authenticate, asyncRoute(controller.getWishlistItem))
  router.post('/wishlist/:productId', authenticate, asyncRoute(controller.addWishlistItem))
  router.delete('/wishlist/:productId', authenticate, asyncRoute(controller.removeWishlistItem))

  return router
}
