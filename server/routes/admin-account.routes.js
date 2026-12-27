import { Router } from 'express'

export function createAdminAccountRouter({ handlers }) {
  const router = Router()
  router.get('/me', handlers['GET /me'])

  return router
}
