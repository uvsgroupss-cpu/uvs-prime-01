import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import {
  createAdaptiveMediaStorage,
  createLocalMediaStorage,
  createSupabaseMediaStorage,
  createUnavailableMediaStorage,
  getMediaUploadLimits,
} from './media-storage.js'

const config = {
  MEDIA_STORAGE_PROVIDER: 'supabase',
  SUPABASE_URL: 'https://project.supabase.co',
  SUPABASE_SERVICE_ROLE_KEY: 'server-only-test-key',
  SUPABASE_MEDIA_BUCKET: 'store-media',
}

const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00])
const mp4 = Buffer.from('0000ftypisom', 'ascii')

test('Supabase media adapter uploads detected file types with private server credentials', async () => {
  let request
  const storage = createSupabaseMediaStorage({
    env: config,
    createId: () => 'test-asset',
    fetchImpl: async (url, options) => {
      request = { url, options }
      return { ok: true }
    },
  })

  const result = await storage.upload({ buffer: png, kind: 'image' })
  assert.equal(request.url, 'https://project.supabase.co/storage/v1/object/store-media/image/test-asset.png')
  assert.equal(request.options.method, 'POST')
  assert.equal(request.options.headers['Content-Type'], 'image/png')
  assert.equal(request.options.headers.apikey, config.SUPABASE_SERVICE_ROLE_KEY)
  assert.equal(request.options.headers.Authorization, `Bearer ${config.SUPABASE_SERVICE_ROLE_KEY}`)
  assert.equal(request.options.headers['x-upsert'], 'false')
  assert.equal(request.options.body, png)
  assert.deepEqual(result, {
    url: 'https://project.supabase.co/storage/v1/object/public/store-media/image/test-asset.png',
    path: 'image/test-asset.png',
    mimeType: 'image/png',
    size: png.length,
  })
})

test('Supabase media adapter supports MP4 and reports unconfigured storage without exposing credentials', async () => {
  let requestContentType = ''
  const storage = createSupabaseMediaStorage({
    env: config,
    createId: () => 'test-video',
    fetchImpl: async (_url, options) => {
      requestContentType = options.headers['Content-Type']
      return { ok: true }
    },
  })
  const result = await storage.upload({ buffer: mp4, kind: 'video' })
  assert.equal(requestContentType, 'video/mp4')
  assert.equal(result.path, 'video/test-video.mp4')

  const unavailable = createSupabaseMediaStorage({ env: {} })
  assert.equal(unavailable.isConfigured(), false)
  await assert.rejects(unavailable.upload({ buffer: png, kind: 'image' }), {
    status: 503,
    message: 'Media storage is not configured. Set the server-side Supabase Storage settings.',
  })
})

test('Supabase media adapter creates signed direct upload URLs and validates inputs', async () => {
  let seenUrl
  let seenOptions
  const storage = createSupabaseMediaStorage({
    env: { ...config, MEDIA_MAX_IMAGE_BYTES: '10485760' },
    createId: () => 'signed-asset',
    fetchImpl: async (url, options) => {
      seenUrl = url
      seenOptions = options
      return {
        ok: true,
        async json() {
          return { url: '/object/upload/sign/store-media/image/signed-asset.png?token=abc123', token: 'abc123' }
        },
      }
    },
  })

  const signed = await storage.createSignedUpload({ kind: 'image', mimeType: 'image/png', size: 6 * 1024 * 1024 })
  assert.equal(seenUrl, 'https://project.supabase.co/storage/v1/object/upload/sign/store-media/image/signed-asset.png')
  assert.equal(seenOptions.method, 'POST')
  assert.equal(seenOptions.headers.apikey, config.SUPABASE_SERVICE_ROLE_KEY)
  assert.deepEqual(signed, {
    uploadUrl: 'https://project.supabase.co/storage/v1/object/upload/sign/store-media/image/signed-asset.png?token=abc123',
    token: 'abc123',
    url: 'https://project.supabase.co/storage/v1/object/public/store-media/image/signed-asset.png',
    path: 'image/signed-asset.png',
    mimeType: 'image/png',
    size: 6 * 1024 * 1024,
  })

  await assert.rejects(storage.createSignedUpload({ kind: 'image', mimeType: 'image/svg+xml', size: 100 }), { status: 415 })
  await assert.rejects(storage.createSignedUpload({ kind: 'image', mimeType: 'image/png', size: 11 * 1024 * 1024 }), { status: 413 })
  await assert.rejects(storage.createSignedUpload({ kind: 'audio', mimeType: 'image/png', size: 100 }), { status: 400 })
  await assert.rejects(storage.createSignedUpload({ kind: 'image', mimeType: 'image/png', size: 0 }), { status: 400 })
})

test('Supabase media adapter handles signed upload provider errors cleanly', async () => {
  const failing = createSupabaseMediaStorage({
    env: config,
    fetchImpl: async () => ({ ok: false }),
  })
  await assert.rejects(failing.createSignedUpload({ kind: 'video', mimeType: 'video/mp4', size: 8 * 1024 * 1024 }), { status: 502 })

  const invalid = createSupabaseMediaStorage({
    env: config,
    fetchImpl: async () => ({ ok: true, async json() { return { url: 'https://evil.example/upload' } } }),
  })
  await assert.rejects(invalid.createSignedUpload({ kind: 'image', mimeType: 'image/webp', size: 1024 }), { status: 502 })
})

test('Supabase media adapter rejects spoofed types, invalid kinds, oversized files and unsafe storage URLs', async () => {
  let requestCount = 0
  const storage = createSupabaseMediaStorage({
    env: { ...config, MEDIA_MAX_IMAGE_BYTES: '8' },
    fetchImpl: async () => {
      requestCount += 1
      return { ok: true }
    },
  })
  await assert.rejects(storage.upload({ buffer: Buffer.from('<svg/>'), kind: 'image' }), { status: 415 })
  await assert.rejects(storage.upload({ buffer: png, kind: 'audio' }), { status: 400 })
  await assert.rejects(storage.upload({ buffer: Buffer.from('0000ftypavif', 'ascii'), kind: 'video' }), { status: 415 })
  await assert.rejects(storage.upload({ buffer: png, kind: 'image' }), { status: 413 })
  assert.equal(requestCount, 0)

  const unsafe = createSupabaseMediaStorage({ env: { ...config, SUPABASE_URL: 'http://project.supabase.co' } })
  assert.equal(unsafe.isConfigured(), false)
  await assert.rejects(unsafe.upload({ buffer: png, kind: 'image' }), { status: 503 })
})

test('Supabase service failures return a safe error without falling back to local storage', async () => {
  const providerError = 'synthetic-provider-error-that-must-not-leak'
  const storage = createAdaptiveMediaStorage({
    env: { ...config, NODE_ENV: 'production' },
    fetchImpl: async () => { throw new Error(providerError) },
  })
  assert.equal(storage.getStatus().provider, 'supabase')
  const expectedError = {
    status: 502,
    message: 'Supabase Storage is unavailable. The file could not be uploaded.',
  }
  await assert.rejects(storage.upload({ buffer: png, kind: 'image' }), expectedError)
  assert.equal(storage.getStatus().provider, 'supabase')

  const rejectedResponse = createAdaptiveMediaStorage({
    env: { ...config, NODE_ENV: 'production' },
    fetchImpl: async () => ({
      ok: false,
      text: () => { throw new Error(providerError) },
    }),
  })
  await assert.rejects(rejectedResponse.upload({ buffer: png, kind: 'image' }), expectedError)
})

test('media upload limits use defaults and remain within hard provider-safe caps', () => {
  assert.deepEqual(getMediaUploadLimits({}), {
    image: 10 * 1024 * 1024,
    video: 100 * 1024 * 1024,
  })
  assert.deepEqual(getMediaUploadLimits({
    MEDIA_MAX_IMAGE_BYTES: String(25 * 1024 * 1024),
    MEDIA_MAX_VIDEO_BYTES: String(125 * 1024 * 1024),
  }), {
    image: 20 * 1024 * 1024,
    video: 100 * 1024 * 1024,
  })
  assert.throws(() => getMediaUploadLimits({ MEDIA_MAX_IMAGE_BYTES: 'invalid' }), /positive integer/)
})

test('media storage status distinguishes configured Supabase from local fallback without exposing credentials', () => {
  const supabase = createAdaptiveMediaStorage({ env: config })
  const local = createAdaptiveMediaStorage({ env: {} })
  const localAdapter = createLocalMediaStorage({ env: {} })

  assert.deepEqual(supabase.getStatus(), {
    provider: 'supabase',
    configured: true,
    persistent: true,
    uploadAvailable: true,
  })
  assert.deepEqual(local.getStatus(), {
    provider: 'local',
    configured: true,
    persistent: false,
    uploadAvailable: true,
  })
  assert.deepEqual(localAdapter.getStatus(), local.getStatus())

  const unconfiguredSupabase = createSupabaseMediaStorage({ env: {} })
  assert.deepEqual(unconfiguredSupabase.getStatus(), {
    provider: 'supabase',
    configured: false,
    persistent: false,
    uploadAvailable: false,
  })
  assert.equal(JSON.stringify([supabase.getStatus(), local.getStatus()]).includes(config.SUPABASE_SERVICE_ROLE_KEY), false)
})

test('production adaptive storage disables uploads instead of falling back to local disk', async () => {
  let fetchCalls = 0
  const missing = createAdaptiveMediaStorage({
    env: { NODE_ENV: 'production' },
    fetchImpl: async () => { fetchCalls += 1; return { ok: true } },
  })
  assert.deepEqual(missing.getStatus(), {
    provider: 'unavailable',
    configured: false,
    persistent: false,
    uploadAvailable: false,
  })
  await assert.rejects(missing.upload({ buffer: png, kind: 'image' }), {
    status: 503,
    message: 'Persistent media storage is unavailable. Media uploads are disabled.',
  })

  const invalid = createAdaptiveMediaStorage({
    env: { ...config, NODE_ENV: 'production', SUPABASE_URL: 'http://project.supabase.co' },
    fetchImpl: async () => { fetchCalls += 1; return { ok: true } },
  })
  assert.deepEqual(invalid.getStatus(), missing.getStatus())
  await assert.rejects(invalid.upload({ buffer: png, kind: 'image' }), { status: 503 })

  const explicitlyLocal = createLocalMediaStorage({ env: { NODE_ENV: 'production' } })
  assert.equal(explicitlyLocal.getStatus().uploadAvailable, false)
  await assert.rejects(explicitlyLocal.upload({ buffer: png, kind: 'image' }), { status: 503 })
  assert.equal(fetchCalls, 0)
})

test('production adaptive storage selects configured Supabase without selecting local storage', () => {
  const storage = createAdaptiveMediaStorage({
    env: { ...config, NODE_ENV: 'production' },
    fetchImpl: assert.fail,
  })

  assert.deepEqual(storage.getStatus(), {
    provider: 'supabase',
    configured: true,
    persistent: true,
    uploadAvailable: true,
  })
})

test('unavailable media storage reports limits without exposing configuration details', () => {
  const storage = createUnavailableMediaStorage({ env: { NODE_ENV: 'production' } })
  assert.deepEqual(storage.getStatus(), {
    provider: 'unavailable',
    configured: false,
    persistent: false,
    uploadAvailable: false,
  })
  assert.deepEqual(storage.getLimits(), { image: 10 * 1024 * 1024, video: 100 * 1024 * 1024 })
})

test('development local fallback remains able to upload to its configured filesystem directory', async (context) => {
  const uploadDir = await mkdtemp(path.join(tmpdir(), 'uvs-media-fallback-test-'))
  context.after(() => rm(uploadDir, { recursive: true, force: true }))
  const storage = createAdaptiveMediaStorage({
    env: { NODE_ENV: 'development' },
    uploadDir,
    createId: () => 'development-image',
  })

  assert.deepEqual(storage.getStatus(), {
    provider: 'local',
    configured: true,
    persistent: false,
    uploadAvailable: true,
  })
  const uploaded = await storage.upload({ buffer: png, kind: 'image' })
  assert.equal(uploaded.url, '/uploads/image/development-image.png')
  assert.deepEqual(await readFile(path.join(uploadDir, 'image', 'development-image.png')), png)
})

test('test local fallback remains available as configured for offline tests', async (context) => {
  const uploadDir = await mkdtemp(path.join(tmpdir(), 'uvs-media-test-fallback-'))
  context.after(() => rm(uploadDir, { recursive: true, force: true }))
  const storage = createAdaptiveMediaStorage({
    env: { NODE_ENV: 'test' },
    uploadDir,
    createId: () => 'test-image',
  })

  assert.deepEqual(storage.getStatus(), {
    provider: 'local',
    configured: true,
    persistent: false,
    uploadAvailable: true,
  })
  const uploaded = await storage.upload({ buffer: png, kind: 'image' })
  assert.equal(uploaded.url, '/uploads/image/test-image.png')
  assert.deepEqual(await readFile(path.join(uploadDir, 'image', 'test-image.png')), png)
})


test('Supabase media adapter applies fetch timeout and maps TimeoutError to 504', async () => {
  let seenSignal
  const storage = createSupabaseMediaStorage({
    env: config,
    timeoutMs: 250,
    fetchImpl: async (_url, options) => {
      seenSignal = options.signal
      const error = new Error('The operation was aborted due to timeout')
      error.name = 'TimeoutError'
      throw error
    },
  })

  await assert.rejects(storage.upload({ buffer: png, kind: 'image' }), {
    status: 504,
    message: 'Supabase Storage upload timed out. The file could not be uploaded.',
  })
  assert.ok(seenSignal instanceof AbortSignal)
})
