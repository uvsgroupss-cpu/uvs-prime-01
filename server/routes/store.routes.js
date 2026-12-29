import { Router } from 'express'
import { createStoreController } from '../controllers/store.controller.js'

function asyncRoute(handler) {
  return (request, response, next) => Promise.resolve(handler(request, response, next)).catch(next)
}

export function createStoreRouter({ prisma, authenticate }) {
  const router = Router()
  const controller = createStoreController({ prisma })

  router.get('/storefront/brand', asyncRoute(controller.getBrand))
  router.get('/site-content', asyncRoute(controller.getSiteContent))
  router.get('/storefront/hero', asyncRoute(controller.getHeroSlides))
  router.get('/categories', asyncRoute(controller.listCategories))
  router.get('/products/:slug/reviews', asyncRoute(controller.listProductReviews))
  router.post('/products/:slug/reviews', authenticate, asyncRoute(controller.createProductReview))

  return router
}
