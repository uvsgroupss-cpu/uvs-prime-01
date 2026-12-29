import { Router } from 'express'
import { createAdminCouponController } from '../controllers/admin-coupon.controller.js'

function asyncRoute(handler) {
  return (request, response, next) => Promise.resolve(handler(request, response, next)).catch(next)
}

export function createAdminCouponRouter({ prisma }) {
  const router = Router()
  const controller = createAdminCouponController({ prisma })

  router.get('/coupons', asyncRoute(controller.listCoupons))
  router.post('/coupons', asyncRoute(controller.createCoupon))
  router.get('/coupons/:id', asyncRoute(controller.getCoupon))
  router.patch('/coupons/:id', asyncRoute(controller.updateCoupon))
  router.delete('/coupons/:id', asyncRoute(controller.deactivateCoupon))

  return router
}
