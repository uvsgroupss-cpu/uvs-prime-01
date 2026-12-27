import { performance } from 'node:perf_hooks'
import { randomInt, randomUUID } from 'node:crypto'
import { z } from 'zod'
import { prisma as defaultPrisma } from '../db.js'
import { assertPaymentDataEnvironment, razorpayCaptureMode, razorpayEnvironment, razorpayOrderExpiryDate } from '../payment.js'
import {
  createProviderPaymentOrder,
  mockPaymentsEnabled,
  paymentAvailable,
  paymentMode,
  razorpayPublicKeyId,
} from '../payment-provider.js'
import { createThrottledExpiredOrderCleanup } from '../maintenance.js'
import { dispatchOrderNotifications } from '../order-notifications.js'
import { calculateInclusiveGst } from '../gst.js'
import { codEnabled, createOrderShipment, resolveCourierMethod } from '../shipping.js'
import { releaseOrderItemStock, reserveOrderItemStock } from '../product-inventory.js'
import { resolveVariation } from '../product-variations.js'
import { resolveReturnPolicySnapshot, returnPolicyDisposition } from '../order-lifecycle.js'
import { availableProductOwnershipWhere, productQuerySchema } from '../product-search.js'
import { createVendorOrderRouting, vendorOrderSnapshotFields } from '../vendor-order-routing.js'
import { assertCodOrderValueEligible } from '../cod-eligibility.js'
import { serializeProduct } from './product.controller.js'
import { paymentTransaction } from '../payment-diagnostics.js'
import { safeErrorMetadata } from '../safe-log-metadata.js'

export const includeCart = {
  items: {
    include: {
      product: {
        include: {
          category: { select: { id: true, name: true, slug: true, commissionRate: true, isActive: true } },
          vendor: { select: { status: true, displayName: true } },
        },
      },
      variant: true,
    },
    orderBy: { createdAt: 'asc' },
  },
}
export const includeAvailableCart = {
  items: {
    where: {
      product: {
        isActive: true,
        status: 'published',
        ...availableProductOwnershipWhere(),
      },
      OR: [{ variantId: null }, { variant: { is: { isActive: true } } }],
    },
    include: {
      product: {
        include: {
          category: { select: { id: true, name: true, slug: true, commissionRate: true, isActive: true } },
          vendor: { select: { status: true, displayName: true } },
        },
      },
      variant: true,
    },
    orderBy: { createdAt: 'asc' },
  },
}
export const includeOrderItems = { items: true }
export const includeCustomerOrder = {
  items: true,
  vendorOrders: {
    select: {
      id: true,
      vendorId: true,
      vendor: { select: { displayName: true } },
      shipment: {
        include: {
          trackingEvents: {
            orderBy: [{ occurredAt: 'asc' }, { receivedAt: 'asc' }],
            select: { status: true, description: true, location: true, occurredAt: true },
          },
        },
      },
    },
  },
  cancellationRequest: true,
  returnRequest: { include: { items: true } },
  refundReviews: true,
}
const CHECKOUT_TRANSACTION_TIMEOUTS = { maxWait: 5_000, timeout: 10_000 }

function money(value) {
  return Number(value || 0)
}

export function isAvailableProduct(product) {
  return product.isActive
    && product.status === 'published'
    && (!product.vendorId || (
      product.vendor?.status === 'ACTIVE'
      && Boolean(product.categoryId)
      && product.category?.isActive === true
    ))
}

export function asMoney(value) {
  return Math.round(money(value) * 100) / 100
}

export function paymentAttemptProvider(attempt) {
  return attempt.provider || (attempt.gatewayOrderId?.startsWith('mock_order_') ? 'mock' : null)
}

export function paymentPayload(order, attempt, keyId) {
  const provider = paymentAttemptProvider(attempt)
  if (!provider || !attempt.gatewayOrderId) {
    const error = new Error('This payment operation is unresolved and requires reconciliation.')
    error.status = 409
    throw error
  }
  if (provider !== paymentMode()) {
    const error = new Error('This payment session belongs to another provider mode. Retry it after restoring its original mode.')
    error.status = 409
    throw error
  }
  if (provider === 'mock' && !mockPaymentsEnabled()) {
    const error = new Error('Mock payment sessions are unavailable in this runtime.')
    error.status = 503
    throw error
  }
  if (provider === 'razorpay'
    && (!razorpayEnvironment()
      || attempt.providerEnvironment !== razorpayEnvironment()
      || attempt.captureMode !== razorpayCaptureMode())) {
    const error = new Error('This payment session belongs to a different or unknown provider environment.')
    error.status = 409
    throw error
  }
  if (provider === 'razorpay' && !keyId) {
    const error = new Error('Razorpay credentials are not configured for this payment session.')
    error.status = 503
    throw error
  }
  return {
    orderId: order.id,
    orderNumber: order.orderNumber,
    attemptId: attempt.id,
    razorpayOrderId: attempt.gatewayOrderId,
    provider,
    ...(keyId ? { keyId } : {}),
    amount: attempt.amount,
    currency: attempt.currency,
  }
}

export async function createPaymentAttempt(order, {
  client = defaultPrisma,
  createProviderOrder = createProviderPaymentOrder,
  correlationId,
} = {}) {
  const current = await client.order.findUnique({
    where: { id: order.id },
    include: { cancellationRequest: true },
  })
  if (!current || current.status === 'cancelled'
    || ['requested', 'shipment_cancellation_pending', 'shipment_cancellation_failed'].includes(current.cancellationRequest?.status)) {
    const error = new Error('Payment cannot be started while this order cancellation is being reviewed.')
    error.status = 409
    throw error
  }
  if (!paymentAvailable()) {
    const error = new Error('Online payment is not configured. Choose Cash on Delivery or try later.')
    error.status = 503
    error.details = { orderId: order.id }
    throw error
  }
  const amount = Math.round(asMoney(order.total) * 100)
  const provider = paymentMode()
  const environment = provider === 'razorpay' ? razorpayEnvironment() : null
  if (provider === 'razorpay' && !environment) {
    const error = new Error('Razorpay is unavailable for this payment environment.')
    error.status = 503
    throw error
  }
  if (provider === 'razorpay') await assertPaymentDataEnvironment(client, environment)

  if (provider === 'mock') {
    const { gatewayOrder } = await createProviderOrder({
      orderNumber: order.orderNumber,
      amount,
      expiresAt: order.paymentExpiresAt || razorpayOrderExpiryDate(),
    })
    const attempt = await paymentTransaction(client, 'payment.mock.order.persist', async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${order.id} FOR UPDATE`
      const latest = await tx.order.findUnique({
        where: { id: order.id },
        include: { cancellationRequest: true },
      })
      if (!latest || latest.status === 'cancelled'
        || ['requested', 'shipment_cancellation_pending', 'shipment_cancellation_failed'].includes(latest.cancellationRequest?.status)) {
        const error = new Error('Payment cannot be started while this order cancellation is being reviewed.')
        error.status = 409
        throw error
      }
      const created = await tx.paymentAttempt.create({
        data: {
          orderId: order.id,
          provider,
          operationKey: randomUUID(),
          gatewayOrderId: gatewayOrder.id,
          amount,
          currency: 'INR',
          status: 'created',
          stockReservationId: latest.stockReservationId,
        },
      })
      await tx.order.update({
        where: { id: order.id },
        data: { razorpayOrderId: gatewayOrder.id, paymentStatus: 'processing', paymentUpdatedAt: new Date() },
      })
      return created
    }, { ...CHECKOUT_TRANSACTION_TIMEOUTS, isolationLevel: 'Serializable' })
    return { attempt, keyId: null }
  }

  const operation = await paymentTransaction(client, 'payment.intent.create', async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${order.id} FOR UPDATE`
    const latest = await tx.order.findUnique({
      where: { id: order.id },
      include: { cancellationRequest: true },
    })
    if (!latest || latest.status === 'cancelled'
      || ['requested', 'shipment_cancellation_pending', 'shipment_cancellation_failed'].includes(latest.cancellationRequest?.status)) {
      const error = new Error('Payment cannot be started while this order cancellation is being reviewed.')
      error.status = 409
      throw error
    }
    const active = await tx.paymentAttempt.findFirst({
      where: {
        orderId: order.id,
        status: { in: ['creating', 'created', 'processing', 'unknown', 'authorized'] },
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    })
    if (active) {
      if (active.status === 'created' && active.gatewayOrderId && active.providerEnvironment === environment) {
        return { attempt: active, shouldCreate: false }
      }
      const error = new Error('A payment operation is already in progress or requires manual reconciliation.')
      error.status = 409
      throw error
    }
    const attempt = await tx.paymentAttempt.create({
      data: {
        orderId: order.id,
        provider,
        providerEnvironment: environment,
        captureMode: razorpayCaptureMode(),
        operationKey: randomUUID(),
        amount,
        currency: 'INR',
        status: 'creating',
        creationStartedAt: new Date(),
        stockReservationId: latest.stockReservationId,
      },
    })
    await tx.order.update({
      where: { id: order.id },
      data: { paymentStatus: 'processing', paymentUpdatedAt: new Date() },
    })
    return { attempt, shouldCreate: true }
  }, { ...CHECKOUT_TRANSACTION_TIMEOUTS, isolationLevel: 'Serializable' })
  if (!operation.shouldCreate) {
    return { attempt: operation.attempt, keyId: razorpayPublicKeyId() }
  }

  let gatewayOrder
  let keyId
  try {
    ({ gatewayOrder, keyId } = await createProviderOrder({
      orderNumber: order.orderNumber,
      amount,
      expiresAt: order.paymentExpiresAt || razorpayOrderExpiryDate(),
    }))
  } catch (error) {
    const unknown = error.code === 'RAZORPAY_PROVIDER_OUTCOME_UNKNOWN'
    const data = {
      status: unknown ? 'unknown' : 'failed',
      failureReason: unknown
        ? 'The provider outcome is uncertain; manual reconciliation is required.'
        : 'The provider rejected payment order creation.',
    }
    if (unknown) {
      await client.paymentAttempt.update({
        where: { id: operation.attempt.id },
        data,
      })
    } else {
      await paymentTransaction(client, 'payment.order.reject', async (tx) => {
        await tx.paymentAttempt.update({
          where: { id: operation.attempt.id },
          data,
        })
        await tx.order.update({
          where: { id: order.id },
          data: { paymentStatus: 'failed', paymentUpdatedAt: new Date() },
        })
      }, { ...CHECKOUT_TRANSACTION_TIMEOUTS, isolationLevel: 'Serializable' })
    }
    throw error
  }

  const attempt = await paymentTransaction(client, 'payment.order.persist', async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${order.id} FOR UPDATE`
    const currentAttempt = await tx.paymentAttempt.findUnique({ where: { id: operation.attempt.id } })
    if (!currentAttempt || currentAttempt.status !== 'creating'
      || currentAttempt.providerEnvironment !== environment) {
      const error = new Error('The payment operation changed while the provider response was being saved.')
      error.status = 409
      throw error
    }
    const latestOrder = await tx.order.findUnique({
      where: { id: order.id },
      include: { cancellationRequest: true },
    })
    const cancellationInProgress = !latestOrder
      || latestOrder.status === 'cancelled'
      || ['requested', 'shipment_cancellation_pending', 'shipment_cancellation_failed'].includes(latestOrder.cancellationRequest?.status)
    if (cancellationInProgress) {
      await tx.paymentAttempt.update({
        where: { id: currentAttempt.id },
        data: {
          gatewayOrderId: gatewayOrder.id,
          status: 'unknown',
          failureReason: 'The order changed while creating the provider order; manual review is required.',
        },
      })
      return null
    }
    const created = await tx.paymentAttempt.update({
      where: { id: currentAttempt.id },
      data: { gatewayOrderId: gatewayOrder.id, status: 'created', failureReason: null },
    })
    await tx.order.update({
      where: { id: order.id },
      data: { razorpayOrderId: gatewayOrder.id, paymentStatus: 'processing', paymentUpdatedAt: new Date() },
    })
    return created
  }, { ...CHECKOUT_TRANSACTION_TIMEOUTS, isolationLevel: 'Serializable' }).catch(async (error) => {
    if (error.code === 'P2028') {
      console.error('Payment transaction failed.', {
        ...(correlationId ? { requestId: correlationId } : {}),
        operation: 'payment.order.persist',
        ...safeErrorMetadata(error, { operation: 'payment.order.persist', requestId: correlationId }),
      })
    }
    try {
      const currentAttempt = await client.paymentAttempt.findUnique({ where: { id: operation.attempt.id } })
      const currentOrder = await client.order.findUnique({
        where: { id: order.id },
        include: { cancellationRequest: true },
      })
      if (currentAttempt?.status === 'created'
        && currentAttempt.gatewayOrderId === gatewayOrder.id
        && currentAttempt.providerEnvironment === environment
        && currentOrder?.razorpayOrderId === gatewayOrder.id
        && currentOrder.status !== 'cancelled'
        && !['requested', 'shipment_cancellation_pending', 'shipment_cancellation_failed'].includes(currentOrder.cancellationRequest?.status)) {
        return currentAttempt
      }

      const recovered = await client.paymentAttempt.updateMany({
        where: {
          id: operation.attempt.id,
          status: 'creating',
          gatewayOrderId: null,
        },
        data: {
          gatewayOrderId: gatewayOrder.id,
          status: 'unknown',
          failureReason: 'The Razorpay order was created but checkout state could not be committed; manual reconciliation is required.',
        },
      })
      if (recovered.count !== 1 && currentAttempt?.gatewayOrderId !== gatewayOrder.id) {
        console.error('Known Razorpay order could not be attached to its payment attempt.', {
          ...(correlationId ? { requestId: correlationId } : {}),
          operation: 'payment.order.recover',
          ...safeErrorMetadata(error, { operation: 'payment.order.recover', requestId: correlationId }),
        })
      }
    } catch (recoveryError) {
      console.error('Known Razorpay order could not be recorded for reconciliation.', {
        ...(correlationId ? { requestId: correlationId } : {}),
        operation: 'payment.order.recover',
        ...safeErrorMetadata(recoveryError, { operation: 'payment.order.recover', requestId: correlationId }),
      })
    }
    error.status = 503
    error.message = 'The Razorpay order was created, but checkout could not save it. This payment requires reconciliation; do not retry yet.'
    throw error
  })
  if (!attempt) {
    const error = new Error('The order changed while creating the provider order. No checkout session was returned.')
    error.status = 409
    throw error
  }
  return { attempt, keyId }
}

export function serializeCustomerOrder(order) {
  if (!order) return null
  const shippingAddress = order.shippingAddress && typeof order.shippingAddress === 'object'
    ? Object.fromEntries(['fullName', 'phone', 'line1', 'locality', 'city', 'state', 'pincode', 'landmark']
      .filter((key) => order.shippingAddress[key] !== undefined && order.shippingAddress[key] !== null)
      .map((key) => [key, order.shippingAddress[key]]))
    : null
  return {
    id: order.id,
    orderNumber: order.orderNumber,
    items: (order.items || []).map((item) => ({
      id: item.id,
      productId: item.productId,
      variantId: item.variantId || null,
      sku: item.sku || null,
      variantAttributes: item.variantAttributes || null,
      productName: item.productName,
      productSlug: item.productSlug,
      returnPolicyDisposition: returnPolicyDisposition(item.returnPolicySnapshot),
      image: item.image,
      unitPrice: item.unitPrice,
      quantity: item.quantity,
      lineTotal: item.lineTotal,
      gstRate: item.gstRate,
      taxableValue: item.taxableValue,
      gstAmount: item.gstAmount,
      freeDelivery: item.freeDelivery ?? null,
    })),
    subtotal: order.subtotal,
    discount: order.discount,
    shipping: order.shipping,
    codFee: order.codFee ?? 0,
    total: order.total,
    couponCode: order.couponCode,
    deliveryMethod: order.deliveryMethod,
    courierMethod: order.courierMethod || null,
    paymentMethod: order.paymentMethod,
    paymentStatus: order.paymentStatus,
    status: order.status,
    processingAt: order.processingAt,
    shippedAt: order.shippedAt,
    deliveredAt: order.deliveredAt,
    shipments: (order.vendorOrders || []).filter((vendorOrder) => vendorOrder.shipment).map((vendorOrder) => ({
      id: vendorOrder.shipment.id,
      vendorId: vendorOrder.vendorId,
      vendorName: vendorOrder.vendor?.displayName || 'Vendor',
      method: vendorOrder.shipment.method,
      status: vendorOrder.shipment.status,
      courierName: vendorOrder.shipment.courierName,
      trackingNumber: vendorOrder.shipment.trackingNumber,
      trackingUrl: vendorOrder.shipment.trackingUrl,
      dispatchDate: vendorOrder.shipment.dispatchDate,
      deliveredAt: vendorOrder.shipment.deliveredAt,
      events: vendorOrder.shipment.trackingEvents || [],
    })),
    cancellationRequest: order.cancellationRequest ? {
      id: order.cancellationRequest.id,
      status: order.cancellationRequest.status,
      reason: order.cancellationRequest.reason,
      requestedAt: order.cancellationRequest.requestedAt,
      decidedAt: order.cancellationRequest.decidedAt,
      decisionNote: order.cancellationRequest.decisionNote,
      shipmentCancellationStatus: order.cancellationRequest.shipmentCancellationStatus,
      shipmentCancellationReference: order.cancellationRequest.shipmentCancellationReference,
      shipmentCancellationNote: order.cancellationRequest.shipmentCancellationNote,
    } : null,
    returnRequest: order.returnRequest ? {
      id: order.returnRequest.id,
      status: order.returnRequest.status,
      eligibility: order.returnRequest.eligibility,
      reason: order.returnRequest.reason,
      requestedAt: order.returnRequest.requestedAt,
      decidedAt: order.returnRequest.decidedAt,
      decisionNote: order.returnRequest.decisionNote,
      items: (order.returnRequest.items || []).map((item) => ({
        orderItemId: item.orderItemId,
        quantity: item.quantity,
      })),
    } : null,
    refundReviews: (order.refundReviews || []).map((review) => ({
      id: review.id,
      source: review.source,
      status: review.status,
      requestedAmount: review.requestedAmount,
      currency: review.currency,
      reason: review.reason,
      requestedAt: review.requestedAt,
      reviewedAt: review.reviewedAt,
      reviewNote: review.reviewNote,
    })),
    shippingAddress,
    shipmentStatus: order.shipmentStatus,
    courierName: order.courierName,
    awbCode: order.awbCode,
    trackingUrl: order.trackingUrl,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
  }
}

export async function refreshOrder(orderId, client = defaultPrisma) {
  return serializeCustomerOrder(await client.order.findUnique({ where: { id: orderId }, include: includeCustomerOrder }))
}

export async function releaseReservation(tx, order, actorId) {
  const reservationId = order.stockReservationId || randomUUID()
  if (order.stockReserved) {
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
  return tx.order.update({
    where: { id: order.id },
    data: { stockReserved: false, stockReservationId: null, couponUsageCounted: false },
    include: includeOrderItems,
  })
}

export function itemUnitPrice(item) {
  return money(item.variant?.price ?? item.product.price)
}

export function cartSubtotal(items) {
  return Math.round(items.reduce((sum, item) => sum + itemUnitPrice(item) * item.quantity, 0) * 100) / 100
}

export function serializeCart(cart) {
  return {
    id: cart.id,
    items: cart.items.map((item) => {
      const selected = item.variant
      const product = selected ? {
        ...item.product,
        id: selected.id,
        image: selected.image || item.product.image,
        price: selected.price,
        originalPrice: selected.originalPrice,
        stock: selected.stock,
        inStock: selected.stock > 0,
        productType: 'simple',
      } : item.product
      return {
        ...serializeProduct(product),
        stock: product.stock,
        id: selected?.id || item.product.id,
        productId: item.product.id,
        variantId: selected?.id || null,
        sku: selected?.sku || null,
        variantAttributes: selected?.attributes || null,
        variantLabel: selected ? Object.values(selected.attributes).join(' / ') : '',
        quantity: item.quantity,
      }
    }),
    count: cart.items.reduce((sum, item) => sum + item.quantity, 0),
    subtotal: cartSubtotal(cart.items),
  }
}

export async function getShippingConfig(client = defaultPrisma) {
  const config = await client.shippingConfig.findUnique({ where: { id: 'default' } })
  const values = {
    standardFee: config?.standardFee === null || config?.standardFee === undefined ? null : money(config.standardFee),
    expressFee: config?.expressFee === null || config?.expressFee === undefined ? null : money(config.expressFee),
    codFee: config?.codFee === null || config?.codFee === undefined ? null : money(config.codFee),
    freeShippingThreshold: config?.freeThreshold === null || config?.freeThreshold === undefined
      ? null
      : money(config.freeThreshold),
  }
  if (Object.values(values).some((value) => value !== null && (!Number.isFinite(value) || value < 0))) {
    const error = new Error('Shipping configuration is invalid.')
    error.status = 503
    error.code = 'SHIPPING_CONFIG_INVALID'
    throw error
  }
  return values
}

const INDIAN_STATE_CODES = new Map([
  ['ANDHRA PRADESH', 'AP'], ['ARUNACHAL PRADESH', 'AR'], ['ASSAM', 'AS'], ['BIHAR', 'BR'],
  ['CHHATTISGARH', 'CG'], ['GOA', 'GA'], ['GUJARAT', 'GJ'], ['HARYANA', 'HR'],
  ['HIMACHAL PRADESH', 'HP'], ['JHARKHAND', 'JH'], ['KARNATAKA', 'KA'], ['KERALA', 'KL'],
  ['MADHYA PRADESH', 'MP'], ['MAHARASHTRA', 'MH'], ['MANIPUR', 'MN'], ['MEGHALAYA', 'ML'],
  ['MIZORAM', 'MZ'], ['NAGALAND', 'NL'], ['ODISHA', 'OD'], ['PUNJAB', 'PB'],
  ['RAJASTHAN', 'RJ'], ['SIKKIM', 'SK'], ['TAMIL NADU', 'TN'], ['TELANGANA', 'TS'],
  ['TRIPURA', 'TR'], ['UTTAR PRADESH', 'UP'], ['UTTARAKHAND', 'UK'], ['WEST BENGAL', 'WB'],
  ['ANDAMAN AND NICOBAR ISLANDS', 'AN'], ['CHANDIGARH', 'CH'], ['DADRA AND NAGAR HAVELI AND DAMAN AND DIU', 'DH'],
  ['DELHI', 'DL'], ['JAMMU AND KASHMIR', 'JK'], ['LADAKH', 'LA'], ['LAKSHADWEEP', 'LD'],
  ['PUDUCHERRY', 'PY'],
])
const INDIAN_STATE_NAMES = new Map([...INDIAN_STATE_CODES].map(([name, code]) => [code, name]))

function shippingRegionCode(state, pincode) {
  const compact = String(state || '').trim().toUpperCase().replace(/[^A-Z]/g, '')
  if (INDIAN_STATE_NAMES.has(compact)) return compact
  for (const [name, code] of INDIAN_STATE_CODES) {
    if (name.replace(/\s+/g, '') === compact) return code
  }
  const normalizedState = String(state || '').trim().toUpperCase().replace(/\s+/g, ' ')
  const stateCode = INDIAN_STATE_CODES.get(normalizedState)
  if (stateCode) return stateCode

  const normalizedPincode = String(pincode || '').trim()
  if (/^6[0-6]\d{4}$/.test(normalizedPincode)) return 'TN'
  return 'IN:*'
}

function activeRulesForLocation(policy, regionCode, pincode) {
  const candidates = [
    ...(pincode ? [`PIN:${pincode}`] : []),
    regionCode,
    'IN:*',
  ]
  return [...new Set(candidates)].map((code) => activeRule(policy, code)).filter(Boolean)
}

function configuredRuleValue(rules, field) {
  return rules
    .map((rule) => rule[field])
    .find((value) => value !== null && value !== undefined) ?? null
}

function shippingPaise(value, field) {
  const amount = Number(value)
  const paise = Math.round(amount * 100)
  if (!Number.isFinite(amount) || amount < 0 || !Number.isSafeInteger(paise)) {
    const error = new Error(`${field} is invalid in the active shipping policy.`)
    error.status = 503
    throw error
  }
  return paise
}

function activeRule(policy, regionCode) {
  return policy?.rules?.find((rule) => rule.regionCode === regionCode) || null
}

function allocateGroupDiscount(groups, discountPaise) {
  const totalPaise = [...groups.values()].reduce((total, group) => total + group.subtotalPaise, 0)
  if (!Number.isSafeInteger(totalPaise) || discountPaise > totalPaise) {
    const error = new Error('Coupon discount cannot be allocated across the vendor shipments safely.')
    error.status = 503
    throw error
  }
  let remainingPaise = discountPaise
  const entries = [...groups.entries()]
  return new Map(entries.map(([vendorId, group], index) => {
    const allocatedPaise = index === entries.length - 1
      ? remainingPaise
      : Number((BigInt(discountPaise) * BigInt(group.subtotalPaise)) / BigInt(totalPaise || 1))
    remainingPaise -= allocatedPaise
    return [vendorId, allocatedPaise]
  }))
}

async function calculateGroupedShipping(
  items,
  subtotal,
  discount,
  deliveryMethod,
  state,
  pincode,
  client,
  requireConfiguredFee = false,
  preloadedConfig = undefined,
  preloadedPolicies = undefined,
) {
  const regionCode = shippingRegionCode(state, pincode)
  const vendorIds = [...new Set((items || []).map((item) => item.product?.vendorId).filter(Boolean))]
  let policies
  if (preloadedPolicies !== undefined) {
    policies = preloadedPolicies
  } else {
    if (typeof client.shippingPolicy?.findMany !== 'function') {
      const error = new Error('Persisted shipping policies are unavailable.')
      error.status = 503
      error.code = 'SHIPPING_POLICIES_UNAVAILABLE'
      throw error
    }
    policies = await client.shippingPolicy.findMany({
      where: {
        status: 'ACTIVE',
        effectiveAt: { lte: new Date() },
        OR: [
          { vendorId: null, policyKey: 'GLOBAL' },
          ...(vendorIds.length ? [{ vendorId: { in: vendorIds } }] : []),
        ],
      },
      include: { rules: true },
    })
  }
  const config = preloadedConfig ?? await getShippingConfig(client)
  const groups = new Map()
  if (items?.length) {
    for (const item of items) {
      const vendorId = item.product?.vendorId || null
      const unitPaise = shippingPaise(itemUnitPrice(item), 'Product price')
      const linePaise = unitPaise * item.quantity
      if (!Number.isSafeInteger(linePaise) || !Number.isInteger(item.quantity) || item.quantity < 1) {
        const error = new Error('Cart item quantity or price is invalid.')
        error.status = 400
        throw error
      }
      const currentGroup = groups.get(vendorId) || {
        subtotalPaise: 0,
        chargeableSubtotalPaise: 0,
        vendorName: item.product?.vendor?.displayName || (vendorId ? 'Vendor' : 'UVS Prime'),
      }
      groups.set(vendorId, {
        ...currentGroup,
        subtotalPaise: currentGroup.subtotalPaise + linePaise,
        chargeableSubtotalPaise: currentGroup.chargeableSubtotalPaise
          + (item.product?.commerceMetadata?.freeDelivery === true ? 0 : linePaise),
      })
    }
  } else {
    groups.set(null, {
      subtotalPaise: shippingPaise(subtotal, 'Order subtotal'),
      chargeableSubtotalPaise: shippingPaise(subtotal, 'Order subtotal'),
      vendorName: 'UVS Prime',
    })
  }

  const globalPolicy = policies.find((policy) => policy.vendorId === null && policy.policyKey === 'GLOBAL')
  const globalRules = activeRulesForLocation(globalPolicy, regionCode, pincode)
  const globalThresholdValue = configuredRuleValue(globalRules, 'freeShippingThreshold')
    ?? config.freeShippingThreshold
  const globalStandardFee = configuredRuleValue(globalRules, 'standardFee') ?? config.standardFee
  const globalExpressFee = configuredRuleValue(globalRules, 'expressFee') ?? config.expressFee
  const overrideVendorPolicies = globalPolicy?.source === 'ADMIN_OVERRIDE'
  const globalThreshold = globalThresholdValue === null || globalThresholdValue === undefined
    ? null
    : money(globalThresholdValue)
  const discountPaise = shippingPaise(discount, 'Coupon discount')
  const groupDiscounts = allocateGroupDiscount(groups, discountPaise)
  let totalPaise = 0
  const breakdown = []

  for (const [vendorId, group] of groups) {
    const groupSubtotalPaise = group.subtotalPaise
    const groupDiscountPaise = groupDiscounts.get(vendorId) || 0
    const chargeableSubtotalPaise = group.chargeableSubtotalPaise
    const chargeableDiscountPaise = groupSubtotalPaise > 0
      ? Number((BigInt(groupDiscountPaise) * BigInt(chargeableSubtotalPaise)) / BigInt(groupSubtotalPaise))
      : 0
    const discountedChargeableSubtotalPaise = chargeableSubtotalPaise - chargeableDiscountPaise
    const vendorPolicy = vendorId
      ? policies.find((policy) => policy.vendorId === vendorId && policy.status === 'ACTIVE')
      : null
    const vendorRules = activeRulesForLocation(vendorPolicy, regionCode, pincode)
    const vendorThreshold = configuredRuleValue(vendorRules, 'freeShippingThreshold')
    const vendorStandardFee = configuredRuleValue(vendorRules, 'standardFee')
    const vendorExpressFee = configuredRuleValue(vendorRules, 'expressFee')
    const threshold = overrideVendorPolicies
      ? globalThreshold ?? vendorThreshold
      : vendorThreshold ?? globalThreshold
    const standardFee = overrideVendorPolicies
      ? globalStandardFee ?? vendorStandardFee
      : vendorStandardFee ?? globalStandardFee
    const expressFee = overrideVendorPolicies
      ? globalExpressFee ?? vendorExpressFee
      : vendorExpressFee ?? globalExpressFee
    const fee = deliveryMethod === 'express' ? expressFee : standardFee
    let shippingPaiseForGroup = 0
    if ((chargeableSubtotalPaise > 0 || requireConfiguredFee) && (fee === null || fee === undefined)) {
      const error = new Error(`Shipping fees are not configured for region ${regionCode}.`)
      error.status = 503
      error.code = 'SHIPPING_FEE_NOT_CONFIGURED'
      error.deliveryMethod = deliveryMethod
      throw error
    }
    if (chargeableSubtotalPaise > 0 || requireConfiguredFee) {
      const feePaise = shippingPaise(fee, 'Shipping fee')
      const thresholdPaise = threshold === null || threshold === undefined
        ? null
        : shippingPaise(threshold, 'Free-shipping threshold')
      shippingPaiseForGroup = !requireConfiguredFee && deliveryMethod === 'standard'
        && thresholdPaise !== null
        && discountedChargeableSubtotalPaise >= thresholdPaise
        ? 0
        : feePaise
    }
    totalPaise += shippingPaiseForGroup
    breakdown.push({
      vendorId,
      vendorName: group.vendorName,
      subtotal: groupSubtotalPaise / 100,
      discount: groupDiscountPaise / 100,
      shipping: shippingPaiseForGroup / 100,
    })
  }

  if (!Number.isSafeInteger(totalPaise)) {
    const error = new Error('Calculated shipping cannot be represented safely.')
    error.status = 503
    throw error
  }
  return {
    shipping: totalPaise / 100,
    freeShippingThreshold: globalThreshold,
    shippingBreakdown: breakdown,
  }
}

export async function calculateTotals(
  subtotal,
  couponCode,
  deliveryMethod = 'standard',
  client = defaultPrisma,
  paymentMethod = 'online',
  shippingContext = {},
) {
  if (!Number.isFinite(subtotal) || subtotal < 0) {
    const error = new Error('Cart subtotal is invalid.')
    error.status = 400
    throw error
  }
  const config = shippingContext.shippingConfig ?? await getShippingConfig(client)
  const roundedSubtotal = Math.round(subtotal * 100) / 100
  let discount = 0
  let normalizedCoupon = null
  if (couponCode) {
    normalizedCoupon = couponCode.trim().toUpperCase()
    const coupon = await client.coupon.findUnique({ where: { code: normalizedCoupon } })
    if (!coupon || !coupon.isActive || (coupon.expiresAt && coupon.expiresAt <= new Date())
      || (coupon.usageLimit !== null && coupon.usageCount >= coupon.usageLimit)
      || subtotal < money(coupon.minOrderAmount)) {
      const error = new Error('This coupon is not valid for your order.')
      error.status = 400
      throw error
    }
    const couponValue = money(coupon.value)
    const maximumDiscount = coupon.maxDiscount === null ? null : money(coupon.maxDiscount)
    if (!Number.isFinite(couponValue) || couponValue <= 0
      || (coupon.type === 'percentage' && couponValue > 100)
      || (maximumDiscount !== null && (!Number.isFinite(maximumDiscount) || maximumDiscount < 0))) {
      console.error('Coupon has invalid discount configuration.', { code: normalizedCoupon })
      const error = new Error('This coupon is not valid for your order.')
      error.status = 400
      throw error
    }
    discount = coupon.type === 'percentage'
      ? roundedSubtotal * couponValue / 100
      : couponValue
    if (maximumDiscount !== null) discount = Math.min(discount, maximumDiscount)
    discount = Math.min(Math.round(discount * 100) / 100, roundedSubtotal)
  }
  const shippingTotals = await calculateGroupedShipping(
    shippingContext.items,
    roundedSubtotal,
    discount,
    deliveryMethod,
    shippingContext.state,
    shippingContext.pincode,
    client,
    shippingContext.requireConfiguredFee === true,
    config,
    shippingContext.shippingPolicies,
  )
  const shipping = shippingTotals.shipping
  if (paymentMethod === 'cod' && config.codFee === null) {
    const error = new Error('Cash-on-delivery fee is not configured.')
    error.status = 503
    error.code = 'COD_FEE_NOT_CONFIGURED'
    throw error
  }
  const codFee = paymentMethod === 'cod' ? config.codFee : 0
  const taxSnapshots = (shippingContext.items || []).map((item) => {
    if (!item?.product || !Number.isInteger(item.quantity) || item.quantity < 1) return null
    const lineTotal = Math.round(itemUnitPrice(item) * item.quantity * 100) / 100
    return calculateInclusiveGst(lineTotal, item.product.gstRate)
  })
  const taxAmount = taxSnapshots.length && taxSnapshots.every(Boolean)
    ? Math.round(taxSnapshots.reduce((sum, snapshot) => sum + snapshot.gstAmount, 0) * 100) / 100
    : null
  return {
    subtotal: roundedSubtotal,
    discount,
    shipping,
    codFee,
    taxAmount,
    total: Math.max(0, Math.round((roundedSubtotal - discount + shipping + codFee) * 100) / 100),
    couponCode: normalizedCoupon,
    freeShippingThreshold: shippingTotals.freeShippingThreshold,
    shippingBreakdown: shippingTotals.shippingBreakdown,
    deliveryMethod,
  }
}

export function pagination(request) {
  const input = productQuerySchema.pick({ page: true, limit: true }).parse(request.query)
  const page = Math.max(1, Number.parseInt(input.page, 10) || 1)
  const limit = Math.min(48, Math.max(1, Number.parseInt(input.limit, 10) || 12))
  return { page, limit, skip: (page - 1) * limit }
}

export function orderListData(order) {
  return {
    id: order.id,
    orderNumber: order.orderNumber,
    customer: { name: order.user.name, email: order.contactEmail },
    createdAt: order.createdAt,
    total: Number(order.total),
    paymentMethod: order.paymentMethod,
    paymentStatus: order.paymentStatus,
    status: order.status,
    shipmentStatus: order.shipmentStatus,
    courierName: order.courierName,
    awbCode: order.awbCode,
    trackingUrl: order.trackingUrl,
  }
}

export function orderDetailsData(order) {
  return {
    ...orderListData(order),
    customer: {
      name: order.user.name,
      email: order.contactEmail,
      phone: order.contactPhone,
    },
    currency: 'INR',
    subtotal: Number(order.subtotal),
    discount: Number(order.discount),
    shipping: Number(order.shipping),
    codFee: Number(order.codFee ?? 0),
    couponCode: order.couponCode,
    deliveryMethod: order.deliveryMethod,
    paymentUpdatedAt: order.paymentUpdatedAt,
    hasVerifiedCapturedPayment: Boolean(order.razorpayPaymentId && order.paymentAttempts?.some(
      (attempt) => attempt.status === 'paid' && attempt.gatewayPaymentId === order.razorpayPaymentId,
    )),
    shipment: {
      id: order.shipmentId,
      courier: order.courierName,
      awbCode: order.awbCode,
      trackingUrl: order.trackingUrl,
      status: order.shipmentStatus,
      createdAt: order.shipmentCreatedAt,
      error: order.shipmentError,
    },
    shippingAddress: order.shippingAddress,
    deliveredAt: order.deliveredAt,
    cancellationRequest: order.cancellationRequest ? {
      id: order.cancellationRequest.id,
      status: order.cancellationRequest.status,
      reason: order.cancellationRequest.reason,
      requestedAt: order.cancellationRequest.requestedAt,
      decidedAt: order.cancellationRequest.decidedAt,
      decisionNote: order.cancellationRequest.decisionNote,
      shipmentCancellationStatus: order.cancellationRequest.shipmentCancellationStatus,
      shipmentCancellationReference: order.cancellationRequest.shipmentCancellationReference,
      shipmentCancellationNote: order.cancellationRequest.shipmentCancellationNote,
    } : null,
    returnRequest: order.returnRequest ? {
      id: order.returnRequest.id,
      status: order.returnRequest.status,
      eligibility: order.returnRequest.eligibility,
      reason: order.returnRequest.reason,
      requestedAt: order.returnRequest.requestedAt,
      decidedAt: order.returnRequest.decidedAt,
      decisionNote: order.returnRequest.decisionNote,
      items: order.returnRequest.items.map((item) => ({
        orderItemId: item.orderItemId,
        quantity: item.quantity,
        orderItem: item.orderItem ? {
          name: item.orderItem.productName,
          quantity: item.orderItem.quantity,
          unitPrice: Number(item.orderItem.unitPrice),
          image: item.orderItem.image,
        } : null,
      })),
    } : null,
    refundReviews: (order.refundReviews || []).map((review) => ({
      id: review.id,
      source: review.source,
      cancellationRequestId: review.cancellationRequestId,
      returnRequestId: review.returnRequestId,
      status: review.status,
      requestedAmount: Number(review.requestedAmount),
      verifiedRefundableBalance: Number(review.verifiedRefundableBalance),
      currency: review.currency,
      reason: review.reason,
      requestedAt: review.requestedAt,
      reviewedAt: review.reviewedAt,
      reviewedByUserId: review.reviewedByUserId,
      reviewNote: review.reviewNote,
      paymentAttemptId: review.paymentAttemptId,
      verificationReference: review.verificationReference,
    })),
    items: order.items.map((item) => ({
      id: item.id,
      productId: item.productId,
      variantId: item.variantId || null,
      sku: item.sku || null,
      variantAttributes: item.variantAttributes || null,
      name: item.productName,
      slug: item.productSlug,
      image: item.image,
      quantity: item.quantity,
      unitPrice: Number(item.unitPrice),
      lineTotal: Number(item.lineTotal),
      freeDelivery: item.freeDelivery ?? null,
    })),
  }
}

const updateAdminOrderStatusSchema = z.object({
  status: z.enum(['processing']),
}).strict()

const includeAdminOrderDetails = {
  user: { select: { name: true } },
  cancellationRequest: true,
  returnRequest: { include: { items: { include: { orderItem: true } } } },
  refundReviews: true,
  paymentAttempts: { select: { status: true, gatewayPaymentId: true } },
  items: {
    select: {
      id: true,
      productId: true,
      productName: true,
      productSlug: true,
      image: true,
      quantity: true,
      unitPrice: true,
      lineTotal: true,
      freeDelivery: true,
    },
  },
}

async function lockCartOwner(tx, userId) {
  await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${userId} FOR UPDATE`
}

async function measureCartTransactionStage(stageTimings, name, operation) {
  const startedAt = performance.now()
  try {
    return await operation()
  } finally {
    stageTimings.push({
      name: `cart.${name}`,
      durationMs: Math.max(0, Math.round(performance.now() - startedAt)),
    })
  }
}

const CANCELLATION_BLOCKING_STATUSES = ['requested', 'shipment_cancellation_pending', 'shipment_cancellation_failed']
const triggerExpiredOnlineOrderCleanup = createThrottledExpiredOrderCleanup()

async function resolveDuplicateOrderResponse({ existing, input, courierMethod, prisma, response }) {
  if (existing.paymentMethod !== input.paymentMethod) {
    return response.status(409).json({ error: { message: 'This checkout request was already used for a different payment method.' } })
  }
  if (courierMethod && existing.courierMethod && existing.courierMethod !== courierMethod) {
    return response.status(409).json({ error: { message: 'This checkout request was already used for a different courier method.' } })
  }
  if (existing.status === 'cancelled'
    || CANCELLATION_BLOCKING_STATUSES.includes(existing.cancellationRequest?.status)) {
    return response.status(409).json({ error: { message: 'This order cannot continue while its cancellation request is being reviewed.' } })
  }
  if (input.paymentMethod === 'cod') {
    return response.json({ data: { order: serializeCustomerOrder(existing), payment: null } })
  }
  if (existing.paymentStatus === 'paid') {
    return response.json({ data: { order: serializeCustomerOrder(existing), payment: null } })
  }
  const latestAttempt = await prisma.paymentAttempt.findFirst({
    where: { orderId: existing.id },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
  })
  if (latestAttempt?.status === 'authorized') {
    return response.json({
      data: { order: serializeCustomerOrder(existing), payment: null, paymentPending: true },
    })
  }
  if (latestAttempt && ['creating', 'processing', 'unknown'].includes(latestAttempt.status)) {
    return response.status(409).json({
      error: { message: 'This payment operation is unresolved and requires manual reconciliation.' },
    })
  }
  if (latestAttempt?.status === 'created') {
    if (paymentAttemptProvider(latestAttempt) === 'razorpay') await assertPaymentDataEnvironment(prisma)
    return response.json({
      data: {
        order: serializeCustomerOrder(existing),
        payment: paymentPayload(existing, latestAttempt, paymentAttemptProvider(latestAttempt) === 'razorpay' ? razorpayPublicKeyId() : null),
      },
    })
  }
  return response.json({ data: { order: serializeCustomerOrder(existing), payment: null, retryPayment: true } })
}

export function createOrderController({ prisma, scheduleExpiredOrderCleanup = triggerExpiredOnlineOrderCleanup }) {
  return {
    getCart: async (request, response) => {
      const stageTimings = []
      const cart = await paymentTransaction(prisma, 'checkout.cart.read', async (tx) => {
        await measureCartTransactionStage(stageTimings, 'user-lock', () => lockCartOwner(tx, request.user.id))
        const ownedCart = await measureCartTransactionStage(stageTimings, 'cart-upsert', () => tx.cart.upsert({
          where: { userId: request.user.id },
          create: { userId: request.user.id },
          update: {},
        }))
        await measureCartTransactionStage(stageTimings, 'inactive-cleanup', () => tx.cartItem.deleteMany({
          where: { cartId: ownedCart.id, product: { isActive: false } },
        }))
        return measureCartTransactionStage(stageTimings, 'cart-load', () => tx.cart.findUnique({
          where: { id: ownedCart.id },
          include: includeAvailableCart,
        }))
      }, CHECKOUT_TRANSACTION_TIMEOUTS, stageTimings)
      response.json({ data: serializeCart(cart) })
    },

    addCartItem: async (request, response) => {
      const { productId, variantId, selection, quantity } = z.object({
        productId: z.string().trim().min(1).max(160),
        variantId: z.string().trim().min(1).max(191).optional(),
        selection: z.record(z.string(), z.string().trim().min(1).max(80)).optional(),
        quantity: z.number().int().min(1).max(50).default(1),
      }).strict().parse(request.body)
      const stageTimings = []
      const updatedCart = await paymentTransaction(prisma, 'checkout.cart.add', async (tx) => {
        await measureCartTransactionStage(stageTimings, 'user-lock', () => lockCartOwner(tx, request.user.id))
        const product = await measureCartTransactionStage(stageTimings, 'product-lookup', () => tx.product.findFirst({
          where: {
            isActive: true,
            status: 'published',
            AND: [
              { OR: [{ id: productId }, { slug: productId }] },
              availableProductOwnershipWhere(),
            ],
          },
          include: {
            variants: true,
            category: { select: { id: true, isActive: true, commissionRate: true } },
            vendor: { select: { status: true } },
          },
        }))
        if (!product || !isAvailableProduct(product)) return { error: 'Product not found.' }
        let variant = null
        if (product.productType === 'variable') {
          variant = variantId
            ? product.variants.find((item) => item.id === variantId && item.isActive)
            : resolveVariation(product.variants, product.variationAttributes, selection)
          if (!variant) return { error: 'Select a valid product variation.', status: 400 }
          if (variant.stock < quantity) return { error: 'There is not enough stock for that variation.', status: 409 }
        } else if (variantId || selection) {
          return { error: 'This product does not have variations.', status: 400 }
        }
        const cart = await measureCartTransactionStage(stageTimings, 'cart-upsert', () => tx.cart.upsert({
          where: { userId: request.user.id },
          create: { userId: request.user.id },
          update: {},
        }))
        const existing = await measureCartTransactionStage(stageTimings, 'item-lookup', () => tx.cartItem.findFirst({
          where: variant
            ? { cartId: cart.id, variantId: variant.id }
            : { cartId: cart.id, productId: product.id, variantId: null },
        }))
        const totalQuantity = (existing?.quantity || 0) + quantity
        if (totalQuantity > 50) return { error: 'A maximum of 50 units per product can be added to your cart.', status: 409 }
        if (totalQuantity > (variant ? variant.stock : product.stock)) return { error: 'There is not enough stock for that quantity.', status: 409 }
        if (existing) {
          await measureCartTransactionStage(stageTimings, 'item-write', () => tx.cartItem.update({
            where: { id: existing.id },
            data: { quantity: totalQuantity },
          }))
        } else {
          await measureCartTransactionStage(stageTimings, 'item-write', () => tx.cartItem.create({
            data: { cartId: cart.id, productId: product.id, variantId: variant?.id || null, quantity },
          }))
        }
        return measureCartTransactionStage(stageTimings, 'cart-load', () => tx.cart.findUnique({
          where: { id: cart.id },
          include: includeAvailableCart,
        }))
      }, CHECKOUT_TRANSACTION_TIMEOUTS, stageTimings)
      if (updatedCart?.error) {
        const status = updatedCart.status || 404
        return response.status(status).json({ error: { message: updatedCart.error } })
      }
      response.status(200).json({ data: serializeCart(updatedCart) })
    },

    updateCartItem: async (request, response) => {
      const { quantity } = z.object({ quantity: z.number().int().min(1).max(50) }).strict().parse(request.body)
      const updatedCart = await paymentTransaction(prisma, 'checkout.cart.update', async (tx) => {
        await lockCartOwner(tx, request.user.id)
        const cart = await tx.cart.findUnique({ where: { userId: request.user.id } })
        if (!cart) return { error: 'Cart item not found.' }
        const item = await tx.cartItem.findFirst({
          where: {
            cartId: cart.id,
            OR: [
              { variantId: request.params.productId },
              {
                variantId: null,
                product: { OR: [{ id: request.params.productId }, { slug: request.params.productId }] },
              },
            ],
          },
          include: {
            product: {
              include: {
                category: { select: { id: true, isActive: true, commissionRate: true } },
                vendor: { select: { status: true } },
              },
            },
            variant: true,
          },
        })
        if (!item) return { error: 'Cart item not found.' }
        if (!isAvailableProduct(item.product) || (item.variantId && !item.variant?.isActive)) {
          return { error: 'This product is no longer available.', status: 409 }
        }
        if (quantity > (item.variant?.stock ?? item.product.stock)) return { error: 'There is not enough stock for that quantity.', status: 409 }
        await tx.cartItem.update({ where: { id: item.id }, data: { quantity } })
        return tx.cart.findUnique({ where: { id: cart.id }, include: includeAvailableCart })
      })
      if (updatedCart?.error) {
        const status = updatedCart.status || 404
        return response.status(status).json({ error: { message: updatedCart.error } })
      }
      response.json({ data: serializeCart(updatedCart) })
    },

    removeCartItem: async (request, response) => {
      const updatedCart = await paymentTransaction(prisma, 'checkout.cart.remove', async (tx) => {
        await lockCartOwner(tx, request.user.id)
        const cart = await tx.cart.findUnique({ where: { userId: request.user.id } })
        if (!cart) return tx.cart.create({ data: { userId: request.user.id }, include: includeAvailableCart })
        await tx.cartItem.deleteMany({
          where: {
            cartId: cart.id,
            OR: [
              { variantId: request.params.productId },
              {
                variantId: null,
                product: { OR: [{ id: request.params.productId }, { slug: request.params.productId }] },
              },
            ],
          },
        })
        return tx.cart.findUnique({ where: { id: cart.id }, include: includeAvailableCart })
      })
      response.json({ data: serializeCart(updatedCart) })
    },

    clearCart: async (request, response) => {
      const cart = await paymentTransaction(prisma, 'checkout.cart.clear', async (tx) => {
        await lockCartOwner(tx, request.user.id)
        const ownedCart = await tx.cart.upsert({
          where: { userId: request.user.id },
          create: { userId: request.user.id },
          update: {},
        })
        await tx.cartItem.deleteMany({ where: { cartId: ownedCart.id } })
        return tx.cart.findUnique({ where: { id: ownedCart.id }, include: includeAvailableCart })
      })
      response.json({ data: serializeCart(cart) })
    },

    placeOrder: async (request, response) => {
      const input = z.object({
        addressId: z.string().trim().min(1).max(160),
        email: z.string().email().max(254),
        phone: z.string().regex(/^\+?[0-9]{10,14}$/),
        deliveryMethod: z.enum(['standard', 'express']).default('standard'),
        courierMethod: z.enum(['shiprocket', 'manual']).optional(),
        paymentMethod: z.enum(['cod', 'online']).default('cod'),
        couponCode: z.string().trim().max(50).optional(),
        requestId: z.string().uuid(),
      }).strict().parse(request.body)
      if (input.paymentMethod === 'online' && !paymentAvailable()) {
        const error = new Error('Online payment is temporarily unavailable. Choose Cash on Delivery or try later.')
        error.status = 503
        throw error
      }
      if (input.paymentMethod === 'online' && paymentMode() === 'razorpay') {
        await assertPaymentDataEnvironment(prisma)
      }
      if (input.paymentMethod === 'cod' && !codEnabled()) {
        const error = new Error('Cash on Delivery is not available for this order.')
        error.status = 400
        throw error
      }
      const existing = await prisma.order.findFirst({
        where: { userId: request.user.id, checkoutRequestId: input.requestId },
        include: includeCustomerOrder,
      })
      if (existing) {
        return resolveDuplicateOrderResponse({
          existing,
          input,
          courierMethod: input.courierMethod,
          prisma,
          response,
        })
      }
      const address = await prisma.address.findFirst({ where: { id: input.addressId, userId: request.user.id } })
      if (!address) return response.status(404).json({ error: { message: 'Select a saved delivery address to continue.' } })
      const courierMethod = await resolveCourierMethod({
        method: input.courierMethod,
        pincode: address.pincode,
        cod: input.paymentMethod === 'cod',
      }, { client: prisma })
      try {
        const order = await paymentTransaction(prisma, 'checkout.order.create', async (tx) => {
          await lockCartOwner(tx, request.user.id)
          const duplicate = await tx.order.findFirst({
            where: { userId: request.user.id, checkoutRequestId: input.requestId },
            include: includeCustomerOrder,
          })
          if (duplicate) {
            return { order: duplicate, duplicate: true }
          }

          const cart = await tx.cart.findUnique({ where: { userId: request.user.id }, include: includeCart })
          if (!cart?.items.length) {
            const error = new Error('Your cart is empty.')
            error.status = 400
            throw error
          }
          if (input.paymentMethod === 'cod' && cart.items.some((item) => item.product?.vendorId)) {
            const error = new Error('Cash on Delivery is unavailable for carts containing vendor-supplied items until vendor shipment COD eligibility is configured.')
            error.status = 422
            throw error
          }
          const orderedItems = [...cart.items].sort((left, right) => left.productId.localeCompare(right.productId))
          const unavailableItem = orderedItems.find((item) => !isAvailableProduct(item.product)
            || (item.product.productType === 'variable' && (!item.variantId || !item.variant?.isActive)))
          if (unavailableItem) {
            const error = new Error(`${unavailableItem.product.name} is no longer available.`)
            error.status = 409
            throw error
          }
          const outOfStockItem = orderedItems.find((item) => !Number.isInteger(item.quantity)
            || item.quantity < 1
            || item.quantity > (item.variant?.stock ?? item.product.stock))
          if (outOfStockItem) {
            const error = new Error(`${outOfStockItem.product.name} no longer has enough stock.`)
            error.status = 409
            throw error
          }
          const subtotal = cartSubtotal(cart.items)
          const totals = await calculateTotals(subtotal, input.couponCode, input.deliveryMethod, tx, input.paymentMethod, {
            items: cart.items,
            state: address.state,
            pincode: address.pincode,
          })
          if (input.paymentMethod === 'cod') assertCodOrderValueEligible(totals.total)
          let couponUsageCounted = false
          if (totals.couponCode) {
            const reservedCount = await tx.$executeRaw`
              UPDATE "Coupon"
              SET "usageCount" = "usageCount" + 1,
                  "updatedAt" = statement_timestamp()
              WHERE "code" = ${totals.couponCode}
                AND "isActive" = true
                AND ("expiresAt" IS NULL OR "expiresAt" > statement_timestamp())
                AND ("usageLimit" IS NULL OR "usageCount" < "usageLimit")
            `
            if (reservedCount !== 1) {
              const error = new Error('This coupon is no longer available or has reached its usage limit.')
              error.status = 409
              throw error
            }
            couponUsageCounted = true
          }
          const reservationId = randomUUID()
          const created = await tx.order.create({
            data: {
              orderNumber: `UVS-${Date.now().toString().slice(-8)}-${randomInt(0, 36 ** 4).toString(36).padStart(4, '0').toUpperCase()}`,
              userId: request.user.id,
              subtotal: totals.subtotal,
              discount: totals.discount,
              shipping: totals.shipping,
              codFee: totals.codFee,
              total: totals.total,
              couponCode: totals.couponCode,
              contactEmail: input.email,
              contactPhone: input.phone,
              deliveryMethod: input.deliveryMethod,
              courierMethod,
              paymentMethod: input.paymentMethod,
              paymentStatus: input.paymentMethod === 'online' ? 'processing' : 'pending',
              status: input.paymentMethod === 'online' ? 'pending' : 'confirmed',
              checkoutRequestId: input.requestId,
              couponUsageCounted,
              stockReserved: false,
              paymentExpiresAt: input.paymentMethod === 'online' ? razorpayOrderExpiryDate() : null,
              paymentUpdatedAt: new Date(),
              shippingAddress: { fullName: address.fullName, phone: address.phone, line1: address.line1, locality: address.locality, city: address.city, state: address.state, pincode: address.pincode, landmark: address.landmark },
            },
          })
          const vendorRouting = await createVendorOrderRouting(tx, created.id, cart.items, totals.discount)
          await tx.orderItem.createMany({
            data: cart.items.map((item) => {
              const itemTotal = itemUnitPrice(item) * item.quantity
              return {
                orderId: created.id,
                productId: item.productId,
                variantId: item.variantId || null,
                sku: item.variant?.sku || null,
                variantAttributes: item.variant?.attributes || undefined,
                productName: item.product.name,
                productSlug: item.product.slug,
                image: item.variant?.image || item.product.image,
                unitPrice: itemUnitPrice(item),
                quantity: item.quantity,
                lineTotal: asMoney(itemTotal),
                freeDelivery: item.product.commerceMetadata?.freeDelivery === true,
                ...(calculateInclusiveGst(itemTotal, item.product.gstRate) || {
                  gstRate: null,
                  taxableValue: null,
                  gstAmount: null,
                }),
                returnPolicySnapshot: resolveReturnPolicySnapshot(
                  item.product.commerceMetadata,
                  item.variant?.commerceMetadata,
                ),
                ...vendorOrderSnapshotFields(item.product, vendorRouting),
              }
            }),
          })
          const createdWithItems = await tx.order.findUnique({
            where: { id: created.id },
            include: includeOrderItems,
          })
          for (const item of createdWithItems.items) {
            if (!await reserveOrderItemStock(tx, item, { reservationId, actorId: request.user.id })) {
              const error = new Error(`${item.productName} no longer has enough stock.`)
              error.status = 409
              throw error
            }
          }
          const reservedOrder = await tx.order.update({
            where: { id: created.id },
            data: { stockReserved: true, stockReservationId: reservationId },
            include: includeOrderItems,
          })
          await tx.cartItem.deleteMany({ where: { cartId: cart.id } })
          return { order: reservedOrder, duplicate: false }
        }, { ...CHECKOUT_TRANSACTION_TIMEOUTS, isolationLevel: 'ReadCommitted' })
        if (order.duplicate) {
          return resolveDuplicateOrderResponse({
            existing: order.order,
            input,
            courierMethod,
            prisma,
            response,
          })
        }
        if (input.paymentMethod === 'cod') {
          await dispatchOrderNotifications({
            orderId: order.order.id,
            event: 'cod_confirmation',
          })
        }
        if (input.paymentMethod === 'online') {
          const { attempt, keyId } = await createPaymentAttempt(order.order, {
            client: prisma,
            correlationId: request.correlationId,
          })
          return response.status(201).json({
            data: {
              order: await refreshOrder(order.order.id, prisma),
              payment: paymentPayload(order.order, attempt, keyId),
            },
          })
        }
        await createOrderShipment(order.order.id)
        return response.status(201).json({
          data: { order: await refreshOrder(order.order.id, prisma), payment: null },
        })
      } catch (error) {
        if (error.code === 'P2034') {
          error.status = 409
          error.message = 'Your cart changed while placing this order. Please review your cart and try again.'
        }
        if (error.code === 'P2002') {
          const duplicate = await prisma.order.findFirst({
            where: { userId: request.user.id, checkoutRequestId: input.requestId },
            include: includeCustomerOrder,
          })
          if (duplicate) {
            return resolveDuplicateOrderResponse({
              existing: duplicate,
              input,
              courierMethod,
              prisma,
              response,
            })
          }
        }
        throw error
      }
    },

    listOrders: async (request, response) => {
      scheduleExpiredOrderCleanup()
      const { page, limit, skip } = pagination(request)
      const [data, total] = await Promise.all([
        prisma.order.findMany({
          where: { userId: request.user.id },
          include: includeOrderItems,
          orderBy: { createdAt: 'desc' },
          skip,
          take: limit,
        }),
        prisma.order.count({ where: { userId: request.user.id } }),
      ])
      response.json({
        data: data.map(serializeCustomerOrder),
        meta: { page, limit, total, pages: Math.ceil(total / limit) },
      })
    },

    getOrder: async (request, response) => {
      const order = await prisma.order.findFirst({
        where: { OR: [{ id: request.params.id }, { orderNumber: request.params.id }], userId: request.user.id },
        include: includeCustomerOrder,
      })
      if (!order) return response.status(404).json({ error: { message: 'Order not found.' } })
      response.json({ data: serializeCustomerOrder(order) })
    },

    updateAdminOrderStatus: async (request, response) => {
      const input = updateAdminOrderStatusSchema.parse(request.body)
      const order = await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${request.params.id} FOR UPDATE`
        const current = await tx.order.findUnique({
          where: { id: request.params.id },
          select: { id: true, status: true, cancellationRequest: { select: { status: true } } },
        })
        if (!current) return null
        if (current.cancellationRequest?.status === 'requested') {
          const error = new Error('Review the pending cancellation request before moving this order to processing.')
          error.status = 409
          throw error
        }
        if (current.status !== 'confirmed' || input.status !== 'processing') {
          const error = new Error('Only confirmed orders can be moved to processing. Payment and shipment workflows control all other status transitions.')
          error.status = 409
          throw error
        }
        const updated = await tx.order.updateMany({
          where: { id: current.id, status: 'confirmed' },
          data: { status: 'processing', processingAt: new Date() },
        })
        if (!updated.count) {
          const error = new Error('The order status changed before this update. Reload the order and try again.')
          error.status = 409
          throw error
        }
        return current
      }, { isolationLevel: 'Serializable' })
      if (!order) return response.status(404).json({ error: { message: 'Order not found.' } })
      const current = await prisma.order.findUnique({
        where: { id: order.id },
        include: includeAdminOrderDetails,
      })
      response.json({ data: orderDetailsData(current) })
    },
  }
}
