import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { resolveConfig } from 'vite'
import {
  createViteConfiguration,
  manualChunkForModule,
  PRODUCTION_BUILD_MODE,
  validateProductionApiUrl,
} from './vite.config.js'

test('storefront builds use production React even with local API development settings', async (context) => {
  const root = mkdtempSync(join(tmpdir(), 'uvs-storefront-build-'))
  const saved = { NODE_ENV: process.env.NODE_ENV, VITE_USER_NODE_ENV: process.env.VITE_USER_NODE_ENV }
  context.after(() => {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
    rmSync(root, { recursive: true, force: true })
  })
  writeFileSync(join(root, '.env'), 'NODE_ENV=development\nVITE_API_URL=/api\n')
  for (const mode of ['production', PRODUCTION_BUILD_MODE]) {
    delete process.env.NODE_ENV
    delete process.env.VITE_USER_NODE_ENV
    const config = await resolveConfig({
      root, mode, configFile: fileURLToPath(new URL('./vite.config.js', import.meta.url)),
    }, 'build', mode, 'production')
    assert.equal(config.isProduction, true)
    assert.equal(config.env.DEV, false)
    assert.equal(config.env.PROD, true)
  }
})

test('production-targeted builds allow same-origin and valid HTTPS API URLs', () => {
  assert.doesNotThrow(() => validateProductionApiUrl(undefined))
  assert.doesNotThrow(() => validateProductionApiUrl(''))
  assert.doesNotThrow(() => validateProductionApiUrl('/api'))
  assert.doesNotThrow(() => validateProductionApiUrl('/api/'))
  assert.doesNotThrow(() => validateProductionApiUrl(' https://api.example.test/v1/ '))

  assert.doesNotThrow(() => createViteConfiguration({
    mode: PRODUCTION_BUILD_MODE,
    apiUrl: '/api',
  }))
})

test('production dependencies are assigned to focused vendor chunks', () => {
  assert.equal(manualChunkForModule('C:\\app\\node_modules\\react\\index.js'), 'react-vendor')
  assert.equal(manualChunkForModule('/app/node_modules/@fortawesome/free-solid-svg-icons/index.js'), 'icons-vendor')
  assert.equal(manualChunkForModule('/app/node_modules/zod/index.js'), 'vendor')
  assert.equal(manualChunkForModule('/app/src/App.jsx'), undefined)
})

test('production-targeted builds reject insecure, malformed, credential-bearing, and unsupported API URLs', () => {
  const invalidUrls = [
    'http://api.example.test',
    'ftp://api.example.test',
    'file:///api',
    '//api.example.test',
    '/other-api',
    'https://',
    'https://@api.example.test',
    'https://user:password@api.example.test',
  ]

  for (const apiUrl of invalidUrls) {
    assert.throws(
      () => validateProductionApiUrl(apiUrl),
      (error) => error instanceof Error
        && error.message.includes('VITE_API_URL')
        && !error.message.includes(apiUrl),
    )
  }
})

test('development and static preview build modes do not require a production API URL', () => {
  for (const mode of ['development', 'production', 'preview']) {
    assert.doesNotThrow(() => createViteConfiguration({ mode }))
    assert.doesNotThrow(() => createViteConfiguration({
      mode,
      apiUrl: 'http://localhost:4001',
    }))
  }
})
