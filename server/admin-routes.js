import { Router } from 'express'
import { createAdaptiveMediaStorage } from './media-storage.js'
import { createAdminStoreRouter } from './routes/admin-store.routes.js'
import { createAdminReviewRouter } from './routes/admin-review.routes.js'
import { createAdminCouponRouter } from './routes/admin-coupon.routes.js'
import { createAdminCategoryRouter } from './routes/admin-category.routes.js'
import { createAdminAnalyticsRouter } from './routes/admin-analytics.routes.js'
import { createAdminCustomerRouter } from './routes/admin-customer.routes.js'
import { createAdminRemainingController } from './controllers/admin-remaining.controller.js'
import { createAdminAccountRouter } from './routes/admin-account.routes.js'
import { createAdminShippingRouter } from './routes/admin-shipping.routes.js'
import { createAdminPaymentOperationsRouter } from './routes/admin-payment-operations.routes.js'
import { createAdminProductTaxonomyRouter } from './routes/admin-product-taxonomy.routes.js'
import { createAdminMediaRouter } from './routes/admin-media.routes.js'
import { createAdminInventoryRouter } from './routes/admin-inventory.routes.js'
import { createAdminOrderManagementRouter } from './routes/admin-order-management.routes.js'
import { createAdminSearchRouter } from './routes/admin-search.routes.js'
import { canSearchMarketplaceEntities } from './middleware/marketplace.js'

function containsInlineImageData(value) {
  const pending = [value]
  while (pending.length) {
    const current = pending.pop()
    if (typeof current === 'string' && /^data:image\/(?:jpeg|png|webp);base64,/i.test(current)) return true
    if (current && typeof current === 'object') {
      for (const child of Object.values(current)) pending.push(child)
    }
  }
  return false
}

export function createAdminRouter({ prisma, mediaStorage = createAdaptiveMediaStorage() }) {
  const router = Router()
  router.use((request, _response, next) => {
    if (!['POST', 'PUT', 'PATCH'].includes(request.method)
      || !containsInlineImageData(request.body)
      || mediaStorage.getStatus().uploadAvailable === true) {
      return next()
    }
    next(Object.assign(new Error('Persistent media storage is unavailable. Media uploads are disabled.'), { status: 503 }))
  })

  router.use(createAdminStoreRouter({ prisma, mediaStorage }))
  router.use(createAdminReviewRouter({ prisma }))
  router.use(createAdminCouponRouter({ prisma }))
  router.use(createAdminCategoryRouter({ prisma }))
  router.use(createAdminAnalyticsRouter({ prisma }))
  router.use(createAdminCustomerRouter({ prisma }))
  router.use(createAdminSearchRouter({
    prisma,
    canSearchMarketplace: (request) => canSearchMarketplaceEntities(prisma, request.user.id),
  }))

  const handlers = createAdminRemainingController({ prisma, mediaStorage })
  router.use(createAdminAccountRouter({ handlers }))
  router.use(createAdminShippingRouter({ handlers, prisma }))
  router.use(createAdminPaymentOperationsRouter({ handlers }))
  router.use(createAdminProductTaxonomyRouter({ handlers }))
  router.use(createAdminMediaRouter({ handlers }))
  router.use(createAdminInventoryRouter({ handlers }))
  router.use(createAdminOrderManagementRouter({ handlers }))
  return router
}
