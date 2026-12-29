import { z } from 'zod'
import { DEFAULT_SITE_CONTENT, isLocalSitePath, parseLegacyFaqContent } from '../shared/site-content.js'

const footerLinkSchema = z.object({
  id: z.string().trim().min(1).max(100),
  label: z.string().trim().min(1).max(100),
  href: z.string().trim().min(1).max(500).refine(isLocalSitePath, 'Footer navigation must use a local UVS Prime route.'),
}).strict()

const footerLinksSchema = z.array(footerLinkSchema).max(20).refine(
  (links) => new Set(links.map((link) => link.id)).size === links.length,
  'Footer link IDs must be unique.',
)

const footerSchema = z.object({
  aboutTitle: z.string().trim().min(1).max(100),
  aboutText: z.string().trim().min(1).max(4000),
  tagline: z.string().trim().max(200),
  quickLinksTitle: z.string().trim().min(1).max(100),
  supportLinksTitle: z.string().trim().min(1).max(100),
  contactTitle: z.string().trim().min(1).max(100),
  quickLinks: footerLinksSchema,
  supportLinks: footerLinksSchema,
  addressLine1: z.string().trim().max(300),
  addressLine2: z.string().trim().max(300),
  email: z.union([z.string().trim().email().max(254), z.literal('')]),
  whatsapp: z.string().trim().max(40),
}).strict()

const policySchema = z.object({
  title: z.string().trim().min(1).max(160),
  content: z.string().trim().min(1).max(12000),
}).strict()

const faqItemSchema = z.object({
  id: z.string().trim().min(1).max(100),
  question: z.string().trim().min(1).max(500),
  answer: z.string().trim().min(1).max(4000),
}).strict()

const faqItemReadSchema = faqItemSchema.extend({ answer: z.string().max(4000) })

function createFaqPolicySchema(itemSchema) {
  return z.object({
    title: z.string().trim().min(1).max(160),
    items: z.array(itemSchema).max(50).refine(
      (items) => new Set(items.map((item) => item.id)).size === items.length,
      'FAQ IDs must be unique.',
    ),
  }).strict()
}

const faqPolicySchema = createFaqPolicySchema(faqItemSchema)
const faqPolicyReadSchema = createFaqPolicySchema(faqItemReadSchema)

const siteContentInputSchema = z.object({
  footer: z.unknown(),
  policies: z.unknown(),
}).strict()

function createSiteContentSchema(faqSchema) {
  return z.object({
    footer: footerSchema,
    policies: z.object({
      shipping: policySchema,
      returns: policySchema,
      privacy: policySchema,
      terms: policySchema,
      faqs: faqSchema,
      about: policySchema,
      contact: policySchema,
    }).strict(),
  }).strict()
}

export const siteContentSchema = createSiteContentSchema(faqPolicySchema)
const siteContentReadSchema = createSiteContentSchema(faqPolicyReadSchema)

export function normalizeSiteContent(value, { allowIncompleteFaqs = false } = {}) {
  const policies = Object.fromEntries(Object.entries(DEFAULT_SITE_CONTENT.policies).map(([key, defaults]) => {
    const stored = value?.policies?.[key] || {}
    if (key !== 'faqs') return [key, { ...defaults, ...stored }]

    const faqPolicy = { ...defaults, ...stored }
    if (Object.hasOwn(stored, 'content') && typeof stored.content !== 'string') {
      throw new TypeError('Stored FAQ content must be text before it can be migrated.')
    }
    faqPolicy.items = Array.isArray(stored.items)
      ? stored.items.map((item, index) => {
        const entry = item && typeof item === 'object' && !Array.isArray(item) ? item : {}
        return { ...entry, id: typeof entry.id === 'string' && entry.id.trim() ? entry.id : `faq-${index + 1}` }
      })
      : Object.hasOwn(stored, 'content')
        ? parseLegacyFaqContent(stored.content)
        : defaults.items
    delete faqPolicy.content
    return [key, faqPolicy]
  }))
  const content = {
    footer: { ...DEFAULT_SITE_CONTENT.footer, ...(value?.footer || {}) },
    policies,
  }
  return (allowIncompleteFaqs ? siteContentReadSchema : siteContentSchema).parse(content)
}

export async function getSiteContent(prisma) {
  const config = await prisma.storeConfig.findUnique({
    where: { id: 'default' },
    select: { siteContent: true },
  })
  return normalizeSiteContent(config?.siteContent, { allowIncompleteFaqs: true })
}

export async function saveSiteContent(prisma, input) {
  siteContentInputSchema.parse(input)
  const content = normalizeSiteContent(input)
  const config = await prisma.storeConfig.upsert({
    where: { id: 'default' },
    create: { id: 'default', siteContent: content },
    update: { siteContent: content },
    select: { siteContent: true },
  })
  return normalizeSiteContent(config.siteContent)
}
