import assert from 'node:assert/strict'
import test from 'node:test'
import { DEFAULT_SITE_CONTENT } from '../shared/site-content.js'
import { createStoreController } from './controllers/store.controller.js'
import { getSiteContent, normalizeSiteContent, saveSiteContent, siteContentSchema } from './site-content.js'

test('site content normalizes absent and partial persisted values to safe defaults', () => {
  assert.deepEqual(normalizeSiteContent(null), DEFAULT_SITE_CONTENT)
  const content = normalizeSiteContent({ policies: { shipping: { title: 'Updated shipping' } } })
  assert.equal(content.policies.shipping.title, 'Updated shipping')
  assert.equal(content.policies.shipping.content, DEFAULT_SITE_CONTENT.policies.shipping.content)
})

test('site content persistence uses StoreConfig without modifying other configuration fields', async () => {
  let saved = null
  const prisma = {
    storeConfig: {
      findUnique: async () => ({ siteContent: saved }),
      upsert: async ({ create, update }) => {
        saved = update.siteContent || create.siteContent
        return { siteContent: saved }
      },
    },
  }
  assert.deepEqual(await getSiteContent(prisma), DEFAULT_SITE_CONTENT)
  const changed = structuredClone(DEFAULT_SITE_CONTENT)
  changed.footer.tagline = 'A new storefront tagline'
  assert.deepEqual(await saveSiteContent(prisma, changed), changed)
  assert.equal((await getSiteContent(prisma)).footer.tagline, changed.footer.tagline)
  await assert.rejects(() => saveSiteContent(prisma, { ...changed, unexpected: true }))
})

test('public site content responses support browser and CDN caching', async () => {
  const controller = createStoreController({
    prisma: { storeConfig: { findUnique: async () => ({ siteContent: null }) } },
  })
  const headers = {}
  let payload
  await controller.getSiteContent({}, {
    setHeader: (name, value) => { headers[name] = value },
    json: (value) => { payload = value },
  })

  assert.match(headers['Cache-Control'], /public/)
  assert.match(headers['Cache-Control'], /max-age=60/)
  assert.match(headers['Cache-Control'], /s-maxage=300/)
  assert.deepEqual(payload.data, DEFAULT_SITE_CONTENT)
})

test('legacy FAQ text migrates into question and answer entries without losing content', () => {
  const legacy = structuredClone(DEFAULT_SITE_CONTENT)
  legacy.policies.faqs = {
    title: 'Frequently Asked Questions',
    content: 'Q: How do I track my order?\nA: Sign in and open the Orders section. Shipment updates are shown when available.\n\nQ: How can I contact customer support?\nA: Email support@uvsprime.in or message us on WhatsApp at +91 6379194933.',
  }

  const normalized = normalizeSiteContent(legacy)
  assert.deepEqual(normalized.policies.faqs.items, [
    {
      id: 'faq-1',
      question: 'How do I track my order?',
      answer: 'Sign in and open the Orders section. Shipment updates are shown when available.',
    },
    {
      id: 'faq-2',
      question: 'How can I contact customer support?',
      answer: 'Email support@uvsprime.in or message us on WhatsApp at +91 6379194933.',
    },
  ])
  assert.equal(Object.hasOwn(normalized.policies.faqs, 'content'), false)
})

test('site content accepts empty FAQ and footer link lists but rejects external footer destinations', () => {
  const content = structuredClone(DEFAULT_SITE_CONTENT)
  content.policies.faqs.items = []
  content.footer.quickLinks = []
  content.footer.supportLinks = []
  assert.deepEqual(siteContentSchema.parse(content), content)

  content.footer.quickLinks = [{ id: 'external', label: 'Old site', href: 'https://uvsprime.in/privacy-policy/' }]
  assert.throws(() => siteContentSchema.parse(content))
  assert.throws(() => siteContentSchema.parse({
    ...DEFAULT_SITE_CONTENT,
    footer: { ...DEFAULT_SITE_CONTENT.footer, supportLinks: [{ id: 'external', label: 'External', href: '//uvsprime.in' }] },
  }))
})

test('legacy unstructured FAQ text remains visible for correction rather than being discarded', () => {
  const normalized = normalizeSiteContent({
    policies: { faqs: { title: 'FAQ', content: 'An existing FAQ note without Q/A labels.' } },
  }, { allowIncompleteFaqs: true })
  assert.equal(normalized.policies.faqs.items[0].question, 'An existing FAQ note without Q/A labels.')
  assert.equal(normalized.policies.faqs.items[0].answer, '')
})
