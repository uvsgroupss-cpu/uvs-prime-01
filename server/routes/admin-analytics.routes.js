import { Router } from 'express'
import { createAdminAnalyticsController } from '../controllers/admin-analytics.controller.js'

function asyncRoute(handler) {
  return (request, response, next) => Promise.resolve(handler(request, response, next)).catch(next)
}

export function createAdminAnalyticsRouter({ prisma }) {
  const router = Router()
  const controller = createAdminAnalyticsController({ prisma })

  router.get('/dashboard', asyncRoute(controller.getDashboard))
  router.get('/analytics', asyncRoute(controller.getAnalytics))
  router.get('/gst-reports.xlsx', asyncRoute(controller.getGstReportWorkbook))
  router.get('/gst-reports', asyncRoute(controller.getGstReport))

  return router
}
