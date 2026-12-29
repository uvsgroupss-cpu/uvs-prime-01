import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import express from 'express'
import test from 'node:test'
import { createAdminMiddleware, createAuthMiddleware, hashToken } from './auth.js'
import { createAdminRouter } from './admin-routes.js'

const bearer = (token) => ({ Authorization: `Bearer ${token}` })

async function startStorefrontAdminApi(t) {
  const admin = { id: 'storefront-admin', name: 'Storefront Admin', email: 'storefront-admin@example.test', role: 'admin' }
  const customer = { id: 'storefront-customer', name: 'Storefront Customer', email: 'storefront-customer@example.test', role: 'customer' }
  const adminToken = 'a'.repeat(64)
  const customerToken = 'b'.repeat(64)
  const stamp = new Date('2026-10-08T12:00:00.000Z')
  const slides = [{
    id: 'hero-one',
    eyebrow: 'A GOOD PLACE TO START',
    title: 'A little better.\nEvery day.',
    description: 'A safe slide description for the homepage.',
    image: '/images/hero.webp',
    alt: 'A sample image for a product collection',
    note: 'Thoughtful by design',
    subnote: 'Made for your everyday',
    ctaLabel: 'Discover the collection',
    ctaHref: '#products',
    isActive: true,
    sortOrder: 0,
    createdAt: stamp,
    updatedAt: stamp,
  }]
  const sessions = new Map([
    [hashToken(adminToken), { id: 'session-storefront-admin', userId: admin.id, expiresAt: new Date(Date.now() + 60_000), revokedAt: null, user: admin }],
    [hashToken(customerToken), { id: 'session-storefront-customer', userId: customer.id, expiresAt: new Date(Date.now() + 60_000), revokedAt: null, user: customer }],
  ])
  const selectSlide = (slide) => ({
    id: slide.id,
    eyebrow: slide.eyebrow,
    title: slide.title,
    description: slide.description,
    image: slide.image,
    alt: slide.alt,
    note: slide.note,
    subnote: slide.subnote,
    ctaLabel: slide.ctaLabel,
    ctaHref: slide.ctaHref,
    isActive: slide.isActive,
    sortOrder: slide.sortOrder,
  })
  const prisma = {
    authSession: { findUnique: async ({ where }) => sessions.get(where.tokenHash) || null },
    heroSlide: {
      findMany: async ({ orderBy } = {}) => {
        assert.deepEqual(orderBy.map((field) => Object.keys(field)[0]), ['sortOrder', 'createdAt', 'id'])
        return [...slides].sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt - b.createdAt || a.id.localeCompare(b.id)).map(selectSlide)
      },
      count: async () => slides.length,
      create: async ({ data }) => {
        const slide = { id: `hero-${slides.length + 1}`, ...data, createdAt: stamp, updatedAt: stamp }
        slides.push(slide)
        return selectSlide(slide)
      },
      findUnique: async ({ where }) => {
        const slide = slides.find((item) => item.id === where.id)
        return slide ? { id: slide.id } : null
      },
      update: async ({ where, data }) => {
        const slide = slides.find((item) => item.id === where.id)
        Object.assign(slide, data, { updatedAt: stamp })
        return selectSlide(slide)
      },
    },
  }
  const app = express()
  app.use(express.json())
  app.use('/api/admin', createAuthMiddleware(prisma), createAdminMiddleware(), createAdminRouter({ prisma }))
  app.use((error, _request, response, _next) => response.status(error.status || (error.name === 'ZodError' ? 400 : 500)).json({ error: { message: error.message } }))
  const server = createServer(app)
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())))
  return { url: `http://127.0.0.1:${address.port}/api/admin/storefront`, adminToken, customerToken, slides }
}

const slideInput = {
  eyebrow: 'A LITTLE MORE LOVELY',
  title: 'Make room for\nthe good stuff.',
  description: 'Well-chosen details for every day.',
  image: 'https://images.example.test/home.webp?width=1200',
  alt: 'Carefully selected home essentials',
  note: 'Thoughtful by design',
  subnote: 'Made for your everyday',
  ctaLabel: 'Shop the collection',
  ctaHref: '#products',
  isActive: true,
  sortOrder: 1,
}

test('admin storefront API authorizes reads and manages ordered hero slide content', async (t) => {
  const api = await startStorefrontAdminApi(t)
  assert.equal((await fetch(api.url)).status, 401)
  assert.equal((await fetch(api.url, { headers: bearer(api.customerToken) })).status, 403)
  const headers = { ...bearer(api.adminToken), 'Content-Type': 'application/json' }
  const read = await fetch(api.url, { headers })
  assert.equal(read.status, 200)
  assert.equal((await read.json()).data.heroSlides[0].title, 'A little better.\nEvery day.')

  assert.equal((await fetch(`${api.url}/hero`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(slideInput) })).status, 401)
  assert.equal((await fetch(`${api.url}/hero`, { method: 'POST', headers: { ...bearer(api.customerToken), 'Content-Type': 'application/json' }, body: JSON.stringify(slideInput) })).status, 403)
  assert.equal((await fetch(`${api.url}/hero/hero-one`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ isActive: false }) })).status, 401)
  assert.equal((await fetch(`${api.url}/hero/hero-one`, { method: 'PATCH', headers: { ...bearer(api.customerToken), 'Content-Type': 'application/json' }, body: JSON.stringify({ isActive: false }) })).status, 403)
  const createdResponse = await fetch(`${api.url}/hero`, { method: 'POST', headers, body: JSON.stringify(slideInput) })
  assert.equal(createdResponse.status, 201)
  const created = (await createdResponse.json()).data
  assert.equal(created.title, slideInput.title)
  assert.equal(created.sortOrder, 1)

  const update = await fetch(`${api.url}/hero/${created.id}`, { method: 'PATCH', headers, body: JSON.stringify({ isActive: false, sortOrder: 0 }) })
  assert.equal(update.status, 200)
  const updated = (await update.json()).data
  assert.equal(updated.isActive, false)
  assert.equal(updated.sortOrder, 0)
  assert.equal((await fetch(`${api.url}/hero/missing-slide`, { method: 'PATCH', headers, body: JSON.stringify({ isActive: false }) })).status, 404)
  const list = (await fetch(api.url, { headers }).then((response) => response.json())).data.heroSlides
  assert.deepEqual(list.map((slide) => slide.id), [created.id, 'hero-one'])
})

test('storefront hero validation rejects unsafe images, links, invalid ordering, and arbitrary fields', async (t) => {
  const api = await startStorefrontAdminApi(t)
  const headers = { ...bearer(api.adminToken), 'Content-Type': 'application/json' }
  for (const invalid of [
    { ...slideInput, image: 'javascript:alert(1)' },
    { ...slideInput, image: '/images/../../private.webp' },
    { ...slideInput, image: `https://images.example.test/${'x'.repeat(2050)}` },
    { ...slideInput, ctaHref: 'javascript:alert(1)' },
    { ...slideInput, ctaHref: 'https://example.test' },
    { ...slideInput, title: 'x'.repeat(181) },
    { ...slideInput, description: 'x'.repeat(501) },
    { ...slideInput, sortOrder: -1 },
    { ...slideInput, sortOrder: 1.5 },
    { ...slideInput, active: true },
  ]) {
    assert.equal((await fetch(`${api.url}/hero`, { method: 'POST', headers, body: JSON.stringify(invalid) })).status, 400)
  }
  assert.equal(api.slides.length, 1)
})
