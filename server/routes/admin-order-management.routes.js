import { Router } from 'express'

export function createAdminOrderManagementRouter({ handlers }) {
  const router = Router()
  router.get('/orders/lifecycle-requests', handlers['GET /orders/lifecycle-requests'])
  router.patch('/orders/:id/cancellation-request', handlers['PATCH /orders/:id/cancellation-request'])
  router.post('/orders/:id/cancellation-request/shipment-confirmation', handlers['POST /orders/:id/cancellation-request/shipment-confirmation'])
  router.patch('/orders/:id/return-request', handlers['PATCH /orders/:id/return-request'])
  router.post('/orders/:id/refund-reviews', handlers['POST /orders/:id/refund-reviews'])
  router.patch('/orders/:id/refund-reviews/:refundReviewId', handlers['PATCH /orders/:id/refund-reviews/:refundReviewId'])
  router.get('/orders', handlers['GET /orders'])
  router.get('/orders/:id', handlers['GET /orders/:id'])
  router.get('/orders/:id/invoice', handlers['GET /orders/:id/invoice'])

  return router
}
