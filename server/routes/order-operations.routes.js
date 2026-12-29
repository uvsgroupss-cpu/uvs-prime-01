import { Router } from 'express'
import { registerOrderOperationRoutes } from '../controllers/order-operations.controller.js'

export function createOrderOperationsRouter({ prisma, authenticate }) {
  const router = Router()
  registerOrderOperationRoutes(router, { prisma, authenticate })
  return router
}
