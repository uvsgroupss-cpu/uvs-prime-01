import { z } from 'zod'

const HOURS_PER_DAY = 24
const MAX_WAITING_PERIOD_DAYS = Math.floor(2_147_483_647 / HOURS_PER_DAY)

const createPolicySchema = z.object({
  waitingPeriodDays: z.number().int().min(0).max(MAX_WAITING_PERIOD_DAYS),
  effectiveAt: z.string().trim().min(1).max(40).refine(
    (value) => Number.isFinite(Date.parse(value)) && /(?:Z|[+-]\d{2}:\d{2})$/i.test(value),
    'Provide an ISO effective date with a timezone.',
  ),
}).strict()

function requestError(message, status) {
  const error = new Error(message)
  error.status = status
  return error
}

function policyData(policy) {
  return {
    id: policy.id,
    policyKey: policy.policyKey,
    version: policy.version,
    waitingPeriodHours: policy.waitingPeriodHours,
    effectiveAt: policy.effectiveAt,
    createdByUserId: policy.createdByUserId || null,
    createdAt: policy.createdAt,
  }
}

function mapTransactionError(error) {
  if (error?.code === 'P2002' || error?.code === 'P2034') {
    throw requestError('The payout policy changed concurrently. Refresh and retry.', 409)
  }
  throw error
}

export function createPayoutPolicyController({ prisma }) {
  return {
    listPolicies: async (_request, response) => {
      const now = new Date()
      const policies = await prisma.vendorPayoutPolicy.findMany({
        where: { policyKey: 'GLOBAL' },
        orderBy: [{ effectiveAt: 'desc' }, { version: 'desc' }],
        take: 100,
        select: {
          id: true,
          policyKey: true,
          version: true,
          waitingPeriodHours: true,
          effectiveAt: true,
          createdByUserId: true,
          createdAt: true,
        },
      })
      const current = policies.find((policy) => policy.effectiveAt <= now) || null
      response.json({
        data: {
          current: current ? policyData(current) : null,
          items: policies.map(policyData),
        },
      })
    },

    createPolicy: async (request, response) => {
      const input = createPolicySchema.parse(request.body)
      const effectiveAt = new Date(input.effectiveAt)
      const now = new Date()
      if (effectiveAt <= now) {
        throw requestError('A payout policy must take effect in the future.', 400)
      }

      try {
        const policy = await prisma.$transaction(async (tx) => {
          const latest = await tx.vendorPayoutPolicy.findFirst({
            where: { policyKey: 'GLOBAL' },
            orderBy: [{ version: 'desc' }],
            select: { version: true, effectiveAt: true },
          })
          if (latest && effectiveAt <= latest.effectiveAt) {
            throw requestError('The effective date must be later than every existing policy.', 409)
          }

          const created = await tx.vendorPayoutPolicy.create({
            data: {
              policyKey: 'GLOBAL',
              version: (latest?.version || 0) + 1,
              waitingPeriodHours: input.waitingPeriodDays * HOURS_PER_DAY,
              effectiveAt,
              createdByUserId: request.user.id,
            },
            select: {
              id: true,
              policyKey: true,
              version: true,
              waitingPeriodHours: true,
              effectiveAt: true,
              createdByUserId: true,
              createdAt: true,
            },
          })
          await tx.marketplaceAuditLog.create({
            data: {
              actorUserId: request.user.id,
              actorUserIdSnapshot: request.user.id,
              action: 'vendor_payout_policy.created',
              targetType: 'VendorPayoutPolicy',
              targetId: created.id,
              outcome: 'success',
              safeChangeEvidence: {
                version: created.version,
                waitingPeriodHours: created.waitingPeriodHours,
                effectiveAt: created.effectiveAt.toISOString(),
              },
            },
          })
          return created
        }, { isolationLevel: 'Serializable' })
        response.status(201).json({ data: policyData(policy) })
      } catch (error) {
        mapTransactionError(error)
      }
    },
  }
}
