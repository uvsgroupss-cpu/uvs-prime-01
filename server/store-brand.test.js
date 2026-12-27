import assert from 'node:assert/strict'
import test from 'node:test'
import { getStoreBrand, updateStoreBrand } from './store-brand.js'

if (process.env.NODE_ENV === 'production' || process.env.VERCEL_ENV === 'production') {
  throw new Error('Store-brand tests are disabled in production environments.')
}

function createStoreConfigFixture(initialConfig = null) {
  let stored = initialConfig ? { id: 'default', ...initialConfig } : null
  return {
    storeConfig: {
      async findUnique() {
        return stored ? { ...stored } : null
      },
      async upsert({ create, update }) {
        stored = { ...(stored || create), ...update, updatedAt: new Date() }
        return { ...stored }
      },
    },
  }
}

test('store-brand tests use an isolated in-memory fixture', () => {
  const fixture = createStoreConfigFixture()
  assert.equal(typeof fixture.$connect, 'undefined')
  assert.equal(typeof fixture.$executeRawUnsafe, 'undefined')
  assert.equal(typeof fixture.$transaction, 'undefined')
})

test('store-brand returns default configuration when unconfigured', async () => {
  const fixture = createStoreConfigFixture()
  const brand = await getStoreBrand(fixture)
  assert.equal(brand.storeName, 'UVS Prime')
  assert.equal(brand.tagline, 'Thoughtful finds for everyday living')
  assert.equal(brand.faviconUrl, '/icons/uvs-tab-48.png')
  assert.equal(brand.supportPhone, null)
  assert.equal(brand.brandColors.primaryNavy, '#0B1F3A')
  assert.equal(brand.brandColors.actionBlue, '#2563EB')
  assert.equal(brand.brandColors.goldAccent, '#C9A227')
})

test('store-brand raw fallback uses parameterized tagged templates rather than unsafe methods', async () => {
  let queried = false
  let executed = false
  const client = {
    async $queryRaw() {
      queried = true
      return [{ storeName: 'Fallback Store', faviconUrl: '/icons/uvs-tab-48.png', supportPhone: null }]
    },
    async $executeRaw() {
      executed = true
      return 1
    },
  }
  const brand = await updateStoreBrand(client, { storeName: 'Updated Fallback' })
  assert.equal(executed, true)
  assert.equal(queried, true)
  assert.equal(brand.storeName, 'Fallback Store')
  assert.equal(brand.supportPhone, null)
})

test('store-brand updates and validates logo and store profile settings', async () => {
  const original = {
    storeName: 'Original Store Name',
    tagline: 'Original store tagline',
    logoUrl: '/uploads/original-brand-logo.png',
    faviconUrl: '/uploads/original-favicon.ico',
    supportEmail: 'owner@example.test',
    supportPhone: '+1 555 0100',
  }
  const fixture = createStoreConfigFixture(original)
  const updated = await updateStoreBrand(fixture, {
    storeName: 'UVS Prime Official',
    tagline: 'Elevated lifestyle essentials for everyday living',
    logoUrl: '/images/uvs-prime-logo.png',
  })
  assert.equal(updated.storeName, 'UVS Prime Official')
  assert.equal(updated.tagline, 'Elevated lifestyle essentials for everyday living')
  assert.equal(updated.logoUrl, '/images/uvs-prime-logo.png')
  assert.equal(updated.faviconUrl, original.faviconUrl)
  assert.equal(updated.supportEmail, original.supportEmail)
  assert.equal(updated.supportPhone, original.supportPhone)
})

test('store-brand rejects unsafe logo URLs', async () => {
  await assert.rejects(
    () => updateStoreBrand(createStoreConfigFixture(), { logoUrl: 'javascript:alert(1)' }),
    /Logo must be a safe/,
  )
})

test('store-brand database errors are logged without exception messages', async (context) => {
  const originalWarn = console.warn
  const originalError = console.error
  const logs = []
  context.after(() => {
    console.warn = originalWarn
    console.error = originalError
  })
  console.warn = (...args) => logs.push(args)
  console.error = (...args) => logs.push(args)

  const readFailure = Object.assign(new Error('private connection string'), { code: 'P2021' })
  const brand = await getStoreBrand({
    storeConfig: { async findUnique() { throw readFailure } },
  })
  assert.equal(brand.storeName, 'UVS Prime')
  assert.deepEqual(logs[0], ['Could not read StoreConfig table; using defaults.', { errorCode: 'P2021' }])

  const writeFailure = Object.assign(new Error('private database details'), { code: 'P2002' })
  await assert.rejects(
    updateStoreBrand({
      storeConfig: {
        async findUnique() { return null },
        async upsert() { throw writeFailure },
      },
    }, { storeName: 'Test Store' }),
    /Could not persist brand settings/,
  )
  assert.deepEqual(logs[1], ['Failed to update StoreConfig in database.', { errorCode: 'P2002' }])
  assert.doesNotMatch(JSON.stringify(logs), /private connection string|private database details/)
})
