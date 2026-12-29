import { paymentTransaction } from './payment-diagnostics.js'

const UNRESOLVED_PAYMENT_ATTEMPT_STATUSES = ['creating', 'created', 'processing', 'unknown']
const AUTHORIZABLE_PAYMENT_ATTEMPT_STATUSES = [...UNRESOLVED_PAYMENT_ATTEMPT_STATUSES, 'authorized']

export function isIdempotentPaidCallback({
  order,
  attempt,
  paymentId,
  providerOrderId,
  provider,
  environment,
}) {
  return Boolean(order
    && attempt
    && order.paymentStatus === 'paid'
    && attempt.status === 'paid'
    && attempt.orderId === order.id
    && attempt.provider === provider
    && attempt.providerEnvironment === environment
    && order.razorpayOrderId === providerOrderId
    && order.razorpayPaymentId === paymentId
    && attempt.gatewayPaymentId === paymentId
    && attempt.gatewayOrderId === providerOrderId)
}

export async function markPaymentAttemptUnknown({
  client,
  orderId,
  attemptId,
  paymentId,
  providerOrderId,
  environment,
}) {
  return paymentTransaction(client, 'payment.capture.mark_unknown', async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${orderId} FOR UPDATE`
    await tx.$queryRaw`SELECT "id" FROM "PaymentAttempt" WHERE "id" = ${attemptId} FOR UPDATE`
    const [order, attempt] = await Promise.all([
      tx.order.findUnique({ where: { id: orderId } }),
      tx.paymentAttempt.findUnique({ where: { id: attemptId } }),
    ])
    if (!order || !attempt
      || attempt.orderId !== order.id
      || attempt.provider !== 'razorpay'
      || attempt.providerEnvironment !== environment
      || attempt.gatewayOrderId !== providerOrderId
      || attempt.currency !== 'INR'
      || Math.round(Number(order.total) * 100) !== attempt.amount
      || (attempt.gatewayPaymentId && attempt.gatewayPaymentId !== paymentId)) {
      return { result: 'conflict' }
    }

    if (order.paymentStatus === 'paid'
      && attempt.status === 'paid'
      && order.razorpayOrderId === providerOrderId
      && order.razorpayPaymentId === paymentId
      && attempt.gatewayPaymentId === paymentId) {
      return { result: 'already_paid' }
    }
    if (order.paymentStatus === 'paid'
      || !UNRESOLVED_PAYMENT_ATTEMPT_STATUSES.includes(attempt.status)) {
      return { result: 'conflict' }
    }

    const updated = await tx.paymentAttempt.updateMany({
      where: {
        id: attempt.id,
        orderId: order.id,
        provider: 'razorpay',
        providerEnvironment: environment,
        gatewayOrderId: providerOrderId,
        gatewayPaymentId: attempt.gatewayPaymentId,
        amount: attempt.amount,
        currency: 'INR',
        status: { in: UNRESOLVED_PAYMENT_ATTEMPT_STATUSES },
      },
      data: {
        status: 'unknown',
        failureReason: 'Capture outcome is uncertain; manual reconciliation is required.',
      },
    })
    return updated.count === 1 ? { result: 'unknown' } : { result: 'conflict' }
  }, { isolationLevel: 'Serializable' })
}

export async function markPaymentAttemptAuthorized({
  client,
  orderId,
  attemptId,
  paymentId,
  providerOrderId,
  environment,
}) {
  return paymentTransaction(client, 'payment.capture.mark_authorized', async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${orderId} FOR UPDATE`
    await tx.$queryRaw`SELECT "id" FROM "PaymentAttempt" WHERE "id" = ${attemptId} FOR UPDATE`
    const [order, attempt] = await Promise.all([
      tx.order.findUnique({ where: { id: orderId }, include: { cancellationRequest: true } }),
      tx.paymentAttempt.findUnique({ where: { id: attemptId } }),
    ])
    if (!order || !attempt
      || attempt.orderId !== order.id
      || attempt.provider !== 'razorpay'
      || attempt.providerEnvironment !== environment
      || attempt.gatewayOrderId !== providerOrderId
      || attempt.currency !== 'INR'
      || Math.round(Number(order.total) * 100) !== attempt.amount
      || (attempt.gatewayPaymentId && attempt.gatewayPaymentId !== paymentId)) {
      return { result: 'conflict' }
    }

    if (order.paymentStatus === 'paid'
      && attempt.status === 'paid'
      && order.razorpayOrderId === providerOrderId
      && order.razorpayPaymentId === paymentId
      && attempt.gatewayPaymentId === paymentId) {
      return { result: 'already_paid' }
    }
    if (order.paymentStatus === 'paid'
      || order.status === 'cancelled'
      || ['requested', 'shipment_cancellation_pending', 'shipment_cancellation_failed'].includes(order.cancellationRequest?.status)
      || !AUTHORIZABLE_PAYMENT_ATTEMPT_STATUSES.includes(attempt.status)) {
      return { result: 'conflict' }
    }

    const updated = await tx.paymentAttempt.updateMany({
      where: {
        id: attempt.id,
        orderId: order.id,
        provider: 'razorpay',
        providerEnvironment: environment,
        gatewayOrderId: providerOrderId,
        gatewayPaymentId: attempt.gatewayPaymentId,
        amount: attempt.amount,
        currency: 'INR',
        status: { in: AUTHORIZABLE_PAYMENT_ATTEMPT_STATUSES },
      },
      data: {
        gatewayPaymentId: paymentId,
        status: 'authorized',
        failureReason: 'Payment is authorized; awaiting confirmed capture.',
      },
    })
    if (updated.count !== 1) return { result: 'conflict' }

    await tx.order.update({
      where: { id: order.id },
      data: { paymentStatus: 'processing', paymentUpdatedAt: new Date() },
    })
    return { result: 'authorized' }
  }, { isolationLevel: 'Serializable' })
}
