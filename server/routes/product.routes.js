import { Router } from 'express'
import { createProductController } from '../controllers/product.controller.js'

function asyncRoute(handler) {
  return (request, response, next) => Promise.resolve(handler(request, response, next)).catch(next)
}

export function createProductRouter({ prisma }) {
  const router = Router()
  const controller = createProductController({ prisma })

  router.get('/categories/:slug/products', asyncRoute(controller.listCategoryProducts))
  router.get('/products/category/:slug', asyncRoute(controller.listCategoryProducts))
  router.get('/products/discovery', asyncRoute((request, response) => controller.listProducts(request, response)))
  router.get('/products', asyncRoute((request, response) => controller.listProducts(request, response)))
  router.get('/products/search', asyncRoute((request, response) => controller.listProducts(request, response)))
  router.get('/products/featured', asyncRoute((request, response) => controller.listProducts(request, response, 'featured')))
  router.get('/products/trending', asyncRoute((request, response) => controller.listProducts(request, response, 'trending')))
  router.get('/products/new-arrivals', asyncRoute((request, response) => controller.listProducts(request, response, 'new')))
  router.get('/products/new', asyncRoute((request, response) => controller.listProducts(request, response, 'new')))
  router.get('/products/:slug/related', asyncRoute(controller.getRelatedProducts))
  router.get('/products/:slug', asyncRoute(controller.getProduct))

  return router
}
