import { MAX_CATEGORY_COMMISSION_BASIS_POINTS } from './vendor-commission.js'

function requestError(message, status) {
  const error = new Error(message)
  error.status = status
  return error
}

function sellerSlugSnapshot(vendor) {
  if (vendor.publicSlug) return vendor.publicSlug
  const nameSlug = vendor.displayName.normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')
  return nameSlug ? `${nameSlug}-${vendor.id}` : vendor.id
}

const MILLIS_PER_HOUR = 60 * 60 * 1000

function amountToPaise(value) {
  const amount = Number(value)
  const paise = Math.round(amount * 100)
  if (!Number.isFinite(amount) || amount < 0 || !Number.isSafeInteger(paise)) {
    throw requestError('Order pricing cannot be represented safely.', 400)
  }
  return BigInt(paise)
}

function lineAmountPaise(item) {
  if (!Number.isInteger(item.quantity) || item.quantity < 1) {
    throw requestError('Order item quantity is invalid.', 400)
  }
  return amountToPaise(item.variant?.price ?? item.product.price) * BigInt(item.quantity)
}

function amountFromPaise(paise) {
  return `${paise / 100n}.${String(paise % 100n).padStart(2, '0')}`
}

function roundedPercent(paise, percentage) {
  return (paise * BigInt(percentage) + 50n) / 100n
}

function roundedRate(paise, rate) {
  const rateBasisPoints = Math.round(Number(rate) * 100)
  if (!Number.isFinite(Number(rate)) || rateBasisPoints < 0
    || rateBasisPoints > MAX_CATEGORY_COMMISSION_BASIS_POINTS
    || Math.abs(Number(rate) * 100 - rateBasisPoints) > 1e-8) {
    throw requestError('Category commission rate exceeds the safe configured maximum.', 503)
  }
  return (paise * BigInt(rateBasisPoints) + 5_000n) / 10_000n
}

export function allocateDiscountAcrossItems(items, discountAmount) {
  const lineAmounts = items.map(lineAmountPaise)
  const subtotalPaise = lineAmounts.reduce((total, amount) => total + amount, 0n)
  const discountPaise = amountToPaise(discountAmount)
  if (discountPaise > subtotalPaise) {
    throw requestError('Order discount exceeds the item subtotal.', 400)
  }
  if (discountPaise === 0n || subtotalPaise === 0n) return lineAmounts.map(() => 0n)

  const allocations = lineAmounts.map((lineAmount, index) => {
    const numerator = discountPaise * lineAmount
    return {
      index,
      paise: numerator / subtotalPaise,
      remainder: numerator % subtotalPaise,
    }
  })
  const allocatedPaise = allocations.reduce((total, allocation) => total + allocation.paise, 0n)
  const remainingPaise = Number(discountPaise - allocatedPaise)
  const roundingOrder = [...allocations].sort((left, right) => {
    if (left.remainder === right.remainder) return left.index - right.index
    return left.remainder > right.remainder ? -1 : 1
  })
  for (let index = 0; index < remainingPaise; index += 1) {
    roundingOrder[index].paise += 1n
  }
  return allocations.sort((left, right) => left.index - right.index).map((allocation) => allocation.paise)
}

function payoutEligibleAt(order, policy) {
  const returnBlocksPayout = order.returnRequest && order.returnRequest.status !== 'rejected'
  const cancellationBlocksPayout = order.cancellationRequest
    && !['rejected', 'shipment_cancellation_failed'].includes(order.cancellationRequest.status)
  const refundBlocksPayout = order.refundReviews?.some((review) => review.status !== 'rejected')
  if (!['paid', 'remitted'].includes(order.paymentStatus)
    || returnBlocksPayout
    || cancellationBlocksPayout
    || refundBlocksPayout
    || !order.deliveredAt
    || order.deliveredAtSource !== 'SHIPROCKET_WEBHOOK'
    || !order.deliveryProviderEventId) {
    return null
  }
  const deliveredAt = new Date(order.deliveredAt)
  if (Number.isNaN(deliveredAt.getTime())) return null
  if (!policy || !Number.isInteger(policy.waitingPeriodHours) || policy.waitingPeriodHours < 0) {
    throw requestError('The payout eligibility policy is invalid.', 503)
  }
  const eligibleAt = new Date(deliveredAt.getTime() + policy.waitingPeriodHours * MILLIS_PER_HOUR)
  if (Number.isNaN(eligibleAt.getTime())) {
    throw requestError('The payout eligibility policy produces an invalid eligibility date.', 503)
  }
  return eligibleAt
}

async function payoutPolicyForOrder(tx, order) {
  if (!order.deliveredAt) return null

  const snapshots = await tx.vendorOrder.findMany({
    where: { orderId: order.id },
    select: { payoutPolicyId: true },
  })
  const policyIds = [...new Set(snapshots.map((snapshot) => snapshot.payoutPolicyId).filter(Boolean))]
  if (policyIds.length > 1) {
    throw requestError('Vendor orders for this order have inconsistent payout policy snapshots.', 409)
  }

  const policy = policyIds.length
    ? await tx.vendorPayoutPolicy.findUnique({ where: { id: policyIds[0] } })
    : await tx.vendorPayoutPolicy.findFirst({
        where: { policyKey: 'GLOBAL', effectiveAt: { lte: new Date(order.deliveredAt) } },
        orderBy: [{ effectiveAt: 'desc' }, { version: 'desc' }],
      })
  if (!policy) throw requestError('The payout eligibility policy is unavailable for this delivery.', 503)
  return policy
}

export async function synchronizeVendorOrderDelivery(tx, order) {
  const policy = await payoutPolicyForOrder(tx, order)
  const eligibleAt = payoutEligibleAt(order, policy)
  return tx.vendorOrder.updateMany({
    where: { orderId: order.id, status: { notIn: ['CANCELLED', 'RETURNED', 'REFUNDED'] } },
    data: {
      status: 'DELIVERED',
      payoutEligibleAt: eligibleAt,
      ...(policy ? { payoutPolicyId: policy.id } : {}),
    },
  })
}

export async function synchronizeVendorOrderPayoutEligibility(tx, order) {
  const policy = await payoutPolicyForOrder(tx, order)
  return tx.vendorOrder.updateMany({
    where: { orderId: order.id, status: 'DELIVERED' },
    data: {
      payoutEligibleAt: payoutEligibleAt(order, policy),
      ...(policy ? { payoutPolicyId: policy.id } : {}),
    },
  })
}

export async function createVendorOrderRouting(tx, orderId, items, discountAmount = 0) {
  const vendorIds = [...new Set(items.map((item) => item.product.vendorId).filter(Boolean))]
  if (!vendorIds.length) return new Map()

  const vendors = await tx.vendor.findMany({
    where: { id: { in: vendorIds }, status: 'ACTIVE' },
    select: { id: true, displayName: true, publicSlug: true },
  })
  const vendorsById = new Map(vendors.map((vendor) => [vendor.id, vendor]))
  const routing = new Map()

  for (const vendorId of vendorIds) {
    if (!vendorsById.has(vendorId)) {
      throw requestError('A vendor product could not be routed to its vendor record.', 409)
    }
  }

  const discountAllocations = allocateDiscountAcrossItems(items, discountAmount)
  const vendorBases = new Map()
  items.forEach((item, index) => {
    const vendorId = item.product.vendorId
    if (!vendorId) return
    const basePaise = lineAmountPaise(item) - discountAllocations[index]
    const categoryData = item.product.category
    const categoryId = categoryData?.id || item.product.categoryId
    if (!categoryId || categoryData?.isActive !== true
      || categoryData?.commissionRate === null || categoryData?.commissionRate === undefined) {
      throw requestError('Vendor products must belong to an active category with a configured commission rate.', 409)
    }
    if (item.product.categoryId && item.product.categoryId !== categoryData.id) {
      throw requestError('A vendor product category could not be verified.', 409)
    }
    const categoryRate = categoryData.commissionRate
    const categories = vendorBases.get(vendorId) || new Map()
    const categoryTotal = categories.get(categoryId) || { basePaise: 0n, commissionRate: categoryRate }
    if (Number(categoryTotal.commissionRate) !== Number(categoryRate)) {
      throw requestError('Products in the same category have inconsistent commission rates.', 409)
    }
    categoryTotal.basePaise += basePaise
    categories.set(categoryId, categoryTotal)
    vendorBases.set(vendorId, categories)
  })

  for (const vendorId of vendorIds) {
    const vendor = vendorsById.get(vendorId)
    const categories = vendorBases.get(vendorId) || new Map()
    const commissionPaise = [...categories.values()]
      .reduce((total, category) => total + roundedRate(category.basePaise, category.commissionRate), 0n)
    const gstPaise = roundedPercent(commissionPaise, 18)
    const basePaise = [...categories.values()].reduce((total, category) => total + category.basePaise, 0n)
    const netPayoutPaise = basePaise - commissionPaise - gstPaise
    if (netPayoutPaise < 0n) {
      throw requestError('Commission and its GST exceed the vendor item amount.', 409)
    }
    const vendorOrder = await tx.vendorOrder.create({
      data: {
        orderId,
        vendorId,
        status: 'PENDING',
        commissionAmount: amountFromPaise(commissionPaise),
        gstOnCommission: amountFromPaise(gstPaise),
        netPayoutAmount: amountFromPaise(netPayoutPaise),
      },
      select: { id: true },
    })
    routing.set(vendorId, {
      vendorOrderId: vendorOrder.id,
      vendor,
      sellerSlugSnapshot: sellerSlugSnapshot(vendor),
    })
  }

  return routing
}

export function vendorOrderSnapshotFields(product, routing) {
  const vendorId = product.vendorId || null
  if (!vendorId) {
    return {
      vendorId: null,
      vendorOrderId: null,
      sellerNameSnapshot: null,
      sellerSlugSnapshot: null,
    }
  }

  const vendorOrder = routing.get(vendorId)
  if (!vendorOrder) {
    throw requestError('A vendor product could not be routed to its vendor order.', 409)
  }
  return {
    vendorId,
    vendorOrderId: vendorOrder.vendorOrderId,
    sellerNameSnapshot: vendorOrder.vendor.displayName,
    sellerSlugSnapshot: vendorOrder.sellerSlugSnapshot,
  }
}
