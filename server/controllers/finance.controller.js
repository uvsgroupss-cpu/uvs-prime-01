import { z } from 'zod'

const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(100000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
}).strict()

const payoutBatchQuerySchema = paginationQuerySchema.extend({
  status: z.enum(['PENDING', 'APPROVED', 'PAID']).optional(),
}).strict()

const emptyBodySchema = z.object({}).strict()
const manualTransferSchema = z.object({
  referenceNumber: z.string().trim().min(1).max(191),
}).strict()
const manualReconciliationSchema = z.object({
  referenceNumber: z.string().trim().min(1).max(191),
  observedAmount: z.string().trim().regex(/^\d+(?:\.\d{1,2})?$/, 'Enter a non-negative amount with no more than two decimals.'),
  observedOrderCount: z.number().int().min(0).max(2147483647),
}).strict()

function requestError(message, status) {
  const error = new Error(message)
  error.status = status
  return error
}

function amountFromAggregate(aggregate) {
  return Number(aggregate?._sum?.netPayoutAmount || 0)
}

function paidAmountFromAggregate(aggregate) {
  return Number(aggregate?._sum?.amount || 0)
}

function payableOrderWhere(vendorId, now, payoutId = null) {
  return {
    ...(vendorId ? { vendorId } : {}),
    payoutId,
    payoutPolicyId: { not: null },
    status: 'DELIVERED',
    payoutEligibleAt: { lte: now },
    netPayoutAmount: { gt: 0 },
    order: {
      is: {
        status: 'delivered',
        paymentStatus: { in: ['paid', 'remitted'] },
        AND: [
          { OR: [{ returnRequest: { is: null } }, { returnRequest: { is: { status: 'rejected' } } }] },
          { OR: [{ cancellationRequest: { is: null } }, { cancellationRequest: { is: { status: { in: ['rejected', 'shipment_cancellation_failed'] } } } }] },
          { OR: [{ refundReviews: { none: {} } }, { refundReviews: { every: { status: 'rejected' } } }] },
        ],
      },
    },
  }
}

function outstandingOrderWhere(vendorId) {
  return {
    vendorId,
    payoutId: null,
    status: 'DELIVERED',
    payoutPolicyId: { not: null },
    netPayoutAmount: { gt: 0 },
    order: {
      is: {
        status: 'delivered',
        paymentStatus: { in: ['paid', 'remitted'] },
      },
    },
  }
}

function serializePayout(payout) {
  const reconciliation = payout.reconciliations?.[0]
  return {
    id: payout.id,
    vendorId: payout.vendorId,
    vendorName: payout.vendor?.displayName,
    amount: Number(payout.amount),
    status: payout.status,
    referenceNumber: payout.referenceNumber,
    paidAt: payout.paidAt,
    preparedByUserId: payout.preparedByUserId || null,
    preparedAt: payout.preparedAt || null,
    approvedByUserId: payout.approvedByUserId || null,
    approvedAt: payout.approvedAt || null,
    paidByUserId: payout.paidByUserId || null,
    createdAt: payout.createdAt,
    orderCount: payout.orderCount ?? payout._count?.vendorOrders ?? 0,
    reconciliation: reconciliation ? {
      outcome: reconciliation.outcome,
      referenceNumber: reconciliation.referenceNumber,
      observedAmount: Number(reconciliation.observedAmount),
      observedOrderCount: reconciliation.observedOrderCount,
      actorUserId: reconciliation.actorUserId,
      createdAt: reconciliation.createdAt,
    } : null,
  }
}

function userIdFromRequest(request) {
  if (!request.user?.id) throw requestError('Sign in to continue.', 401)
  return request.user.id
}

function centsFromAmount(value) {
  const text = typeof value?.toFixed === 'function' ? value.toFixed(2) : String(value)
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(text)
  if (!match) throw requestError('A payout snapshot has an invalid amount.', 409)
  return BigInt(match[1]) * 100n + BigInt((match[2] || '').padEnd(2, '0') || '0')
}

function amountFromCents(cents) {
  return `${cents / 100n}.${String(cents % 100n).padStart(2, '0')}`
}

function totalSnapshotCents(orders) {
  const total = orders.reduce((sum, order) => {
    if (order.netPayoutAmount === null || order.netPayoutAmount === undefined) {
      throw requestError('A vendor order is missing its immutable payout snapshot.', 409)
    }
    return sum + centsFromAmount(order.netPayoutAmount)
  }, 0n)
  if (total > 9_999_999_999n) {
    throw requestError('The payout exceeds the supported maximum amount.', 409)
  }
  return total
}

function auditPayout(tx, { actorId, action, payout, evidence }) {
  return tx.marketplaceAuditLog.create({
    data: {
      actorUserId: actorId,
      actorUserIdSnapshot: actorId,
      action,
      targetType: 'VendorPayout',
      targetId: payout.id,
      vendorId: payout.vendorId,
      outcome: 'success',
      safeChangeEvidence: evidence,
    },
  })
}

function mapPayoutTransactionError(error) {
  if (error?.code === 'P2034') {
    throw requestError('The payout changed concurrently. Refresh and retry.', 409)
  }
  if (error?.code === 'P2002') {
    throw requestError('The payout reference or allocation already exists.', 409)
  }
  throw error
}

function batchActionsFor(request, payout) {
  const permissions = request.marketplacePayoutPermissions || {}
  const actorId = request.user?.id
  const reconciliation = payout.reconciliations?.[0]
  return {
    canApprove: Boolean(
      permissions.canApprove
      && payout.status === 'PENDING'
      && payout.preparedByUserId
      && payout.preparedByUserId !== actorId
      && reconciliation?.outcome === 'MATCHED'
      && reconciliation.actorUserId !== actorId,
    ),
    canRecord: Boolean(
      permissions.canRecord
      && payout.status === 'APPROVED'
      && payout.preparedByUserId === actorId
      && payout.approvedByUserId !== actorId,
    ),
    canReconcile: Boolean(
      permissions.canReconcile
      && payout.status === 'PENDING'
      && payout.preparedByUserId
      && payout.preparedByUserId !== actorId,
    ),
  }
}

export function createFinanceController({ prisma }) {
  return {
    getVendorEarnings: async (request, response) => {
      const vendorId = request.vendorId
      const now = new Date()
      const [pending, available, paid, payoutHistory] = await Promise.all([
        prisma.vendorOrder.aggregate({
          where: outstandingOrderWhere(vendorId),
          _sum: { netPayoutAmount: true },
          _count: { _all: true },
        }),
        prisma.vendorOrder.aggregate({
          where: payableOrderWhere(vendorId, now),
          _sum: { netPayoutAmount: true },
          _count: { _all: true },
        }),
        prisma.vendorPayout.aggregate({
          where: { vendorId, status: 'PAID' },
          _sum: { amount: true },
        }),
        prisma.vendorPayout.findMany({
          where: { vendorId },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          take: 50,
          select: {
            id: true,
            amount: true,
            status: true,
            referenceNumber: true,
            paidAt: true,
            createdAt: true,
            _count: { select: { vendorOrders: true } },
            reconciliations: {
              take: 1,
              orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
              select: {
                outcome: true,
                referenceNumber: true,
                observedAmount: true,
                observedOrderCount: true,
                actorUserId: true,
                createdAt: true,
              },
            },
          },
        }),
      ])
      response.json({
        data: {
          pendingBalance: amountFromAggregate(pending),
          availableBalance: amountFromAggregate(available),
          paidBalance: paidAmountFromAggregate(paid),
          pendingOrderCount: pending?._count?._all || 0,
          availableOrderCount: available?._count?._all || 0,
          payoutHistory: payoutHistory.map(serializePayout),
        },
      })
    },

    listMarketplacePayouts: async (request, response) => {
      const input = paginationQuerySchema.parse(request.query)
      const now = new Date()
      const vendorFilter = {
        status: 'ACTIVE',
        vendorOrders: { some: outstandingOrderWhereForVendorList() },
      }
      const [vendors, total] = await Promise.all([
        prisma.vendor.findMany({
          where: vendorFilter,
          orderBy: [{ displayName: 'asc' }, { id: 'asc' }],
          skip: (input.page - 1) * input.limit,
          take: input.limit,
          select: { id: true, displayName: true, publicSlug: true },
        }),
        prisma.vendor.count({ where: vendorFilter }),
      ])
      const vendorIds = vendors.map((vendor) => vendor.id)
      const [pendingGroups, availableGroups] = vendorIds.length
        ? await Promise.all([
            prisma.vendorOrder.groupBy({
              by: ['vendorId'],
              where: { vendorId: { in: vendorIds }, ...outstandingOrderWhereForVendorList() },
              _sum: { netPayoutAmount: true },
              _count: { _all: true },
            }),
            prisma.vendorOrder.groupBy({
              by: ['vendorId'],
              where: { vendorId: { in: vendorIds }, ...payableOrderWhere(undefined, now) },
              _sum: { netPayoutAmount: true },
              _count: { _all: true },
            }),
          ])
        : [[], []]
      const pendingByVendor = new Map(pendingGroups.map((group) => [group.vendorId, group]))
      const availableByVendor = new Map(availableGroups.map((group) => [group.vendorId, group]))
      response.json({
        data: {
          permissions: {
            canPrepare: Boolean(request.marketplacePayoutPermissions?.canPrepare),
          },
          items: vendors.map((vendor) => {
            const pending = pendingByVendor.get(vendor.id)
            const available = availableByVendor.get(vendor.id)
            return {
              vendorId: vendor.id,
              displayName: vendor.displayName,
              publicSlug: vendor.publicSlug,
              pendingBalance: Number(pending?._sum?.netPayoutAmount || 0),
              availableBalance: Number(available?._sum?.netPayoutAmount || 0),
              pendingOrderCount: pending?._count?._all || 0,
              availableOrderCount: available?._count?._all || 0,
            }
          }),
          pagination: {
            page: input.page,
            limit: input.limit,
            total,
            pages: Math.ceil(total / input.limit),
          },
        },
      })
    },

    listPayoutBatches: async (request, response) => {
      const input = payoutBatchQuerySchema.parse(request.query)
      const where = input.status ? { status: input.status } : {}
      const [payouts, total] = await Promise.all([
        prisma.vendorPayout.findMany({
          where,
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          skip: (input.page - 1) * input.limit,
          take: input.limit,
          select: {
            id: true,
            vendorId: true,
            vendor: { select: { displayName: true } },
            amount: true,
            status: true,
            referenceNumber: true,
            paidAt: true,
            preparedByUserId: true,
            preparedAt: true,
            approvedByUserId: true,
            approvedAt: true,
            paidByUserId: true,
            createdAt: true,
            _count: { select: { vendorOrders: true } },
            reconciliations: {
              take: 1,
              orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
              select: {
                outcome: true,
                referenceNumber: true,
                observedAmount: true,
                observedOrderCount: true,
                actorUserId: true,
                createdAt: true,
              },
            },
          },
        }),
        prisma.vendorPayout.count({ where }),
      ])
      response.json({
        data: {
          items: payouts.map((payout) => ({
            ...serializePayout(payout),
            actions: batchActionsFor(request, payout),
          })),
          pagination: {
            page: input.page,
            limit: input.limit,
            total,
            pages: Math.ceil(total / input.limit),
          },
        },
      })
    },

    prepareVendorPayout: async (request, response) => {
      emptyBodySchema.parse(request.body || {})
      const vendorId = z.string().trim().min(1).max(191).parse(request.params.vendorId)
      const actorId = userIdFromRequest(request)
      const preparedAt = new Date()

      try {
        const payout = await prisma.$transaction(async (tx) => {
          const vendor = await tx.vendor.findUnique({
            where: { id: vendorId },
            select: { id: true, displayName: true, status: true },
          })
          if (!vendor || vendor.status !== 'ACTIVE') {
            throw requestError('An active vendor was not found.', 404)
          }

          const eligibleOrders = await tx.vendorOrder.findMany({
            where: payableOrderWhere(vendorId, preparedAt),
            select: { id: true, netPayoutAmount: true },
            orderBy: { id: 'asc' },
          })
          if (!eligibleOrders.length) {
            throw requestError('There are no currently eligible vendor orders to prepare.', 409)
          }
          const amountCents = totalSnapshotCents(eligibleOrders)
          if (amountCents <= 0n) {
            throw requestError('The eligible payout amount must be greater than zero.', 409)
          }

          const created = await tx.vendorPayout.create({
            data: {
              vendorId,
              amount: amountFromCents(amountCents),
              status: 'PENDING',
              preparedByUserId: actorId,
              preparedAt,
            },
            select: {
              id: true,
              vendorId: true,
              amount: true,
              status: true,
              preparedByUserId: true,
              preparedAt: true,
              createdAt: true,
            },
          })
          const allocation = await tx.vendorOrder.updateMany({
            where: {
              ...payableOrderWhere(vendorId, preparedAt),
              id: { in: eligibleOrders.map((order) => order.id) },
            },
            data: { payoutId: created.id },
          })
          if (allocation.count !== eligibleOrders.length) {
            throw requestError('Eligible orders changed while the payout was being prepared.', 409)
          }

          await auditPayout(tx, {
            actorId,
            action: 'vendor_payout.prepared',
            payout: created,
            evidence: { amount: amountFromCents(amountCents), orderCount: eligibleOrders.length },
          })
          return {
            ...created,
            vendor,
            orderCount: eligibleOrders.length,
          }
        }, { isolationLevel: 'Serializable' })

        response.status(201).json({ data: serializePayout(payout) })
      } catch (error) {
        mapPayoutTransactionError(error)
      }
    },

    approveVendorPayout: async (request, response) => {
      emptyBodySchema.parse(request.body || {})
      const payoutId = z.string().trim().min(1).max(191).parse(request.params.payoutId)
      const actorId = userIdFromRequest(request)
      const approvedAt = new Date()

      try {
        const payout = await prisma.$transaction(async (tx) => {
          const current = await tx.vendorPayout.findUnique({
            where: { id: payoutId },
            select: {
              id: true,
              vendorId: true,
              amount: true,
              status: true,
              preparedByUserId: true,
              preparedAt: true,
              approvedByUserId: true,
              approvedAt: true,
              paidByUserId: true,
              referenceNumber: true,
              paidAt: true,
              createdAt: true,
              vendor: { select: { displayName: true } },
            },
          })
          if (!current) throw requestError('Vendor payout was not found.', 404)
          if (current.status !== 'PENDING' || !current.preparedByUserId) {
            throw requestError('This payout is not awaiting approval.', 409)
          }
          if (current.preparedByUserId === actorId) {
            throw requestError('The payout preparer cannot approve the same payout.', 403)
          }

          const [linkedCount, eligibleOrders] = await Promise.all([
            tx.vendorOrder.count({ where: { payoutId, vendorId: current.vendorId } }),
            tx.vendorOrder.findMany({
              where: payableOrderWhere(current.vendorId, approvedAt, payoutId),
              select: { id: true, netPayoutAmount: true },
            }),
          ])
          const reconciliation = await tx.vendorPayoutReconciliation.findFirst({
            where: { payoutId },
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
            select: { actorUserId: true, outcome: true },
          })
          if (!reconciliation || reconciliation.outcome !== 'MATCHED'
            || reconciliation.actorUserId === current.preparedByUserId
            || reconciliation.actorUserId === actorId) {
            throw requestError('An independent manual reconciliation is required before approval.', 409)
          }
          const amountCents = totalSnapshotCents(eligibleOrders)
          if (!linkedCount || linkedCount !== eligibleOrders.length
            || amountCents !== centsFromAmount(current.amount)) {
            throw requestError('The payout allocation is no longer fully eligible or does not match its snapshots.', 409)
          }

          const claimed = await tx.vendorPayout.updateMany({
            where: {
              id: payoutId,
              status: 'PENDING',
              preparedByUserId: current.preparedByUserId,
              approvedByUserId: null,
            },
            data: {
              status: 'APPROVED',
              approvedByUserId: actorId,
              approvedAt,
            },
          })
          if (claimed.count !== 1) {
            throw requestError('This payout changed while it was being approved.', 409)
          }

          await auditPayout(tx, {
            actorId,
            action: 'vendor_payout.approved',
            payout: current,
            evidence: { amount: amountFromCents(amountCents), orderCount: linkedCount },
          })
          return {
            ...current,
            status: 'APPROVED',
            approvedByUserId: actorId,
            approvedAt,
            orderCount: linkedCount,
          }
        }, { isolationLevel: 'Serializable' })

        response.json({ data: serializePayout(payout) })
      } catch (error) {
        mapPayoutTransactionError(error)
      }
    },

    recordVendorPayout: async (request, response) => {
      const input = manualTransferSchema.parse(request.body)
      const payoutId = z.string().trim().min(1).max(191).parse(request.params.payoutId)
      const actorId = userIdFromRequest(request)
      const paidAt = new Date()

      try {
        const payout = await prisma.$transaction(async (tx) => {
          const current = await tx.vendorPayout.findUnique({
            where: { id: payoutId },
            select: {
              id: true,
              vendorId: true,
              amount: true,
              status: true,
              preparedByUserId: true,
              preparedAt: true,
              approvedByUserId: true,
              approvedAt: true,
              paidByUserId: true,
              referenceNumber: true,
              paidAt: true,
              createdAt: true,
              vendor: { select: { displayName: true } },
            },
          })
          if (!current) throw requestError('Vendor payout was not found.', 404)
          if (current.status !== 'APPROVED') {
            throw requestError('Only an approved payout can be recorded as paid.', 409)
          }
          if (current.preparedByUserId !== actorId || current.approvedByUserId === actorId) {
            throw requestError('Only the preparing finance executor may record payment, and not as its approver.', 403)
          }

          const linkedOrders = await tx.vendorOrder.findMany({
            where: { payoutId, vendorId: current.vendorId },
            select: { id: true, netPayoutAmount: true },
          })
          const reconciliation = await tx.vendorPayoutReconciliation.findFirst({
            where: { payoutId },
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
            select: { actorUserId: true, outcome: true },
          })
          if (!reconciliation || reconciliation.outcome !== 'MATCHED'
            || reconciliation.actorUserId === current.preparedByUserId
            || reconciliation.actorUserId === current.approvedByUserId) {
            throw requestError('An independent manual reconciliation is required before recording payment.', 409)
          }
          const amountCents = totalSnapshotCents(linkedOrders)
          if (!linkedOrders.length || amountCents !== centsFromAmount(current.amount)) {
            throw requestError('The payout no longer matches its immutable vendor-order snapshots.', 409)
          }

          const claimed = await tx.vendorPayout.updateMany({
            where: {
              id: payoutId,
              status: 'APPROVED',
              preparedByUserId: actorId,
              approvedByUserId: { not: actorId },
              referenceNumber: null,
            },
            data: {
              status: 'PAID',
              paidByUserId: actorId,
              referenceNumber: input.referenceNumber,
              paidAt,
            },
          })
          if (claimed.count !== 1) {
            throw requestError('This payout changed or the reference was already recorded.', 409)
          }

          await auditPayout(tx, {
            actorId,
            action: 'vendor_payout.manual_transfer_recorded',
            payout: current,
            evidence: {
              amount: amountFromCents(amountCents),
              orderCount: linkedOrders.length,
              referenceNumber: input.referenceNumber,
            },
          })
          return {
            ...current,
            status: 'PAID',
            paidByUserId: actorId,
            referenceNumber: input.referenceNumber,
            paidAt,
            orderCount: linkedOrders.length,
          }
        }, { isolationLevel: 'Serializable' })

        response.json({ data: serializePayout(payout) })
      } catch (error) {
        mapPayoutTransactionError(error)
      }
    },

    reconcileVendorPayout: async (request, response) => {
      const input = manualReconciliationSchema.parse(request.body)
      const payoutId = z.string().trim().min(1).max(191).parse(request.params.payoutId)
      const actorId = userIdFromRequest(request)
      const observedCents = centsFromAmount(input.observedAmount)

      try {
        const result = await prisma.$transaction(async (tx) => {
          const current = await tx.vendorPayout.findUnique({
            where: { id: payoutId },
            select: {
              id: true,
              vendorId: true,
              amount: true,
              status: true,
              preparedByUserId: true,
            },
          })
          if (!current) throw requestError('Vendor payout was not found.', 404)
          if (current.status !== 'PENDING') {
            throw requestError('Only a pending payout can be reconciled.', 409)
          }
          if (!current.preparedByUserId || current.preparedByUserId === actorId) {
            throw requestError('The payout preparer cannot reconcile the same payout.', 403)
          }
          const previousReconciliation = await tx.vendorPayoutReconciliation.findFirst({
            where: { payoutId },
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
            select: { outcome: true },
          })
          if (previousReconciliation?.outcome === 'MATCHED') {
            throw requestError('This payout already has a successful manual reconciliation.', 409)
          }

          const orders = await tx.vendorOrder.findMany({
            where: { payoutId, vendorId: current.vendorId },
            select: { id: true, netPayoutAmount: true },
          })
          const expectedCents = totalSnapshotCents(orders)
          const payoutCents = centsFromAmount(current.amount)
          const matched = orders.length > 0
            && expectedCents === payoutCents
            && expectedCents === observedCents
            && orders.length === input.observedOrderCount
          const reconciliation = await tx.vendorPayoutReconciliation.create({
            data: {
              payoutId,
              actorUserId: actorId,
              referenceNumber: input.referenceNumber,
              expectedAmount: amountFromCents(expectedCents),
              observedAmount: amountFromCents(observedCents),
              expectedOrderCount: orders.length,
              observedOrderCount: input.observedOrderCount,
              outcome: matched ? 'MATCHED' : 'DISCREPANCY',
            },
            select: {
              id: true,
              payoutId: true,
              referenceNumber: true,
              expectedAmount: true,
              observedAmount: true,
              expectedOrderCount: true,
              observedOrderCount: true,
              outcome: true,
              actorUserId: true,
              createdAt: true,
            },
          })
          await tx.marketplaceAuditLog.create({
            data: {
              actorUserId: actorId,
              actorUserIdSnapshot: actorId,
              action: matched ? 'vendor_payout.manually_reconciled' : 'vendor_payout.reconciliation_discrepancy',
              targetType: 'VendorPayout',
              targetId: payoutId,
              vendorId: current.vendorId,
              outcome: matched ? 'success' : 'discrepancy',
              safeChangeEvidence: {
                reconciliationId: reconciliation.id,
                referenceNumber: input.referenceNumber,
                expectedAmount: amountFromCents(expectedCents),
                observedAmount: amountFromCents(observedCents),
                expectedOrderCount: orders.length,
                observedOrderCount: input.observedOrderCount,
              },
            },
          })
          return { reconciliation, matched }
        }, { isolationLevel: 'Serializable' })

        if (!result.matched) {
          return response.status(409).json({
            error: {
              message: 'Manual reconciliation found a mismatch. The payout remains pending.',
              code: 'PAYOUT_RECONCILIATION_MISMATCH',
              reconciliation: result.reconciliation,
            },
          })
        }
        response.status(201).json({ data: result.reconciliation })
      } catch (error) {
        mapPayoutTransactionError(error)
      }
    },

    rejectLegacyPayoutWrite: async () => {
      throw requestError('Use the prepare, approve, and manual-record payout workflow.', 409)
    },
  }
}

function outstandingOrderWhereForVendorList() {
  return {
    payoutId: null,
    status: 'DELIVERED',
    payoutPolicyId: { not: null },
    netPayoutAmount: { gt: 0 },
    order: {
      is: {
        status: 'delivered',
        paymentStatus: { in: ['paid', 'remitted'] },
      },
    },
  }
}
