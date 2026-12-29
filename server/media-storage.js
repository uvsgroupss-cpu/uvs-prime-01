import { randomUUID } from 'node:crypto'

const DEFAULT_IMAGE_LIMIT = 10 * 1024 * 1024
const DEFAULT_VIDEO_LIMIT = 100 * 1024 * 1024
const MAX_IMAGE_LIMIT = 20 * 1024 * 1024
const MAX_VIDEO_LIMIT = 100 * 1024 * 1024
const DEFAULT_UPLOAD_TIMEOUT_MS = 30_000

const IMAGE_TYPES = [
  { mimeType: 'image/jpeg', extension: 'jpg', matches: (bytes) => bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff },
  { mimeType: 'image/png', extension: 'png', matches: (bytes) => bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { mimeType: 'image/webp', extension: 'webp', matches: (bytes) => bytes.length >= 12 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP' },
  { mimeType: 'image/avif', extension: 'avif', matches: (bytes) => bytes.length >= 12 && bytes.toString('ascii', 4, 8) === 'ftyp' && ['avif', 'avis'].includes(bytes.toString('ascii', 8, 12)) },
]

const VIDEO_TYPES = [
  {
    mimeType: 'video/mp4',
    extension: 'mp4',
    matches: (bytes) => bytes.length >= 12
      && bytes.toString('ascii', 4, 8) === 'ftyp'
      && ['isom', 'iso2', 'mp41', 'mp42', 'M4V ', 'avc1', 'dash'].includes(bytes.toString('ascii', 8, 12)),
  },
  { mimeType: 'video/webm', extension: 'webm', matches: (bytes) => bytes.length >= 4 && bytes.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3])) },
]

function boundedLimit(value, fallback, maximum) {
  if (value === undefined || value.trim() === '') return fallback
  const parsed = Number(value)
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    throw new Error('Media upload size configuration must be a positive integer.')
  }
  return Math.min(parsed, maximum)
}

function safeStorageConfig(env) {
  const supabaseUrl = env.SUPABASE_URL?.trim()
  const serviceRoleKey = env.SUPABASE_SERVICE_ROLE_KEY?.trim()
  const bucket = env.SUPABASE_MEDIA_BUCKET?.trim()
  const provider = env.MEDIA_STORAGE_PROVIDER?.trim() || 'supabase'

  if (provider !== 'supabase') {
    throw Object.assign(new Error('Media storage provider is not supported.'), { status: 503 })
  }
  if (!supabaseUrl || !serviceRoleKey || !bucket) {
    throw Object.assign(new Error('Media storage is not configured. Set the server-side Supabase Storage settings.'), { status: 503 })
  }

  let parsedUrl
  try {
    parsedUrl = new URL(supabaseUrl)
  } catch {
    throw Object.assign(new Error('Supabase Storage URL configuration is invalid.'), { status: 503 })
  }
  if (parsedUrl.protocol !== 'https:' || parsedUrl.username || parsedUrl.password || parsedUrl.search || parsedUrl.hash) {
    throw Object.assign(new Error('Supabase Storage URL configuration is invalid.'), { status: 503 })
  }
  if (!/^[a-z0-9][a-z0-9._-]{0,62}$/i.test(bucket)) {
    throw Object.assign(new Error('Supabase media bucket configuration is invalid.'), { status: 503 })
  }

  return { supabaseUrl: parsedUrl.origin, serviceRoleKey, bucket }
}

export function getMediaUploadLimits(env = process.env) {
  return {
    image: boundedLimit(env.MEDIA_MAX_IMAGE_BYTES, DEFAULT_IMAGE_LIMIT, MAX_IMAGE_LIMIT),
    video: boundedLimit(env.MEDIA_MAX_VIDEO_BYTES, DEFAULT_VIDEO_LIMIT, MAX_VIDEO_LIMIT),
  }
}

function identifyMedia(buffer, kind) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw Object.assign(new Error('Choose a non-empty image or video file.'), { status: 400 })
  }
  if (kind !== 'image' && kind !== 'video') {
    throw Object.assign(new Error('Media kind must be image or video.'), { status: 400 })
  }
  const types = kind === 'image' ? IMAGE_TYPES : VIDEO_TYPES
  const detected = types.find((type) => type.matches(buffer))
  if (!detected) {
    throw Object.assign(new Error(`Unsupported ${kind} file format.`), { status: 415 })
  }
  return detected
}

export function createSupabaseMediaStorage({
  env = process.env,
  fetchImpl = fetch,
  createId = randomUUID,
  timeoutMs = DEFAULT_UPLOAD_TIMEOUT_MS,
} = {}) {
  return {
    getLimits() {
      return getMediaUploadLimits(env)
    },
    getStatus() {
      const configured = this.isConfigured()
      return { provider: 'supabase', configured, persistent: configured, uploadAvailable: configured }
    },
    isConfigured() {
      try {
        safeStorageConfig(env)
        return true
      } catch (error) {
        if (error.status === 503) return false
        throw error
      }
    },
    async upload({ buffer, kind }) {
      const limits = getMediaUploadLimits(env)
      const type = identifyMedia(buffer, kind)
      if (buffer.length > limits[kind]) {
        throw Object.assign(new Error(`File exceeds the configured ${kind} upload size limit.`), { status: 413 })
      }
      const { supabaseUrl, serviceRoleKey, bucket } = safeStorageConfig(env)
      const objectPath = `${kind}/${createId()}.${type.extension}`
      const encodedPath = objectPath.split('/').map(encodeURIComponent).join('/')
      let response
      try {
        response = await fetchImpl(`${supabaseUrl}/storage/v1/object/${encodeURIComponent(bucket)}/${encodedPath}`, {
          method: 'POST',
          headers: {
            apikey: serviceRoleKey,
          Authorization: `Bearer ${serviceRoleKey}`,
            'Content-Type': type.mimeType,
            'x-upsert': 'false',
          },
          body: buffer,
          signal: AbortSignal.timeout(timeoutMs),
        })
      } catch (error) {
        const timedOut = error?.name === 'TimeoutError' || error?.name === 'AbortError'
        throw Object.assign(
          new Error(timedOut
            ? 'Supabase Storage upload timed out. The file could not be uploaded.'
            : 'Supabase Storage is unavailable. The file could not be uploaded.'),
          { status: timedOut ? 504 : 502 },
        )
      }
      if (!response.ok) {
        throw Object.assign(new Error('Supabase Storage is unavailable. The file could not be uploaded.'), { status: 502 })
      }
      return {
        url: `${supabaseUrl}/storage/v1/object/public/${encodeURIComponent(bucket)}/${encodedPath}`,
        path: objectPath,
        mimeType: type.mimeType,
        size: buffer.length,
      }
    },
    async createSignedUpload({ kind, mimeType, size }) {
      const limits = getMediaUploadLimits(env)
      if (kind !== 'image' && kind !== 'video') {
        throw Object.assign(new Error('Media kind must be image or video.'), { status: 400 })
      }
      const types = kind === 'image' ? IMAGE_TYPES : VIDEO_TYPES
      const normalizedMime = typeof mimeType === 'string' ? mimeType.trim().toLowerCase() : ''
      const type = types.find((entry) => entry.mimeType === normalizedMime)
      if (!type) {
        throw Object.assign(new Error(`Unsupported ${kind} file format.`), { status: 415 })
      }
      const byteSize = Number(size)
      if (!Number.isSafeInteger(byteSize) || byteSize <= 0) {
        throw Object.assign(new Error('File size must be a positive integer.'), { status: 400 })
      }
      if (byteSize > limits[kind]) {
        throw Object.assign(new Error(`File exceeds the configured ${kind} upload size limit.`), { status: 413 })
      }
      const { supabaseUrl, serviceRoleKey, bucket } = safeStorageConfig(env)
      const objectPath = `${kind}/${createId()}.${type.extension}`
      const encodedPath = objectPath.split('/').map(encodeURIComponent).join('/')
      let response
      try {
        response = await fetchImpl(`${supabaseUrl}/storage/v1/object/upload/sign/${encodeURIComponent(bucket)}/${encodedPath}`, {
          method: 'POST',
          headers: {
            apikey: serviceRoleKey,
            Authorization: `Bearer ${serviceRoleKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({}),
          signal: AbortSignal.timeout(timeoutMs),
        })
      } catch (error) {
        const timedOut = error?.name === 'TimeoutError' || error?.name === 'AbortError'
        throw Object.assign(
          new Error(timedOut
            ? 'Supabase Storage signed upload request timed out.'
            : 'Supabase Storage is unavailable. Could not prepare upload.'),
          { status: timedOut ? 504 : 502 },
        )
      }
      if (!response.ok) {
        throw Object.assign(new Error('Supabase Storage is unavailable. Could not prepare upload.'), { status: 502 })
      }
      const payload = await response.json()
      const rawUrl = typeof payload?.url === 'string' ? payload.url.trim() : ''
      if (!rawUrl || !rawUrl.startsWith('/')) {
        throw Object.assign(new Error('Supabase Storage returned an invalid signed upload URL.'), { status: 502 })
      }
      const uploadUrl = rawUrl.startsWith('/storage/v1/')
        ? `${supabaseUrl}${rawUrl}`
        : `${supabaseUrl}/storage/v1${rawUrl}`
      return {
        uploadUrl,
        token: typeof payload?.token === 'string' ? payload.token : null,
        url: `${supabaseUrl}/storage/v1/object/public/${encodeURIComponent(bucket)}/${encodedPath}`,
        path: objectPath,
        mimeType: type.mimeType,
        size: byteSize,
      }
    },
  }
}

export function createLocalMediaStorage({
  uploadDir,
  publicBase = '/uploads',
  env = process.env,
  createId = randomUUID,
} = {}) {
  return {
    getLimits() {
      return getMediaUploadLimits(env)
    },
    getStatus() {
      return { provider: 'local', configured: true, persistent: false, uploadAvailable: env.NODE_ENV !== 'production' }
    },
    isConfigured() {
      return true
    },
    async upload({ buffer, kind }) {
      if (env.NODE_ENV === 'production') {
        throw Object.assign(new Error('Persistent media storage is unavailable. Media uploads are disabled.'), { status: 503 })
      }
      const limits = getMediaUploadLimits(env)
      const type = identifyMedia(buffer, kind)
      if (buffer.length > limits[kind]) {
        throw Object.assign(new Error(`File exceeds the configured ${kind} upload size limit.`), { status: 413 })
      }
      const fs = await import('node:fs/promises')
      const path = await import('node:path')
      const { fileURLToPath } = await import('node:url')
      const resolvedDir = uploadDir || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../public/uploads')
      const targetDir = path.join(resolvedDir, kind)
      await fs.mkdir(targetDir, { recursive: true })
      const filename = `${createId()}.${type.extension}`
      await fs.writeFile(path.join(targetDir, filename), buffer)
      const objectPath = `${kind}/${filename}`
      return {
        url: `${publicBase}/${objectPath}`,
        path: objectPath,
        mimeType: type.mimeType,
        size: buffer.length,
      }
    },
  }
}

export function createUnavailableMediaStorage({ env = process.env } = {}) {
  return {
    getLimits() {
      return getMediaUploadLimits(env)
    },
    getStatus() {
      return { provider: 'unavailable', configured: false, persistent: false, uploadAvailable: false }
    },
    isConfigured() {
      return false
    },
    async upload() {
      throw Object.assign(new Error('Persistent media storage is unavailable. Media uploads are disabled.'), { status: 503 })
    },
  }
}

export function createAdaptiveMediaStorage(options = {}) {
  const supabase = createSupabaseMediaStorage(options)
  if (supabase.isConfigured()) {
    return supabase
  }
  if ((options.env || process.env).NODE_ENV === 'production') {
    return createUnavailableMediaStorage(options)
  }
  return createLocalMediaStorage(options)
}
