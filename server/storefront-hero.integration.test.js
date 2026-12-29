import 'dotenv/config'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import { configureDisposableIntegrationDatabase } from './integration-test-safety.js'

test('public homepage hero API returns active slides in order and omits admin fields', async (context) => {
  const safety = await configureDisposableIntegrationDatabase()
  if (safety.skipReason) return context.skip(safety.skipReason)
  const [{ default: express }, { prisma }, { router }] = await Promise.all([
    import('express'),
    import('./db.js'),
    import('./routes.js'),
  ])
  const app = express()
  app.use('/api', router)
  const server = createServer(app)
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const url = `http://127.0.0.1:${server.address().port}/api/storefront/hero`
  const ids = [`homepage-hero-active-${randomUUID()}`, `homepage-hero-inactive-${randomUUID()}`]
  context.after(async () => {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()))
    await prisma.heroSlide.deleteMany({ where: { id: { in: ids } } })
  })

  const shared = {
    eyebrow: 'HOME PAGE TEST',
    title: 'Safe title\nSecond line',
    description: 'Temporary content used to verify the homepage hero API.',
    image: 'https://example.invalid/homepage-hero.png',
    alt: 'Temporary homepage slide',
    note: 'A test note',
    subnote: 'A test subnote',
    ctaLabel: 'See collection',
    ctaHref: '#products',
    sortOrder: 9999,
  }
  await prisma.heroSlide.create({ data: { id: ids[0], ...shared, isActive: true } })
  await prisma.heroSlide.create({ data: { id: ids[1], ...shared, isActive: false, sortOrder: 10000 } })

  const response = await fetch(url)
  assert.equal(response.status, 200)
  const rows = (await response.json()).data
  const returned = rows.find((row) => row.id === ids[0])
  assert.ok(returned)
  assert.equal(rows.some((row) => row.id === ids[1]), false)
  assert.equal(returned.title, shared.title)
  assert.equal('isActive' in returned, false)
  assert.equal('sortOrder' in returned, false)
})
