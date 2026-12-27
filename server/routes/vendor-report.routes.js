import { Router } from 'express'
import { createVendorReportController } from '../controllers/vendor-report.controller.js'

function asyncRoute(handler) {
  return (request, response, next) => Promise.resolve(handler(request, response, next)).catch(next)
}

export function createVendorReportRouter({ prisma, authenticate, authorizeVendor }) {
  const router = Router()
  const controller = createVendorReportController({ prisma })
  router.use(authenticate, authorizeVendor)
  router.get('/sales', asyncRoute(controller.getSalesReport))
  return router
}
