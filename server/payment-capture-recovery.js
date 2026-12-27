import { createHash } from 'node:crypto'
import { prisma } from './db.js'
import { canFulfillCapturedPayment, createCapturedPaymentReview } from './order-lifecycle.js'
import { enqueuePaymentOutbox } from './payment-outbox.js'
import { paymentTransaction } from './payment-diagnostics.js'

const CAPTURE_REVIEW_REASON = 'Verified payment was captured, but order fulfilment is not safe; manual reconciliation is required.'

function invalidEvidence() {
  const error = new Error('Captured payment evidence does not match the durable payment operation.')
  error.status = 409
  error.code = 'PAYMENT_CAPTURE_EVIDENCE_CONFLICT'
  return error
}

function eventEvidenceMatches(event, evidence) {
  return event.provider === 'razorpay'
    && event.providerEnvironment === evidence.environment
    && ['payment.captured', 'order.paid'].includes(event.evidence?.eventType)
    && event.evidence?.paymentStatus === 'captured'
    && event.evidence?.paymentId === evidence.paymentId
    && event.evidence?.providerOrderId === evidence.providerOrderId
    && event.evidence?.amount === evidence.amount
    && event.evidence?.currency === evidence.currency
}

async function setEventConflict(tx, eventId, reason) {
  await tx.webhookEvent.update({
    where: { id: eventId },
    data: { processingStatus: 'conflict', unmatchedReason: reason, processedAt: null },
  })
}

async function preserveCallbackConflict(tx, { orderId, attemptId, paymentId, providerOrderId, amount, currency, environment, reason }) {
  const details = {
    source: 'verified_callback',
    attemptId,
    paymentId,
    providerOrderId,
    amount,
    currency,
    environment,
    reason,
  }
  details.evidenceKey = createHash('sha256').update(JSON.stringify(details)).digest('hex')
  const existing = await tx.orderLifecycleEvent.findFirst({
    where: {
      orderId,
      eventType: 'payment_capture_conflict',
      details: { equals: details },
    },
    select: { id: true },
  })
  if (!existing) {
    await tx.orderLifecycleEvent.create({
      data: { orderId, eventType: 'payment_capture_conflict', details },
    })
  }
}

export async function persistCapturedPaymentForManualReview({
  client = prisma,
  orderId,
  attemptId,
  paymentId,
  providerOrderId,
  amount,
  currency,
  environment,
  eventId,
}) {
  if (!client || !['test', 'live'].includes(environment)
    || !paymentId || !providerOrderId
    || !Number.isSafeInteger(amount) || amount <= 0
    || currency !== 'INR') {
    throw invalidEvidence()
  }

  return paymentTransaction(client, 'payment.capture.recover', async (tx) => {
    let event = null
    if (eventId) {
      await tx.$queryRaw`SELECT "id" FROM "WebhookEvent" WHERE "id" = ${eventId} FOR UPDATE`
      event = await tx.webhookEvent.findUnique({ where: { id: eventId } })
      if (!event) throw invalidEvidence()
      if (event.processingStatus === 'processed') return { result: 'duplicate' }
      if (event.processingStatus === 'conflict') return { result: 'conflict' }
      if (!['received', 'unmatched'].includes(event.processingStatus)
        || !eventEvidenceMatches(event, { environment, paymentId, providerOrderId, amount, currency })) {
        await setEventConflict(tx, eventId, 'Captured webhook evidence changed or does not match the verified payment operation.')
        return { result: 'conflict' }
      }
    }

    const matchedAttempt = attemptId
      ? null
      : await tx.paymentAttempt.findFirst({
          where: {
            provider: 'razorpay',
            providerEnvironment: environment,
            gatewayOrderId: providerOrderId,
          },
        })
    const resolvedAttemptId = attemptId || matchedAttempt?.id
    const resolvedOrderId = orderId || matchedAttempt?.orderId
    if (!resolvedAttemptId || !resolvedOrderId) {
      if (eventId) {
        await setEventConflict(tx, eventId, 'The captured payment no longer matches an existing payment attempt.')
        return { result: 'conflict' }
      }
      throw invalidEvidence()
    }

    await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${resolvedOrderId} FOR UPDATE`
    await tx.$queryRaw`SELECT "id" FROM "PaymentAttempt" WHERE "id" = ${resolvedAttemptId} FOR UPDATE`
    const [order, attempt] = await Promise.all([
      tx.order.findUnique({
        where: { id: resolvedOrderId },
        include: { items: true, cancellationRequest: true },
      }),
      tx.paymentAttempt.findUnique({ where: { id: resolvedAttemptId } }),
    ])
    if (!order || !attempt
      || attempt.orderId !== order.id
      || order.paymentMethod !== 'online'
      || attempt.provider !== 'razorpay'
      || attempt.providerEnvironment !== environment
      || attempt.gatewayOrderId !== providerOrderId
      || amount !== attempt.amount
      || attempt.currency !== 'INR'
      || currency !== 'INR'
      || Math.round(Number(order.total) * 100) !== amount) {
      if (eventId) {
        await setEventConflict(tx, eventId, 'Captured payment evidence does not match the order, attempt, amount, currency, or environment.')
        return { result: 'conflict' }
      }
      if (order) {
        await preserveCallbackConflict(tx, {
          orderId: order.id,
          attemptId: resolvedAttemptId,
          paymentId,
          providerOrderId,
          amount,
          currency,
          environment,
          reason: 'Captured payment evidence does not match the order, attempt, amount, currency, or environment.',
        })
      }
      return { result: 'conflict' }
    }

    const paidStateConflictsWithEvidence = order.paymentStatus === 'paid'
      && (order.razorpayPaymentId !== paymentId
        || order.razorpayOrderId !== providerOrderId
        || attempt.status !== 'paid'
        || attempt.gatewayPaymentId !== paymentId)
    if ((attempt.gatewayPaymentId && attempt.gatewayPaymentId !== paymentId)
      || paidStateConflictsWithEvidence) {
      if (eventId) {
        await setEventConflict(tx, eventId, 'Captured payment evidence conflicts with the already-paid order or attempt state.')
        return { result: 'conflict' }
      }
      await preserveCallbackConflict(tx, {
        orderId: order.id,
        attemptId: attempt.id,
        paymentId,
        providerOrderId,
        amount,
        currency,
        environment,
        reason: 'Captured payment evidence conflicts with the already-paid order or attempt state.',
      })
      return { result: 'conflict' }
    }

    const alreadyCaptured = order.paymentStatus === 'paid'
      && attempt.status === 'paid'
      && attempt.gatewayPaymentId === paymentId
    const manualReviewRequired = !alreadyCaptured
      || !order.stockReserved
      || !canFulfillCapturedPayment(order)
    if (!alreadyCaptured) {
      await tx.paymentAttempt.update({
        where: { id: attempt.id },
        data: {
          gatewayPaymentId: paymentId,
          status: 'paid',
          verifiedAt: attempt.verifiedAt || new Date(),
          failureReason: CAPTURE_REVIEW_REASON,
        },
      })
      await tx.order.update({
        where: { id: order.id },
        data: {
          razorpayOrderId: providerOrderId,
          razorpayPaymentId: paymentId,
          paymentStatus: 'paid',
          paymentUpdatedAt: new Date(),
          status: order.status,
        },
      })
    }

    if (manualReviewRequired) {
      const existingReview = await tx.refundReview.findFirst({
        where: {
          paymentAttemptId: attempt.id,
          source: 'manual_verification',
        },
        select: { id: true },
      })
      if (!existingReview) {
        await createCapturedPaymentReview(
          tx,
          {
            ...order,
            paymentStatus: 'paid',
            razorpayOrderId: providerOrderId,
            razorpayPaymentId: paymentId,
          },
          'manual_verification',
          null,
          CAPTURE_REVIEW_REASON,
          Number(order.total),
        )
      }
    }
    if (manualReviewRequired) {
      await enqueuePaymentOutbox(tx, {
        orderId: order.id,
        attemptId: attempt.id,
        eventType: 'payment_success_notification',
      })
    }

    if (eventId) {
      await tx.webhookEvent.update({
        where: { id: eventId },
        data: {
          processingStatus: 'processed',
          unmatchedReason: manualReviewRequired ? CAPTURE_REVIEW_REASON : null,
          processedAt: new Date(),
        },
      })
    }
    return { result: alreadyCaptured ? 'duplicate' : 'recorded' }
  }, { isolationLevel: 'Serializable' })
}
