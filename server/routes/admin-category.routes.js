import { Router } from 'express'
import { createAdminCategoryController } from '../controllers/admin-category.controller.js'

function asyncRoute(handler) {
  return (request, response, next) => Promise.resolve(handler(request, response, next)).catch(next)
}

export function createAdminCategoryRouter({ prisma }) {
  const router = Router()
  const controller = createAdminCategoryController({ prisma })

  router.get('/products/categories', asyncRoute(controller.listProductCategories))
  router.get('/categories', asyncRoute(controller.listCategories))
  router.get('/categories/options', asyncRoute(controller.listCategoryOptions))
  router.get('/categories/:id', asyncRoute(controller.getCategory))
  router.post('/categories', asyncRoute(controller.createCategory))
  router.patch('/categories/:id', asyncRoute(controller.updateCategory))
  router.delete('/categories/:id', asyncRoute(controller.deactivateCategory))

  return router
}
