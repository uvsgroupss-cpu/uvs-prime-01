import { Router } from 'express'
import { createAdminReviewController } from '../controllers/admin-review.controller.js'

function asyncRoute(handler) {
  return (request, response, next) => Promise.resolve(handler(request, response, next)).catch(next)
}

export function createAdminReviewRouter({ prisma }) {
  const router = Router()
  const controller = createAdminReviewController({ prisma })

  router.get('/reviews/products', asyncRoute(controller.listProducts))
  router.get('/reviews', asyncRoute(controller.listReviews))
  router.get('/reviews/:id', asyncRoute(controller.getReview))
  router.patch('/reviews/:id/status', asyncRoute(controller.updateReviewStatus))

  return router
}
