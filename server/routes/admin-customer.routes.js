import { Router } from 'express'
import { createAdminCustomerController } from '../controllers/admin-customer.controller.js'

function asyncRoute(handler) {
  return (request, response, next) => Promise.resolve(handler(request, response, next)).catch(next)
}

export function createAdminCustomerRouter({ prisma }) {
  const router = Router()
  const controller = createAdminCustomerController({ prisma })

  router.get('/customers', asyncRoute(controller.listCustomers))
  router.get('/customers/:id', asyncRoute(controller.getCustomer))

  return router
}
