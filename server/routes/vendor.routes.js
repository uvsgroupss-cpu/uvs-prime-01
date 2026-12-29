import { Router } from 'express'
import { createVendorController } from '../controllers/vendor.controller.js'
import { createVendorDashboardController } from '../controllers/vendor-dashboard.controller.js'

function asyncRoute(handler) {
  return (request, response, next) => Promise.resolve(handler(request, response, next)).catch(next)
}

export function createVendorApplicationRouter({ prisma, authenticate }) {
  const router = Router()
  const controller = createVendorController({ prisma })

  router.get('/applications/me', authenticate, asyncRoute(controller.getMyApplication))
  router.post('/applications', authenticate, asyncRoute(controller.submitApplication))
  router.put('/applications/:applicationId/resubmit', authenticate, asyncRoute(controller.resubmitApplication))
  return router
}

export function createVendorDashboardRouter({ prisma, authenticate, authorizeVendor }) {
  const router = Router()
  const controller = createVendorDashboardController({ prisma })
  router.get('/dashboard/summary', authenticate, authorizeVendor, asyncRoute(controller.getSummary))
  return router
}

export function createMarketplaceGovernanceRouter({ prisma, authenticate, authorizeReview }) {
  const router = Router()
  const controller = createVendorController({ prisma })

  router.get('/vendor-applications', authenticate, authorizeReview, asyncRoute(controller.listApplications))
  router.post(
    '/vendor-applications/:applicationId/decision',
    authenticate,
    authorizeReview,
    asyncRoute(controller.reviewApplication),
  )

  return router
}
