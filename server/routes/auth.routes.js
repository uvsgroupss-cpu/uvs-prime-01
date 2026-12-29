import { Router } from 'express'
import { clearSessionCookie } from '../auth.js'
import { createAuthController } from '../controllers/auth.controller.js'

function asyncRoute(handler) {
  return (request, response, next) => Promise.resolve(handler(request, response, next)).catch(next)
}

function clearCookieOnLogoutAuthFailure(authenticate) {
  return (request, response, next) => authenticate(request, response, (error) => {
    if (error) clearSessionCookie(response)
    next(error)
  })
}

export function createAuthRouter({ prisma, authenticate }) {
  const router = Router()
  const controller = createAuthController({ prisma })

  router.post('/register', asyncRoute(controller.register))
  router.post('/login', asyncRoute(controller.login))
  router.post('/logout', clearCookieOnLogoutAuthFailure(authenticate), asyncRoute(controller.logout))
  router.get('/me', authenticate, asyncRoute(controller.getProfile))
  router.patch('/me', authenticate, asyncRoute(controller.patchProfile))
  router.put('/me', authenticate, asyncRoute(controller.replaceProfile))

  return router
}
