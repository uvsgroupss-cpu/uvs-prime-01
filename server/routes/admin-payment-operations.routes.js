import { Router } from 'express'

export function createAdminPaymentOperationsRouter({ handlers }) {
  const router = Router()
  router.get('/email-outcome-review', handlers['GET /email-outcome-review'])
  router.get('/outbox-manual-review', handlers['GET /outbox-manual-review'])
  router.get('/payment-reconciliation', handlers['GET /payment-reconciliation'])
  router.get('/payment-reconciliation/attempts/:id/test-order', handlers['GET /payment-reconciliation/attempts/:id/test-order'])
  router.post('/payment-reconciliation/attempts/:id/attach-provider-order', handlers['POST /payment-reconciliation/attempts/:id/attach-provider-order'])
  router.post('/payment-reconciliation/webhooks/:id/reprocess', handlers['POST /payment-reconciliation/webhooks/:id/reprocess'])
  router.get('/payments', handlers['GET /payments'])

  return router
}
