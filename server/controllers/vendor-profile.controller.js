import { z } from 'zod'

const profileSchema = z.object({
  displayName: z.string().trim().min(2).max(120),
}).strict()

function requestError(message, status) {
  const error = new Error(message)
  error.status = status
  return error
}

function profileData(vendor) {
  return {
    id: vendor.id,
    displayName: vendor.displayName,
    publicSlug: vendor.publicSlug,
    status: vendor.status,
    kind: vendor.kind,
    createdAt: vendor.createdAt,
  }
}

export function createVendorProfileController({ prisma }) {
  return {
    getProfile: async (request, response) => {
      const vendor = await prisma.vendor.findFirst({
        where: { id: request.vendorId, status: 'ACTIVE' },
        select: {
          id: true,
          displayName: true,
          publicSlug: true,
          status: true,
          kind: true,
          createdAt: true,
        },
      })
      if (!vendor) return response.status(404).json({ error: { message: 'Vendor profile not found.' } })
      response.json({ data: profileData(vendor) })
    },

    updateProfile: async (request, response) => {
      const input = profileSchema.parse(request.body)
      const result = await prisma.$transaction(async (tx) => {
        const vendor = await tx.vendor.findFirst({
          where: { id: request.vendorId, status: 'ACTIVE' },
          select: { id: true, displayName: true },
        })
        if (!vendor) return null
        if (vendor.displayName !== input.displayName) {
          const updated = await tx.vendor.updateMany({
            where: { id: vendor.id, status: 'ACTIVE', displayName: vendor.displayName },
            data: { displayName: input.displayName },
          })
          if (updated.count !== 1) {
            throw requestError('The vendor profile changed while you were editing it. Refresh and try again.', 409)
          }
          await tx.marketplaceAuditLog.create({
            data: {
              actorUserId: request.user.id,
              actorUserIdSnapshot: request.user.id,
              action: 'vendor.profile.updated',
              targetType: 'Vendor',
              targetId: vendor.id,
              vendorId: vendor.id,
              outcome: 'success',
              safeChangeEvidence: {
                displayName: { from: vendor.displayName, to: input.displayName },
              },
            },
          })
        }
        return tx.vendor.findFirst({
          where: { id: vendor.id, status: 'ACTIVE' },
          select: {
            id: true,
            displayName: true,
            publicSlug: true,
            status: true,
            kind: true,
            createdAt: true,
          },
        })
      }, { isolationLevel: 'Serializable' })
      if (!result) return response.status(404).json({ error: { message: 'Vendor profile not found.' } })
      response.json({ data: profileData(result) })
    },
  }
}
