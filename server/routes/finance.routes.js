import { Router } from 'express'
import { createFinanceController } from '../controllers/finance.controller.js'
import { createPayoutPolicyController } from '../controllers/payout-policy.controller.js'

function asyncRoute(handler) {
  return (request, response, next) => Promise.resolve(handler(request, response, next)).catch(next)
}

export function createFinanceRouter({
  prisma,
  authenticate,
  authorizeVendor,
  authorizePayoutRead,
  authorizeFinance,
  authorizeReview,
  authorizePayoutPolicy,
  authorizePayoutReconciliation,
}) {
  const router = Router()
  const controller = createFinanceController({ prisma })
  const payoutPolicyController = createPayoutPolicyController({ prisma })

  router.get(
    '/marketplace/finance/payout-policy',
    authenticate,
    authorizePayoutPolicy,
    asyncRoute(payoutPolicyController.listPolicies),
  )
  router.post(
    '/marketplace/finance/payout-policy',
    authenticate,
    authorizePayoutPolicy,
    asyncRoute(payoutPolicyController.createPolicy),
  )

  router.get(
    '/vendor/finance/earnings',
    authenticate,
    authorizeVendor,
    asyncRoute(controller.getVendorEarnings),
  )
  router.get(
    '/marketplace/finance/payouts',
    authenticate,
    authorizePayoutRead,
    asyncRoute(controller.listMarketplacePayouts),
  )
  router.get(
    '/marketplace/finance/payout-batches',
    authenticate,
    authorizePayoutRead,
    asyncRoute(controller.listPayoutBatches),
  )
  router.post(
    '/marketplace/finance/payouts/:vendorId/prepare',
    authenticate,
    authorizeFinance,
    asyncRoute(controller.prepareVendorPayout),
  )
  router.post(
    '/marketplace/finance/payout-batches/:payoutId/approve',
    authenticate,
    authorizeReview,
    asyncRoute(controller.approveVendorPayout),
  )
  router.post(
    '/marketplace/finance/payout-batches/:payoutId/reconcile',
    authenticate,
    authorizePayoutReconciliation,
    asyncRoute(controller.reconcileVendorPayout),
  )
  router.post(
    '/marketplace/finance/payout-batches/:payoutId/record',
    authenticate,
    authorizeFinance,
    asyncRoute(controller.recordVendorPayout),
  )
  router.post(
    '/marketplace/finance/payouts/:vendorId/pay',
    authenticate,
    authorizeFinance,
    asyncRoute(controller.rejectLegacyPayoutWrite),
  )

  return router
}
