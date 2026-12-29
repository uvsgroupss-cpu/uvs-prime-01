import { Router } from 'express'
import { createOptionalAuthMiddleware } from '../auth.js'
import { createCheckoutController } from '../controllers/checkout.controller.js'

function asyncRoute(handler) {
  return (request, response, next) => Promise.resolve(handler(request, response, next)).catch(next)
}

export function createCheckoutRouter({ prisma, authenticate }) {
  const router = Router()
  const controller = createCheckoutController({ prisma })
  const optionalAuthenticate = createOptionalAuthMiddleware(prisma)

  router.post('/coupons/validate', authenticate, asyncRoute(controller.validateCoupon))
  router.post('/shipping/calculate', authenticate, asyncRoute(controller.calculateShipping))
  router.get('/checkout/options', optionalAuthenticate, asyncRoute(controller.getCheckoutOptions))
  router.get('/shipping/serviceability', authenticate, asyncRoute(controller.checkShippingServiceability))

  return router
}
