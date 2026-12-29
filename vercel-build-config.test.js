import assert from 'node:assert/strict'
import minuteConfig from './scripts/minute-cron-config.js'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const packageJson = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'))
const vercelConfig = JSON.parse(readFileSync(new URL('./vercel.json', import.meta.url), 'utf8'))

test('minute schedule keeps the normal Vercel API and storefront configuration', () => {
  const config = structuredClone(vercelConfig)
  config.crons = [{ path: '/api/cron/worker', schedule: '* * * * *' }]
  assert.deepEqual(minuteConfig, config)
})

test('Vercel static build runs Prisma generation and the production-target Vite mode', () => {
  assert.equal(packageJson.scripts.build, 'prisma generate && vite build')
  assert.equal(
    packageJson.scripts['build:vercel'],
    'prisma generate && vite build --mode production-target',
  )

  const staticBuild = vercelConfig.builds.find(({ src }) => src === 'package.json')
  assert.ok(staticBuild)
  assert.equal(staticBuild.use, '@vercel/static-build')
  assert.equal(staticBuild.config.buildCommand, 'npm run build:vercel')
  assert.equal(staticBuild.config.distDir, 'dist')
})

test('Vercel API build, routes, and cron remain unchanged', () => {
  assert.deepEqual(
    vercelConfig.builds.find(({ src }) => src === 'server/index.js'),
    { src: 'server/index.js', use: '@vercel/node' },
  )
  assert.equal(vercelConfig.routes[0].src, '/((?!api(?:/|$)).*)')
  assert.equal(vercelConfig.routes[0].continue, true)
  assert.equal(vercelConfig.routes[0].headers['X-Content-Type-Options'], 'nosniff')
  assert.equal(vercelConfig.routes[0].headers['X-Frame-Options'], 'DENY')
  assert.equal(vercelConfig.routes[0].headers['Referrer-Policy'], 'strict-origin-when-cross-origin')
  assert.equal(vercelConfig.routes[0].headers['Permissions-Policy'], 'camera=(), microphone=(), geolocation=()')
  assert.equal(vercelConfig.routes[0].headers['Strict-Transport-Security'], undefined)
  assert.ok(vercelConfig.routes[0].headers['Content-Security-Policy-Report-Only'].includes("style-src 'self' 'unsafe-inline' https://accounts.google.com/gsi/style"))
  assert.deepEqual(vercelConfig.routes.slice(1), [
    { src: '/media/optimized/(.*)', headers: { 'Cache-Control': 'public, max-age=604800' }, continue: true },
    { src: '/api', dest: 'server/index.js' },
    { src: '/api/(.*)', dest: 'server/index.js' },
    { handle: 'filesystem' },
    { src: '/(.*)', dest: '/index.html' },
  ])
  assert.deepEqual(vercelConfig.crons, [
    { path: '/api/cron/worker', schedule: '0 0 * * *' },
  ])
})
