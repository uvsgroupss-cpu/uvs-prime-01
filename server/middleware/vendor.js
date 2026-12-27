function authorizationError(message, status) {
  const error = new Error(message)
  error.status = status
  return error
}

export function createVendorAuthorization(prisma) {
  return async function authorizeVendor(request, _response, next) {
    try {
      if (!request.user?.id) {
        throw authorizationError('Sign in to access vendor products.', 401)
      }
      if (request.user.role === 'admin') {
        throw authorizationError('Administrator accounts cannot access vendor workspaces.', 403)
      }

      const memberships = await prisma.vendorMembership.findMany({
        where: {
          userId: request.user.id,
          role: 'OWNER',
          status: 'ACTIVE',
          revokedAt: null,
          vendor: { is: { status: 'ACTIVE' } },
        },
        select: { vendorId: true },
        take: 2,
      })
      if (!memberships.length) {
        throw authorizationError('An active vendor owner membership is required.', 403)
      }
      if (memberships.length !== 1) {
        throw authorizationError('A single active vendor membership must be established before access.', 403)
      }

      request.vendorId = memberships[0].vendorId
      next()
    } catch (error) {
      next(error)
    }
  }
}
