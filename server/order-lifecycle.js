import { randomUUID } from 'node:crypto'
import { releaseOrderItemStock } from './product-inventory.js'
import { synchronizeVendorOrderPayoutEligibility } from './vendor-order-routing.js'

export const RETURN_WINDOW_MS = 48 * 60 * 60 * 1000

function lifecycleError(message, status = 409) {
  const error = new Error(message)
  error.status = status
  return error
}

export function canFulfillCapturedPayment(order) {
  return Boolean(order
    && ['pending', 'confirmed'].includes(order.status)
    && (!order.cancellationRequest || order.cancellationRequest.status === 'rejected'))
}

function hasOwn(value, key) {
  return Object.prototype.hasOwnProperty.call(value || {}, key)
}

function policyField(variantMetadata, productMetadata, field) {
  if (hasOwn(variantMetadata, field) && variantMetadata[field] !== null && variantMetadata[field] !== undefined) {
    return { value: variantMetadata[field], source: 'variant' }
  }
  if (hasOwn(productMetadata, field) && productMetadata[field] !== null && productMetadata[field] !== undefined) {
    return { value: productMetadata[field], source: 'product' }
  }
  return { value: null, source: null }
}

export function resolveReturnPolicySnapshot(productMetadata, variantMetadata) {
  const policy = policyField(variantMetadata, productMetadata, 'returnPolicy')
  const returnable = policyField(variantMetadata, productMetadata, 'isReturnable')
  return {
    returnPolicy: typeof policy.value === 'string' ? policy.value : null,
    isReturnable: typeof returnable.value === 'boolean' ? returnable.value : null,
    returnPolicySource: policy.source,
    isReturnableSource: returnable.source,
  }
}

export function returnPolicyDisposition(snapshot) {
  if (!snapshot) return 'review_required'
  if (snapshot.isReturnable === false) return 'not_returnable'
  const policy = String(snapshot.returnPolicy || '').toLowerCase()
  if (!policy || policy === 'none') return 'review_required'
  if (policy.includes('non_returnable')) return 'not_returnable'
  if (policy.includes('replacement') && !policy.includes('return')) return 'not_returnable'
  if (policy.includes('return')) return 'eligible'
  return 'review_required'
}

export function cancellationEligibility(order) {
  if (!order || ['shipped', 'delivered', 'cancelled'].includes(order.status) || order.shippedAt) return false
  const shipmentStatus = String(order.shipmentStatus || '').trim().toLowerCase().replace(/[\s-]+/g, '_')
  return !['shipped', 'in_transit', 'picked_up', 'pickup_generated', 'pickup_scheduled', 'out_for_delivery', 'delivered'].includes(shipmentStatus)
}

export function returnEligibility(items, deliveredAt, now = new Date()) {
  if (deliveredAt) {
    const deliveryTime = new Date(deliveredAt).getTime()
    if (Number.isFinite(deliveryTime) && deliveryTime <= now.getTime()
      && now.getTime() >= deliveryTime + RETURN_WINDOW_MS) {
      return { status: 'expired', deadline: new Date(deliveryTime + RETURN_WINDOW_MS) }
    }
  }
  if (!deliveredAt || !Number.isFinite(new Date(deliveredAt).getTime())
    || new Date(deliveredAt).getTime() > now.getTime()) {
    return { status: 'review_required', deadline: null }
  }
  const dispositions = items.map((item) => returnPolicyDisposition(item.returnPolicySnapshot))
  if (dispositions.includes('not_returnable')) return { status: 'not_returnable', deadline: new Date(new Date(deliveredAt).getTime() + RETURN_WINDOW_MS) }
  return {
    status: dispositions.includes('review_required') ? 'review_required' : 'eligible',
    deadline: new Date(new Date(deliveredAt).getTime() + RETURN_WINDOW_MS),
  }
}

async function lockOrder(tx, orderId) {
  await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${orderId} FOR UPDATE`
}

async function recordLifecycleEvent(tx, orderId, actorUserId, eventType, details) {
  await tx.orderLifecycleEvent.create({
    data: { orderId, actorUserId: actorUserId || null, eventType, details },
  })
}

async function releaseReservation(tx, order, actorId) {
  if (order.stockReserved) {
    const reservationId = order.stockReservationId || randomUUID()
    for (const item of order.items) {
      await releaseOrderItemStock(tx, item, { reservationId, actorId })
    }
  }
  if (order.couponUsageCounted && order.couponCode) {
    await tx.coupon.updateMany({
      where: { code: order.couponCode, usageCount: { gt: 0 } },
      data: { usageCount: { decrement: 1 } },
    })
  }
}

async function refundableBalance(tx, attempt) {
  const capturedAmount = Math.round(attempt.amount) / 100
  const existing = await tx.refundReview.aggregate({
    where: {
      paymentAttemptId: attempt.id,
      status: { not: 'rejected' },
    },
    _sum: { requestedAmount: true },
  })
  return Math.max(0, Math.round((capturedAmount - Number(existing._sum.requestedAmount || 0)) * 100) / 100)
}

export async function createCapturedPaymentReview(tx, order, source, referenceId, reason, requestedAmount) {
  if (order.paymentMethod !== 'online' || order.paymentStatus !== 'paid' || !requestedAmount) return null
  const attempt = order.razorpayPaymentId
    ? await tx.paymentAttempt.findFirst({
        where: { orderId: order.id, gatewayPaymentId: order.razorpayPaymentId, status: 'paid' },
      })
    : null
  if (!attempt) {
    await recordLifecycleEvent(tx, order.id, null, 'refund_review_requires_payment_verification', {
      source: ['cancellation', 'return'].includes(source) ? source : 'manual_verification',
      requestedAmount,
      reason,
    })
    return null
  }
  const balance = await refundableBalance(tx, attempt)
  const amount = Math.min(requestedAmount, balance)
  if (amount <= 0) {
    await recordLifecycleEvent(tx, order.id, null, 'refund_review_balance_unavailable', {
      source: source === 'cancellation' || source === 'return' ? source : 'manual_verification',
      requestedAmount,
      paymentAttemptId: attempt.id,
    })
    return null
  }
  const relation = source === 'cancellation'
    ? { cancellationRequestId: referenceId }
    : source === 'return'
      ? { returnRequestId: referenceId }
      : {}
  return tx.refundReview.create({
    data: {
      orderId: order.id,
      customerId: order.userId,
      ...relation,
      paymentAttemptId: attempt.id,
      source,
      status: 'manual_review',
      requestedAmount: amount,
      verifiedRefundableBalance: balance,
      currency: attempt.currency || 'INR',
      reason,
    },
  })
}

export async function createCancellationRequest(tx, { orderId, customerId, reason }) {
  await lockOrder(tx, orderId)
  const order = await tx.order.findFirst({
    where: { id: orderId, userId: customerId },
    include: { cancellationRequest: true },
  })
  if (!order) throw lifecycleError('Order not found.', 404)
  if (order.cancellationRequest) throw lifecycleError('A cancellation request already exists for this order.')
  if (!cancellationEligibility(order)) {
    throw lifecycleError('Cancellation requests are available only before an order is shipped.')
  }
  const request = await tx.orderCancellationRequest.create({
    data: { orderId: order.id, customerId, reason },
  })
  await recordLifecycleEvent(tx, order.id, customerId, 'cancellation_requested', { requestId: request.id })
  return request
}

export async function createReturnRequest(tx, { orderId, customerId, reason, items, now = new Date() }) {
  await lockOrder(tx, orderId)
  const order = await tx.order.findFirst({
    where: { id: orderId, userId: customerId },
    include: {
      items: true,
      returnRequest: true,
    },
  })
  if (!order) throw lifecycleError('Order not found.', 404)
  if (order.status !== 'delivered') throw lifecycleError('A return can be requested only after delivery is confirmed.')
  if (order.returnRequest) throw lifecycleError('A return request already exists for this order.')
  if (!items.length) throw lifecycleError('Select at least one item to return.', 400)
  const uniqueIds = new Set(items.map((item) => item.orderItemId))
  if (uniqueIds.size !== items.length) throw lifecycleError('Each order item can be included only once.', 400)
  const selectedItems = items.map((requested) => {
    const item = order.items.find((candidate) => candidate.id === requested.orderItemId)
    if (!item || !Number.isInteger(requested.quantity) || requested.quantity < 1 || requested.quantity > item.quantity) {
      throw lifecycleError('Choose a valid quantity for each item being returned.', 400)
    }
    return item
  })
  const eligibility = returnEligibility(selectedItems, order.deliveredAt, now)
  if (eligibility.status === 'expired') {
    throw lifecycleError('The 48-hour return request period has expired.')
  }
  if (eligibility.status === 'not_returnable') {
    throw lifecycleError('One or more selected items are not eligible for return.')
  }
  const request = await tx.returnRequest.create({
    data: {
      orderId: order.id,
      customerId,
      eligibility: eligibility.status === 'eligible' ? 'eligible' : 'review_required',
      reason,
      items: {
        create: items.map((item) => ({
          orderId: order.id,
          orderItemId: item.orderItemId,
          quantity: item.quantity,
        })),
      },
    },
    include: { items: true },
  })
  await tx.vendorOrder.updateMany({
    where: { orderId: order.id, status: 'DELIVERED' },
    data: { payoutEligibleAt: null },
  })
  await recordLifecycleEvent(tx, order.id, customerId, 'return_requested', {
    requestId: request.id,
    eligibility: request.eligibility,
    itemCount: request.items.length,
    deadline: eligibility.deadline?.toISOString() || null,
  })
  return request
}

export async function decideCancellation(tx, { orderId, actorId, decision, note }) {
  await lockOrder(tx, orderId)
  const order = await tx.order.findUnique({
    where: { id: orderId },
    include: {
      items: true,
      cancellationRequest: true,
      refundReviews: true,
    },
  })
  if (!order) throw lifecycleError('Order not found.', 404)
  const request = order.cancellationRequest
  if (!request || request.status !== 'requested') throw lifecycleError('This cancellation request is no longer awaiting review.')
  if (decision === 'rejected') {
    const rejected = await tx.orderCancellationRequest.update({
      where: { id: request.id },
      data: { status: 'rejected', decidedAt: new Date(), decidedByUserId: actorId, decisionNote: note || null },
    })
    await recordLifecycleEvent(tx, order.id, actorId, 'cancellation_rejected', { requestId: request.id, note: note || null })
    const restoredOrder = order.status === 'pending' && order.paymentStatus === 'paid'
      ? await tx.order.update({ where: { id: order.id }, data: { status: 'confirmed' } })
      : order
    return {
      request: rejected,
      order: restoredOrder,
      shouldCreateShipment: !order.shipmentId && !order.awbCode && !order.shipmentCreatedAt
        && order.shipmentStatus !== 'creating'
        && (order.paymentMethod === 'cod' || order.paymentStatus === 'paid'),
    }
  }
  if (!cancellationEligibility(order)) throw lifecycleError('The order has shipped and can no longer be cancelled.')
  const hasShipment = Boolean(order.shipmentId || order.awbCode || order.shipmentCreatedAt || order.shipmentStatus === 'creating')
  const requestStatus = hasShipment ? 'shipment_cancellation_pending' : 'cancelled'
  const shipmentCancellationStatus = hasShipment ? 'pending' : 'not_required'
  const updatedRequest = await tx.orderCancellationRequest.update({
    where: { id: request.id },
    data: {
      status: requestStatus,
      decidedAt: new Date(),
      decidedByUserId: actorId,
      decisionNote: note || null,
      shipmentCancellationStatus,
    },
  })
  if (hasShipment) {
    await recordLifecycleEvent(tx, order.id, actorId, 'shipment_cancellation_follow_up_required', {
      requestId: request.id,
      shipmentId: order.shipmentId || null,
      awbCode: order.awbCode || null,
    })
    return { request: updatedRequest, order }
  }
  await releaseReservation(tx, order, actorId)
  const updatedOrder = await tx.order.update({
    where: { id: order.id },
    data: {
      status: 'cancelled',
      ...(order.paymentStatus !== 'paid' ? { paymentStatus: 'cancelled', paymentUpdatedAt: new Date() } : {}),
      stockReserved: false,
      stockReservationId: null,
      couponUsageCounted: false,
    },
    include: { items: true },
  })
  if (order.paymentStatus !== 'paid') {
    await tx.paymentAttempt.updateMany({
      where: { orderId: order.id, status: { in: ['created', 'processing'] } },
      data: { status: 'cancelled', failureReason: 'Order cancelled before payment capture.' },
    })
  } else {
    await createCapturedPaymentReview(
      tx,
      { ...order, ...updatedOrder },
      'cancellation',
      request.id,
      `Cancellation request for order ${order.orderNumber}`,
      Number(order.total),
    )
  }
  await recordLifecycleEvent(tx, order.id, actorId, 'order_cancelled', { requestId: request.id, paymentStatus: order.paymentStatus })
  return { request: updatedRequest, order: updatedOrder }
}

export async function confirmShipmentCancellation(tx, { orderId, actorId, confirmed, reference, note }) {
  await lockOrder(tx, orderId)
  const order = await tx.order.findUnique({
    where: { id: orderId },
    include: { items: true, cancellationRequest: true },
  })
  if (!order) throw lifecycleError('Order not found.', 404)
  const request = order.cancellationRequest
  if (!request || !['shipment_cancellation_pending', 'shipment_cancellation_failed'].includes(request.status)) {
    throw lifecycleError('This order has no pending shipment cancellation follow-up.')
  }
  if (!confirmed) {
    const updatedRequest = await tx.orderCancellationRequest.update({
      where: { id: request.id },
      data: {
        status: 'shipment_cancellation_failed',
        shipmentCancellationStatus: 'failed',
        shipmentCancellationReference: reference || null,
        shipmentCancellationNote: note || null,
      },
    })
    await recordLifecycleEvent(tx, order.id, actorId, 'shipment_cancellation_failed', { requestId: request.id, reference: reference || null, note: note || null })
    return { request: updatedRequest, order }
  }
  if (!cancellationEligibility(order)) {
    throw lifecycleError('The order has shipped. Do not mark the shipment cancellation as confirmed.')
  }
  const updatedRequest = await tx.orderCancellationRequest.update({
    where: { id: request.id },
    data: {
      status: 'cancelled',
      shipmentCancellationStatus: 'confirmed',
      shipmentCancellationReference: reference,
      shipmentCancellationNote: note || null,
      shipmentCancellationConfirmedAt: new Date(),
    },
  })
  await releaseReservation(tx, order, actorId)
  const updatedOrder = await tx.order.update({
    where: { id: order.id },
    data: {
      status: 'cancelled',
      ...(order.paymentStatus !== 'paid' ? { paymentStatus: 'cancelled', paymentUpdatedAt: new Date() } : {}),
      stockReserved: false,
      stockReservationId: null,
      couponUsageCounted: false,
    },
    include: { items: true },
  })
  if (order.paymentStatus !== 'paid') {
    await tx.paymentAttempt.updateMany({
      where: { orderId: order.id, status: { in: ['created', 'processing'] } },
      data: { status: 'cancelled', failureReason: 'Order cancelled after shipment cancellation was confirmed.' },
    })
  } else {
    await createCapturedPaymentReview(
      tx,
      { ...order, ...updatedOrder },
      'cancellation',
      request.id,
      `Cancellation request for order ${order.orderNumber}`,
      Number(order.total),
    )
  }
  await recordLifecycleEvent(tx, order.id, actorId, 'shipment_cancellation_confirmed', { requestId: request.id, reference })
  return { request: updatedRequest, order: updatedOrder }
}

export async function decideReturn(tx, { orderId, actorId, decision, note }) {
  await lockOrder(tx, orderId)
  const order = await tx.order.findUnique({
    where: { id: orderId },
    include: {
      items: true,
      returnRequest: { include: { items: true } },
      cancellationRequest: true,
      refundReviews: true,
    },
  })
  if (!order) throw lifecycleError('Order not found.', 404)
  const request = order.returnRequest
  if (!request || request.status !== 'requested') throw lifecycleError('This return request is no longer awaiting review.')
  const updatedRequest = await tx.returnRequest.update({
    where: { id: request.id },
    data: { status: decision, decidedAt: new Date(), decidedByUserId: actorId, decisionNote: note || null },
    include: { items: true },
  })
  if (decision === 'rejected' && order.status === 'delivered' && order.deliveredAt) {
    await synchronizeVendorOrderPayoutEligibility(tx, { ...order, returnRequest: updatedRequest })
  }
  if (decision === 'approved') {
    await recordLifecycleEvent(tx, order.id, actorId, 'return_approved_requires_refund_review', {
      requestId: request.id,
      note: 'Refund amount requires administrator review; no return or refund is completed automatically.',
    })
  }
  await recordLifecycleEvent(tx, order.id, actorId, `return_${decision}`, {
    requestId: request.id,
    eligibility: request.eligibility,
    note: note || null,
  })
  return { request: updatedRequest, order }
}

export async function createManualRefundReview(tx, {
  orderId,
  actorId,
  amount,
  verifiedCapturedAmount,
  paymentAttemptId,
  verificationReference,
  reason,
}) {
  await lockOrder(tx, orderId)
  const order = await tx.order.findUnique({
    where: { id: orderId },
    include: { cancellationRequest: true, returnRequest: true, refundReviews: true },
  })
  if (!order) throw lifecycleError('Order not found.', 404)
  const refundApprovedByLifecycle = order.cancellationRequest?.status === 'cancelled'
    || order.returnRequest?.status === 'approved'
  if (!refundApprovedByLifecycle) {
    throw lifecycleError('A refund review can be created only after an order cancellation or approved return.', 409)
  }
  if (order.paymentMethod === 'cod' && (!verificationReference || !verifiedCapturedAmount)) {
    throw lifecycleError('Record the verified Cash on Delivery payment evidence before creating a refund review.', 400)
  }
  let attempt = null
  const attemptId = paymentAttemptId
    || (order.paymentMethod === 'online' && order.razorpayPaymentId
      ? (await tx.paymentAttempt.findFirst({
          where: { orderId: order.id, gatewayPaymentId: order.razorpayPaymentId, status: 'paid' },
          select: { id: true },
        }))?.id
      : null)
  let capturedBalance = Number(verifiedCapturedAmount)
  if (attemptId) {
    attempt = await tx.paymentAttempt.findFirst({
      where: { id: attemptId, orderId: order.id, status: 'paid', gatewayPaymentId: { not: null } },
    })
    if (!attempt) throw lifecycleError('The selected payment attempt is not a verified captured payment.')
    capturedBalance = attempt.amount / 100
  } else if (order.paymentMethod === 'online'
    && (order.paymentStatus !== 'paid' || !verificationReference || !verifiedCapturedAmount)) {
    throw lifecycleError('A verified captured online payment and verification reference are required before creating a refund review.', 409)
  }
  if (!Number.isFinite(amount) || amount <= 0 || !Number.isFinite(capturedBalance) || capturedBalance < amount) {
    throw lifecycleError('The refund amount exceeds the verified captured balance.', 400)
  }
  const outstanding = attempt
    ? await refundableBalance(tx, attempt)
    : Math.max(0, Math.round((capturedBalance - Number((await tx.refundReview.aggregate({
        where: { orderId: order.id, status: { not: 'rejected' } },
        _sum: { requestedAmount: true },
      }))._sum.requestedAmount || 0)) * 100) / 100)
  if (amount > outstanding) throw lifecycleError('The refund amount exceeds the remaining verified refundable balance.', 400)
  const sourceReference = order.returnRequest?.status === 'approved'
    ? { source: 'return', returnRequestId: order.returnRequest.id }
    : { source: 'cancellation', cancellationRequestId: order.cancellationRequest.id }
  const refundReviewExists = sourceReference.source === 'return'
    ? order.refundReviews?.some((review) => review.returnRequestId === sourceReference.returnRequestId)
    : order.refundReviews?.some((review) => review.cancellationRequestId === sourceReference.cancellationRequestId)
  if (refundReviewExists) {
    throw lifecycleError('A refund review already exists for this request.')
  }
  const review = await tx.refundReview.create({
    data: {
      orderId: order.id,
      customerId: order.userId,
      paymentAttemptId: attempt?.id || null,
      ...sourceReference,
      status: 'manual_review',
      requestedAmount: amount,
      verifiedRefundableBalance: outstanding,
      currency: attempt?.currency || 'INR',
      reason,
      verificationReference,
    },
  })
  await recordLifecycleEvent(tx, order.id, actorId, 'refund_review_created', {
    refundReviewId: review.id,
    amount,
    paymentAttemptId: attempt?.id || null,
    verificationReference,
  })
  return review
}

export async function decideRefundReview(tx, { orderId, refundReviewId, actorId, decision, note }) {
  await lockOrder(tx, orderId)
  const review = await tx.refundReview.findFirst({ where: { id: refundReviewId, orderId } })
  if (!review) throw lifecycleError('Refund review not found.', 404)
  if (review.status !== 'manual_review') throw lifecycleError('This refund review has already been decided.')
  const updated = await tx.refundReview.update({
    where: { id: review.id },
    data: {
      status: decision,
      reviewedAt: new Date(),
      reviewedByUserId: actorId,
      reviewNote: note || null,
    },
  })
  await recordLifecycleEvent(tx, orderId, actorId, `refund_review_${decision}`, {
    refundReviewId: review.id,
    amount: Number(review.requestedAmount),
    note: note || null,
    moneyTransferred: false,
  })
  return updated
}
