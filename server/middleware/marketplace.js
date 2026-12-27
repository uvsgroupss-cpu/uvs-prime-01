const MARKETPLACE_ADMIN_REVIEW = 'MARKETPLACE_ADMIN_REVIEW'
const MARKETPLACE_FINANCE_ADMIN = 'MARKETPLACE_FINANCE_ADMIN'
const MARKETPLACE_PAYOUT_POLICY_ADMIN = 'MARKETPLACE_PAYOUT_POLICY_ADMIN'
const MARKETPLACE_PAYOUT_RECONCILER = 'MARKETPLACE_PAYOUT_RECONCILER'

async function loadActiveGlobalMarketplaceGrants(prisma, userId) {
  const activeGlobalGrant = {
    subjectUserId: userId,
    scopeVendorId: null,
    revokedAt: null,
    grantedAt: { lte: new Date() },
  }
  const [review, finance, policy, reconciliation] = await Promise.all([
    prisma.marketplacePermissionGrant.findFirst({
      where: { ...activeGlobalGrant, permission: MARKETPLACE_ADMIN_REVIEW },
      select: { id: true },
    }),
    prisma.marketplacePermissionGrant.findFirst({
      where: { ...activeGlobalGrant, permission: MARKETPLACE_FINANCE_ADMIN },
      select: { id: true },
    }),
    prisma.marketplacePermissionGrant.findFirst({
      where: { ...activeGlobalGrant, permission: MARKETPLACE_PAYOUT_POLICY_ADMIN },
      select: { id: true },
    }),
    prisma.marketplacePermissionGrant.findFirst({
      where: { ...activeGlobalGrant, permission: MARKETPLACE_PAYOUT_RECONCILER },
      select: { id: true },
    }),
  ])
  const count = [review, finance, policy, reconciliation].filter(Boolean).length
  return {
    review: Boolean(review),
    finance: Boolean(finance),
    policy: Boolean(policy),
    reconciliation: Boolean(reconciliation),
    count,
  }
}

export async function canSearchMarketplaceEntities(prisma, userId) {
  const grants = await loadActiveGlobalMarketplaceGrants(prisma, userId)
  return grants.count === 1 && (grants.review || grants.finance || grants.reconciliation)
}

function requireMarketplaceAdmin(request, message = 'Marketplace administrator access is required.') {
  if (!request.user?.id) {
    const error = new Error('Sign in to continue.')
    error.status = 401
    throw error
  }
  if (request.user.role !== 'admin') {
    const error = new Error(message)
    error.status = 403
    throw error
  }
}

function forbidden(message) {
  const error = new Error(message)
  error.status = 403
  return error
}

export function createMarketplacePayoutPolicyAuthorization(prisma) {
  return async function authorizePayoutPolicy(request, _response, next) {
    try {
      requireMarketplaceAdmin(request, 'Marketplace owner permission is required.')
      const grants = await loadActiveGlobalMarketplaceGrants(prisma, request.user.id)
      if (!grants.policy || grants.count !== 1) {
        throw forbidden('Marketplace payout policy permission is required.')
      }
      next()
    } catch (error) {
      next(error)
    }
  }
}

export function createMarketplacePayoutReconciliationAuthorization(prisma) {
  return async function authorizePayoutReconciliation(request, _response, next) {
    try {
      requireMarketplaceAdmin(request, 'Independent marketplace reconciliation permission is required.')
      const grants = await loadActiveGlobalMarketplaceGrants(prisma, request.user.id)
      if (!grants.reconciliation || grants.count !== 1) {
        throw forbidden('Independent payout reconciliation permission is required.')
      }
      request.marketplacePayoutPermissions = {
        ...(request.marketplacePayoutPermissions || {}),
        canReconcile: true,
      }
      next()
    } catch (error) {
      next(error)
    }
  }
}

export function createMarketplaceReviewAuthorization(prisma) {
  return async function authorizeReview(request, _response, next) {
    try {
      requireMarketplaceAdmin(request)
      const grants = await loadActiveGlobalMarketplaceGrants(prisma, request.user.id)
      if (!grants.review) {
        throw forbidden('Marketplace review permission is required.')
      }
      if (grants.count !== 1) {
        throw forbidden('Marketplace review, finance, policy, and reconciliation permissions must be assigned to different users.')
      }
      next()
    } catch (error) {
      next(error)
    }
  }
}

export function createMarketplacePayoutReadAuthorization(prisma) {
  return async function authorizePayoutRead(request, _response, next) {
    try {
      requireMarketplaceAdmin(request)
      const grants = await loadActiveGlobalMarketplaceGrants(prisma, request.user.id)
      if (grants.count > 1) {
        throw forbidden('Marketplace review, finance, policy, and reconciliation permissions must be assigned to different users.')
      }
      if (!grants.review && !grants.finance && !grants.reconciliation) {
        throw forbidden('Marketplace payout read permission is required.')
      }
      request.marketplacePayoutPermissions = {
        canPrepare: grants.finance,
        canApprove: grants.review,
        canRecord: grants.finance,
        canReconcile: grants.reconciliation,
      }
      next()
    } catch (error) {
      next(error)
    }
  }
}

export function createMarketplaceFinanceAuthorization(prisma) {
  return async function authorizeFinance(request, _response, next) {
    try {
      requireMarketplaceAdmin(request)
      const grants = await loadActiveGlobalMarketplaceGrants(prisma, request.user.id)
      if (!grants.finance) {
        throw forbidden('Marketplace finance permission is required.')
      }
      if (grants.count !== 1) {
        throw forbidden('Marketplace review, finance, policy, and reconciliation permissions must be assigned to different users.')
      }
      next()
    } catch (error) {
      next(error)
    }
  }
}
