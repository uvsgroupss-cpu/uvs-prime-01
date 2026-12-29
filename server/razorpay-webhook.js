import { createHash, randomUUID } from 'node:crypto'
import { prisma } from './db.js'
import { assertPaymentDataEnvironment, razorpayEnvironment, verifyRazorpayWebhook } from './payment.js'
import { paymentMode } from './payment-provider.js'
import { releaseOrderItemStock, reserveOrderItemStock } from './product-inventory.js'
import { canFulfillCapturedPayment } from './order-lifecycle.js'
import { enqueuePaymentOutbox, processPaymentOutbox } from './payment-outbox.js'
import { runInBackground } from './background.js'
import { persistCapturedPaymentForManualReview } from './payment-capture-recovery.js'
import { paymentTransaction, paymentTransactionStage } from './payment-diagnostics.js'
import { safeErrorMetadata } from './safe-log-metadata.js'

function paymentEvidence(event) {
  const payment = event?.payload?.payment?.entity
  return {
    eventType: String(event?.event || 'unknown'),
    paymentId: typeof payment?.id === 'string' ? payment.id : null,
    providerOrderId: typeof payment?.order_id === 'string' ? payment.order_id : null,
    amount: Number.isSafeInteger(payment?.amount) ? payment.amount : null,
    currency: typeof payment?.currency === 'string' ? payment.currency : null,
    paymentStatus: typeof payment?.status === 'string' ? payment.status : null,
  }
}

function eventWhere(environment, eventId) {
  return {
    provider_providerEnvironment_eventId: {
      provider: 'razorpay',
      providerEnvironment: environment,
      eventId,
    },
  }
}

async function setEventState(tx, eventId, status, reason = null, processedAt = null) {
  return tx.webhookEvent.update({
    where: { id: eventId },
    data: {
      processingStatus: status,
      unmatchedReason: reason,
      processedAt,
    },
  })
}

async function applyCapturedPayment(tx, eventRecord, attempt, current, evidence) {
  const reservationId = current.stockReservationId || randomUUID()

  if (!current.stockReserved) {
    for (const item of current.items) {
      if (!await reserveOrderItemStock(tx, item, { reservationId })) {
        const error = new Error('Captured payment cannot currently be fulfilled.')
        error.code = 'PAYMENT_CAPTURE_STOCK_UNAVAILABLE'
        throw error
      }
    }
  }
  if (current.couponCode && !current.couponUsageCounted) {
    await tx.coupon.updateMany({
      where: { code: current.couponCode },
      data: { usageCount: { increment: 1 } },
    })
  }
  await tx.paymentAttempt.update({
    where: { id: attempt.id },
    data: {
      gatewayPaymentId: evidence.paymentId,
      status: 'paid',
      verifiedAt: new Date(),
      failureReason: null,
      stockReservationId: reservationId,
    },
  })
  await tx.order.update({
    where: { id: current.id },
    data: {
      razorpayOrderId: attempt.gatewayOrderId,
      razorpayPaymentId: evidence.paymentId,
      paymentStatus: 'paid',
      paymentUpdatedAt: new Date(),
      status: 'confirmed',
      stockReserved: true,
      stockReservationId: reservationId,
      couponUsageCounted: Boolean(current.couponCode),
    },
  })
  await enqueuePaymentOutbox(tx, {
    orderId: current.id,
    attemptId: attempt.id,
    eventType: 'payment_success_notification',
  })
  await enqueuePaymentOutbox(tx, {
    orderId: current.id,
    attemptId: attempt.id,
    eventType: 'payment_success_shipment',
  })
  await setEventState(tx, eventRecord.id, 'processed', null, new Date())
}

export async function processRazorpayWebhookEvent(eventRecord, environment, client = prisma) {
  const evidence = eventRecord.evidence
  if (!evidence || !evidence.paymentId || !evidence.providerOrderId) {
    await client.webhookEvent.update({
      where: { id: eventRecord.id },
      data: {
        processingStatus: 'unmatched',
        unmatchedReason: 'The signed event did not contain an unambiguous payment and provider order ID.',
        processedAt: null,
      },
    })
    return 'unmatched'
  }
  if (!['payment.authorized', 'payment.captured', 'order.paid', 'payment.failed'].includes(evidence.eventType)) {
    await client.webhookEvent.update({
      where: { id: eventRecord.id },
      data: { processingStatus: 'processed', unmatchedReason: null, processedAt: new Date() },
    })
    return 'processed'
  }

  try {
    return await paymentTransaction(client, 'payment.webhook.process', async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "WebhookEvent" WHERE "id" = ${eventRecord.id} FOR UPDATE`
      const currentEvent = await tx.webhookEvent.findUnique({ where: { id: eventRecord.id } })
      if (!currentEvent || ['processed', 'conflict'].includes(currentEvent.processingStatus)) {
        return currentEvent?.processingStatus || 'missing'
      }
      if (currentEvent.provider !== 'razorpay' || currentEvent.providerEnvironment !== environment) {
        await setEventState(tx, eventRecord.id, 'conflict', 'The webhook event belongs to a different provider environment.')
        return 'conflict'
      }
      const matchedAttempt = await tx.paymentAttempt.findFirst({
        where: {
          provider: 'razorpay',
          providerEnvironment: environment,
          gatewayOrderId: evidence.providerOrderId,
        },
      })
      if (!matchedAttempt) {
        await setEventState(
          tx,
          eventRecord.id,
          'unmatched',
          'No payment attempt has the exact provider order ID in this environment.',
        )
        return 'unmatched'
      }
      await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${matchedAttempt.orderId} FOR UPDATE`
      await tx.$queryRaw`SELECT "id" FROM "PaymentAttempt" WHERE "id" = ${matchedAttempt.id} FOR UPDATE`
      const attempt = await tx.paymentAttempt.findUnique({ where: { id: matchedAttempt.id } })
      if (!attempt
        || attempt.provider !== 'razorpay'
        || attempt.providerEnvironment !== environment
        || attempt.gatewayOrderId !== evidence.providerOrderId) {
        await setEventState(tx, eventRecord.id, 'conflict', 'The payment attempt changed while the webhook was being processed.')
        return 'conflict'
      }
      const current = await tx.order.findUnique({
        where: { id: attempt.orderId },
        include: { items: true, cancellationRequest: true },
      })
      if (!current
        || evidence.amount !== attempt.amount
        || evidence.currency !== 'INR'
        || Math.round(Number(current.total) * 100) !== attempt.amount) {
        await setEventState(tx, eventRecord.id, 'conflict', 'Provider payment amount or currency does not match the durable attempt.')
        return 'conflict'
      }

      if (evidence.eventType === 'payment.authorized') {
        if (evidence.paymentStatus !== 'authorized') {
          await setEventState(tx, eventRecord.id, 'conflict', 'Authorization event did not contain an authorized payment status.')
          return 'conflict'
        }
        if (attempt.gatewayPaymentId && attempt.gatewayPaymentId !== evidence.paymentId) {
          await setEventState(tx, eventRecord.id, 'conflict', 'The payment attempt already records different payment evidence.')
          return 'conflict'
        }
        if (current.paymentStatus === 'paid' || attempt.status === 'paid') {
          if (current.paymentStatus === 'paid'
            && current.razorpayOrderId === evidence.providerOrderId
            && current.razorpayPaymentId === evidence.paymentId
            && attempt.status === 'paid'
            && attempt.gatewayPaymentId === evidence.paymentId) {
            await setEventState(tx, eventRecord.id, 'processed', null, new Date())
            return 'processed'
          }
          await setEventState(tx, eventRecord.id, 'conflict', 'Authorization evidence conflicts with an already captured payment.')
          return 'conflict'
        }
        if (attempt.status === 'failed') {
          if (attempt.gatewayPaymentId !== evidence.paymentId) {
            await setEventState(tx, eventRecord.id, 'conflict', 'Authorization evidence cannot be matched to the failed payment attempt.')
            return 'conflict'
          }
          await setEventState(tx, eventRecord.id, 'processed', null, new Date())
          return 'processed'
        }
        if (!canFulfillCapturedPayment(current)) {
          await setEventState(tx, eventRecord.id, 'conflict', 'Authorization evidence cannot change this order state.')
          return 'conflict'
        }
        const updated = await tx.paymentAttempt.updateMany({
          where: {
            id: attempt.id,
            orderId: current.id,
            provider: 'razorpay',
            providerEnvironment: environment,
            gatewayOrderId: evidence.providerOrderId,
            gatewayPaymentId: attempt.gatewayPaymentId,
            amount: attempt.amount,
            currency: 'INR',
            status: { in: ['creating', 'created', 'processing', 'unknown', 'authorized'] },
          },
          data: {
            gatewayPaymentId: evidence.paymentId,
            status: 'authorized',
            failureReason: 'Payment is authorized; awaiting confirmed capture.',
          },
        })
        if (updated.count !== 1) {
          await setEventState(tx, eventRecord.id, 'conflict', 'Authorization state changed while the webhook was being processed.')
          return 'conflict'
        }
        await tx.order.update({
          where: { id: current.id },
          data: { paymentStatus: 'processing', paymentUpdatedAt: new Date() },
        })
        await setEventState(tx, eventRecord.id, 'processed', null, new Date())
        return 'processed'
      }

      if (evidence.eventType === 'payment.captured' || evidence.eventType === 'order.paid') {
        if (evidence.paymentStatus !== 'captured') {
          await setEventState(tx, eventRecord.id, 'conflict', 'Captured event did not contain a captured payment status.')
          return 'conflict'
        }
        if (attempt.gatewayPaymentId && attempt.gatewayPaymentId !== evidence.paymentId) {
          await setEventState(tx, eventRecord.id, 'conflict', 'The payment attempt already records different payment evidence.')
          return 'conflict'
        }
        if (current.paymentStatus === 'paid' || attempt.status === 'paid') {
          if (current.paymentStatus !== 'paid'
            || current.razorpayOrderId !== evidence.providerOrderId
            || current.razorpayPaymentId !== evidence.paymentId
            || attempt.status !== 'paid'
            || attempt.gatewayPaymentId !== evidence.paymentId) {
            await setEventState(tx, eventRecord.id, 'conflict', 'The paid order and attempt do not contain matching capture evidence.')
            return 'conflict'
          }
          await enqueuePaymentOutbox(tx, {
            orderId: current.id,
            attemptId: attempt.id,
            eventType: 'payment_success_notification',
          })
          await setEventState(tx, eventRecord.id, 'processed', null, new Date())
          return 'processed'
        }
        if (!canFulfillCapturedPayment(current)) {
          const error = new Error('Captured payment cannot safely fulfil this order state.')
          error.code = 'PAYMENT_CAPTURE_STATE_REVIEW_REQUIRED'
          throw error
        }
        await applyCapturedPayment(tx, eventRecord, attempt, current, evidence)
        return 'processed'
      }

      if (evidence.paymentStatus !== 'failed') {
        await setEventState(tx, eventRecord.id, 'conflict', 'Failed event did not contain a failed payment status.')
        return 'conflict'
      }
      if (current.paymentStatus === 'paid' || attempt.status === 'paid') {
        if (current.paymentStatus === 'paid'
          && current.razorpayOrderId === evidence.providerOrderId
          && current.razorpayPaymentId === evidence.paymentId
          && attempt.status === 'paid'
          && attempt.gatewayPaymentId === evidence.paymentId) {
          await setEventState(tx, eventRecord.id, 'processed', null, new Date())
          return 'processed'
        }
        await setEventState(tx, eventRecord.id, 'conflict', 'A failed event conflicts with an already captured payment.')
        return 'conflict'
      }
      if (!canFulfillCapturedPayment(current)) {
        await setEventState(tx, eventRecord.id, 'conflict', 'A failed payment event cannot change this order state.')
        return 'conflict'
      }
      if (attempt.gatewayPaymentId && attempt.gatewayPaymentId !== evidence.paymentId) {
        await setEventState(tx, eventRecord.id, 'conflict', 'A failed event conflicts with an already recorded or different payment.')
        return 'conflict'
      }
      if (current.paymentStatus !== 'paid') {
        await tx.paymentAttempt.update({
          where: { id: attempt.id },
          data: {
            gatewayPaymentId: evidence.paymentId,
            status: 'failed',
            failureReason: 'Payment was declined by the payment provider.',
          },
        })
        const activeAttempt = await tx.paymentAttempt.count({
          where: {
            orderId: current.id,
            status: { in: ['creating', 'created', 'processing', 'unknown', 'authorized'] },
            id: { not: attempt.id },
          },
        })
        if (!activeAttempt) {
          if (current.stockReserved) {
            if (!current.stockReservationId || attempt.stockReservationId !== current.stockReservationId) {
              await setEventState(tx, eventRecord.id, 'conflict', 'Payment failure is not associated with the current stock reservation.')
              return 'conflict'
            }
            for (const item of current.items) {
              await releaseOrderItemStock(tx, item, { reservationId: current.stockReservationId })
            }
          }
          if (current.couponUsageCounted && current.couponCode) {
            await tx.coupon.updateMany({
              where: { code: current.couponCode, usageCount: { gt: 0 } },
              data: { usageCount: { decrement: 1 } },
            })
          }
          await tx.order.update({
            where: { id: current.id },
            data: {
              paymentStatus: 'failed',
              paymentUpdatedAt: new Date(),
              stockReserved: false,
              stockReservationId: null,
              couponUsageCounted: false,
            },
          })
        }
        await enqueuePaymentOutbox(tx, {
          orderId: current.id,
          attemptId: attempt.id,
          eventType: 'payment_failure_notification',
        })
      }
      await setEventState(tx, eventRecord.id, 'processed', null, new Date())
      return 'processed'
    }, { isolationLevel: 'Serializable', maxWait: 10000, timeout: 15000 })
  } catch (error) {
    if (!['PAYMENT_CAPTURE_STOCK_UNAVAILABLE', 'PAYMENT_CAPTURE_STATE_REVIEW_REQUIRED'].includes(error.code)) throw error
    const recovery = await persistCapturedPaymentForManualReview({
      client,
      attemptId: undefined,
      paymentId: evidence.paymentId,
      providerOrderId: evidence.providerOrderId,
      amount: evidence.amount,
      currency: evidence.currency,
      environment,
      eventId: eventRecord.id,
    })
    return recovery.result === 'conflict' ? 'conflict' : 'processed'
  }
}

export async function replayRazorpayWebhookEvent(eventId, environment = razorpayEnvironment(), client = prisma) {
  if (!environment || !client) return 'unavailable'
  await assertPaymentDataEnvironment(client, environment)
  const eventRecord = await client.webhookEvent.findFirst({
    where: {
      id: eventId,
      provider: 'razorpay',
      providerEnvironment: environment,
      processingStatus: { in: ['received', 'unmatched'] },
    },
  })
  if (!eventRecord) return 'unavailable'
  const result = await processRazorpayWebhookEvent(eventRecord, environment, client)
  await processPaymentOutbox({ client })
  return result
}

export async function ingestRazorpayWebhookEvent({
  rawBody,
  eventId,
  environment,
  client = prisma,
  processEventRecord = processRazorpayWebhookEvent,
  deliverOutbox = true,
}) {
  const bodyDigest = createHash('sha256').update(rawBody).digest('hex')
  const evidence = paymentEvidence(JSON.parse(rawBody.toString('utf8')))
  let existing = await client.webhookEvent.findUnique({
    where: eventWhere(environment, eventId),
  })
  if (existing && existing.bodyDigest && existing.bodyDigest !== bodyDigest) {
    await client.webhookEvent.update({
      where: { id: existing.id },
      data: {
        processingStatus: 'conflict',
        conflictDigest: bodyDigest,
        unmatchedReason: 'The provider event ID was reused with a different signed payload.',
        processedAt: null,
      },
    })
    return { result: 'conflict', quarantined: true }
  }
  if (existing?.processingStatus === 'processed') return { result: 'processed', duplicate: true }
  if (existing?.processingStatus === 'conflict') return { result: 'conflict', quarantined: true }
  if (!existing) {
    try {
      existing = await client.webhookEvent.create({
        data: {
          provider: 'razorpay',
          providerEnvironment: environment,
          eventId,
          eventType: evidence.eventType,
          bodyDigest,
          processingStatus: 'received',
          evidence,
        },
      })
    } catch (error) {
      if (error.code !== 'P2002') throw error
      existing = await client.webhookEvent.findUnique({ where: eventWhere(environment, eventId) })
      if (!existing) throw error
      if (existing.bodyDigest !== bodyDigest) {
        await client.webhookEvent.update({
          where: { id: existing.id },
          data: {
            processingStatus: 'conflict',
            conflictDigest: bodyDigest,
            unmatchedReason: 'The provider event ID was reused with a different signed payload.',
            processedAt: null,
          },
        })
        return { result: 'conflict', quarantined: true }
      }
      if (existing.processingStatus === 'processed') return { result: 'processed', duplicate: true }
      if (existing.processingStatus === 'conflict') return { result: 'conflict', quarantined: true }
    }
  }
  const result = await processEventRecord(existing, environment, client)
  if (deliverOutbox) await processPaymentOutbox({ client })
  return { result, duplicate: false, quarantined: result === 'conflict' }
}

export function createRazorpayWebhookHandler({
  client = prisma,
  getPaymentMode = paymentMode,
  getEnvironment = razorpayEnvironment,
  verifySignature = verifyRazorpayWebhook,
  assertEnvironment = assertPaymentDataEnvironment,
  ingest = ingestRazorpayWebhookEvent,
} = {}) {
  return (request, response) => handleRazorpayWebhook(request, response, {
    client, getPaymentMode, getEnvironment, verifySignature, assertEnvironment, ingest,
  })
}

async function handleRazorpayWebhook(request, response, {
  client, getPaymentMode, getEnvironment, verifySignature, assertEnvironment, ingest,
}) {
  if (getPaymentMode() !== 'razorpay') {
    return response.status(404).json({ error: { message: 'Payment webhook is unavailable.' } })
  }
  const rawBody = request.body
  const signature = request.get('x-razorpay-signature')
  const environment = getEnvironment()
  if (!environment || !verifySignature(rawBody, signature)) {
    return response.status(401).json({ error: { message: 'Invalid payment webhook signature.' } })
  }
  await assertEnvironment(client, environment)
  try {
    JSON.parse(rawBody.toString('utf8'))
  } catch {
    return response.status(400).json({ error: { message: 'Webhook payload is invalid.' } })
  }
  const bodyDigest = createHash('sha256').update(rawBody).digest('hex')
  const eventId = request.get('x-razorpay-event-id') || bodyDigest
  if (typeof eventId !== 'string' || eventId.length > 255) {
    return response.status(400).json({ error: { message: 'Webhook event ID is invalid.' } })
  }

  try {
    const ingested = await ingest({
      rawBody,
      eventId,
      environment,
      client,
      deliverOutbox: false,
    })
    if (ingested.result === 'processed' && !ingested.duplicate) {
      runInBackground('payment.webhook.outbox', () => processPaymentOutbox({ client }))
    }
    response.status(200).json({
      data: {
        received: true,
        ...(ingested.duplicate ? { duplicate: true } : {}),
        ...(ingested.quarantined ? { quarantined: true } : {}),
        ...(ingested.result === 'unmatched' ? { reconciliationRequired: true } : {}),
      },
    })
  } catch (error) {
    console.error('Razorpay webhook processing failed.', {
      requestId: request.correlationId,
      method: 'POST',
      route: '/api/webhooks/razorpay',
      operation: paymentTransactionStage(error),
      ...safeErrorMetadata(error, {
        operation: paymentTransactionStage(error),
        requestId: request.correlationId,
      }),
    })
    response.status(500).json({ error: { message: 'Payment event could not be processed. The provider may retry.' } })
  }
}

export const razorpayWebhook = createRazorpayWebhookHandler()
