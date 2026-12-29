import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { RECOGNIZED_REVENUE_WHERE } from '../admin-metrics.js'
import { paymentAvailable, paymentMode } from '../payment-provider.js'
import { createOrderShipment, shippingAvailable, shippingMode } from '../shipping.js'
import { generateInvoicePdf, getInvoiceFilename } from '../invoice.js'
import { setStockLevel, stockIdempotencyKey } from '../product-inventory.js'
import { LOW_STOCK_THRESHOLD } from '../product-constants.js'
import { isSafeProductImage, productImageSchema } from '../product-validation.js'
import { invalidatePublicCatalogCache } from '../public-catalog-cache.js'
import { orderDetailsData, orderListData } from './order.controller.js'
import { assertPaymentDataEnvironment, fetchRazorpayTestOrder, razorpayEnvironment } from '../payment.js'
import { assertRuntimeDatabaseTarget } from '../database-target.js'
import { replayRazorpayWebhookEvent } from '../razorpay-webhook.js'
import {
  confirmShipmentCancellation,
  createManualRefundReview,
  decideCancellation,
  decideRefundReview,
  decideReturn,
} from '../order-lifecycle.js'

const ORDER_STATUSES = ['pending', 'confirmed', 'processing', 'shipped', 'delivered', 'cancelled']
const PAYMENT_STATUSES = ['pending', 'processing', 'paid', 'failed', 'cancelled', 'refunded']
const STALE_PAYMENT_CREATION_AGE_MS = 5 * 60 * 1000
const TEST_ORDER_DIAGNOSTIC_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000
const PROVIDER_ORDER_ID_SCHEMA = z.string().regex(/^order_[A-Za-z0-9_-]{1,72}$/)

function paymentReconciliationConflict(message = 'The payment attempt changed or conflicts with existing provider-order evidence.') {
  return Object.assign(new Error(message), { status: 409 })
}

function catalogSlug(value) {
  return value.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
}

function normalizedAttributeTerms(attribute) {
  const values = Array.isArray(attribute.values) ? attribute.values : []
  return values.map((value, index) => {
    const term = typeof value === 'string' ? { name: value } : value
    return {
      id: typeof term.id === 'string' && term.id ? term.id : `term-${catalogSlug(term.name || '')}`,
      name: String(term.name || ''),
      slug: String(term.slug || catalogSlug(term.name || '')),
      description: String(term.description || ''),
      image: typeof term.image === 'string' ? term.image : null,
      ...(typeof term.color === 'string' ? { color: term.color } : {}),
      sortOrder: Number.isInteger(term.sortOrder) ? term.sortOrder : index,
      count: Number.isInteger(term.count) ? term.count : 0,
    }
  }).filter((term) => term.name)
}

function attributeData(attribute, { legacy = false, counts = new Map() } = {}) {
  const terms = normalizedAttributeTerms(attribute).map((term) => ({
    ...term,
    count: counts.get(`${attribute.name.toLowerCase()}\u0000${term.name.toLowerCase()}`) || 0,
  }))
  const type = String(attribute.type || 'select')
  const orderValue = String(attribute.orderBy || 'Custom ordering').toLowerCase()
  const shapeValue = String(attribute.shapeStyle || 'Global').toLowerCase()
  return {
    ...attribute,
    type: legacy ? type.toLowerCase() : `${type.charAt(0).toUpperCase()}${type.slice(1).toLowerCase()}`,
    orderBy: orderValue === 'custom' || orderValue === 'custom ordering' ? 'Custom ordering'
      : orderValue === 'name (numeric)' ? 'Name (numeric)'
        : orderValue === 'term id' ? 'Term ID' : 'Name',
    enableArchives: attribute.enableArchives === true,
    shapeStyle: shapeValue === 'circle' ? 'Circle' : shapeValue === 'square' ? 'Square'
      : shapeValue === 'rounded' ? 'Rounded' : 'Global',
    values: terms.map((term) => term.name),
    terms,
  }
}

async function attributesWithTermCounts(prisma, { legacy = false } = {}) {
  const [attributes, products] = await Promise.all([
    prisma.productAttribute.findMany({ orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }] }),
    prisma.product.findMany({ select: { variationAttributes: true, variants: { select: { attributes: true } } } }),
  ])
  const counts = new Map()
  for (const product of products) {
    const productTerms = new Set()
    for (const attribute of Array.isArray(product.variationAttributes) ? product.variationAttributes : []) {
      const values = Array.isArray(attribute.values) ? attribute.values : []
      for (const value of new Set(values)) {
        if (typeof value === 'string' && value) productTerms.add(`${String(attribute.name).toLowerCase()}\u0000${value.toLowerCase()}`)
      }
    }
    for (const variant of product.variants || []) {
      for (const [name, value] of Object.entries(variant.attributes || {})) {
        if (typeof value === 'string' && value) productTerms.add(`${name.toLowerCase()}\u0000${value.toLowerCase()}`)
      }
    }
    for (const key of productTerms) counts.set(key, (counts.get(key) || 0) + 1)
  }
  return attributes.map((attribute) => attributeData(attribute, { legacy, counts }))
}

const inventoryListQuerySchema = z.object({
  page: z.string().regex(/^[1-9]\d{0,5}$/).optional().transform((value) => Number(value || 1)),
  limit: z.string().regex(/^[1-9]\d{0,2}$/).optional().transform((value) => Math.min(Number(value || 20), 100)),
  q: z.string().trim().max(120).optional(),
  categoryId: z.string().trim().max(191).optional(),
  stockStatus: z.enum(['in-stock', 'low-stock', 'out-of-stock']).optional(),
})
const mediaListQuerySchema = z.object({
  page: z.string().regex(/^[1-9]\d{0,5}$/).optional().transform((value) => Number(value || 1)),
  limit: z.string().regex(/^[1-9]\d{0,2}$/).optional().transform((value) => Math.min(Number(value || 20), 100)),
  q: z.string().trim().max(120).optional(),
  categoryId: z.string().trim().max(191).optional(),
}).strict()
const updateMediaSchema = z.object({
  image: productImageSchema,
}).strict()
const updateInventorySchema = z.object({
  stock: z.number().int().min(0).max(2147483647),
  note: z.string().trim().max(500).optional(),
}).strict()
const stockMovementListQuerySchema = z.object({
  page: z.string().regex(/^[1-9]\d{0,5}$/).optional().transform((value) => Number(value || 1)),
  limit: z.string().regex(/^[1-9]\d{0,2}$/).optional().transform((value) => Math.min(Number(value || 20), 100)),
  q: z.string().trim().max(120).optional(),
  reason: z.enum(['opening_balance', 'initial_stock', 'order_reservation', 'reservation_release', 'manual_adjustment']).optional(),
  productId: z.string().trim().max(191).optional(),
  variantId: z.string().trim().max(191).optional(),
  orderId: z.string().trim().max(191).optional(),
  from: z.string().date().optional(),
  to: z.string().date().optional(),
}).strict().refine((query) => !query.from || !query.to || query.from <= query.to, {
  message: 'Start date must be on or before end date.',
  path: ['from'],
})
const adminOrderListQuerySchema = z.object({
  page: z.string().regex(/^[1-9]\d{0,5}$/).optional().transform((value) => Number(value || 1)),
  limit: z.string().regex(/^[1-9]\d{0,2}$/).optional().transform((value) => Math.min(Number(value || 20), 100)),
  q: z.string().trim().max(120).optional(),
  status: z.enum(ORDER_STATUSES).optional(),
  paymentStatus: z.enum(PAYMENT_STATUSES).optional(),
  shipmentStatus: z.string().trim().max(60).optional(),
  paymentMethod: z.enum(['cod', 'online']).optional(),
  from: z.string().date().optional(),
  to: z.string().date().optional(),
})
const adminShippingListQuerySchema = z.object({
  page: z.string().regex(/^[1-9]\d{0,5}$/).optional().transform((value) => Number(value || 1)),
  limit: z.string().regex(/^[1-9]\d{0,2}$/).optional().transform((value) => Math.min(Number(value || 20), 100)),
  q: z.string().trim().max(120).optional(),
  status: z.enum(['pending_dispatch', 'created', 'in_transit', 'out_for_delivery', 'delivered', 'failed', 'cancelled', 'returned']).optional(),
}).strict()
const adminPaymentsListQuerySchema = z.object({
  page: z.string().regex(/^[1-9]\d{0,5}$/).optional().transform((value) => Number(value || 1)),
  limit: z.string().regex(/^[1-9]\d{0,2}$/).optional().transform((value) => Math.min(Number(value || 20), 100)),
  q: z.string().trim().max(120).optional(),
  method: z.enum(['cod', 'online']).optional(),
  status: z.enum(PAYMENT_STATUSES).optional(),
}).strict()
const emailOutcomeReviewQuerySchema = z.object({
  page: z.string().regex(/^[1-9]\d{0,5}$/).optional().transform((value) => Number(value || 1)),
  limit: z.string().regex(/^[1-9]\d{0,2}$/).optional().transform((value) => Math.min(Number(value || 20), 100)),
}).strict()
const lifecycleDecisionSchema = z.object({
  decision: z.enum(['approved', 'rejected']),
  note: z.string().trim().max(2000).optional(),
}).strict()
const shipmentCancellationConfirmationSchema = z.object({
  confirmed: z.boolean(),
  reference: z.string().trim().min(1).max(160).optional(),
  note: z.string().trim().max(2000).optional(),
}).strict().refine((value) => !value.confirmed || Boolean(value.reference), {
  path: ['reference'],
  message: 'A courier cancellation reference is required for confirmation.',
})
const lifecycleMoney = z.number().finite().positive().max(99999999.99).refine(
  (value) => Math.abs(value * 100 - Math.round(value * 100)) < 1e-8,
  'Use no more than two decimal places.',
)
const manualRefundReviewSchema = z.object({
  amount: lifecycleMoney,
  verifiedCapturedAmount: lifecycleMoney.optional(),
  paymentAttemptId: z.string().trim().min(1).max(191).optional(),
  verificationReference: z.string().trim().min(3).max(200).optional(),
  reason: z.string().trim().min(5).max(2000),
}).strict()
const refundReviewDecisionSchema = z.object({
  decision: z.enum(['approved_for_manual_processing', 'rejected']),
  note: z.string().trim().max(2000).optional(),
}).strict()
const shipmentTrackingUrl = z.string().trim().max(2048).nullable().optional().refine((value) => {
  if (value === null || value === undefined || value === '') return true
  try {
    const url = new URL(value)
    return ['http:', 'https:'].includes(url.protocol) && Boolean(url.hostname) && !url.username && !url.password
  } catch {
    return false
  }
})
const updateAdminShipmentSchema = z.object({
  shipmentStatus: z.enum(['created', 'in_transit', 'out_for_delivery', 'delivered', 'failed', 'cancelled', 'returned']).optional(),
  courierName: z.string().trim().max(120).nullable().optional(),
  awbCode: z.string().trim().max(120).nullable().optional(),
  trackingUrl: shipmentTrackingUrl,
  dispatchDate: z.string().date().optional(),
  deliveryConfirmed: z.boolean().optional(),
}).strict()
  .refine((shipment) => Object.keys(shipment).length > 0, 'Provide at least one shipment field to update.')
  .refine((shipment) => !shipment.deliveryConfirmed || shipment.shipmentStatus === 'delivered', {
    path: ['deliveryConfirmed'],
    message: 'Delivery confirmation can only accompany the delivered status.',
  })
function inventoryData(product) {
  return {
    id: product.id,
    name: product.name,
    slug: product.slug,
    image: product.image,
    stock: product.stock,
    productType: product.productType || 'simple',
    isActive: product.isActive,
    stockStatus: product.stock === 0 ? 'out-of-stock' : product.stock <= LOW_STOCK_THRESHOLD ? 'low-stock' : 'in-stock',
    category: product.category ? { id: product.category.id, name: product.category.name } : null,
  }
}

export function createAdminRemainingController({ prisma, mediaStorage }) {
  const handlers = {}
const requireMediaUploadAvailability = () => {
    if (mediaStorage.getStatus().uploadAvailable !== true) {
      throw Object.assign(new Error('Persistent media storage is unavailable. Media uploads are disabled.'), { status: 503 })
    }
  }

  

  
  
  
  
  
  

  handlers['GET /me'] = (request, response) => {
    const { id, name, email, role } = request.user
    response.json({ data: { id, name, email, role } })
  }

  handlers['GET /shipping'] = async (request, response, next) => {
    try {
      const input = adminShippingListQuerySchema.parse(request.query)
      const [globalPolicy, pendingDispatch, shippedInTransit, delivered, cancelledReturned] = await Promise.all([
        prisma.shippingPolicy.findFirst({
          where: { policyKey: 'GLOBAL', status: 'ACTIVE', effectiveAt: { lte: new Date() } },
          include: { rules: { select: { regionCode: true, freeShippingThreshold: true } } },
        }),
        prisma.order.count({
          where: {
            status: { in: ['pending', 'confirmed', 'processing'] },
            OR: [{ shipmentStatus: null }, { shipmentStatus: { in: ['creating', 'created', 'failed'] } }],
          },
        }),
        prisma.order.count({ where: { OR: [{ shipmentStatus: { in: ['in_transit', 'out_for_delivery'] } }, { status: 'shipped' }] } }),
        prisma.order.count({ where: { OR: [{ shipmentStatus: 'delivered' }, { status: 'delivered' }] } }),
        prisma.order.count({ where: { OR: [{ status: 'cancelled' }, { shipmentStatus: { in: ['cancelled', 'returned'] } }] } }),
      ])
      const clauses = []
      if (input.q) {
        clauses.push({
          OR: [
            { orderNumber: { contains: input.q, mode: 'insensitive' } },
            { user: { name: { contains: input.q, mode: 'insensitive' } } },
            { contactEmail: { contains: input.q, mode: 'insensitive' } },
          ],
        })
      }
      if (input.status === 'pending_dispatch') {
        clauses.push({ status: { in: ['pending', 'confirmed', 'processing'] } })
        clauses.push({ OR: [{ shipmentStatus: null }, { shipmentStatus: { in: ['creating', 'created', 'failed'] } }] })
      } else if (input.status) {
        clauses.push({ shipmentStatus: input.status })
      } else {
        clauses.push({ status: { notIn: ['cancelled', 'delivered'] } })
        clauses.push({ OR: [{ shipmentStatus: null }, { shipmentStatus: { notIn: ['delivered', 'cancelled', 'returned'] } }] })
      }
      const where = clauses.length ? { AND: clauses } : {}
      const [orders, total] = await Promise.all([
        prisma.order.findMany({
          where,
          select: {
            id: true,
            orderNumber: true,
            createdAt: true,
            updatedAt: true,
            status: true,
            courierMethod: true,
            shipmentId: true,
            shipmentStatus: true,
            courierName: true,
            awbCode: true,
            trackingUrl: true,
            shippingAddress: true,
            user: { select: { name: true } },
          },
          orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
          skip: (input.page - 1) * input.limit,
          take: input.limit,
        }),
        prisma.order.count({ where }),
      ])
      const freeShippingThresholds = (globalPolicy?.rules || []).map((rule) => ({
        regionCode: rule.regionCode,
        threshold: rule.freeShippingThreshold === null ? null : Number(rule.freeShippingThreshold),
      }))
      const providerMode = shippingMode()
      response.json({
        data: {
          summary: {
            pendingDispatch,
            shippedInTransit,
            delivered,
            cancelledReturned,
            freeShippingThresholds,
            providerMode,
            providerAvailable: shippingAvailable(),
          },
          items: orders.map((order) => ({
            id: order.id,
            orderNumber: order.orderNumber,
            customerName: order.user.name,
            createdAt: order.createdAt,
            updatedAt: order.updatedAt,
            orderStatus: order.status,
            courierMethod: order.courierMethod,
            shipmentId: order.shipmentId,
            shipmentStatus: order.shipmentStatus,
            courierName: order.courierName,
            awbCode: order.awbCode,
            trackingUrl: order.trackingUrl,
            address: order.shippingAddress,
          })),
          pagination: { page: input.page, limit: input.limit, total, pages: Math.ceil(total / input.limit) },
        },
      })
    } catch (error) {
      next(error)
    }
  }

  handlers['PATCH /orders/:id/shipping'] = async (request, response, next) => {
    try {
      const id = z.string().trim().min(1).max(191).parse(request.params.id)
      const input = updateAdminShipmentSchema.parse(request.body)
      if (input.shipmentStatus === 'delivered' && input.deliveryConfirmed !== true) {
        const error = new Error('Explicit delivery confirmation is required to mark a Manual Courier shipment delivered.')
        error.status = 409
        throw error
      }
      const current = await prisma.order.findUnique({
        where: { id },
        select: {
          id: true,
          status: true,
          courierMethod: true,
          shipmentStatus: true,
          courierName: true,
          awbCode: true,
          paymentStatus: true,
          updatedAt: true,
          shippedAt: true,
          deliveredAt: true,
          cancellationRequest: { select: { status: true } },
          returnRequest: { select: { status: true } },
          refundReviews: { select: { status: true } },
        },
      })
      if (!current) return response.status(404).json({ error: { message: 'Order not found.' } })
      if (input.shipmentStatus === 'delivered' && current.courierMethod !== 'manual') {
        const error = new Error('Shiprocket delivery completion must be verified by its webhook.')
        error.status = 409
        throw error
      }
      const manualStatus = current.courierMethod === 'manual' ? input.shipmentStatus : null
      const courierName = input.courierName !== undefined ? input.courierName : current.courierName
      const awbCode = input.awbCode !== undefined ? input.awbCode : current.awbCode
      if (['in_transit', 'out_for_delivery', 'delivered'].includes(manualStatus) && (!courierName || !awbCode)) {
        const error = new Error('Enter the courier company and tracking number before dispatch or delivery confirmation.')
        error.status = 400
        throw error
      }
      const now = new Date()
      const dispatchDate = input.dispatchDate
        ? new Date(`${input.dispatchDate}T00:00:00.000Z`)
        : current.shippedAt || (['in_transit', 'out_for_delivery', 'delivered'].includes(manualStatus) ? now : null)
      if (dispatchDate && dispatchDate > now) {
        const error = new Error('Dispatch date cannot be in the future.')
        error.status = 400
        throw error
      }
      if (current.status === 'cancelled' && input.shipmentStatus && !['cancelled', 'returned'].includes(input.shipmentStatus)) {
        const error = new Error('Cancelled orders can only be marked cancelled or returned for shipment tracking.')
        error.status = 409
        throw error
      }
      if ((current.status === 'delivered' || current.shipmentStatus === 'delivered')
        && input.shipmentStatus
        && !['delivered', 'returned'].includes(input.shipmentStatus)) {
        const error = new Error('Delivered shipments cannot be moved back to an earlier status.')
        error.status = 409
        throw error
      }
      const data = {
        ...(input.shipmentStatus !== undefined ? { shipmentStatus: input.shipmentStatus } : {}),
        ...(input.courierName !== undefined ? { courierName: input.courierName || null } : {}),
        ...(input.awbCode !== undefined ? { awbCode: input.awbCode || null } : {}),
        ...(input.trackingUrl !== undefined ? { trackingUrl: input.trackingUrl || null } : {}),
        ...(input.shipmentStatus === 'in_transit' || input.shipmentStatus === 'out_for_delivery'
          ? { status: 'shipped', shippedAt: dispatchDate || current.shippedAt || undefined }
          : {}),
        ...(dispatchDate && manualStatus ? { shippedAt: dispatchDate } : {}),
        ...(input.deliveryConfirmed ? {
          status: 'delivered',
          deliveredAt: current.deliveredAt || now,
          deliveredAtSource: 'ADMIN_CONFIRMED',
          deliveryProviderEventId: null,
        } : {}),
      }
      const updated = await prisma.order.updateMany({
        where: { id: current.id, updatedAt: current.updatedAt },
        data,
      })
      if (!updated.count) {
        const error = new Error('The shipment changed before this update. Reload the list and try again.')
        error.status = 409
        throw error
      }
      if (manualStatus && manualStatus !== current.shipmentStatus) {
        await prisma.orderTrackingEvent.create({
          data: {
            orderId: current.id,
            provider: 'manual',
            eventKey: `manual:${current.id}:${current.updatedAt.toISOString()}:${manualStatus}`,
            status: manualStatus,
            description: input.deliveryConfirmed ? 'Delivery confirmed by Admin.' : null,
            occurredAt: now,
          },
        })
      }
      const shipment = await prisma.order.findUnique({
        where: { id: current.id },
        select: {
          id: true,
          orderNumber: true,
          status: true,
          shipmentStatus: true,
          courierName: true,
          awbCode: true,
          trackingUrl: true,
          updatedAt: true,
        },
      })
      response.json({ data: shipment })
    } catch (error) {
      next(error)
    }
  }

  async function requirePaymentReconciliation(request, response) {
    const user = await prisma.user.findFirst({
      where: { id: request.user.id, role: 'admin', paymentReconciliationEnabled: true },
      select: { id: true },
    })
    if (user) return true
    response.status(403).json({ error: { message: 'Payment reconciliation access is not enabled for this administrator.' } })
    return false
  }

  handlers['GET /email-outcome-review'] = async (request, response, next) => {
    try {
      if (!await requirePaymentReconciliation(request, response)) return
      const input = emailOutcomeReviewQuerySchema.parse(request.query)
      const where = {
        status: 'unknown',
        eventType: { in: ['payment_success_notification', 'payment_failure_notification'] },
        createdAt: { gte: new Date(Date.now() - 90 * 24 * 60 * 60 * 1000) },
      }
      const [events, total] = await Promise.all([
        prisma.paymentOutboxEvent.findMany({
          where,
          select: {
            id: true,
            eventType: true,
            status: true,
            attempts: true,
            lastErrorCode: true,
            createdAt: true,
            updatedAt: true,
            order: { select: { orderNumber: true } },
          },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          skip: (input.page - 1) * input.limit,
          take: input.limit,
        }),
        prisma.paymentOutboxEvent.count({ where }),
      ])
      response.json({
        data: {
          items: events.map((event) => ({
            id: event.id,
            orderNumber: event.order?.orderNumber || null,
            eventType: event.eventType,
            status: 'unknown',
            attempts: event.attempts,
            outcomeCode: event.lastErrorCode === 'EMAIL_OUTCOME_UNKNOWN'
              ? 'EMAIL_OUTCOME_UNKNOWN'
              : 'UNKNOWN',
            createdAt: event.createdAt,
            updatedAt: event.updatedAt,
          })),
          pagination: {
            page: input.page,
            limit: input.limit,
            total,
            pages: Math.ceil(total / input.limit),
          },
        },
      })
    } catch (error) {
      next(error)
    }
  }

  handlers['GET /outbox-manual-review'] = async (request, response, next) => {
    try {
      if (!await requirePaymentReconciliation(request, response)) return
      const input = emailOutcomeReviewQuerySchema.parse(request.query)
      const now = Date.now()
      const where = {
        createdAt: { gte: new Date(now - 90 * 24 * 60 * 60 * 1000) },
        OR: [
          {
            status: 'unknown',
            eventType: {
              in: [
                'payment_success_notification',
                'payment_failure_notification',
                'payment_success_shipment',
              ],
            },
          },
          {
            status: 'side_effect_started',
            eventType: {
              in: [
                'payment_success_notification',
                'payment_failure_notification',
                'payment_success_shipment',
              ],
            },
            lockedAt: { lt: new Date(now - 5 * 60 * 1000) },
          },
          {
            status: { in: ['manual_review', 'failed_permanent'] },
            eventType: {
              in: [
                'payment_success_notification',
                'payment_failure_notification',
                'payment_success_shipment',
              ],
            },
          },
        ],
      }
      const [events, total] = await Promise.all([
        prisma.paymentOutboxEvent.findMany({
          where,
          select: {
            id: true,
            eventType: true,
            status: true,
            lastErrorCode: true,
            createdAt: true,
          },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          skip: (input.page - 1) * input.limit,
          take: input.limit,
        }),
        prisma.paymentOutboxEvent.count({ where }),
      ])
      const safeErrorCodes = new Set([
        'EMAIL_OUTCOME_UNKNOWN',
        'SIDE_EFFECT_OUTCOME_UNKNOWN',
        'SHIPMENT_OUTCOME_UNKNOWN',
        'EMAIL_DELIVERY_FAILED',
        'MAX_RETRIES_EXCEEDED',
      ])
      response.json({
        data: {
          items: events.map((event) => ({
            id: event.id,
            category: event.eventType === 'payment_success_shipment' ? 'shipment' : 'notification',
            eventType: event.eventType,
            createdAt: event.createdAt,
            lastErrorCode: safeErrorCodes.has(event.lastErrorCode)
              ? event.lastErrorCode
              : event.eventType === 'payment_success_shipment'
                ? 'SHIPMENT_OUTCOME_UNKNOWN'
                : event.status === 'unknown'
                  ? 'EMAIL_OUTCOME_UNKNOWN'
                  : 'SIDE_EFFECT_OUTCOME_UNKNOWN',
            manualReviewStatus: 'Manual review required',
          })),
          pagination: {
            page: input.page,
            limit: input.limit,
            total,
            pages: Math.ceil(total / input.limit),
          },
        },
      })
    } catch (error) {
      next(error)
    }
  }

  handlers['GET /payment-reconciliation'] = async (request, response, next) => {
    try {
      if (!await requirePaymentReconciliation(request, response)) return
      const environment = razorpayEnvironment()
      if (environment) await assertPaymentDataEnvironment(prisma, environment)
      const staleCreationCutoff = new Date(Date.now() - STALE_PAYMENT_CREATION_AGE_MS)
      const [attempts, staleCreatingAttempts, events, callbackConflicts] = await Promise.all([
        prisma.paymentAttempt.findMany({
          where: {
            OR: [
              { status: { in: ['creating', 'created', 'processing', 'unknown', 'authorized'] } },
              { provider: null, providerEnvironment: null },
            ],
          },
          select: {
            id: true,
            provider: true,
            providerEnvironment: true,
            captureMode: true,
            status: true,
            amount: true,
            currency: true,
            createdAt: true,
            updatedAt: true,
            order: { select: { orderNumber: true } },
          },
          orderBy: { createdAt: 'asc' },
          take: 100,
        }),
        environment
          ? prisma.paymentAttempt.findMany({
              where: {
                provider: 'razorpay',
                providerEnvironment: environment,
                status: 'creating',
                gatewayOrderId: null,
                creationStartedAt: { lte: staleCreationCutoff },
                order: { is: { paymentMethod: 'online' } },
              },
              select: {
                id: true,
                providerEnvironment: true,
                amount: true,
                currency: true,
                creationStartedAt: true,
                order: { select: { orderNumber: true } },
              },
              orderBy: [{ creationStartedAt: 'asc' }, { id: 'asc' }],
              take: 100,
            })
          : Promise.resolve([]),
        prisma.webhookEvent.findMany({
          where: {
            provider: 'razorpay',
            processingStatus: { in: ['received', 'unmatched', 'conflict'] },
          },
          select: {
            id: true,
            providerEnvironment: true,
            eventType: true,
            processingStatus: true,
            unmatchedReason: true,
            receivedAt: true,
          },
          orderBy: { receivedAt: 'asc' },
          take: 100,
        }),
        prisma.orderLifecycleEvent.findMany({
          where: { eventType: 'payment_capture_conflict' },
          select: {
            id: true,
            details: true,
            createdAt: true,
            order: { select: { orderNumber: true } },
          },
          orderBy: { createdAt: 'desc' },
          take: 100,
        }),
      ])
      response.json({
        data: {
          environment,
          attempts: attempts.map((attempt) => ({
            ...attempt,
            amount: attempt.amount / 100,
          })),
          staleCreatingAttempts: staleCreatingAttempts.map((attempt) => ({
            ...attempt,
            amount: attempt.amount / 100,
          })),
          events,
          callbackConflicts: callbackConflicts.map((event) => {
            const details = event.details && typeof event.details === 'object' ? event.details : {}
            return {
              id: event.id,
              orderNumber: event.order.orderNumber,
              paymentId: typeof details.paymentId === 'string' ? details.paymentId : null,
              providerOrderId: typeof details.providerOrderId === 'string' ? details.providerOrderId : null,
              amount: Number.isSafeInteger(details.amount) ? details.amount / 100 : null,
              currency: typeof details.currency === 'string' ? details.currency : null,
              environment: typeof details.environment === 'string' ? details.environment : null,
              reason: typeof details.reason === 'string' ? details.reason : 'Verified callback evidence requires review.',
              createdAt: event.createdAt,
            }
          }),
        },
      })
    } catch (error) {
      next(error)
    }
  }

  handlers['GET /payment-reconciliation/attempts/:id/test-order'] = async (request, response, next) => {
    try {
      if (process.env.VERCEL_ENV !== 'preview') {
        return response.status(404).json({ error: { message: 'Test order diagnostics are unavailable.' } })
      }
      try {
        assertRuntimeDatabaseTarget()
      } catch {
        return response.status(503).json({
          error: { message: 'Test order diagnostics require the approved Staging database configuration.' },
        })
      }
      if (!await requirePaymentReconciliation(request, response)) return
      if (paymentMode() !== 'razorpay' || razorpayEnvironment() !== 'test') {
        return response.status(503).json({ error: { message: 'Razorpay Test order diagnostics are unavailable.' } })
      }
      const attemptId = z.string().trim().min(1).max(191).parse(request.params.id)
      await assertPaymentDataEnvironment(prisma, 'test')
      const attempt = await prisma.paymentAttempt.findFirst({
        where: {
          id: attemptId,
          provider: 'razorpay',
          providerEnvironment: 'test',
          status: { in: ['created', 'processing', 'unknown', 'authorized'] },
          gatewayOrderId: { not: null },
          createdAt: { gte: new Date(Date.now() - TEST_ORDER_DIAGNOSTIC_MAX_AGE_MS) },
          order: { is: { paymentMethod: 'online' } },
        },
        select: {
          id: true,
          orderId: true,
          gatewayOrderId: true,
          amount: true,
          currency: true,
          status: true,
          createdAt: true,
          order: {
            select: {
              orderNumber: true,
              total: true,
              paymentMethod: true,
              paymentStatus: true,
              status: true,
              razorpayOrderId: true,
              stockReserved: true,
            },
          },
        },
      })
      if (!attempt) {
        return response.status(404).json({ error: { message: 'Recent Test payment attempt not found.' } })
      }
      const latestAttempt = await prisma.paymentAttempt.findFirst({
        where: { orderId: attempt.orderId },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        select: { id: true },
      })
      if (latestAttempt?.id !== attempt.id
        || !attempt.order
        || attempt.order.razorpayOrderId !== attempt.gatewayOrderId
        || attempt.currency !== 'INR'
        || attempt.amount !== Math.round(Number(attempt.order.total) * 100)) {
        return response.status(409).json({
          error: { message: 'The payment attempt is stale or does not match the current order.' },
        })
      }
      const provider = await fetchRazorpayTestOrder(attempt.gatewayOrderId)
      const eligibilityReasons = []
      if (attempt.amount !== 100) eligibilityReasons.push('The local order is not INR 1.00.')
      if (attempt.status !== 'created') eligibilityReasons.push('The payment attempt is not ready for Checkout.')
      if (attempt.order.status !== 'pending' || attempt.order.paymentStatus !== 'processing') {
        eligibilityReasons.push('The local order is not awaiting payment.')
      }
      if (!attempt.order.stockReserved) eligibilityReasons.push('The local order has no active stock reservation.')
      if (provider.order.status !== 'created'
        || provider.order.amountPaidInr !== 0
        || provider.order.amountDueInr !== attempt.amount / 100
        || provider.order.attempts !== 0
        || provider.paymentAttempts.length !== 0) {
        eligibilityReasons.push('The provider order is not unused and unpaid.')
      }
      const data = {
        localOrder: {
          orderNumber: attempt.order.orderNumber,
          amountInr: Number(attempt.order.total),
          paymentStatus: attempt.order.paymentStatus,
          status: attempt.order.status,
          attemptStatus: attempt.status,
        },
        provider,
        eligibleForOneRupeeCheckout: eligibilityReasons.length === 0,
        eligibilityReasons,
      }
      response.set('Cache-Control', 'no-store')
      response.json({ data })
    } catch (error) {
      next(error)
    }
  }

  handlers['POST /payment-reconciliation/attempts/:id/attach-provider-order'] = async (request, response, next) => {
    try {
      if (!await requirePaymentReconciliation(request, response)) return
      const environment = razorpayEnvironment()
      if (!environment) {
        return response.status(503).json({
          error: { message: 'Payment reconciliation is unavailable in this environment.' },
        })
      }
      await assertPaymentDataEnvironment(prisma, environment)
      const attemptId = z.string().trim().min(1).max(160).parse(request.params.id)
      const input = z.object({
        providerOrderId: PROVIDER_ORDER_ID_SCHEMA,
        operatorConfirmed: z.literal(true),
      }).strict().parse(request.body)
      const staleCreationCutoff = new Date(Date.now() - STALE_PAYMENT_CREATION_AGE_MS)
      const result = await prisma.$transaction(async (tx) => {
        const snapshot = await tx.paymentAttempt.findUnique({
          where: { id: attemptId },
          include: { order: true },
        })
        if (!snapshot) return { result: 'not_found' }
        if (!snapshot.order || snapshot.orderId !== snapshot.order.id) return { result: 'conflict' }

        await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${snapshot.orderId} FOR UPDATE`
        await tx.$queryRaw`SELECT "id" FROM "PaymentAttempt" WHERE "id" = ${attemptId} FOR UPDATE`
        const [attempt, order] = await Promise.all([
          tx.paymentAttempt.findUnique({
            where: { id: attemptId },
            include: { order: true },
          }),
          tx.order.findUnique({ where: { id: snapshot.orderId } }),
        ])
        if (!attempt || !order || attempt.orderId !== order.id || attempt.order?.id !== order.id) {
          return { result: 'conflict' }
        }

        if (attempt.status === 'unknown'
          && attempt.gatewayOrderId === input.providerOrderId
          && order.razorpayOrderId === input.providerOrderId
          && attempt.provider === 'razorpay'
          && attempt.providerEnvironment === environment) {
          return { result: 'duplicate' }
        }

        const creationStartedAt = attempt.creationStartedAt instanceof Date
          ? attempt.creationStartedAt
          : null
        if (attempt.provider !== 'razorpay'
          || attempt.providerEnvironment !== environment
          || attempt.status !== 'creating'
          || attempt.gatewayOrderId !== null
          || !creationStartedAt
          || creationStartedAt > staleCreationCutoff
          || order.paymentMethod !== 'online'
          || (order.razorpayOrderId && order.razorpayOrderId !== input.providerOrderId)) {
          return { result: 'conflict' }
        }

        const [existingAttempt, existingOrder] = await Promise.all([
          tx.paymentAttempt.findUnique({ where: { gatewayOrderId: input.providerOrderId } }),
          tx.order.findUnique({ where: { razorpayOrderId: input.providerOrderId } }),
        ])
        if ((existingAttempt && existingAttempt.id !== attempt.id)
          || (existingOrder && existingOrder.id !== order.id)) {
          return { result: 'conflict' }
        }

        const updatedAttempt = await tx.paymentAttempt.updateMany({
          where: {
            id: attempt.id,
            orderId: order.id,
            provider: 'razorpay',
            providerEnvironment: environment,
            status: 'creating',
            gatewayOrderId: null,
          },
          data: {
            gatewayOrderId: input.providerOrderId,
            status: 'unknown',
            failureReason: 'Provider order ID was manually reconciled; payment outcome remains unresolved.',
          },
        })
        if (updatedAttempt.count !== 1) throw paymentReconciliationConflict()

        const updatedOrder = await tx.order.updateMany({
          where: {
            id: order.id,
            OR: [
              { razorpayOrderId: null },
              { razorpayOrderId: input.providerOrderId },
            ],
          },
          data: { razorpayOrderId: input.providerOrderId },
        })
        if (updatedOrder.count !== 1) throw paymentReconciliationConflict()

        await tx.marketplaceAuditLog.create({
          data: {
            actorUserId: request.user.id,
            actorUserIdSnapshot: request.user.id,
            action: 'payment_attempt.provider_order_reconciled',
            targetType: 'PaymentAttempt',
            targetId: attempt.id,
            requestId: request.correlationId || null,
            outcome: 'success',
            safeChangeEvidence: {
              providerEnvironment: environment,
              previousStatus: 'creating',
              resultingStatus: 'unknown',
              providerOrderAttached: true,
              operatorConfirmed: true,
            },
          },
        })
        return { result: 'reconciled' }
      }, { isolationLevel: 'Serializable' })

      if (result.result === 'not_found') {
        return response.status(404).json({ error: { message: 'Payment attempt not found.' } })
      }
      if (result.result === 'conflict') {
        return response.status(409).json({
          error: { message: 'The payment attempt is not eligible or its provider-order evidence conflicts.' },
        })
      }
      response.json({
        data: {
          attemptId,
          status: 'unknown',
          reconciled: true,
          duplicate: result.result === 'duplicate',
        },
      })
    } catch (error) {
      next(error)
    }
  }

  handlers['POST /payment-reconciliation/webhooks/:id/reprocess'] = async (request, response, next) => {
    try {
      if (!await requirePaymentReconciliation(request, response)) return
      const environment = razorpayEnvironment()
      if (!environment) return response.status(503).json({ error: { message: 'Payment reconciliation is unavailable in this environment.' } })
      const result = await replayRazorpayWebhookEvent(request.params.id, environment, prisma)
      if (result === 'unmatched') {
        return response.status(409).json({ error: { message: 'The event remains unmatched; no order was assigned.' } })
      }
      if (result !== 'processed') {
        return response.status(409).json({ error: { message: 'The event cannot be reprocessed in the current state.' } })
      }
      response.json({ data: { reprocessed: true } })
    } catch (error) {
      next(error)
    }
  }

  handlers['GET /payments'] = async (request, response, next) => {
    try {
      const input = adminPaymentsListQuerySchema.parse(request.query)
      const providerMode = paymentMode()
      const paymentDataMarker = providerMode === 'razorpay' && paymentAvailable()
        ? await prisma.paymentDataEnvironment.findUnique({ where: { id: 'primary' } })
        : null
      const providerIsAvailable = paymentAvailable()
        && (providerMode !== 'razorpay' || paymentDataMarker?.environment === razorpayEnvironment())
      const where = {
        ...(input.method ? { paymentMethod: input.method } : {}),
        ...(input.status ? { paymentStatus: input.status } : {}),
        ...(input.q ? {
          OR: [
            { orderNumber: { contains: input.q, mode: 'insensitive' } },
            { contactEmail: { contains: input.q, mode: 'insensitive' } },
            { user: { name: { contains: input.q, mode: 'insensitive' } } },
          ],
        } : {}),
      }
      const [collected, onlinePaidOrders, codOrders, pendingPayments, failedPaymentAttempts, refundedCancelled, orders, total] = await Promise.all([
        prisma.order.aggregate({ where: RECOGNIZED_REVENUE_WHERE, _sum: { total: true } }),
        prisma.order.count({ where: { paymentMethod: 'online', paymentStatus: 'paid', status: { not: 'cancelled' } } }),
        prisma.order.count({ where: { paymentMethod: 'cod', status: { not: 'cancelled' } } }),
        prisma.order.count({
          where: {
            paymentStatus: { in: ['pending', 'processing'] },
            status: { not: 'cancelled' },
            NOT: { AND: [{ paymentMethod: 'cod' }, { status: 'delivered' }] },
          },
        }),
        prisma.paymentAttempt.count({ where: { status: 'failed' } }),
        prisma.order.count({ where: { OR: [{ paymentStatus: { in: ['refunded', 'cancelled'] } }, { status: 'cancelled' }] } }),
        prisma.order.findMany({
          where,
          select: {
            id: true,
            orderNumber: true,
            createdAt: true,
            total: true,
            paymentMethod: true,
            paymentStatus: true,
            paymentUpdatedAt: true,
            razorpayOrderId: true,
            razorpayPaymentId: true,
            user: { select: { name: true } },
            paymentAttempts: {
              select: {
                id: true,
                gatewayOrderId: true,
                gatewayPaymentId: true,
                amount: true,
                currency: true,
                status: true,
                verifiedAt: true,
                createdAt: true,
                updatedAt: true,
              },
              orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
            },
          },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          skip: (input.page - 1) * input.limit,
          take: input.limit,
        }),
        prisma.order.count({ where }),
      ])
      response.json({
        data: {
          summary: {
            totalCollectedRevenue: Number(collected._sum.total || 0),
            onlinePaidOrders,
            codOrders,
            pendingPayments,
            failedPaymentAttempts,
            refundedCancelled,
            providerMode,
            providerAvailable: providerIsAvailable,
          },
          items: orders.map((order) => {
            const attempts = order.paymentAttempts || []
            const latestAttempt = attempts[0] || null
            return {
              id: order.id,
              orderNumber: order.orderNumber,
              customerName: order.user.name,
              paymentMethod: order.paymentMethod,
              paymentStatus: order.paymentStatus,
              amount: Number(order.total),
              providerReference: latestAttempt?.gatewayPaymentId
                || latestAttempt?.gatewayOrderId
                || order.razorpayPaymentId
                || order.razorpayOrderId
                || null,
              updatedAt: order.paymentUpdatedAt || latestAttempt?.verifiedAt || latestAttempt?.updatedAt || order.createdAt,
              createdAt: order.createdAt,
              attempts: attempts.map((attempt) => ({
                id: attempt.id,
                providerReference: attempt.gatewayPaymentId || attempt.gatewayOrderId,
                amount: attempt.amount / 100,
                currency: attempt.currency,
                status: attempt.status,
                createdAt: attempt.createdAt,
                updatedAt: attempt.updatedAt,
                verifiedAt: attempt.verifiedAt,
              })),
            }
          }),
          pagination: { page: input.page, limit: input.limit, total, pages: Math.ceil(total / input.limit) },
        },
      })
    } catch (error) {
      next(error)
    }
  }

  const attributeType = z.enum(['Select', 'Image', 'Color', 'Button'])
  const attributeOrder = z.enum(['Custom ordering', 'Name', 'Name (numeric)', 'Term ID'])
  const attributeShape = z.enum(['Global', 'Circle', 'Square', 'Rounded'])
  const attributeInputSchema = z.object({
    name: z.string().trim().min(1).max(80),
    slug: z.string().trim().max(100).optional(),
    enableArchives: z.boolean().default(false),
    type: attributeType.default('Select'),
    orderBy: attributeOrder.default('Custom ordering'),
    shapeStyle: attributeShape.default('Global'),
  }).strict()
  const attributeUpdateSchema = attributeInputSchema.partial().strict()
    .refine((input) => Object.keys(input).length > 0, 'Provide at least one attribute field to update.')
  const attributeTermSchema = z.object({
    name: z.string().trim().min(1).max(80),
    slug: z.string().trim().max(100).optional(),
    description: z.string().trim().max(4000).default(''),
    image: z.string().trim().max(3_000_000).nullable().optional()
      .refine((value) => value === undefined || value === null || isSafeProductImage(value), 'Image must be a safe uploaded URL, image data URL, or site-relative path.'),
    color: z.string().regex(/^#[0-9a-f]{6}$/i).nullable().optional(),
    sortOrder: z.number().int().min(-2147483648).max(2147483647).optional(),
  }).strict()
  const findAttribute = (idOrSlug) => prisma.productAttribute.findFirst({
    where: { OR: [{ id: idOrSlug }, { slug: idOrSlug }] },
  })
  const termSlug = (name) => catalogSlug(name).slice(0, 100)
  const uniqueAttributeSlug = async (base, exceptId) => {
    const root = base || 'attribute'
    let candidate = root
    let suffix = 2
    while (await prisma.productAttribute.findFirst({ where: { slug: candidate, ...(exceptId ? { id: { not: exceptId } } : {}) }, select: { id: true } })) {
      candidate = `${root.slice(0, 95)}-${suffix++}`
    }
    return candidate
  }

  handlers['GET /attributes'] = async (_request, response, next) => {
    try {
      const attributes = await attributesWithTermCounts(prisma)
      response.json({ data: attributes.length ? attributes : { items: [] } })
    } catch (error) {
      next(error)
    }
  }

  handlers['POST /attributes'] = async (request, response, next) => {
    try {
      const input = attributeInputSchema.parse(request.body)
      const name = input.name.replace(/\s+/g, ' ')
      const slug = await uniqueAttributeSlug(catalogSlug(input.slug || name))
      const created = await prisma.productAttribute.create({
        data: {
          name,
          slug,
          type: input.type.toLowerCase(),
          sortOrder: (await prisma.productAttribute.count()) * 10,
          orderBy: input.orderBy,
          enableArchives: input.enableArchives,
          shapeStyle: input.shapeStyle,
          values: [],
        },
      })
      response.status(201).json({ data: (await attributesWithTermCounts(prisma)).find((attribute) => attribute.id === created.id) })
    } catch (error) {
      next(error)
    }
  }

  handlers['PATCH /attributes/:idOrSlug'] = async (request, response, next) => {
    try {
      const input = attributeUpdateSchema.parse(request.body)
      const existing = await findAttribute(request.params.idOrSlug)
      if (!existing) return response.status(404).json({ error: { message: 'Attribute not found.' } })
      const name = input.name?.replace(/\s+/g, ' ')
      const slug = input.slug === undefined && name === undefined
        ? undefined
        : await uniqueAttributeSlug(catalogSlug(input.slug || name || existing.name), existing.id)
      const updated = await prisma.productAttribute.update({
        where: { id: existing.id },
        data: {
          ...(name ? { name } : {}),
          ...(slug ? { slug } : {}),
          ...(input.type ? { type: input.type.toLowerCase() } : {}),
          ...(input.orderBy ? { orderBy: input.orderBy } : {}),
          ...(input.enableArchives === undefined ? {} : { enableArchives: input.enableArchives }),
          ...(input.shapeStyle ? { shapeStyle: input.shapeStyle } : {}),
        },
      })
      response.json({ data: (await attributesWithTermCounts(prisma)).find((attribute) => attribute.id === updated.id) })
    } catch (error) {
      next(error)
    }
  }

  handlers['DELETE /attributes/:idOrSlug'] = async (request, response, next) => {
    try {
      const existing = await findAttribute(request.params.idOrSlug)
      if (!existing) return response.status(404).json({ error: { message: 'Attribute not found.' } })
      await prisma.productAttribute.delete({ where: { id: existing.id } })
      response.status(204).end()
    } catch (error) {
      next(error)
    }
  }

  handlers['GET /attributes/:idOrSlug/terms'] = async (request, response, next) => {
    try {
      const attribute = await findAttribute(request.params.idOrSlug)
      if (!attribute) return response.status(404).json({ error: { message: 'Attribute not found.' } })
      const query = z.string().trim().max(120).optional().parse(request.query.q)
      const data = (await attributesWithTermCounts(prisma)).find((item) => item.id === attribute.id)
      let terms = data.terms.filter((term) => !query || `${term.name} ${term.slug} ${term.description}`.toLowerCase().includes(query.toLowerCase()))
      const orderBy = attribute.orderBy || 'Custom ordering'
      if (orderBy === 'Name') terms = [...terms].sort((a, b) => a.name.localeCompare(b.name))
      else if (orderBy === 'Name (numeric)') terms = [...terms].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
      else if (orderBy === 'Term ID') terms = [...terms].sort((a, b) => a.id.localeCompare(b.id))
      else terms = [...terms].sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name))
      response.json({ data: { attribute: data, terms } })
    } catch (error) {
      next(error)
    }
  }

  handlers['POST /attributes/:idOrSlug/terms'] = async (request, response, next) => {
    try {
      const input = attributeTermSchema.parse(request.body)
      const attribute = await findAttribute(request.params.idOrSlug)
      if (!attribute) return response.status(404).json({ error: { message: 'Attribute not found.' } })
      const terms = normalizedAttributeTerms(attribute)
      const name = input.name.replace(/\s+/g, ' ')
      if (terms.some((term) => term.name.toLowerCase() === name.toLowerCase() || term.slug === (input.slug ? catalogSlug(input.slug) : termSlug(name)))) {
        return response.status(409).json({ error: { message: 'A term with this name or slug already exists in this attribute.' } })
      }
      const slug = catalogSlug(input.slug || name)
      const term = {
        id: `term-${randomUUID()}`,
        name,
        slug,
        description: input.description,
        image: input.image ?? null,
        ...(input.color ? { color: input.color } : {}),
        sortOrder: input.sortOrder ?? (terms.length ? Math.max(...terms.map((item) => item.sortOrder)) + 1 : 0),
      }
      const updated = await prisma.productAttribute.update({
        where: { id: attribute.id },
        data: { values: [...terms, term] },
      })
      const persisted = (await attributesWithTermCounts(prisma)).find((item) => item.id === updated.id)
      response.status(201).json({ data: persisted.terms.find((item) => item.id === term.id) })
    } catch (error) {
      next(error)
    }
  }

  handlers['PATCH /attributes/:idOrSlug/terms/reorder'] = async (request, response, next) => {
    try {
      const input = z.object({ termIds: z.array(z.string().min(1)).max(500) }).strict().parse(request.body)
      const attribute = await findAttribute(request.params.idOrSlug)
      if (!attribute) return response.status(404).json({ error: { message: 'Attribute not found.' } })
      const terms = normalizedAttributeTerms(attribute)
      if (new Set(input.termIds).size !== input.termIds.length || input.termIds.some((id) => !terms.some((term) => term.id === id))) {
        return response.status(400).json({ error: { message: 'Provide each reordered term at most once and only from this attribute.' } })
      }
      const selectedTerms = input.termIds.map((id) => terms.find((term) => term.id === id))
      const remainingTerms = terms.filter((term) => !input.termIds.includes(term.id))
      const reordered = [...selectedTerms, ...remainingTerms]
      const updated = await prisma.productAttribute.update({
        where: { id: attribute.id },
        data: { values: reordered.map((term, index) => ({ ...term, sortOrder: index })) },
      })
      response.json({ data: (await attributesWithTermCounts(prisma)).find((item) => item.id === updated.id).terms })
    } catch (error) {
      next(error)
    }
  }

  handlers['POST /attributes/:idOrSlug/terms/bulk-delete'] = async (request, response, next) => {
    try {
      const input = z.object({ termIds: z.array(z.string().min(1)).min(1).max(500) }).strict().parse(request.body)
      const attribute = await findAttribute(request.params.idOrSlug)
      if (!attribute) return response.status(404).json({ error: { message: 'Attribute not found.' } })
      const ids = new Set(input.termIds)
      const updated = await prisma.productAttribute.update({
        where: { id: attribute.id },
        data: { values: normalizedAttributeTerms(attribute).filter((term) => !ids.has(term.id)) },
      })
      response.json({ data: (await attributesWithTermCounts(prisma)).find((item) => item.id === updated.id).terms })
    } catch (error) {
      next(error)
    }
  }

  handlers['PATCH /attributes/:idOrSlug/terms/:termId'] = async (request, response, next) => {
    try {
      const input = attributeTermSchema.partial().strict()
        .refine((body) => Object.keys(body).length > 0, 'Provide at least one term field to update.').parse(request.body)
      const attribute = await findAttribute(request.params.idOrSlug)
      if (!attribute) return response.status(404).json({ error: { message: 'Attribute not found.' } })
      const terms = normalizedAttributeTerms(attribute)
      const index = terms.findIndex((term) => term.id === request.params.termId || term.slug === request.params.termId)
      if (index < 0) return response.status(404).json({ error: { message: 'Attribute term not found.' } })
      const prior = terms[index]
      const name = input.name?.replace(/\s+/g, ' ')
      const slug = input.slug === undefined && name === undefined ? prior.slug : catalogSlug(input.slug || name || prior.name)
      if (terms.some((term, termIndex) => termIndex !== index && (term.slug === slug || term.name.toLowerCase() === (name || prior.name).toLowerCase()))) {
        return response.status(409).json({ error: { message: 'A term with this name or slug already exists in this attribute.' } })
      }
      terms[index] = {
        ...prior,
        ...(name ? { name } : {}),
        slug,
        ...(input.description === undefined ? {} : { description: input.description }),
        ...(input.image === undefined ? {} : { image: input.image }),
        ...(input.color === undefined ? {} : { color: input.color }),
        ...(input.sortOrder === undefined ? {} : { sortOrder: input.sortOrder }),
      }
      const updated = await prisma.productAttribute.update({ where: { id: attribute.id }, data: { values: terms } })
      response.json({ data: (await attributesWithTermCounts(prisma)).find((item) => item.id === updated.id).terms.find((term) => term.id === prior.id) })
    } catch (error) {
      next(error)
    }
  }

  handlers['DELETE /attributes/:idOrSlug/terms/:termId'] = async (request, response, next) => {
    try {
      const attribute = await findAttribute(request.params.idOrSlug)
      if (!attribute) return response.status(404).json({ error: { message: 'Attribute not found.' } })
      const terms = normalizedAttributeTerms(attribute)
      const remaining = terms.filter((term) => term.id !== request.params.termId && term.slug !== request.params.termId)
      if (remaining.length === terms.length) return response.status(404).json({ error: { message: 'Attribute term not found.' } })
      await prisma.productAttribute.update({ where: { id: attribute.id }, data: { values: remaining } })
      response.status(204).end()
    } catch (error) {
      next(error)
    }
  }

  const legacyAttributeInput = z.object({
    name: z.string().trim().min(1).max(80),
    values: z.array(z.string().trim().min(1).max(80)).max(20).optional(),
    type: z.enum(['select', 'color', 'image', 'button']).optional(),
    sortOrder: z.number().int().min(-2147483648).max(2147483647).optional(),
  }).strict()
  handlers['GET /product-attributes'] = async (_request, response, next) => {
    try {
      response.json({ data: await attributesWithTermCounts(prisma, { legacy: true }) })
    } catch (error) {
      next(error)
    }
  }
  handlers['POST /product-attributes'] = async (request, response, next) => {
    try {
      const input = legacyAttributeInput.parse(request.body)
      const existing = await prisma.productAttribute.findUnique({ where: { name: input.name.replace(/\s+/g, ' ') } })
      if (existing) {
        if (input.values) {
          const terms = input.values.map((name, sortOrder) => ({ id: `term-${catalogSlug(name)}`, name, slug: catalogSlug(name), description: '', image: null, sortOrder }))
          const updated = await prisma.productAttribute.update({ where: { id: existing.id }, data: { values: terms, ...(input.type ? { type: input.type } : {}), ...(input.sortOrder === undefined ? {} : { sortOrder: input.sortOrder }) } })
          return response.json({ data: attributeData(updated, { legacy: true }) })
        }
        return response.json({ data: attributeData(existing, { legacy: true }) })
      }
      const name = input.name.replace(/\s+/g, ' ')
      const created = await prisma.productAttribute.create({
        data: {
          name,
          slug: await uniqueAttributeSlug(catalogSlug(name)),
          values: (input.values || []).map((value, sortOrder) => ({ id: `term-${catalogSlug(value)}`, name: value, slug: catalogSlug(value), description: '', image: null, sortOrder })),
          type: input.type || 'select',
          sortOrder: input.sortOrder || 0,
        },
      })
      response.status(201).json({ data: attributeData(created, { legacy: true }) })
    } catch (error) {
      next(error)
    }
  }
  handlers['PATCH /product-attributes/:id'] = async (request, response, next) => {
    try {
      const input = legacyAttributeInput.partial().strict()
        .refine((body) => Object.keys(body).length > 0, 'Provide at least one attribute field to update.').parse(request.body)
      const existing = await findAttribute(request.params.id)
      if (!existing) return response.status(404).json({ error: { message: 'Attribute not found.' } })
      const data = {
        ...(input.name ? { name: input.name.replace(/\s+/g, ' ') } : {}),
        ...(input.name ? { slug: await uniqueAttributeSlug(catalogSlug(input.name), existing.id) } : {}),
        ...(input.values ? { values: input.values.map((name, sortOrder) => ({ id: `term-${catalogSlug(name)}`, name, slug: catalogSlug(name), description: '', image: null, sortOrder })) } : {}),
        ...(input.type ? { type: input.type } : {}),
        ...(input.sortOrder === undefined ? {} : { sortOrder: input.sortOrder }),
      }
      const updated = await prisma.productAttribute.update({ where: { id: existing.id }, data })
      response.json({ data: attributeData(updated, { legacy: true }) })
    } catch (error) {
      next(error)
    }
  }
  handlers['DELETE /product-attributes/:id'] = async (request, response, next) => {
    try {
      const existing = await findAttribute(request.params.id)
      if (!existing) return response.status(404).json({ error: { message: 'Attribute not found.' } })
      await prisma.productAttribute.delete({ where: { id: existing.id } })
      response.status(204).end()
    } catch (error) {
      next(error)
    }
  }

  const productTaxonomyKind = z.enum(['brand', 'tag'])
  handlers['GET /product-taxonomies/:kind'] = async (request, response, next) => {
    try {
      const kind = productTaxonomyKind.parse(request.params.kind)
      const [rows, products] = await Promise.all([
        prisma.productTaxonomy.findMany({
          where: { kind },
          orderBy: [{ name: 'asc' }, { id: 'asc' }],
        }),
        prisma.product.findMany({ select: { brand: true, tags: true } }),
      ])
      response.json({ data: rows.map((row) => ({
        ...row,
        count: products.filter((product) => kind === 'brand'
          ? product.brand?.toLowerCase() === row.name.toLowerCase()
          : product.tags.some((tag) => tag.toLowerCase() === row.name.toLowerCase())).length,
      })) })
    } catch (error) {
      next(error)
    }
  }

  handlers['POST /product-taxonomies/:kind'] = async (request, response, next) => {
    try {
      const kind = productTaxonomyKind.parse(request.params.kind)
      const input = z.object({
        name: z.string().trim().min(1).max(120),
        description: z.string().trim().max(4000).nullable().optional(),
        displayType: z.enum(['default', 'products', 'subcategories', 'both']).optional(),
        image: z.string().trim().max(3_000_000).nullable().optional().refine((value) => value === undefined || value === null || isSafeProductImage(value), 'Image must be a safe uploaded URL, image data URL, or site-relative path.'),
      }).strict().parse(request.body)
      const name = input.name.replace(/\s+/g, ' ')
      const slug = name.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
      if (!slug) throw Object.assign(new Error('Enter a name containing letters or numbers.'), { status: 400 })
      const row = await prisma.productTaxonomy.upsert({
        where: { kind_slug: { kind, slug } },
        create: { kind, name, slug, image: input.image ?? null, description: input.description ?? null, displayType: input.displayType || 'default' },
        update: { name, ...(input.image === undefined ? {} : { image: input.image }), ...(input.description === undefined ? {} : { description: input.description }), ...(input.displayType === undefined ? {} : { displayType: input.displayType }) },
      })
      response.status(201).json({ data: row })
    } catch (error) {
      next(error)
    }
  }

  handlers['PATCH /product-taxonomies/:kind/:id'] = async (request, response, next) => {
    try {
      const kind = productTaxonomyKind.parse(request.params.kind)
      const input = z.object({
        name: z.string().trim().min(1).max(120),
        description: z.string().trim().max(4000).nullable().optional(),
        displayType: z.enum(['default', 'products', 'subcategories', 'both']).optional(),
        image: z.string().trim().max(3_000_000).nullable().optional().refine((value) => value === undefined || value === null || isSafeProductImage(value), 'Image must be a safe uploaded URL, image data URL, or site-relative path.'),
      }).strict().parse(request.body)
      const name = input.name.replace(/\s+/g, ' ')
      const slug = name.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
      if (!slug) throw Object.assign(new Error('Enter a name containing letters or numbers.'), { status: 400 })
      const updated = await prisma.productTaxonomy.update({
        where: { id: request.params.id },
        data: { kind, name, slug, ...(input.image === undefined ? {} : { image: input.image }), ...(input.description === undefined ? {} : { description: input.description }), ...(input.displayType === undefined ? {} : { displayType: input.displayType }) },
      })
      response.json({ data: updated })
    } catch (error) {
      next(error)
    }
  }

  handlers['DELETE /product-taxonomies/:kind/:id'] = async (request, response, next) => {
    try {
      const kind = productTaxonomyKind.parse(request.params.kind)
      await prisma.productTaxonomy.delete({ where: { id: request.params.id, kind } })
      response.status(204).end()
    } catch (error) {
      next(error)
    }
  }

  const taxonomyKindRoutes = {
    brands: 'brand',
    tags: 'tag',
  }
  const taxonomyRouteSchema = z.object({
    name: z.string().trim().min(1).max(120),
    description: z.string().trim().max(4000).nullable().optional(),
    displayType: z.enum(['default', 'products', 'subcategories', 'both']).optional(),
    image: z.string().trim().max(3_000_000).nullable().optional()
      .refine((value) => value === undefined || value === null || isSafeProductImage(value), 'Image must be a safe uploaded URL, image data URL, or site-relative path.'),
  }).strict()

  for (const [route, kind] of Object.entries(taxonomyKindRoutes)) {
    handlers[`GET /${route}`] = async (_request, response, next) => {
      try {
        const [items, products] = await Promise.all([
          prisma.productTaxonomy.findMany({ where: { kind }, orderBy: [{ name: 'asc' }, { id: 'asc' }] }),
          prisma.product.findMany({ select: { brand: true, tags: true } }),
        ])
        const counted = items.map((item) => ({
          ...item,
          count: products.filter((product) => kind === 'brand'
            ? product.brand?.toLowerCase() === item.name.toLowerCase()
            : product.tags.some((tag) => tag.toLowerCase() === item.name.toLowerCase())).length,
        }))
        response.json({ data: counted.length ? counted : { items: [] } })
      } catch (error) {
        next(error)
      }
    }

    handlers[`POST /${route}`] = async (request, response, next) => {
      try {
        const input = taxonomyRouteSchema.parse(request.body)
        const name = input.name.replace(/\s+/g, ' ')
        const slug = catalogSlug(name)
        if (!slug) throw Object.assign(new Error('Enter a name containing letters or numbers.'), { status: 400 })
        const row = await prisma.productTaxonomy.upsert({
          where: { kind_slug: { kind, slug } },
          create: { kind, name, slug, description: input.description ?? null, image: input.image ?? null, displayType: input.displayType || 'default' },
          update: {
            name,
            ...(input.description === undefined ? {} : { description: input.description }),
            ...(input.image === undefined ? {} : { image: input.image }),
            ...(input.displayType === undefined ? {} : { displayType: input.displayType }),
          },
        })
        response.status(201).json({ data: row })
      } catch (error) {
        next(error)
      }
    }

    handlers[`PATCH /${route}/:id`] = async (request, response, next) => {
      try {
        const input = taxonomyRouteSchema.parse(request.body)
        const name = input.name.replace(/\s+/g, ' ')
        const slug = catalogSlug(name)
        if (!slug) throw Object.assign(new Error('Enter a name containing letters or numbers.'), { status: 400 })
        const row = await prisma.productTaxonomy.update({
          where: { id: request.params.id, kind },
          data: {
            name,
            slug,
            ...(input.description === undefined ? {} : { description: input.description }),
            ...(input.image === undefined ? {} : { image: input.image }),
            ...(input.displayType === undefined ? {} : { displayType: input.displayType }),
          },
        })
        response.json({ data: row })
      } catch (error) {
        next(error)
      }
    }

    handlers[`DELETE /${route}/:id`] = async (request, response, next) => {
      try {
        await prisma.productTaxonomy.delete({ where: { id: request.params.id, kind } })
        response.status(204).end()
      } catch (error) {
        next(error)
      }
    }
  }

  handlers['GET /media'] = async (request, response, next) => {
    try {
      const input = mediaListQuerySchema.parse(request.query)
      const where = {
        ...(input.q ? {
          OR: [
            { name: { contains: input.q, mode: 'insensitive' } },
            { slug: { contains: input.q, mode: 'insensitive' } },
          ],
        } : {}),
        ...(input.categoryId ? { categoryId: input.categoryId } : {}),
        ...(input.brand ? { brand: { equals: input.brand, mode: 'insensitive' } } : {}),
        ...(input.productType ? { productType: input.productType } : {}),
      }
      const [products, total] = await Promise.all([
        prisma.product.findMany({
          where,
          select: {
            id: true,
            name: true,
            slug: true,
            image: true,
            category: { select: { id: true, name: true } },
          },
          orderBy: [{ updatedAt: 'desc' }, { name: 'asc' }],
          skip: (input.page - 1) * input.limit,
          take: input.limit,
        }),
        prisma.product.count({ where }),
      ])
      response.json({
        data: {
          items: products,
          pagination: {
            page: input.page,
            limit: input.limit,
            total,
            pages: Math.ceil(total / input.limit),
          },
        },
      })
    } catch (error) {
      next(error)
    }
  }

  handlers['GET /media/storage'] = (_request, response) => {
    response.json({
      data: {
        ...mediaStorage.getStatus(),
        limits: mediaStorage.getLimits(),
      },
    })
  }

  handlers['POST /media/signed-upload'] = async (request, response, next) => {
    try {
      requireMediaUploadAvailability()
      if (typeof mediaStorage.createSignedUpload !== 'function') {
        throw Object.assign(new Error('Direct signed uploads are not supported by this storage provider.'), { status: 501 })
      }
      const input = z.object({
        kind: z.enum(['image', 'video']),
        mimeType: z.string().trim().min(1).max(100),
        size: z.number().int().positive(),
      }).strict().parse(request.body)
      const signed = await mediaStorage.createSignedUpload(input)
      response.status(201).json({ data: signed })
    } catch (error) {
      next(error)
    }
  }

  handlers['POST /media/upload'] = async (request, response, next) => {
    try {
      requireMediaUploadAvailability()
      const kind = request.get('X-Media-Kind')
      const uploaded = await mediaStorage.upload({ buffer: request.body, kind })
      response.status(201).json({ data: uploaded })
    } catch (error) {
      next(error)
    }
  }

  handlers['GET /media/:productId'] = async (request, response, next) => {
    try {
      const productId = z.string().trim().min(1).max(191).parse(request.params.productId)
      const product = await prisma.product.findUnique({
        where: { id: productId },
        select: {
          id: true,
          name: true,
          slug: true,
          image: true,
          category: { select: { id: true, name: true } },
        },
      })
      if (!product) return response.status(404).json({ error: { message: 'Product not found.' } })
      response.json({ data: product })
    } catch (error) {
      next(error)
    }
  }

  handlers['PATCH /media/:productId'] = async (request, response, next) => {
    try {
      const productId = z.string().trim().min(1).max(191).parse(request.params.productId)
      const input = updateMediaSchema.parse(request.body)
      const existing = await prisma.product.findUnique({
        where: { id: productId },
        select: { id: true },
      })
      if (!existing) return response.status(404).json({ error: { message: 'Product not found.' } })
      const product = await prisma.product.update({
        where: { id: productId },
        data: { image: input.image },
        select: {
          id: true,
          name: true,
          slug: true,
          image: true,
          category: { select: { id: true, name: true } },
        },
      })
      invalidatePublicCatalogCache()
      response.json({ data: product })
    } catch (error) {
      next(error)
    }
  }

  handlers['GET /inventory'] = async (request, response, next) => {
    try {
      const input = inventoryListQuerySchema.parse(request.query)
      const where = {
        ...(input.q ? {
          OR: [
            { name: { contains: input.q, mode: 'insensitive' } },
            { slug: { contains: input.q, mode: 'insensitive' } },
          ],
        } : {}),
        ...(input.categoryId ? { categoryId: input.categoryId } : {}),
        ...(input.stockStatus === 'in-stock' ? { stock: { gt: LOW_STOCK_THRESHOLD } } : {}),
        ...(input.stockStatus === 'low-stock' ? { stock: { gt: 0, lte: LOW_STOCK_THRESHOLD } } : {}),
        ...(input.stockStatus === 'out-of-stock' ? { stock: 0 } : {}),
      }
      const [products, total] = await Promise.all([
        prisma.product.findMany({
          where,
          select: {
            id: true,
            name: true,
            slug: true,
            image: true,
            stock: true,
            isActive: true,
            productType: true,
            category: { select: { id: true, name: true } },
          },
          orderBy: [{ stock: 'asc' }, { name: 'asc' }],
          skip: (input.page - 1) * input.limit,
          take: input.limit,
        }),
        prisma.product.count({ where }),
      ])
      response.json({
        data: {
          items: products.map(inventoryData),
          lowStockThreshold: LOW_STOCK_THRESHOLD,
          pagination: { page: input.page, limit: input.limit, total, pages: Math.ceil(total / input.limit) },
        },
      })
    } catch (error) {
      next(error)
    }
  }

  handlers['GET /inventory/:productId'] = async (request, response, next) => {
    try {
      const productId = z.string().trim().min(1).max(191).parse(request.params.productId)
      const product = await prisma.product.findUnique({
        where: { id: productId },
        select: {
          id: true,
          name: true,
          slug: true,
          image: true,
          stock: true,
          isActive: true,
          productType: true,
          category: { select: { id: true, name: true } },
        },
      })
      if (!product) return response.status(404).json({ error: { message: 'Product not found.' } })
      response.json({ data: { ...inventoryData(product), lowStockThreshold: LOW_STOCK_THRESHOLD } })
    } catch (error) {
      next(error)
    }
  }

  handlers['GET /inventory-movements'] = async (request, response, next) => {
    try {
      const input = stockMovementListQuerySchema.parse(request.query)
      const toExclusive = input.to ? new Date(`${input.to}T00:00:00.000Z`) : null
      if (toExclusive) toExclusive.setUTCDate(toExclusive.getUTCDate() + 1)
      const where = {
        ...(input.reason ? { reason: input.reason } : {}),
        ...(input.productId ? { productId: input.productId } : {}),
        ...(input.variantId ? { variantId: input.variantId } : {}),
        ...(input.orderId ? { orderId: input.orderId } : {}),
        ...(input.from || input.to ? {
          createdAt: {
            ...(input.from ? { gte: new Date(`${input.from}T00:00:00.000Z`) } : {}),
            ...(toExclusive ? { lt: toExclusive } : {}),
          },
        } : {}),
        ...(input.q ? {
          OR: [
            { product: { name: { contains: input.q, mode: 'insensitive' } } },
            { variant: { is: { sku: { contains: input.q, mode: 'insensitive' } } } },
            { order: { is: { orderNumber: { contains: input.q, mode: 'insensitive' } } } },
            { orderItem: { is: { productName: { contains: input.q, mode: 'insensitive' } } } },
            { actor: { is: { name: { contains: input.q, mode: 'insensitive' } } } },
            { actor: { is: { email: { contains: input.q, mode: 'insensitive' } } } },
          ],
        } : {}),
      }
      const [items, total] = await Promise.all([
        prisma.stockMovement.findMany({
          where,
          include: {
            product: { select: { id: true, name: true } },
            variant: { select: { id: true, sku: true, attributes: true } },
            order: { select: { id: true, orderNumber: true } },
            orderItem: { select: { id: true, productName: true } },
            actor: { select: { id: true, name: true, email: true } },
          },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          skip: (input.page - 1) * input.limit,
          take: input.limit,
        }),
        prisma.stockMovement.count({ where }),
      ])
      response.json({
        data: {
          items,
          pagination: { page: input.page, limit: input.limit, total, pages: Math.ceil(total / input.limit) },
        },
      })
    } catch (error) {
      next(error)
    }
  }

  handlers['PATCH /inventory/:productId'] = async (request, response, next) => {
    try {
      const productId = z.string().trim().min(1).max(191).parse(request.params.productId)
      const input = updateInventorySchema.parse(request.body)
      const idempotencyKey = stockIdempotencyKey(request)
      const product = await prisma.$transaction(async (tx) => {
        const existing = await tx.product.findUnique({
          where: { id: productId },
          select: { id: true, productType: true },
        })
        if (!existing) return null
        if (existing.productType === 'variable') {
          const error = new Error('Edit variation stock in the product editor; parent stock is calculated from its variations.')
          error.status = 409
          throw error
        }
        await setStockLevel(tx, {
          productId,
          quantity: input.stock,
          reason: 'manual_adjustment',
          idempotencyKey,
          actorId: request.user.id,
          note: input.note,
        })
        return tx.product.findUnique({
          where: { id: productId },
          select: {
            id: true,
            name: true,
            slug: true,
            image: true,
            stock: true,
            isActive: true,
            productType: true,
            category: { select: { id: true, name: true } },
          },
        })
      }, { isolationLevel: 'Serializable' })
      if (!product) return response.status(404).json({ error: { message: 'Product not found.' } })
      invalidatePublicCatalogCache()
      response.json({ data: inventoryData(product) })
    } catch (error) {
      next(error)
    }
  }

  handlers['GET /orders/lifecycle-requests'] = async (request, response, next) => {
    try {
      const [cancellations, returns, refunds] = await Promise.all([
        prisma.orderCancellationRequest.findMany({
          where: { status: { in: ['requested', 'shipment_cancellation_pending', 'shipment_cancellation_failed'] } },
          include: { order: { select: { id: true, orderNumber: true, createdAt: true, total: true, paymentMethod: true, paymentStatus: true, status: true, shipmentStatus: true, courierName: true, awbCode: true, trackingUrl: true, contactEmail: true, user: { select: { name: true } } } } },
          orderBy: { requestedAt: 'asc' },
          take: 100,
        }),
        prisma.returnRequest.findMany({
          where: { status: 'requested' },
          include: {
            order: { select: { id: true, orderNumber: true, createdAt: true, total: true, paymentMethod: true, paymentStatus: true, status: true, shipmentStatus: true, courierName: true, awbCode: true, trackingUrl: true, contactEmail: true, user: { select: { name: true } } } },
            items: { include: { orderItem: { select: { productName: true, quantity: true } } } },
          },
          orderBy: { requestedAt: 'asc' },
          take: 100,
        }),
        prisma.refundReview.findMany({
          where: { status: 'manual_review' },
          include: { order: { select: { id: true, orderNumber: true, createdAt: true, total: true, paymentMethod: true, paymentStatus: true, status: true, shipmentStatus: true, courierName: true, awbCode: true, trackingUrl: true, contactEmail: true, user: { select: { name: true } } } } },
          orderBy: { requestedAt: 'asc' },
          take: 100,
        }),
      ])
      response.json({ data: {
        cancellations: cancellations.map((request) => ({
          id: request.id,
          status: request.status,
          reason: request.reason,
          requestedAt: request.requestedAt,
          shipmentCancellationStatus: request.shipmentCancellationStatus,
          order: orderListData(request.order),
        })),
        returns: returns.map((request) => ({
          id: request.id,
          status: request.status,
          eligibility: request.eligibility,
          reason: request.reason,
          requestedAt: request.requestedAt,
          items: request.items.map((item) => ({
            name: item.orderItem.productName,
            quantity: item.quantity,
            orderedQuantity: item.orderItem.quantity,
          })),
          order: orderListData(request.order),
        })),
        refunds: refunds.map((review) => ({
          id: review.id,
          status: review.status,
          source: review.source,
          amount: Number(review.requestedAmount),
          verifiedRefundableBalance: Number(review.verifiedRefundableBalance),
          currency: review.currency,
          reason: review.reason,
          requestedAt: review.requestedAt,
          order: orderListData(review.order),
        })),
      } })
    } catch (error) {
      next(error)
    }
  }

  handlers['PATCH /orders/:id/cancellation-request'] = async (request, response, next) => {
    try {
      const input = lifecycleDecisionSchema.parse(request.body)
      const result = await prisma.$transaction((tx) => decideCancellation(tx, {
        orderId: request.params.id,
        actorId: request.user.id,
        decision: input.decision,
        note: input.note,
      }), { isolationLevel: 'Serializable' })
      if (result.shouldCreateShipment) await createOrderShipment(request.params.id)
      response.json({ data: result })
    } catch (error) {
      if (error.code === 'P2034') {
        error.status = 409
        error.message = 'The order changed while reviewing this request. Reload and try again.'
      }
      next(error)
    }
  }

  handlers['POST /orders/:id/cancellation-request/shipment-confirmation'] = async (request, response, next) => {
    try {
      const input = shipmentCancellationConfirmationSchema.parse(request.body)
      const result = await prisma.$transaction((tx) => confirmShipmentCancellation(tx, {
        orderId: request.params.id,
        actorId: request.user.id,
        ...input,
      }), { isolationLevel: 'Serializable' })
      response.json({ data: result })
    } catch (error) {
      if (error.code === 'P2034') {
        error.status = 409
        error.message = 'The order changed while confirming shipment cancellation. Reload and try again.'
      }
      next(error)
    }
  }

  handlers['PATCH /orders/:id/return-request'] = async (request, response, next) => {
    try {
      const input = lifecycleDecisionSchema.parse(request.body)
      const result = await prisma.$transaction((tx) => decideReturn(tx, {
        orderId: request.params.id,
        actorId: request.user.id,
        decision: input.decision,
        note: input.note,
      }), { isolationLevel: 'Serializable' })
      response.json({ data: result })
    } catch (error) {
      if (error.code === 'P2034') {
        error.status = 409
        error.message = 'The order changed while reviewing this request. Reload and try again.'
      }
      next(error)
    }
  }

  handlers['POST /orders/:id/refund-reviews'] = async (request, response, next) => {
    try {
      const input = manualRefundReviewSchema.parse(request.body)
      const result = await prisma.$transaction((tx) => createManualRefundReview(tx, {
        orderId: request.params.id,
        actorId: request.user.id,
        ...input,
      }), { isolationLevel: 'Serializable' })
      response.status(201).json({ data: result })
    } catch (error) {
      if (error.code === 'P2034') {
        error.status = 409
        error.message = 'The order changed while preparing this refund review. Reload and try again.'
      } else if (error.code === 'P2002') {
        error.status = 409
        error.message = 'A refund review already exists for this request.'
      }
      next(error)
    }
  }

  handlers['PATCH /orders/:id/refund-reviews/:refundReviewId'] = async (request, response, next) => {
    try {
      const input = refundReviewDecisionSchema.parse(request.body)
      const result = await prisma.$transaction((tx) => decideRefundReview(tx, {
        orderId: request.params.id,
        refundReviewId: request.params.refundReviewId,
        actorId: request.user.id,
        decision: input.decision,
        note: input.note,
      }), { isolationLevel: 'Serializable' })
      response.json({ data: result })
    } catch (error) {
      if (error.code === 'P2034') {
        error.status = 409
        error.message = 'The order changed while reviewing this refund. Reload and try again.'
      }
      next(error)
    }
  }

  handlers['GET /orders'] = async (request, response, next) => {
    try {
      const input = adminOrderListQuerySchema.parse(request.query)
      if (input.from && input.to && input.from > input.to) {
        const error = new Error('Start date must be on or before end date.')
        error.status = 400
        throw error
      }
      const toExclusive = input.to
        ? new Date(`${input.to}T00:00:00.000Z`).setUTCDate(new Date(`${input.to}T00:00:00.000Z`).getUTCDate() + 1)
        : undefined
      const where = {
        ...(input.q ? {
          OR: [
            { orderNumber: { contains: input.q, mode: 'insensitive' } },
            { contactEmail: { contains: input.q, mode: 'insensitive' } },
            { user: { name: { contains: input.q, mode: 'insensitive' } } },
          ],
        } : {}),
        ...(input.status ? { status: input.status } : {}),
        ...(input.paymentStatus ? { paymentStatus: input.paymentStatus } : {}),
        ...(input.shipmentStatus ? { shipmentStatus: input.shipmentStatus } : {}),
        ...(input.paymentMethod ? { paymentMethod: input.paymentMethod } : {}),
        ...(input.from || input.to ? {
          createdAt: {
            ...(input.from ? { gte: new Date(`${input.from}T00:00:00.000Z`) } : {}),
            ...(toExclusive ? { lt: new Date(toExclusive) } : {}),
          },
        } : {}),
      }
      const [orders, total] = await Promise.all([
        prisma.order.findMany({
          where,
          select: {
            id: true,
            orderNumber: true,
            createdAt: true,
            total: true,
            paymentMethod: true,
            paymentStatus: true,
            status: true,
            shipmentStatus: true,
            courierName: true,
            awbCode: true,
            trackingUrl: true,
            contactEmail: true,
            user: { select: { name: true } },
          },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          skip: (input.page - 1) * input.limit,
          take: input.limit,
        }),
        prisma.order.count({ where }),
      ])
      response.json({
        data: {
          items: orders.map(orderListData),
          pagination: { page: input.page, limit: input.limit, total, pages: Math.ceil(total / input.limit) },
        },
      })
    } catch (error) {
      next(error)
    }
  }

  handlers['GET /orders/:id'] = async (request, response, next) => {
    try {
      const order = await prisma.order.findUnique({
        where: { id: request.params.id },
        include: {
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
            },
          },
        },
      })
      if (!order) return response.status(404).json({ error: { message: 'Order not found.' } })
      response.json({ data: orderDetailsData(order) })
    } catch (error) {
      next(error)
    }
  }

  handlers['GET /orders/:id/invoice'] = async (request, response, next) => {
    try {
      const order = await prisma.order.findUnique({
        where: { id: request.params.id },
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
    } catch (error) {
      next(error)
    }
  }
  return handlers

}
