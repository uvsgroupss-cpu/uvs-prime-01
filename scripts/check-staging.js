import { readFileSync, readdirSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parse } from 'dotenv'
import { loadConfig } from '../server/config.js'
import { assertRuntimeDatabaseTarget, STAGING_PROJECT_REFERENCE } from '../server/database-target.js'
import { CURRENT_MIGRATION_NAMES, validateMigrationNames } from './staging-migration-workflow.js'

export function checkPreview(env) {
  if (env.VERCEL_ENV !== 'preview' || env.NODE_ENV !== 'production'
    || env.UVS_PROCESS_ROLE !== 'api' || env.PAYMENT_MODE !== 'razorpay'
    || env.RAZORPAY_ENV !== 'test' || env.RAZORPAY_CAPTURE_MODE !== 'automatic'
    || env.SHIPPING_MODE !== 'mock' || env.ALLOW_PREVIEW_MOCK_SHIPPING !== 'true'
    || env.EMAIL_MODE !== 'mock'
    || env.VITE_API_URL !== '/api' || Object.keys(env).some(k => k.startsWith('VITE_') && k !== 'VITE_API_URL')) {
    throw Error('Expected isolated Preview settings with Razorpay Test and simulated shipping and email.')
  }
  assertRuntimeDatabaseTarget(env)
  const config = loadConfig(env)
  if (config.app.backgroundJobsEnabled || config.media.supabaseUrl !== `https://${STAGING_PROJECT_REFERENCE}.supabase.co`
    || !config.media.uploadAvailable || env.RAZORPAY_TEST_KEY_SECRET === env.RAZORPAY_TEST_WEBHOOK_SECRET) {
    throw Error('Check API role, staging media and separate webhook credentials.')
  }
}

if (import.meta.main) {
  const env = parse(readFileSync('docs/staging-preview.example', 'utf8'))
  checkPreview(env)
  const names = readdirSync('prisma/migrations', { withFileTypes: true })
    .filter(entry => entry.isDirectory()).map(entry => entry.name).sort()
  validateMigrationNames(names)
  if (names.length !== CURRENT_MIGRATION_NAMES.length) throw Error('Incomplete migration set.')
  for (const name of names) readFileSync(join('prisma/migrations', name, 'migration.sql'))
  console.log('Synthetic Preview config passed. Local migration files:', names.length)
  const { build } = await import('vite')
  const { createViteConfiguration, PRODUCTION_BUILD_MODE } = await import('../vite.config.js')
  const outDir = mkdtempSync(join(tmpdir(), 'uvs-preview-'))
  process.env.VITE_API_URL = env.VITE_API_URL
  const config = createViteConfiguration({ mode: PRODUCTION_BUILD_MODE, apiUrl: env.VITE_API_URL })
  await build({
    ...config,
    mode: PRODUCTION_BUILD_MODE, configFile: false, envDir: false, logLevel: 'warn',
    build: { ...config.build, outDir, emptyOutDir: false },
  })
  const html = readFileSync(join(outDir, 'index.html'), 'utf8')
  if (!html.includes('/assets/')) throw Error('Missing storefront assets.')
  console.log('Local staging storefront built in', outDir)
  console.log('Offline rehearsal only. Remote database and providers remain unverified.')
}
