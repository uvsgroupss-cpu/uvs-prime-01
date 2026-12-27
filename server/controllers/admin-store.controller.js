import { Prisma } from '@prisma/client'
import { z } from 'zod'
import {
  codEnabled,
  getShippingProviderSettings,
  shiprocketEnabled,
  shippingAvailable,
  shippingMode,
} from '../shipping.js'
import { paymentAvailable, paymentMode } from '../payment-provider.js'
import { getStoreBrand, updateStoreBrand } from '../store-brand.js'
import { getSiteContent, saveSiteContent } from '../site-content.js'
import { isSafeProductImage, productImageSchema } from '../product-validation.js'
import { serializeShippingPolicy, shippingPolicyRulesSchema } from '../shipping-policy.js'

const HERO_VIDEO_ENABLED = process.env.HERO_VIDEO_ENABLED === 'true'
  && Prisma.dmmf.datamodel.models.find((model) => model.name === 'HeroSlide')?.fields.some((field) => field.name === 'videoUrl')
const heroSlideFields = {
  eyebrow: z.string().trim().min(2).max(80),
  title: z.string().trim().min(2).max(180),
  description: z.string().trim().min(2).max(500),
  image: productImageSchema,
  videoUrl: z.string().trim().max(2048).nullable().optional().refine(
    (value) => value === undefined || value === null || isSafeProductImage(value),
    'Video must use a safe HTTP(S) URL or site-relative path.',
  ),
  alt: z.string().trim().min(2).max(240),
  note: z.string().trim().min(2).max(120),
  subnote: z.string().trim().min(2).max(160),
  ctaLabel: z.string().trim().min(2).max(80),
  ctaHref: z.enum(['#products', '#offers', '/products']),
  isActive: z.boolean(),
  sortOrder: z.number().int().min(0).max(10000),
}
const createHeroSlideSchema = z.object(heroSlideFields).strict()
const updateHeroSlideSchema = z.object(heroSlideFields).partial().strict().refine(
  (slide) => Object.keys(slide).length > 0,
  'Provide at least one hero slide field to update.',
)
const settingsAmount = z.number().finite().min(0).max(99999999.99).refine(
  (value) => Math.abs(value * 100 - Math.round(value * 100)) < 1e-8,
  'Use no more than two decimal places.',
)
const updateSettingsSchema = z.object({
  shipping: z.object({
    standardFee: settingsAmount.optional(),
    expressFee: settingsAmount.optional(),
    codFee: settingsAmount.optional(),
    freeThreshold: settingsAmount.nullable().optional(),
  }).strict().refine((shipping) => Object.keys(shipping).length > 0, 'Provide at least one shipping setting to update.'),
}).strict()
const updateShippingPolicySchema = z.object({
  overrideVendorPolicies: z.boolean(),
  rules: shippingPolicyRulesSchema,
}).strict()
const updateShippingProviderConfigSchema = z.object({
  shiprocketEnabled: z.boolean(),
  manualCourierEnabled: z.boolean(),
}).strict()

const heroSlideSelect = {
  id: true,
  eyebrow: true,
  title: true,
  description: true,
  image: true,
  ...(HERO_VIDEO_ENABLED ? { videoUrl: true } : {}),
  alt: true,
  note: true,
  subnote: true,
  ctaLabel: true,
  ctaHref: true,
  isActive: true,
  sortOrder: true,
}

function checkoutSettings(shipping) {
  return {
    onlinePaymentAvailable: paymentAvailable(),
    codAvailable: codEnabled() && shipping?.codFee !== null && shipping?.codFee !== undefined,
    onlinePaymentMode: paymentMode(),
    shippingProviderMode: shippingMode(),
    shippingServiceabilityAvailable: shippingAvailable(),
  }
}

async function shippingProviderStatus(prisma) {
  const [settings, shipping, globalPolicy] = await Promise.all([
    getShippingProviderSettings(prisma),
    prisma.shippingConfig.findUnique({
      where: { id: 'default' },
      select: { standardFee: true },
    }),
    prisma.shippingPolicy.findFirst({
      where: {
        policyKey: 'GLOBAL',
        vendorId: null,
        status: 'ACTIVE',
        effectiveAt: { lte: new Date() },
      },
      include: { rules: { where: { regionCode: 'IN:*' }, select: { standardFee: true } } },
    }),
  ])
  const indiaStandardFee = globalPolicy?.rules?.find((rule) => rule.regionCode === 'IN:*')?.standardFee
  const manualCourierRateConfigured = (indiaStandardFee !== null && indiaStandardFee !== undefined)
    || (shipping?.standardFee !== null && shipping?.standardFee !== undefined)
  const pickupLocationConfigured = Boolean(
    process.env.SHIPROCKET_PICKUP_LOCATION
      && /^[1-8]\d{5}$/.test(process.env.SHIPROCKET_PICKUP_PINCODE || ''),
  )
  const providerMode = shippingMode()
  const shiprocketCredentialsConfigured = shiprocketEnabled()
  const shiprocketConfigurationReady = settings.shiprocketEnabled
    && providerMode === 'shiprocket'
    && shiprocketCredentialsConfigured
    && pickupLocationConfigured
  const manualCourierReady = settings.manualCourierEnabled && manualCourierRateConfigured
  const readinessIssues = []
  if (settings.shiprocketEnabled && !shiprocketCredentialsConfigured) {
    readinessIssues.push('Shiprocket credentials are not configured in the server environment.')
  }
  if (settings.shiprocketEnabled && providerMode !== 'shiprocket') {
    readinessIssues.push('SHIPPING_MODE must be set to shiprocket before Shiprocket can serve checkout.')
  }
  if (settings.shiprocketEnabled && !pickupLocationConfigured) {
    readinessIssues.push('Configure the Shiprocket pickup location and a valid pickup PIN code.')
  }
  if (settings.manualCourierEnabled && !manualCourierRateConfigured) {
    readinessIssues.push('Configure an India-wide standard shipping rate before enabling Manual Courier checkout.')
  }
  if (!settings.shiprocketEnabled && !settings.manualCourierEnabled) {
    readinessIssues.push('Enable at least one courier method after configuring its credentials or shipping rates.')
  }
  return {
    ...settings,
    shiprocketCredentialsConfigured,
    shiprocketPickupLocationConfigured: pickupLocationConfigured,
    shiprocketConfigurationReady,
    manualCourierRateConfigured,
    manualCourierReady,
    providerMode,
    readinessIssues,
  }
}

export function createAdminStoreController({ prisma, mediaStorage }) {
  function requireMediaUploadAvailability() {
    if (mediaStorage.getStatus().uploadAvailable !== true) {
      throw Object.assign(new Error('Persistent media storage is unavailable. Media uploads are disabled.'), { status: 503 })
    }
  }

  return {
    getShippingProviders: async (_request, response) => {
      response.json({ data: await shippingProviderStatus(prisma) })
    },

    updateShippingProviders: async (request, response) => {
      const input = updateShippingProviderConfigSchema.parse(request.body)
      await prisma.shippingProviderConfig.upsert({
        where: { id: 'default' },
        create: { id: 'default', ...input },
        update: input,
      })
      response.json({ data: await shippingProviderStatus(prisma) })
    },

    getShippingPolicies: async (_request, response) => {
      const policy = await prisma.shippingPolicy.findFirst({
        where: { policyKey: 'GLOBAL', vendorId: null, status: 'ACTIVE', effectiveAt: { lte: new Date() } },
        include: { rules: true },
        orderBy: [{ effectiveAt: 'desc' }, { version: 'desc' }],
      })
      response.json({
        data: {
          policy: policy ? serializeShippingPolicy(policy) : null,
          overrideVendorPolicies: policy?.source === 'ADMIN_OVERRIDE',
        },
      })
    },

    updateShippingPolicies: async (request, response) => {
      const input = updateShippingPolicySchema.parse(request.body)
      const indiaFallback = input.rules.find((rule) => rule.regionCode === 'IN:*')
      if (!indiaFallback) {
        return response.status(400).json({
          error: { message: 'Add an IN:* India-wide fallback rule before saving the shipping policy.' },
        })
      }
      const shippingConfig = await prisma.shippingConfig.findUnique({
        where: { id: 'default' },
        select: { standardFee: true },
      })
      if (indiaFallback.standardFee === null
        && (shippingConfig?.standardFee === null || shippingConfig?.standardFee === undefined)) {
        return response.status(400).json({
          error: { message: 'Configure an explicit standard fee on IN:* or in platform shipping settings.' },
        })
      }
      const policy = await prisma.$transaction(async (tx) => {
        const latest = await tx.shippingPolicy.findFirst({
          where: { policyKey: 'GLOBAL', vendorId: null },
          select: { version: true },
          orderBy: { version: 'desc' },
        })
        const version = (latest?.version || 0) + 1
        await tx.shippingPolicy.updateMany({
          where: { policyKey: 'GLOBAL', vendorId: null, status: 'ACTIVE' },
          data: { status: 'SUPERSEDED' },
        })
        return tx.shippingPolicy.create({
          data: {
            policyKey: 'GLOBAL',
            version,
            status: 'ACTIVE',
            createdByUserId: request.user.id,
            source: input.overrideVendorPolicies ? 'ADMIN_OVERRIDE' : 'ADMIN',
            effectiveAt: new Date(),
            rules: {
              create: input.rules.map((rule) => ({
                regionCode: rule.regionCode,
                freeShippingThreshold: rule.freeShippingThreshold,
                standardFee: rule.standardFee,
                expressFee: rule.expressFee,
              })),
            },
          },
          include: { rules: true },
        })
      }, { isolationLevel: 'Serializable' })
      response.json({
        data: {
          policy: serializeShippingPolicy(policy),
          overrideVendorPolicies: input.overrideVendorPolicies,
        },
      })
    },

    getStorefront: async (_request, response) => {
      const slides = await prisma.heroSlide.findMany({
        orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
        select: heroSlideSelect,
      })
      response.json({ data: { heroSlides: slides } })
    },

    createHeroSlide: async (request, response) => {
      const input = createHeroSlideSchema.parse(request.body)
      if (Object.hasOwn(input, 'videoUrl') && !HERO_VIDEO_ENABLED) {
        throw Object.assign(new Error('Homepage hero video support is not enabled. Apply the approved migration, regenerate Prisma Client, then enable HERO_VIDEO_ENABLED.'), { status: 503 })
      }
      const count = await prisma.heroSlide.count()
      if (count >= 12) {
        const error = new Error('A maximum of 12 hero slides is supported.')
        error.status = 400
        throw error
      }
      const slide = await prisma.heroSlide.create({ data: input, select: heroSlideSelect })
      response.status(201).json({ data: slide })
    },

    updateHeroSlide: async (request, response) => {
      const id = z.string().trim().min(1).max(191).parse(request.params.id)
      const input = updateHeroSlideSchema.parse(request.body)
      if (Object.hasOwn(input, 'videoUrl') && !HERO_VIDEO_ENABLED) {
        throw Object.assign(new Error('Homepage hero video support is not enabled. Apply the approved migration, regenerate Prisma Client, then enable HERO_VIDEO_ENABLED.'), { status: 503 })
      }
      const existing = await prisma.heroSlide.findUnique({ where: { id }, select: { id: true } })
      if (!existing) return response.status(404).json({ error: { message: 'Hero slide not found.' } })
      const slide = await prisma.heroSlide.update({ where: { id }, data: input, select: heroSlideSelect })
      response.json({ data: slide })
    },

    getSettings: async (_request, response) => {
      const [shipping, brand, globalPolicy] = await Promise.all([
        prisma.shippingConfig.findUnique({ where: { id: 'default' } }),
        getStoreBrand(prisma),
        prisma.shippingPolicy.findFirst({
          where: { policyKey: 'GLOBAL', status: 'ACTIVE', effectiveAt: { lte: new Date() } },
          include: { rules: { select: { regionCode: true, freeShippingThreshold: true } } },
        }),
      ])
      response.json({
        data: {
          shipping: {
            standardFee: shipping?.standardFee === null || shipping?.standardFee === undefined
              ? null
              : Number(shipping.standardFee),
            expressFee: shipping?.expressFee === null || shipping?.expressFee === undefined
              ? null
              : Number(shipping.expressFee),
            codFee: shipping?.codFee === null || shipping?.codFee === undefined
              ? null
              : Number(shipping.codFee),
            freeThreshold: shipping?.freeThreshold === null || shipping?.freeThreshold === undefined
              ? null
              : Number(shipping.freeThreshold),
          },
          freeShippingThresholds: (globalPolicy?.rules || []).map((rule) => ({
            regionCode: rule.regionCode,
            threshold: rule.freeShippingThreshold === null ? null : Number(rule.freeShippingThreshold),
          })),
          brand,
          checkout: checkoutSettings(shipping),
          editable: ['shipping.standardFee', 'shipping.expressFee', 'shipping.codFee', 'shipping.freeThreshold'],
        },
      })
    },

    getSiteContent: async (_request, response) => {
      response.json({ data: await getSiteContent(prisma) })
    },

    updateSiteContent: async (request, response) => {
      response.json({ data: await saveSiteContent(prisma, request.body) })
    },

    getBrand: async (_request, response) => {
      response.json({ data: await getStoreBrand(prisma) })
    },

    updateBrand: async (request, response) => {
      response.json({ data: await updateStoreBrand(prisma, request.body) })
    },

    uploadBrandLogo: async (request, response) => {
      requireMediaUploadAvailability()
      try {
        await prisma.storeConfig.findUnique({ where: { id: 'default' }, select: { id: true } })
      } catch (error) {
        if (error?.code !== 'P2021') throw error
        throw Object.assign(new Error('Store branding is unavailable until its database migration has been applied.'), { status: 503 })
      }
      const uploaded = await mediaStorage.upload({ buffer: request.body, kind: 'image' })
      const brand = await updateStoreBrand(prisma, { logoUrl: uploaded.url })
      response.status(201).json({ data: { upload: uploaded, brand } })
    },

    updateSettings: async (request, response) => {
      const input = updateSettingsSchema.parse(request.body)
      const current = await prisma.shippingConfig.findUnique({ where: { id: 'default' } })
      if (!current) {
        const missing = ['standardFee', 'expressFee', 'codFee']
          .filter((field) => input.shipping[field] === undefined)
        if (missing.length) {
          return response.status(400).json({
            error: {
              message: `Configure explicit platform shipping values before saving: ${missing.join(', ')}.`,
            },
          })
        }
      }
      const data = {
        standardFee: Number(current?.standardFee ?? input.shipping.standardFee),
        expressFee: Number(current?.expressFee ?? input.shipping.expressFee),
        codFee: Number(current?.codFee ?? input.shipping.codFee),
        freeThreshold: current?.freeThreshold === null || current?.freeThreshold === undefined
          ? null
          : Number(current.freeThreshold),
        ...input.shipping,
      }
      const shipping = await prisma.shippingConfig.upsert({
        where: { id: 'default' },
        create: { id: 'default', ...data },
        update: data,
      })
      const globalPolicy = await prisma.shippingPolicy.findFirst({
        where: { policyKey: 'GLOBAL', status: 'ACTIVE', effectiveAt: { lte: new Date() } },
        include: { rules: { select: { regionCode: true, freeShippingThreshold: true } } },
      })
      response.json({
        data: {
          shipping: {
            standardFee: Number(shipping.standardFee),
            expressFee: Number(shipping.expressFee),
            codFee: Number(shipping.codFee),
            freeThreshold: shipping.freeThreshold === null || shipping.freeThreshold === undefined
              ? null
              : Number(shipping.freeThreshold),
          },
          freeShippingThresholds: (globalPolicy?.rules || []).map((rule) => ({
            regionCode: rule.regionCode,
            threshold: rule.freeShippingThreshold === null ? null : Number(rule.freeShippingThreshold),
          })),
          checkout: checkoutSettings(shipping),
          editable: ['shipping.standardFee', 'shipping.expressFee', 'shipping.codFee', 'shipping.freeThreshold'],
        },
      })
    },
  }
}
