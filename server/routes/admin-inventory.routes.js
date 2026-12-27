import { Router } from 'express'

export function createAdminInventoryRouter({ handlers }) {
  const router = Router()
  router.get('/inventory', handlers['GET /inventory'])
  router.get('/inventory/:productId', handlers['GET /inventory/:productId'])
  router.get('/inventory-movements', handlers['GET /inventory-movements'])
  router.patch('/inventory/:productId', handlers['PATCH /inventory/:productId'])

  return router
}
