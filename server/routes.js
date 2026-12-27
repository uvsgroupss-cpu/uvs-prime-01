import { Router } from 'express'
import { createAdminMiddleware, createAuthMiddleware } from './auth.js'
import { createAdminRouter } from './admin-routes.js'
import { createAdminProductRouter } from './routes/admin-product.routes.js'
import { createAdminOrderRouter } from './routes/admin-order.routes.js'
import { createCheckoutRouter } from './routes/checkout.routes.js'
import { createCustomerRouter } from './routes/customer.routes.js'
import { createOrderOperationsRouter } from './routes/order-operations.routes.js'
import { createStoreRouter } from './routes/store.routes.js'
import { createChatRouter } from './routes/chat.routes.js'
import { createSupplementaryAuthRouter } from './auth-routes.js'
import { createAuthRouter } from './routes/auth.routes.js'
import { createProductRouter } from './routes/product.routes.js'
import { createOrderRouter } from './routes/order.routes.js'
import {
  createMarketplaceFinanceAuthorization,
  createMarketplacePayoutReadAuthorization,
  createMarketplaceReviewAuthorization,
  createMarketplacePayoutPolicyAuthorization,
  createMarketplacePayoutReconciliationAuthorization,
} from './middleware/marketplace.js'
import { createVendorAuthorization } from './middleware/vendor.js'
import {
  createMarketplaceGovernanceRouter,
  createVendorApplicationRouter,
  createVendorDashboardRouter,
} from './routes/vendor.routes.js'
import { createVendorProductRouter } from './routes/vendor-product.routes.js'
import { createVendorInventoryRouter } from './routes/vendor-inventory.routes.js'
import { createVendorProfileRouter } from './routes/vendor-profile.routes.js'
import { createVendorReportRouter } from './routes/vendor-report.routes.js'
import { createVendorOrderRouter } from './routes/vendor-order.routes.js'
import { createVendorShippingRouter } from './routes/vendor-shipping.routes.js'
import { createFinanceRouter } from './routes/finance.routes.js'
import { calculateTotals, cartSubtotal, createPaymentAttempt, paymentPayload } from './controllers/order.controller.js'
import { prisma } from './db.js'

const router = Router()
const authenticate = createAuthMiddleware(prisma)
const authorizeMarketplaceReview = createMarketplaceReviewAuthorization(prisma)
const authorizeMarketplacePayoutRead = createMarketplacePayoutReadAuthorization(prisma)
const authorizeMarketplaceFinance = createMarketplaceFinanceAuthorization(prisma)
const authorizeMarketplacePayoutPolicy = createMarketplacePayoutPolicyAuthorization(prisma)
const authorizeMarketplacePayoutReconciliation = createMarketplacePayoutReconciliationAuthorization(prisma)
const authorizeVendor = createVendorAuthorization(prisma)
const adminRouter = Router()
adminRouter.use(authenticate, createAdminMiddleware())
adminRouter.use(createAdminRouter({ prisma }))
adminRouter.use(createAdminProductRouter({ prisma }))
adminRouter.use(createAdminOrderRouter({ prisma }))
router.use('/admin', adminRouter)
router.use('/auth', createAuthRouter({ prisma, authenticate }))
router.use('/auth', createSupplementaryAuthRouter({ prisma, authenticate }))
router.use(createProductRouter({ prisma }))
router.use(createOrderRouter({ prisma, authenticate }))
router.use(createCustomerRouter({ prisma, authenticate }))
router.use(createStoreRouter({ prisma, authenticate }))
router.use(createChatRouter({ prisma }))
router.use(createCheckoutRouter({ prisma, authenticate }))
router.use('/vendor/products', createVendorProductRouter({ prisma, authenticate, authorizeVendor }))
router.use('/vendor/inventory', createVendorInventoryRouter({ prisma, authenticate, authorizeVendor }))
router.use('/vendor/profile', createVendorProfileRouter({ prisma, authenticate, authorizeVendor }))
router.use('/vendor/reports', createVendorReportRouter({ prisma, authenticate, authorizeVendor }))
router.use('/vendor/orders', createVendorOrderRouter({ prisma, authenticate, authorizeVendor }))
router.use('/vendor/shipping', createVendorShippingRouter({ prisma, authenticate, authorizeVendor }))
router.use('/vendor', createVendorDashboardRouter({ prisma, authenticate, authorizeVendor }))
router.use('/vendor', createVendorApplicationRouter({ prisma, authenticate }))
router.use('/marketplace', createMarketplaceGovernanceRouter({
  prisma,
  authenticate,
  authorizeReview: authorizeMarketplaceReview,
}))
router.use(createFinanceRouter({
  prisma,
  authenticate,
  authorizeVendor,
  authorizePayoutRead: authorizeMarketplacePayoutRead,
  authorizeFinance: authorizeMarketplaceFinance,
  authorizeReview: authorizeMarketplaceReview,
  authorizePayoutPolicy: authorizeMarketplacePayoutPolicy,
  authorizePayoutReconciliation: authorizeMarketplacePayoutReconciliation,
}))

function slugify(value) {
  return value.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '')
}

router.use(createOrderOperationsRouter({ prisma, authenticate }))

export { router, slugify, calculateTotals, cartSubtotal, createPaymentAttempt, paymentPayload }
