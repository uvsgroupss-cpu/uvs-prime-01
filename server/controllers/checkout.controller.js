import { z } from 'zod'
import {
  calculateTotals,
  cartSubtotal,
  getShippingConfig,
  includeAvailableCart,
} from './order.controller.js'
import { paymentAvailable, paymentMode } from '../payment-provider.js'
import { razorpayEnvironment } from '../payment.js'
import {
  checkCourierMethods,
  codEnabled,
  createCodShipmentEnabled,
  getShippingProviderSettings,
  mockCodEnabled,
  shippingAvailable,
  shippingMode,
} from '../shipping.js'
import { codOrderLimitMessage, isCodOrderValueEligible } from '../cod-eligibility.js'

async function shippingTotalsIfConfigured(deliveryMethod, prisma, subtotal = 0, items = [], location = {}, preloaded = {}) {
  try {
    return {
      totals: await calculateTotals(subtotal, null, deliveryMethod, prisma, 'online', {
        items,
        state: location.state,
        pincode: location.pincode,
        requireConfiguredFee: items.length === 0,
        ...(preloaded.shippingConfig ? { shippingConfig: preloaded.shippingConfig } : {}),
        ...(preloaded.shippingPolicies !== undefined ? { shippingPolicies: preloaded.shippingPolicies } : {}),
      }),
      error: null,
    }
  } catch (error) {
    if (![
      'SHIPPING_FEE_NOT_CONFIGURED',
      'SHIPPING_CONFIG_INVALID',
      'SHIPPING_POLICIES_UNAVAILABLE',
    ].includes(error.code)) throw error
    return { totals: null, error: error.message }
  }
}

async function shippingPoliciesIfAvailable(prisma, items = []) {
  if (typeof prisma.shippingPolicy?.findMany !== 'function') {
    return { policies: undefined, error: null }
  }
  const vendorIds = [...new Set((items || []).map((item) => item.product?.vendorId).filter(Boolean))]
  const policies = await prisma.shippingPolicy.findMany({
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
  return { policies, error: null }
}

async function shippingConfigIfConfigured(prisma) {
  try {
    return { config: await getShippingConfig(prisma), error: null }
  } catch (error) {
    if (error.code !== 'SHIPPING_CONFIG_INVALID') throw error
    return { config: null, error: error.message }
  }
}

async function shippingProvidersIfConfigured(prisma) {
  try {
    return { settings: await getShippingProviderSettings(prisma), error: null }
  } catch (error) {
    if (error.status !== 503) throw error
    return {
      settings: { shiprocketEnabled: false, manualCourierEnabled: false },
      error: error.message,
    }
  }
}

function shiprocketCheckoutAvailability() {
  try {
    return { available: shippingAvailable(), error: null }
  } catch (error) {
    if (error.status !== 503) throw error
    return { available: false, error: error.message }
  }
}

export function createCheckoutController({ prisma }) {
  return {
    validateCoupon: async (request, response) => {
      const input = z.object({
        code: z.string().trim().min(1).max(50),
        deliveryMethod: z.enum(['standard', 'express']).default('standard'),
        paymentMethod: z.enum(['cod', 'online']).default('online'),
        addressId: z.string().trim().min(1).max(191).optional(),
      }).strict().parse(request.body)
      const [cart, address] = await Promise.all([
        prisma.cart.findUnique({ where: { userId: request.user.id }, include: includeAvailableCart }),
        input.addressId
          ? prisma.address.findFirst({
              where: { id: input.addressId, userId: request.user.id },
              select: { state: true, pincode: true },
            })
          : Promise.resolve(null),
      ])
      if (!cart?.items.length) return response.status(400).json({ error: { message: 'Add an available product before applying a coupon.' } })
      if (input.addressId && !address) return response.status(404).json({ error: { message: 'Select a saved delivery address to continue.' } })
      const subtotal = cartSubtotal(cart.items)
      const totals = await calculateTotals(subtotal, input.code, input.deliveryMethod, prisma, input.paymentMethod, {
        items: cart.items,
        state: address?.state,
        pincode: address?.pincode,
      })
      response.json({ data: totals })
    },

    calculateShipping: async (request, response) => {
      const input = z.object({
        deliveryMethod: z.enum(['standard', 'express']).default('standard'),
        paymentMethod: z.enum(['cod', 'online']).default('online'),
        pincode: z.string().regex(/^\d{6}$/).optional(),
        addressId: z.string().trim().min(1).max(191).optional(),
        couponCode: z.string().trim().max(50).optional(),
        courierMethod: z.enum(['shiprocket', 'manual']).optional(),
      }).strict().parse(request.body)
      const [cart, address] = await Promise.all([
        prisma.cart.findUnique({ where: { userId: request.user.id }, include: includeAvailableCart }),
        input.addressId
          ? prisma.address.findFirst({
              where: { id: input.addressId, userId: request.user.id },
              select: { state: true, pincode: true },
            })
          : Promise.resolve(null),
      ])
      if (!cart?.items.length) return response.status(400).json({ error: { message: 'Add an available product before calculating shipping.' } })
      if (input.paymentMethod === 'cod' && !codEnabled()) {
        return response.status(422).json({ error: { message: 'Cash on Delivery is disabled for this checkout.' } })
      }
      if (input.paymentMethod === 'cod' && cart.items.some((item) => item.product?.vendorId)) {
        return response.status(422).json({ error: { message: 'Cash on Delivery is unavailable for carts containing vendor-supplied items until vendor shipment COD eligibility is configured.' } })
      }
      if (input.addressId && !address) return response.status(404).json({ error: { message: 'Select a saved delivery address to continue.' } })
      const subtotal = cartSubtotal(cart.items)
      const pincode = address?.pincode || input.pincode
      const [totals, courierCheck] = await Promise.all([
        calculateTotals(subtotal, input.couponCode, input.deliveryMethod, prisma, input.paymentMethod, {
          items: cart.items,
          state: address?.state,
          pincode,
        }),
        pincode
          ? checkCourierMethods({
              pincode,
              cod: input.paymentMethod === 'cod',
            }, { client: prisma })
          : Promise.resolve(null),
      ])
      if (courierCheck && !courierCheck.configured) {
        return response.status(503).json({ error: { message: 'No courier method is enabled for checkout.' } })
      }
      if (courierCheck && !courierCheck.serviceable) {
        return response.status(422).json({ error: { message: 'Delivery is not available for this PIN code.' } })
      }
      if (input.paymentMethod === 'cod'
        && courierCheck
        && !courierCheck.options.some((option) => option.serviceable && option.supportsCod)) {
        return response.status(422).json({ error: { message: 'Cash on Delivery is unavailable for this courier or delivery PIN code.' } })
      }
      const codEligible = input.paymentMethod === 'cod'
        ? isCodOrderValueEligible(totals.total)
        : undefined
      response.json({
        data: {
          ...totals,
          ...(input.paymentMethod === 'cod' ? {
            codEligibility: {
              eligible: codEligible,
              reason: codEligible ? null : codOrderLimitMessage(),
            },
          } : {}),
          courierOptions: courierCheck?.options || [],
          serviceability: courierCheck ? {
            configured: courierCheck.configured,
            serviceable: courierCheck.serviceable,
          } : undefined,
        },
      })
    },

    getCheckoutOptions: async (request, response) => {
      const input = z.object({
        addressId: z.string().trim().min(1).max(191).optional(),
        pincode: z.string().regex(/^\d{6}$/).optional(),
      }).strict().parse(request.query || {})
      const paymentConfigured = paymentAvailable()
      const configuredPaymentMode = paymentConfigured ? paymentMode() : null
      const environment = configuredPaymentMode === 'razorpay'
        ? razorpayEnvironment()
        : null
      const [address, marker, cart, shippingResult, providerResult] = await Promise.all([
        input.addressId && request.user
          ? prisma.address.findFirst({
              where: { id: input.addressId, userId: request.user.id },
              select: { state: true, pincode: true },
            })
          : Promise.resolve(null),
        environment
          ? prisma.paymentDataEnvironment.findUnique({ where: { id: 'primary' } })
          : Promise.resolve(null),
        request.user
          ? prisma.cart.findUnique({ where: { userId: request.user.id }, include: includeAvailableCart })
          : Promise.resolve(null),
        shippingConfigIfConfigured(prisma),
        shippingProvidersIfConfigured(prisma),
      ])
      if (input.addressId && !address) {
        return response.status(request.user ? 404 : 401).json({
          error: { message: request.user ? 'Select a saved delivery address to continue.' : 'Sign in to use a saved delivery address.' },
        })
      }
      const location = {
        state: address?.state,
        pincode: address?.pincode || input.pincode,
      }
      const onlinePaymentAvailable = paymentConfigured
        && (!environment || marker?.environment === environment)
      const cartItems = cart?.items || []
      const subtotal = cartSubtotal(cartItems)
      const policiesResult = await shippingPoliciesIfAvailable(prisma, cartItems)
      const preloaded = {
        shippingConfig: shippingResult.config || undefined,
        shippingPolicies: policiesResult.policies,
      }
      const [standardResult, expressResult] = await Promise.all([
        shippingTotalsIfConfigured('standard', prisma, subtotal, cartItems, location, preloaded),
        shippingTotalsIfConfigured('express', prisma, subtotal, cartItems, location, preloaded),
      ])
      const providerSettings = providerResult.settings
      const shiprocketAvailability = providerSettings.shiprocketEnabled
        ? shiprocketCheckoutAvailability()
        : { available: false, error: null }
      const shipping = shippingResult.config || { codFee: null, freeShippingThreshold: null }
      const standardShipping = standardResult.totals
      const expressShipping = expressResult.totals
      const ratedShippingMethods = [
        ...(standardShipping ? ['standard'] : []),
        ...(expressShipping ? ['express'] : []),
      ]
      const enabledCourierMethods = [
        ...(providerSettings.shiprocketEnabled && shiprocketAvailability.available ? ['shiprocket'] : []),
        ...(providerSettings.manualCourierEnabled ? ['manual'] : []),
      ]
      const shippingMethods = enabledCourierMethods.length ? ratedShippingMethods : []
      const courierMethods = shippingMethods.length ? enabledCourierMethods : []
      const shippingConfigurationError = standardResult.error
        || shippingResult.error
        || providerResult.error
        || shiprocketAvailability.error
        || (!enabledCourierMethods.length && ratedShippingMethods.length
          ? 'No courier method is enabled and ready for checkout. Enable Manual Courier or configure Shiprocket in Admin.'
          : null)
      const codAvailable = codEnabled()
        && shipping.codFee !== null
        && shippingMethods.length > 0
        && courierMethods.length > 0
        && !cartItems.some((item) => item.product?.vendorId)
        && createCodShipmentEnabled()
        && providerSettings.shiprocketEnabled
        && shiprocketAvailability.available
        && (shippingMode() === 'shiprocket' || mockCodEnabled())
      const codUnavailableReason = !codEnabled()
        ? 'Cash on Delivery is disabled for this environment.'
        : shipping.codFee === null
          ? 'Cash on Delivery is unavailable because its fee is not configured.'
          : cartItems.some((item) => item.product?.vendorId)
            ? 'Cash on Delivery is unavailable for vendor-supplied items until vendor shipment COD eligibility is configured.'
            : !createCodShipmentEnabled()
              ? 'Cash on Delivery shipment creation is disabled for this environment.'
            : !providerSettings.shiprocketEnabled || !shiprocketAvailability.available
              || (shippingMode() !== 'shiprocket' && !mockCodEnabled())
              ? 'Cash on Delivery requires a configured courier that can verify COD serviceability for your PIN code.'
              : null
      response.json({
        data: {
          onlinePaymentAvailable,
          ...(!onlinePaymentAvailable
            ? {
                onlinePaymentUnavailableReason: environment
                  ? 'Online payment is unavailable until this database environment is verified.'
                  : 'Online payment is not configured for this environment.',
              }
            : {}),
          razorpayTestModeReady: process.env.VERCEL_ENV === 'preview'
            && configuredPaymentMode === 'razorpay'
            && environment === 'test'
            && onlinePaymentAvailable,
          codAvailable,
          codSimulation: mockCodEnabled(),
          codUnavailableReason,
          shippingServiceabilityEnabled: courierMethods.includes('shiprocket'),
          shippingMethods,
          courierMethods,
          paymentMethods: [...(onlinePaymentAvailable ? ['online'] : []), ...(codAvailable ? ['cod'] : [])],
          shippingConfigurationError,
          expressShippingConfigurationError: expressResult.error,
          freeShippingThreshold: standardShipping?.freeShippingThreshold ?? shipping.freeShippingThreshold,
          shippingFees: {
            standard: standardShipping?.shipping ?? null,
            express: expressShipping?.shipping ?? null,
          },
          codFee: shipping.codFee,
        },
      })
    },

    checkShippingServiceability: async (request, response) => {
      const input = z.object({
        pincode: z.string().regex(/^\d{6}$/),
        weight: z.string().regex(/^\d+(\.\d+)?$/).optional(),
      }).strict().parse(request.query)
      const weight = input.weight === undefined ? undefined : Number(input.weight)
      if (weight !== undefined && (!Number.isFinite(weight) || weight < 0.1 || weight > 1000)) {
        return response.status(400).json({ error: { message: 'Enter a valid package weight.' } })
      }
      const result = await checkCourierMethods({ pincode: input.pincode, weight }, { client: prisma })
      response.json({
        data: {
          configured: result.configured,
          serviceable: result.serviceable,
          methods: result.options,
        },
      })
    },
  }
}
