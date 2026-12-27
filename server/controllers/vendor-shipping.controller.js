import { z } from 'zod'
import { serializeShippingPolicy, shippingPolicyRulesSchema } from '../shipping-policy.js'

const updateVendorShippingSchema = z.object({
  rules: shippingPolicyRulesSchema,
}).strict().superRefine(({ rules }, context) => {
  const defaultRule = rules.find((rule) => rule.regionCode === 'IN:*')
  if (!defaultRule || defaultRule.standardFee === null || defaultRule.expressFee === null) {
    context.addIssue({
      code: 'custom',
      path: ['rules'],
      message: 'Configure standard and express fees in the IN:* default rule before saving.',
    })
  }
})

function policyData(input) {
  return input.rules.map((rule) => ({
    regionCode: rule.regionCode,
    freeShippingThreshold: rule.freeShippingThreshold,
    standardFee: rule.standardFee,
    expressFee: rule.expressFee,
  }))
}

export function createVendorShippingController({ prisma }) {
  return {
    getSettings: async (request, response) => {
      const policy = await prisma.shippingPolicy.findFirst({
        where: {
          policyKey: `VENDOR:${request.vendorId}`,
          vendorId: request.vendorId,
          status: 'ACTIVE',
          effectiveAt: { lte: new Date() },
        },
        include: { rules: true },
        orderBy: [{ effectiveAt: 'desc' }, { version: 'desc' }],
      })
      response.json({ data: { policy: policy ? serializeShippingPolicy(policy) : null } })
    },

    updateSettings: async (request, response) => {
      const input = updateVendorShippingSchema.parse(request.body)
      const vendor = await prisma.vendor.findFirst({
        where: { id: request.vendorId, status: 'ACTIVE' },
        select: { id: true },
      })
      if (!vendor) return response.status(404).json({ error: { message: 'Vendor profile not found.' } })

      const policy = await prisma.$transaction(async (tx) => {
        const policyKey = `VENDOR:${vendor.id}`
        const latest = await tx.shippingPolicy.findFirst({
          where: { policyKey, vendorId: vendor.id },
          select: { version: true },
          orderBy: { version: 'desc' },
        })
        const version = (latest?.version || 0) + 1
        await tx.shippingPolicy.updateMany({
          where: { policyKey, vendorId: vendor.id, status: 'ACTIVE' },
          data: { status: 'SUPERSEDED' },
        })
        const created = await tx.shippingPolicy.create({
          data: {
            policyKey,
            version,
            status: 'ACTIVE',
            vendorId: vendor.id,
            createdByUserId: request.user.id,
            source: 'VENDOR',
            effectiveAt: new Date(),
            rules: { create: policyData(input) },
          },
          include: { rules: true },
        })
        await tx.marketplaceAuditLog.create({
          data: {
            actorUserId: request.user.id,
            actorUserIdSnapshot: request.user.id,
            action: 'vendor.shipping_policy.updated',
            targetType: 'ShippingPolicy',
            targetId: created.id,
            vendorId: vendor.id,
            outcome: 'success',
            safeChangeEvidence: { version, ruleCount: input.rules.length },
          },
        })
        return created
      }, { isolationLevel: 'Serializable' })

      response.json({ data: { policy: serializeShippingPolicy(policy) } })
    },
  }
}
