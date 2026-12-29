import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import {
  createPaymentAttempt,
  includeOrderItems,
  paymentAttemptProvider,
  paymentPayload,
  refreshOrder,
  releaseReservation,
  serializeCustomerOrder,
} from './order.controller.js'
import {
  assertPaymentDataEnvironment,
  fetchRazorpayPayment,
  razorpayCaptureMode,
  razorpayEnvironment,
  razorpayOrderExpiryDate,
  verifyRazorpayPayment,
} from '../payment.js'
import {
  mockPaymentsEnabled,
  paymentAvailable,
  paymentMode,
  razorpayPublicKeyId,
  simulateMockPaymentResult,
} from '../payment-provider.js'
import { releaseExpiredOnlineOrders } from '../maintenance.js'
import { enqueuePaymentOutbox, processPaymentOutbox } from '../payment-outbox.js'
import { runInBackground } from '../background.js'
import { persistCapturedPaymentForManualReview } from '../payment-capture-recovery.js'
import {
  isIdempotentPaidCallback,
  markPaymentAttemptAuthorized,
  markPaymentAttemptUnknown,
} from '../payment-attempt-state.js'
import { dispatchOrderNotifications } from '../order-notifications.js'
import { safeErrorMetadata } from '../safe-log-metadata.js'
import { paymentTransactionStage } from '../payment-diagnostics.js'
import { generateInvoicePdf, getInvoiceFilename } from '../invoice.js'
import { assignShipmentAwb, createOrderShipment, setMockShipmentStatus, shippingAvailable, shippingMode } from '../shipping.js'
import { reserveOrderItemStock } from '../product-inventory.js'
import {
  canFulfillCapturedPayment,
  createCancellationRequest,
  createReturnRequest,
} from '../order-lifecycle.js'
import { paymentTransaction } from '../payment-diagnostics.js'

function asyncRoute(handler) {
  return (request, response, next) => Promise.resolve(handler(request, response, next)).catch(next)
}

export async function persistProviderConfirmedPaymentFailure({
  client,
  orderId,
  attemptId,
  paymentId,
  providerOrderId,
  amount,
  environment,
  actorId,
}) {
  return paymentTransaction(client, 'payment.failure.commit', async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${orderId} FOR UPDATE`
    await tx.$queryRaw`SELECT "id" FROM "PaymentAttempt" WHERE "id" = ${attemptId} FOR UPDATE`
    const currentAttempt = await tx.paymentAttempt.findUnique({ where: { id: attemptId } })
    const current = await tx.order.findUnique({
      where: { id: orderId },
      include: { ...includeOrderItems, cancellationRequest: true },
    })
    if (!current || !currentAttempt
      || currentAttempt.orderId !== current.id
      || currentAttempt.provider !== 'razorpay'
      || currentAttempt.providerEnvironment !== environment
      || currentAttempt.gatewayOrderId !== providerOrderId
      || currentAttempt.amount !== amount
      || currentAttempt.currency !== 'INR'
      || Math.round(Number(current.total) * 100) !== amount) {
      return { result: 'conflict' }
    }
    if (current.paymentStatus === 'paid' || currentAttempt.status === 'paid') {
      return isIdempotentPaidCallback({
        order: current,
        attempt: currentAttempt,
        paymentId,
        providerOrderId,
        provider: 'razorpay',
        environment,
      })
        ? { result: 'already_paid' }
        : { result: 'conflict' }
    }
    if (!canFulfillCapturedPayment(current)
      || (currentAttempt.gatewayPaymentId && currentAttempt.gatewayPaymentId !== paymentId)) {
      return { result: 'conflict' }
    }
    if (currentAttempt.status === 'failed') {
      return { result: current.paymentStatus === 'failed' ? 'failed' : 'superseded' }
    }

    await tx.paymentAttempt.update({
      where: { id: currentAttempt.id },
      data: {
        gatewayPaymentId: paymentId,
        status: 'failed',
        failureReason: 'Payment was declined by the payment provider.',
      },
    })
    const currentCycleAttempt = Boolean(current.stockReserved
      && currentAttempt.stockReservationId
      && currentAttempt.stockReservationId === current.stockReservationId)
    if (current.stockReserved && !currentCycleAttempt) return { result: 'superseded' }
    if (currentCycleAttempt) await releaseReservation(tx, current, actorId)
    await tx.order.update({
      where: { id: current.id },
      data: { paymentStatus: 'failed', paymentUpdatedAt: new Date() },
    })
    await enqueuePaymentOutbox(tx, {
      orderId: current.id,
      attemptId: currentAttempt.id,
      eventType: 'payment_failure_notification',
    })
    return { result: 'failed' }
  })
}

export function registerOrderOperationRoutes(router, { prisma, authenticate }) {
  router.post('/orders/:id/cancellation-request', authenticate, asyncRoute(async (request, response) => {
    const orderId = z.string().trim().min(1).max(160).parse(request.params.id)
    const input = z.object({
      reason: z.string().trim().min(5).max(2000),
    }).strict().parse(request.body)
    try {
      const cancellationRequest = await prisma.$transaction((tx) => createCancellationRequest(tx, {
        orderId,
        customerId: request.user.id,
        reason: input.reason,
      }), { isolationLevel: 'Serializable' })
      response.status(201).json({ data: cancellationRequest })
    } catch (error) {
      if (error.code === 'P2034') {
        error.status = 409
        error.message = 'The order changed while submitting the request. Refresh the order and try again.'
      } else if (error.code === 'P2002') {
        error.status = 409
        error.message = 'A cancellation request already exists for this order.'
      }
      throw error
    }
  }))
  
  router.post('/orders/:id/return-request', authenticate, asyncRoute(async (request, response) => {
    const orderId = z.string().trim().min(1).max(160).parse(request.params.id)
    const input = z.object({
      reason: z.string().trim().min(5).max(2000),
      items: z.array(z.object({
        orderItemId: z.string().trim().min(1).max(160),
        quantity: z.number().int().positive(),
      }).strict()).min(1).max(100),
    }).strict().parse(request.body)
    try {
      const returnRequest = await prisma.$transaction((tx) => createReturnRequest(tx, {
        orderId,
        customerId: request.user.id,
        reason: input.reason,
        items: input.items,
      }), { isolationLevel: 'Serializable' })
      response.status(201).json({ data: returnRequest })
    } catch (error) {
      if (error.code === 'P2034') {
        error.status = 409
        error.message = 'The order changed while submitting the request. Refresh the order and try again.'
      } else if (error.code === 'P2002') {
        error.status = 409
        error.message = 'A return request already exists for this order.'
      }
      throw error
    }
  }))
  
  router.post('/orders/:id/payment/retry', authenticate, asyncRoute(async (request, response) => {
    if (!paymentAvailable()) {
      const error = new Error('Online payment is temporarily unavailable.')
      error.status = 503
      throw error
    }
    if (paymentMode() === 'razorpay') await assertPaymentDataEnvironment(prisma)
    await releaseExpiredOnlineOrders()
    let order = await prisma.order.findFirst({
      where: { id: request.params.id, userId: request.user.id, paymentMethod: 'online' },
      include: {
        items: true,
        cancellationRequest: true,
        paymentAttempts: { orderBy: { createdAt: 'desc' } },
      },
    })
    if (!order) return response.status(404).json({ error: { message: 'Order not found.' } })
    if (order.status === 'cancelled'
      || ['requested', 'shipment_cancellation_pending', 'shipment_cancellation_failed'].includes(order.cancellationRequest?.status)) {
      return response.status(409).json({ error: { message: 'Payment cannot be retried while this order cancellation is being reviewed.' } })
    }
    if (order.paymentStatus === 'paid') return response.status(409).json({ error: { message: 'This order is already paid.' } })
    const latestAttempt = order.paymentAttempts[0]
    if (latestAttempt?.status === 'authorized') {
      return response.status(409).json({
        error: { message: 'Payment is authorized and awaiting confirmed capture. Do not retry this payment.' },
      })
    }
    if (latestAttempt && ['creating', 'created', 'processing', 'unknown'].includes(latestAttempt.status)) {
      if (['creating', 'unknown'].includes(latestAttempt.status)) {
        return response.status(409).json({ error: { message: 'This payment operation is unresolved and requires manual reconciliation.' } })
      }
      return response.json({
        data: {
          order: serializeCustomerOrder(order),
          payment: paymentPayload(order, latestAttempt, paymentAttemptProvider(latestAttempt) === 'razorpay' ? razorpayPublicKeyId() : null),
        },
      })
    }
    try {
      order = await paymentTransaction(prisma, 'payment.retry.prepare', async (tx) => {
        const current = await tx.order.findFirst({
          where: { id: order.id, userId: request.user.id },
          include: { ...includeOrderItems, cancellationRequest: true },
        })
        if (!current || current.paymentStatus === 'paid' || current.status === 'cancelled'
          || ['requested', 'shipment_cancellation_pending', 'shipment_cancellation_failed'].includes(current.cancellationRequest?.status)) {
          const error = new Error('This order can no longer be paid.')
          error.status = 409
          throw error
        }
        const reservationId = current.stockReservationId || randomUUID()
        if (!current.stockReserved) {
          for (const item of current.items) {
            if (!await reserveOrderItemStock(tx, item, { reservationId })) {
              const error = new Error(`${item.productName} no longer has enough stock.`)
              error.status = 409
              throw error
            }
          }
        }
        if (current.couponCode && !current.couponUsageCounted) {
          const coupon = await tx.coupon.findUnique({ where: { code: current.couponCode } })
          if (!coupon || !coupon.isActive || (coupon.expiresAt && coupon.expiresAt <= new Date())
            || (coupon.usageLimit !== null && coupon.usageCount >= coupon.usageLimit)) {
            const error = new Error('The coupon on this order is no longer available. Please contact support.')
            error.status = 409
            throw error
          }
          await tx.coupon.update({ where: { code: coupon.code }, data: { usageCount: { increment: 1 } } })
        }
        return tx.order.update({
          where: { id: current.id },
          data: {
            stockReserved: true,
            stockReservationId: reservationId,
            couponUsageCounted: Boolean(current.couponCode) || current.couponUsageCounted,
            paymentStatus: 'processing',
            paymentExpiresAt: razorpayOrderExpiryDate(),
            paymentUpdatedAt: new Date(),
            status: 'pending',
          },
          include: includeOrderItems,
        })
      }, { isolationLevel: 'Serializable' })
      const { attempt, keyId } = await createPaymentAttempt(order, {
        correlationId: request.correlationId,
      })
      response.json({ data: { order: await refreshOrder(order.id), payment: paymentPayload(order, attempt, keyId) } })
    } catch (error) {
      if (error.code === 'P2028' && !error.status) {
        error.status = 409
        error.message = 'Payment preparation took too long. No provider retry was performed.'
      } else if (error.code === 'P2034') {
        error.status = 409
        error.message = 'The order changed while preparing payment. Please try again.'
      }
      throw error
    }
  }))
  
  router.post('/orders/:id/payment/verify', authenticate, asyncRoute(async (request, response) => {
    if (paymentMode() !== 'razorpay') return response.status(404).json({ error: { message: 'Payment verification route is unavailable.' } })
    await assertPaymentDataEnvironment(prisma)
    const input = z.object({
      attemptId: z.string().min(1),
      razorpay_order_id: z.string().min(1),
      razorpay_payment_id: z.string().min(1),
      razorpay_signature: z.string().regex(/^[a-f0-9]{64}$/i),
    }).parse(request.body)
    const order = await prisma.order.findFirst({ where: { id: request.params.id, userId: request.user.id, paymentMethod: 'online' } })
    if (!order) return response.status(404).json({ error: { message: 'Order not found.' } })
    const attempt = await prisma.paymentAttempt.findFirst({ where: { id: input.attemptId, orderId: order.id } })
    if (!attempt
      || paymentAttemptProvider(attempt) !== 'razorpay'
      || !razorpayEnvironment()
      || attempt.captureMode !== razorpayCaptureMode()
      || attempt.providerEnvironment !== razorpayEnvironment()
      || !attempt.gatewayOrderId
      || attempt.gatewayOrderId !== input.razorpay_order_id) {
      return response.status(400).json({ error: { message: 'The payment does not match this order.' } })
    }
    if (attempt.status === 'unknown') {
      return response.status(409).json({ error: { message: 'This payment outcome is uncertain and requires reconciliation.' } })
    }
    if (isIdempotentPaidCallback({
      order,
      attempt,
      paymentId: input.razorpay_payment_id,
      providerOrderId: input.razorpay_order_id,
      provider: 'razorpay',
      environment: razorpayEnvironment(),
    })) {
      return response.json({ data: await refreshOrder(order.id) })
    }
    let verified
    try {
      verified = await verifyRazorpayPayment({
        gatewayOrderId: attempt.gatewayOrderId,
        paymentId: input.razorpay_payment_id,
        signature: input.razorpay_signature,
        expectedAmount: attempt.amount,
      })
    } catch (error) {
      if (error.code === 'RAZORPAY_PAYMENT_FAILED') {
        const state = await persistProviderConfirmedPaymentFailure({
          client: prisma,
          orderId: order.id,
          attemptId: attempt.id,
          paymentId: input.razorpay_payment_id,
          providerOrderId: input.razorpay_order_id,
          amount: attempt.amount,
          environment: razorpayEnvironment(),
          actorId: request.user.id,
        })
        if (state.result === 'already_paid') {
          return response.json({ data: await refreshOrder(order.id) })
        }
        if (state.result === 'failed') {
          runInBackground('payment.verify.failure.outbox', () => processPaymentOutbox())
          return response.json({ data: await refreshOrder(order.id) })
        }
        if (state.result === 'superseded') {
          return response.status(202).json({
            data: { paymentStatus: 'processing', reconciliationRequired: true },
          })
        }
        return response.status(409).json({
          error: { message: 'Confirmed payment failure conflicts with current order evidence and requires reconciliation.' },
        })
      }
      if (error.code === 'RAZORPAY_CAPTURE_PENDING') {
        const state = await markPaymentAttemptAuthorized({
          client: prisma,
          orderId: order.id,
          attemptId: attempt.id,
          paymentId: input.razorpay_payment_id,
          providerOrderId: input.razorpay_order_id,
          environment: razorpayEnvironment(),
        })
        if (state.result === 'already_paid') {
          return response.json({ data: await refreshOrder(order.id) })
        }
        if (state.result !== 'authorized') {
          return response.status(409).json({
            error: { message: 'Payment authorization conflicts with current order evidence and requires reconciliation.' },
          })
        }
        return response.status(202).json({
          data: { paymentStatus: 'processing', authorizationPending: true },
        })
      }
      if (['RAZORPAY_PROVIDER_OUTCOME_UNKNOWN', 'RAZORPAY_PAYMENT_EVIDENCE_CONFLICT'].includes(error.code)) {
        const state = await markPaymentAttemptUnknown({
          client: prisma,
          orderId: order.id,
          attemptId: attempt.id,
          paymentId: input.razorpay_payment_id,
          providerOrderId: input.razorpay_order_id,
          environment: razorpayEnvironment(),
        })
        if (state.result === 'already_paid') {
          return response.json({ data: await refreshOrder(order.id) })
        }
        if (state.result !== 'unknown') {
          return response.status(409).json({
            error: { message: 'Payment state changed during verification and requires reconciliation.' },
          })
        }
        return response.status(202).json({
          data: { paymentStatus: 'processing', reconciliationRequired: true },
        })
      }
      throw error
    }
    if (!verified) return response.status(400).json({ error: { message: 'Payment verification failed. No order payment was recorded.' } })
    try {
      const updated = await paymentTransaction(prisma, 'payment.capture.commit', async (tx) => {
        await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${order.id} FOR UPDATE`
        await tx.$queryRaw`SELECT "id" FROM "PaymentAttempt" WHERE "id" = ${attempt.id} FOR UPDATE`
        const current = await tx.order.findUnique({
          where: { id: order.id },
          include: { items: true, cancellationRequest: true },
        })
        const currentAttempt = await tx.paymentAttempt.findUnique({ where: { id: attempt.id } })
        if (!current || !currentAttempt
          || currentAttempt.orderId !== current.id
          || currentAttempt.provider !== 'razorpay'
          || currentAttempt.providerEnvironment !== razorpayEnvironment()
          || currentAttempt.gatewayOrderId !== input.razorpay_order_id
          || currentAttempt.amount !== attempt.amount
          || currentAttempt.currency !== 'INR'
          || Math.round(Number(current.total) * 100) !== currentAttempt.amount
          || (currentAttempt.gatewayPaymentId && currentAttempt.gatewayPaymentId !== input.razorpay_payment_id)) {
          const error = new Error('Captured payment evidence no longer matches the durable payment operation.')
          error.status = 409
          error.code = 'PAYMENT_CAPTURE_EVIDENCE_CONFLICT'
          throw error
        }
        if (current.paymentStatus === 'paid') {
          if (isIdempotentPaidCallback({
            order: current,
            attempt: currentAttempt,
            paymentId: input.razorpay_payment_id,
            providerOrderId: input.razorpay_order_id,
            provider: 'razorpay',
            environment: razorpayEnvironment(),
          })) return current
          const error = new Error('Recorded payment state conflicts with the verified capture.')
          error.status = 409
          error.code = 'PAYMENT_CAPTURE_EVIDENCE_CONFLICT'
          throw error
        }
        if (!canFulfillCapturedPayment(current)) {
          const error = new Error('The captured payment cannot safely fulfil this order state and requires manual review.')
          error.status = 409
          error.code = 'PAYMENT_CAPTURE_STATE_REVIEW_REQUIRED'
          throw error
        }
        const reservationId = current.stockReservationId || randomUUID()
        if (!current.stockReserved) {
          for (const item of current.items) {
            if (!await reserveOrderItemStock(tx, item, { reservationId, actorId: request.user.id })) {
              const error = new Error('Payment was received, but the items are no longer available. Please contact customer support.')
              error.status = 409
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
          where: { id: currentAttempt.id },
          data: {
            gatewayPaymentId: input.razorpay_payment_id,
            status: 'paid',
            verifiedAt: new Date(),
            failureReason: null,
            stockReservationId: reservationId,
          },
        })
        const updatedOrder = await tx.order.update({
          where: { id: current.id },
          data: {
            razorpayOrderId: currentAttempt.gatewayOrderId,
            razorpayPaymentId: input.razorpay_payment_id,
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
          attemptId: currentAttempt.id,
          eventType: 'payment_success_notification',
        })
        await enqueuePaymentOutbox(tx, {
          orderId: current.id,
          attemptId: currentAttempt.id,
          eventType: 'payment_success_shipment',
        })
        return updatedOrder
      }, { isolationLevel: 'Serializable', maxWait: 10000, timeout: 15000 })
      const refreshed = await refreshOrder(updated.id)
      runInBackground('payment.verify.outbox', () => processPaymentOutbox())
      response.json({ data: refreshed })
    } catch (error) {
      if ([
        'PAYMENT_CAPTURE_STOCK_UNAVAILABLE',
        'PAYMENT_CAPTURE_EVIDENCE_CONFLICT',
        'PAYMENT_CAPTURE_STATE_REVIEW_REQUIRED',
        'P2028',
      ].includes(error.code)) {
        if (error.code === 'P2028') {
          console.error('Payment transaction failed; recording capture for review.', {
            requestId: request.correlationId,
            method: 'POST',
            route: '/orders/:id/payment/verify',
            operation: paymentTransactionStage(error),
            ...safeErrorMetadata(error, {
              operation: paymentTransactionStage(error),
              requestId: request.correlationId,
            }),
          })
        }
        const recovery = await persistCapturedPaymentForManualReview({
          orderId: order.id,
          attemptId: attempt.id,
          paymentId: input.razorpay_payment_id,
          providerOrderId: input.razorpay_order_id,
          amount: attempt.amount,
          currency: 'INR',
          environment: razorpayEnvironment(),
        })
        if (recovery.result === 'conflict') {
          return response.status(409).json({
            error: { message: 'The captured payment conflicts with current order evidence and requires manual review.' },
          })
        }
        runInBackground('payment.verify.recovery.outbox', () => processPaymentOutbox())
        return response.json({ data: await refreshOrder(order.id) })
      }
      if (error.code === 'P2034') {
        error.status = 409
        error.message = 'Payment was received but the order is being updated. Please refresh your order shortly.'
      }
      throw error
    }
  }))
  
  router.post('/orders/:id/payment/failure', authenticate, asyncRoute(async (request, response) => {
    if (paymentMode() !== 'razorpay') return response.status(404).json({ error: { message: 'Payment failure route is unavailable.' } })
    await assertPaymentDataEnvironment(prisma)
    const input = z.object({ attemptId: z.string().min(1), razorpay_payment_id: z.string().min(1) }).parse(request.body)
    const order = await prisma.order.findFirst({ where: { id: request.params.id, userId: request.user.id, paymentMethod: 'online' } })
    if (!order) return response.status(404).json({ error: { message: 'Order not found.' } })
    const attempt = await prisma.paymentAttempt.findFirst({ where: { id: input.attemptId, orderId: order.id } })
    if (!attempt || paymentAttemptProvider(attempt) !== 'razorpay'
      || !razorpayEnvironment()
      || attempt.captureMode !== razorpayCaptureMode()
      || attempt.providerEnvironment !== razorpayEnvironment()
      || !attempt.gatewayOrderId
      || attempt.status === 'unknown') {
      return response.status(404).json({ error: { message: 'Payment attempt not found or requires reconciliation.' } })
    }
    let payment
    try {
      payment = await fetchRazorpayPayment(input.razorpay_payment_id)
    } catch (error) {
      if (error.code !== 'RAZORPAY_PROVIDER_OUTCOME_UNKNOWN') throw error
      const state = await markPaymentAttemptUnknown({
        client: prisma,
        orderId: order.id,
        attemptId: attempt.id,
        paymentId: input.razorpay_payment_id,
        providerOrderId: attempt.gatewayOrderId,
        environment: razorpayEnvironment(),
      })
      if (state.result === 'already_paid') {
        return response.json({ data: await refreshOrder(order.id) })
      }
      if (state.result === 'unknown') {
        return response.status(202).json({
          data: { paymentStatus: 'processing', reconciliationRequired: true },
        })
      }
      return response.status(409).json({
        error: { message: 'Payment state conflicts with the provider response and requires reconciliation.' },
      })
    }
    if (payment.id !== input.razorpay_payment_id
      || payment.order_id !== attempt.gatewayOrderId
      || payment.amount !== attempt.amount
      || payment.currency !== 'INR') {
      return response.status(409).json({ error: { message: 'The payment provider has not confirmed a failed payment yet.' } })
    }
    if (payment.status === 'captured') {
      const recovery = await persistCapturedPaymentForManualReview({
        client: prisma,
        orderId: order.id,
        attemptId: attempt.id,
        paymentId: payment.id,
        providerOrderId: payment.order_id,
        amount: payment.amount,
        currency: payment.currency,
        environment: razorpayEnvironment(),
      })
      if (recovery.result === 'conflict') {
        return response.status(409).json({
          error: { message: 'The captured payment conflicts with current order evidence and requires manual review.' },
        })
      }
      runInBackground('payment.failure.recovery.outbox', () => processPaymentOutbox())
      return response.json({ data: await refreshOrder(order.id) })
    }
    if (payment.status === 'authorized') {
      const state = await markPaymentAttemptAuthorized({
        client: prisma,
        orderId: order.id,
        attemptId: attempt.id,
        paymentId: payment.id,
        providerOrderId: payment.order_id,
        environment: razorpayEnvironment(),
      })
      if (state.result === 'already_paid') {
        return response.json({ data: await refreshOrder(order.id) })
      }
      if (state.result === 'authorized') {
        return response.status(202).json({
          data: { paymentStatus: 'processing', authorizationPending: true },
        })
      }
      return response.status(409).json({
        error: { message: 'Payment authorization conflicts with current order evidence and requires reconciliation.' },
      })
    }
    if (payment.status !== 'failed') {
      const state = await markPaymentAttemptUnknown({
        client: prisma,
        orderId: order.id,
        attemptId: attempt.id,
        paymentId: payment.id,
        providerOrderId: payment.order_id,
        environment: razorpayEnvironment(),
      })
      if (state.result === 'already_paid') {
        return response.json({ data: await refreshOrder(order.id) })
      }
      if (state.result === 'unknown') {
        return response.status(202).json({
          data: { paymentStatus: 'processing', reconciliationRequired: true },
        })
      }
      return response.status(409).json({
        error: { message: 'Payment state conflicts with the provider response and requires reconciliation.' },
      })
    }
    const state = await persistProviderConfirmedPaymentFailure({
      client: prisma,
      orderId: order.id,
      attemptId: attempt.id,
      paymentId: input.razorpay_payment_id,
      providerOrderId: attempt.gatewayOrderId,
      amount: attempt.amount,
      environment: razorpayEnvironment(),
      actorId: request.user.id,
    })
    if (state.result === 'already_paid') {
      return response.json({ data: await refreshOrder(order.id) })
    }
    if (state.result === 'superseded') {
      return response.status(202).json({
        data: { paymentStatus: 'processing', reconciliationRequired: true },
      })
    }
    if (state.result === 'conflict') {
      return response.status(409).json({
        error: { message: 'Confirmed payment failure conflicts with current order evidence and requires reconciliation.' },
      })
    }
    runInBackground('payment.failure.outbox', () => processPaymentOutbox())
    response.json({ data: await refreshOrder(order.id) })
  }))
  
  router.post('/orders/:id/payment/mock-result', authenticate, asyncRoute(async (request, response) => {
    if (!mockPaymentsEnabled()) {
      return response.status(404).json({ error: { message: 'Payment simulation is unavailable.' } })
    }
    const input = z.object({
      attemptId: z.string().min(1),
      outcome: z.enum(['success', 'failure', 'cancelled', 'invalid_response', 'invalid_signature']),
    }).strict().parse(request.body)
    const order = await prisma.order.findFirst({
      where: { id: request.params.id, userId: request.user.id, paymentMethod: 'online' },
      include: { items: true, cancellationRequest: true },
    })
    if (!order) return response.status(404).json({ error: { message: 'Order not found.' } })
    if (!canFulfillCapturedPayment(order)) {
      return response.status(409).json({ error: { message: 'Payment cannot be completed while this order state requires review.' } })
    }
    if (order.paymentStatus === 'paid') return response.status(409).json({ error: { message: 'This order is already paid.' } })
    const attempt = await prisma.paymentAttempt.findFirst({ where: { id: input.attemptId, orderId: order.id } })
    if (!attempt || paymentAttemptProvider(attempt) !== 'mock' || !['created', 'processing'].includes(attempt.status)) {
      return response.status(409).json({ error: { message: 'This payment attempt is no longer active.' } })
    }
    const result = simulateMockPaymentResult(attempt, input.outcome)
    if (!result?.valid) {
      return response.status(400).json({ error: { message: 'Payment verification failed. No order payment was recorded.' } })
    }
    if (result.status === 'failed' || result.status === 'cancelled') {
      await paymentTransaction(prisma, 'payment.mock.failure.commit', async (tx) => {
        const current = await tx.order.findUnique({
          where: { id: order.id },
          include: { items: true, cancellationRequest: true },
        })
        if (!canFulfillCapturedPayment(current)) {
          const error = new Error('Payment cannot be completed while this order state requires review.')
          error.status = 409
          throw error
        }
        const currentAttempt = await tx.paymentAttempt.findUnique({ where: { id: attempt.id } })
        if (current.paymentStatus === 'paid') {
          const error = new Error('This order is already paid.')
          error.status = 409
          throw error
        }
        if (current.stockReserved && (!currentAttempt.stockReservationId
          || currentAttempt.stockReservationId !== current.stockReservationId)) {
          const error = new Error('This payment attempt belongs to an expired stock reservation.')
          error.status = 409
          throw error
        }
        await tx.paymentAttempt.update({
          where: { id: currentAttempt.id },
          data: {
            gatewayPaymentId: result.paymentId,
            status: result.status,
            failureReason: result.status === 'failed' ? 'Payment was declined in the payment simulator.' : 'Payment was cancelled.',
          },
        })
        if (currentAttempt.stockReservationId && currentAttempt.stockReservationId === current.stockReservationId) {
          await releaseReservation(tx, current, request.user.id)
        }
        await tx.order.update({
          where: { id: current.id },
          data: {
            paymentStatus: result.status,
            paymentUpdatedAt: new Date(),
            status: current.status,
          },
        })
      }, { isolationLevel: 'Serializable' })
      await dispatchOrderNotifications({ orderId: order.id, event: 'payment_failure', attemptId: attempt.id })
      return response.json({ data: await refreshOrder(order.id) })
    }
  
    const updated = await paymentTransaction(prisma, 'payment.mock.capture.commit', async (tx) => {
      const current = await tx.order.findUnique({
        where: { id: order.id },
        include: { items: true, cancellationRequest: true },
      })
      if (current.paymentStatus === 'paid') {
        const error = new Error('This order is already paid.')
        error.status = 409
        throw error
      }
      if (!canFulfillCapturedPayment(current)) {
        const error = new Error('Payment cannot be completed while this order state requires review.')
        error.status = 409
        throw error
      }
      const reservationId = current.stockReservationId || randomUUID()
      if (!current.stockReserved) {
        for (const item of current.items) {
          if (!await reserveOrderItemStock(tx, item, { reservationId, actorId: request.user.id })) {
            const error = new Error('Payment was received, but the items are no longer available. Please contact customer support.')
            error.status = 409
            throw error
          }
        }
      }
      if (current.couponCode && !current.couponUsageCounted) {
        await tx.coupon.updateMany({ where: { code: current.couponCode }, data: { usageCount: { increment: 1 } } })
      }
      await tx.paymentAttempt.update({
        where: { id: attempt.id },
        data: { gatewayPaymentId: result.paymentId, status: 'paid', verifiedAt: new Date(), failureReason: null },
      })
      return tx.order.update({
        where: { id: current.id },
        data: {
          razorpayOrderId: attempt.gatewayOrderId,
          razorpayPaymentId: result.paymentId,
          paymentStatus: 'paid',
          paymentUpdatedAt: new Date(),
          status: 'confirmed',
          stockReserved: true,
          stockReservationId: reservationId,
          couponUsageCounted: Boolean(current.couponCode),
        },
      })
    }, { isolationLevel: 'Serializable' })
    await dispatchOrderNotifications({ orderId: updated.id, event: 'payment_success', attemptId: attempt.id })
    await createOrderShipment(updated.id)
    response.json({ data: await refreshOrder(updated.id) })
  }))
  
  router.post('/orders/:id/shipment/retry', authenticate, asyncRoute(async (request, response) => {
    const order = await prisma.order.findFirst({
      where: {
        id: request.params.id,
        userId: request.user.id,
        OR: [{ paymentMethod: 'cod' }, { paymentStatus: 'paid' }],
      },
      include: includeOrderItems,
    })
    if (!order) return response.status(404).json({ error: { message: 'Order is not eligible for shipment.' } })
    if (!shippingAvailable()) return response.status(503).json({ error: { message: 'Shipping services are temporarily unavailable.' } })
    if (order.shipmentId && !(shippingMode() === 'mock' && order.shipmentStatus === 'failed')) {
      if (!order.awbCode && order.courierId && shippingMode() === 'shiprocket') {
        try {
          const tracking = await assignShipmentAwb(order.shipmentId, order.courierId)
          await prisma.order.update({
            where: { id: order.id },
            data: {
              awbCode: tracking.awbCode,
              courierName: tracking.courierName || order.courierName,
              trackingUrl: tracking.trackingUrl,
              shipmentStatus: tracking.shipmentStatus,
              shipmentError: null,
            },
          })
        } catch (error) {
          console.error('Unable to retry courier AWB assignment.', safeErrorMetadata(error))
          await prisma.order.update({ where: { id: order.id }, data: { shipmentError: error.message || 'AWB assignment failed.' } })
        }
      }
      await dispatchOrderNotifications({ orderId: order.id, event: 'shipment' })
      return response.json({ data: await refreshOrder(order.id) })
    }
    if (shippingMode() === 'mock' && order.shipmentStatus === 'failed') {
      await prisma.order.update({
        where: { id: order.id },
        data: { shipmentId: null, awbCode: null, trackingUrl: null, courierId: null, courierName: null },
      })
    }
    await createOrderShipment(order.id)
    response.json({ data: await refreshOrder(order.id) })
  }))
  
  router.post('/orders/:id/shipment/mock-status', authenticate, asyncRoute(async (request, response) => {
    if (shippingMode() !== 'mock') return response.status(404).json({ error: { message: 'Shipment simulation is unavailable.' } })
    const input = z.object({
      status: z.enum(['in_transit', 'out_for_delivery', 'delivered', 'failed']),
    }).strict().parse(request.body)
    const order = await prisma.order.findFirst({
      where: {
        id: request.params.id,
        userId: request.user.id,
        OR: [{ paymentMethod: 'cod' }, { paymentStatus: 'paid' }],
      },
      select: { id: true, shipmentId: true },
    })
    if (!order) return response.status(404).json({ error: { message: 'Order is not eligible for shipment.' } })
    if (!order.shipmentId) return response.status(409).json({ error: { message: 'Create a shipment before updating tracking.' } })
    await setMockShipmentStatus(order.id, input.status)
    response.json({ data: await refreshOrder(order.id) })
  }))
  
  router.get('/orders/:id/tracking', authenticate, asyncRoute(async (request, response) => {
    const order = await prisma.order.findFirst({
      where: {
        OR: [{ id: request.params.id }, { orderNumber: request.params.id }],
        userId: request.user.id,
      },
      select: {
        id: true,
        shipmentStatus: true,
        courierName: true,
        awbCode: true,
        trackingUrl: true,
        createdAt: true,
        shipmentCreatedAt: true,
        processingAt: true,
        shippedAt: true,
        deliveredAt: true,
        vendorOrders: {
          select: {
            id: true,
            vendorId: true,
            vendor: { select: { displayName: true } },
            shipment: {
              select: {
                id: true,
                method: true,
                status: true,
                courierName: true,
                trackingNumber: true,
                trackingUrl: true,
                dispatchDate: true,
                deliveredAt: true,
                trackingEvents: {
                  orderBy: [{ occurredAt: 'asc' }, { receivedAt: 'asc' }],
                  select: { status: true, description: true, location: true, occurredAt: true },
                },
              },
            },
          },
        },
      },
    })
    if (!order) return response.status(404).json({ error: { message: 'Order not found.' } })
    const shipments = (order.vendorOrders || [])
      .filter((vendorOrder) => vendorOrder.shipment)
      .map((vendorOrder) => ({
        id: vendorOrder.shipment.id,
        vendorId: vendorOrder.vendorId,
        vendorName: vendorOrder.vendor?.displayName || 'Vendor',
        method: vendorOrder.shipment.method,
        status: vendorOrder.shipment.status,
        courier: vendorOrder.shipment.courierName,
        trackingNumber: vendorOrder.shipment.trackingNumber,
        trackingUrl: vendorOrder.shipment.trackingUrl,
        dispatchDate: vendorOrder.shipment.dispatchDate,
        deliveredAt: vendorOrder.shipment.deliveredAt,
        events: vendorOrder.shipment.trackingEvents,
      }))
    const [storedEvents, mockEvents] = await Promise.all([
      prisma.orderTrackingEvent.findMany({
        where: { orderId: order.id },
        orderBy: [{ occurredAt: 'asc' }, { receivedAt: 'asc' }],
        select: { status: true, description: true, location: true, occurredAt: true },
      }),
      shippingMode() === 'mock'
        ? prisma.webhookEvent.findMany({
          where: { provider: 'mock-shipping', eventId: { startsWith: `${order.id}:` } },
          orderBy: { processedAt: 'asc' },
          select: { eventType: true, processedAt: true, receivedAt: true },
        })
        : Promise.resolve([]),
    ])
    response.json({
      data: {
        status: shipments.length ? null : order.shipmentStatus,
        courier: order.courierName,
        awbCode: order.awbCode,
        trackingUrl: order.trackingUrl,
        shipments,
        milestones: {
          orderedAt: order.createdAt,
          processingAt: order.processingAt || order.shipmentCreatedAt,
          shippedAt: order.shippedAt,
          deliveredAt: order.deliveredAt,
        },
        events: [
          ...storedEvents.map((event) => ({
            status: event.status,
            description: event.description,
            location: event.location,
            occurredAt: event.occurredAt,
          })),
          ...mockEvents.map((event) => ({
            status: event.eventType,
            occurredAt: event.processedAt || event.receivedAt,
          })),
        ].filter((event) => event.occurredAt),
      },
    })
  }))
  
  router.get('/orders/:id/invoice', authenticate, asyncRoute(async (request, response) => {
    const order = await prisma.order.findFirst({
      where: {
        OR: [{ id: request.params.id }, { orderNumber: request.params.id }],
        userId: request.user.id,
      },
      include: {
        user: { select: { name: true } },
        items: {
          select: {
            productName: true,
            quantity: true,
            unitPrice: true,
            lineTotal: true,
            freeDelivery: true,
            gstRate: true,
            taxableValue: true,
            gstAmount: true,
          },
        },
      },
    })
    if (!order) return response.status(404).json({ error: { message: 'Order not found.' } })
    const pdf = await generateInvoicePdf(order)
    response.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${getInvoiceFilename(order)}"`,
      'Content-Length': String(pdf.length),
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    })
    response.send(pdf)
  }))
}
