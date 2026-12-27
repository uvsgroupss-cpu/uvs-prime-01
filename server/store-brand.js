import { z } from 'zod'
import { safeErrorMetadata } from './safe-log-metadata.js'

export const DEFAULT_BRAND_CONFIG = {
  storeName: 'UVS Prime',
  tagline: 'Thoughtful finds for everyday living',
  logoUrl: null,
  faviconUrl: '/icons/uvs-tab-48.png',
  supportEmail: 'support@uvsprime.com',
  supportPhone: null,
  supportAddress: 'UVS Prime Marketplace, Chennai, Tamil Nadu, India',
  supportHours: 'Monday – Saturday: 9:00 AM – 7:00 PM IST',
  brandColors: {
    primaryNavy: '#0B1F3A',
    actionBlue: '#2563EB',
    background: '#F8FAFC',
    goldAccent: '#C9A227',
    white: '#FFFFFF',
  },
}

function isSafeUrlOrPath(value) {
  if (!value) return true
  if (value.startsWith('data:image/')) return true
  if (value.startsWith('/') && !value.startsWith('//')) {
    try {
      const decoded = decodeURIComponent(value.split(/[?#]/, 1)[0])
      return !decoded.includes('\\')
        && !/%(?:2e|2f|5c)/i.test(decoded)
        && !/^\/[a-z]:/i.test(decoded)
        && !decoded.split('/').some((part) => part === '.' || part === '..')
    } catch {
      return false
    }
  }
  try {
    const parsed = new URL(value)
    return ['http:', 'https:'].includes(parsed.protocol) && Boolean(parsed.hostname)
  } catch {
    return false
  }
}

export const brandUpdateSchema = z.object({
  storeName: z.string().trim().min(1).max(100).optional(),
  tagline: z.string().trim().max(200).optional(),
  logoUrl: z.string().trim().max(500000).nullable().optional().refine(isSafeUrlOrPath, {
    message: 'Logo must be a safe HTTP(S) URL, site-relative path, or data URI.',
  }),
  faviconUrl: z.string().trim().max(2048).nullable().optional().refine(isSafeUrlOrPath, {
    message: 'Favicon must be a safe HTTP(S) URL or site-relative path.',
  }),
  supportEmail: z.string().trim().email().max(160).nullable().optional(),
  supportPhone: z.string().trim().max(40).nullable().optional(),
  supportAddress: z.string().trim().max(300).nullable().optional(),
  supportHours: z.string().trim().max(160).nullable().optional(),
}).strict()

export async function getStoreBrand(client) {
  let stored = null
  try {
    if (client?.storeConfig) {
      stored = await client.storeConfig.findUnique({ where: { id: 'default' } })
    } else if (typeof client?.$queryRaw === 'function') {
      const rows = await client.$queryRaw`SELECT * FROM "StoreConfig" WHERE id = 'default' LIMIT 1`
      stored = Array.isArray(rows) && rows[0] ? rows[0] : null
    }
  } catch (error) {
    console.warn('Could not read StoreConfig table; using defaults.', safeErrorMetadata(error))
  }

  return {
    ...DEFAULT_BRAND_CONFIG,
    ...(stored?.storeName ? { storeName: stored.storeName } : {}),
    ...(stored?.tagline ? { tagline: stored.tagline } : {}),
    logoUrl: stored?.logoUrl || process.env.EMAIL_LOGO_URL || null,
    faviconUrl: stored?.faviconUrl || '/icons/uvs-tab-48.png',
    supportEmail: stored?.supportEmail || process.env.EMAIL_SUPPORT_EMAIL || 'support@uvsprime.com',
    supportPhone: stored?.supportPhone || null,
    updatedAt: stored?.updatedAt || new Date(),
  }
}

export async function updateStoreBrand(client, data) {
  const validated = brandUpdateSchema.parse(data)
  const existing = await getStoreBrand(client)
  const updatedData = {
    storeName: validated.storeName !== undefined ? validated.storeName : existing.storeName,
    tagline: validated.tagline !== undefined ? validated.tagline : existing.tagline,
    logoUrl: validated.logoUrl !== undefined ? validated.logoUrl : existing.logoUrl,
    faviconUrl: validated.faviconUrl !== undefined ? validated.faviconUrl : existing.faviconUrl,
    supportEmail: validated.supportEmail !== undefined ? validated.supportEmail : existing.supportEmail,
    supportPhone: validated.supportPhone !== undefined ? validated.supportPhone : existing.supportPhone,
  }

  try {
    if (client.storeConfig) {
      await client.storeConfig.upsert({
        where: { id: 'default' },
        create: { id: 'default', ...updatedData },
        update: updatedData,
      })
    } else if (typeof client.$executeRaw === 'function') {
      await client.$executeRaw`
        INSERT INTO "StoreConfig" ("id", "storeName", "tagline", "logoUrl", "faviconUrl", "supportEmail", "supportPhone", "updatedAt")
        VALUES ('default', ${updatedData.storeName}, ${updatedData.tagline}, ${updatedData.logoUrl}, ${updatedData.faviconUrl}, ${updatedData.supportEmail}, ${updatedData.supportPhone}, CURRENT_TIMESTAMP)
        ON CONFLICT ("id") DO UPDATE SET
          "storeName" = EXCLUDED."storeName",
          "tagline" = EXCLUDED."tagline",
          "logoUrl" = EXCLUDED."logoUrl",
          "faviconUrl" = EXCLUDED."faviconUrl",
          "supportEmail" = EXCLUDED."supportEmail",
          "supportPhone" = EXCLUDED."supportPhone",
          "updatedAt" = CURRENT_TIMESTAMP`
    } else {
      throw new Error('StoreConfig persistence client is unavailable.')
    }
  } catch (error) {
    console.error('Failed to update StoreConfig in database.', safeErrorMetadata(error))
    throw new Error('Could not persist brand settings to the database.')
  }

  return getStoreBrand(client)
}
