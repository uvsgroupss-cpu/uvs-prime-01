import { createHmac, timingSafeEqual } from 'node:crypto'

export const PREVIEW_WEBHOOK_TARGET = 'https://uvs-prime-preview-git-preview-razorpay-test-infinity-bot.vercel.app/api/webhooks/razorpay'
export const MAX_BODY_BYTES = 1024 * 1024
export const UPSTREAM_TIMEOUT_MS = 25000

const SUPPORTED_EVENTS = new Set([
  'payment.authorized',
  'payment.captured',
  'payment.failed',
  'order.paid',
])

const FORBIDDEN_ENV_NAMES = [
  'RAZORPAY_LIVE_KEY_ID',
  'RAZORPAY_LIVE_KEY_SECRET',
  'RAZORPAY_LIVE_WEBHOOK_SECRET',
  'RAZORPAY_KEY_ID',
  'RAZORPAY_KEY_SECRET',
  'RAZORPAY_WEBHOOK_SECRET',
  'RAZORPAY_PREVIEW_WEBHOOK_URL',
]

function jsonResponse(status, payload) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'cache-control': 'no-store',
      'content-type': 'application/json; charset=utf-8',
    },
  })
}

function runtimeConfigurationIsValid(env) {
  const secret = env.RAZORPAY_TEST_WEBHOOK_SECRET
  return env.VERCEL_ENV === 'preview'
    && env.RAZORPAY_ENV === 'test'
    && typeof secret === 'string'
    && secret.trim().length > 0
    && !FORBIDDEN_ENV_NAMES.some((name) => {
      const value = env[name]
      return typeof value === 'string' && value.trim().length > 0
    })
}

function verifySignature(rawBody, signature, secret) {
  if (!Buffer.isBuffer(rawBody) || !/^[a-f\d]{64}$/i.test(signature || '')) return false
  const expected = createHmac('sha256', secret).update(rawBody).digest()
  const provided = Buffer.from(signature, 'hex')
  return provided.length === expected.length && timingSafeEqual(provided, expected)
}

async function readLimitedBody(request) {
  if (!request.body) return Buffer.alloc(0)
  const reader = request.body.getReader()
  const chunks = []
  let size = 0

  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > MAX_BODY_BYTES) {
        const error = new Error('Request body exceeds the allowed size.')
        error.code = 'RELAY_BODY_TOO_LARGE'
        throw error
      }
      chunks.push(Buffer.from(value))
    }
  } finally {
    reader.releaseLock()
  }

  return Buffer.concat(chunks, size)
}

const MAX_DIAGNOSTIC_BYTES = 4096
const MAX_DIAGNOSTIC_CODE_LENGTH = 80
const MAX_DIAGNOSTIC_MESSAGE_LENGTH = 160

function safeLog(logger, event, details = {}) {
  logger(event, details)
}

function sanitizeDiagnosticText(value, maxLength, sensitiveValues = []) {
  if (typeof value !== 'string' && typeof value !== 'number') return null
  let text = String(value)
    .replace(/\p{Cc}+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (!text) return null

  for (const sensitive of sensitiveValues) {
    if (typeof sensitive === 'string' && sensitive.length >= 4) {
      text = text.split(sensitive).join('[redacted]')
    }
  }
  text = text
    .replace(/Bearer\s+\S+/gi, 'Bearer [redacted]')
    .replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]*)?/g, '[redacted-token]')
    .replace(/\b[a-f0-9]{32,}\b/gi, '[redacted]')
    .replace(/([?&][^=\s"'&]+)=[^\s"'&]*/g, '$1=[redacted]')

  return text.length > maxLength ? `${text.slice(0, maxLength)}...` : text
}

async function readDiagnosticPreview(response) {
  if (!response?.body) return ''
  const reader = response.body.getReader()
  const chunks = []
  let size = 0

  try {
    while (size < MAX_DIAGNOSTIC_BYTES) {
      const { done, value } = await reader.read()
      if (done) break
      const remaining = MAX_DIAGNOSTIC_BYTES - size
      const slice = value.byteLength > remaining ? value.subarray(0, remaining) : value
      chunks.push(Buffer.from(slice))
      size += slice.byteLength
      if (value.byteLength > remaining) break
    }
  } finally {
    try {
      await reader.cancel()
    } catch {
      // Best-effort cancellation of diagnostic preview stream.
    }
    reader.releaseLock()
  }

  return Buffer.concat(chunks, size).toString('utf8')
}

async function readUpstreamDiagnostics(upstream, sensitiveValues) {
  const details = {
    xVercelError: null,
    errorCode: null,
    errorMessage: null,
  }

  try {
    const rawHeaderError = upstream.headers?.get?.('x-vercel-error')
    details.xVercelError = sanitizeDiagnosticText(rawHeaderError, MAX_DIAGNOSTIC_CODE_LENGTH, sensitiveValues)

    const contentType = (upstream.headers?.get?.('content-type') || '').toLowerCase()
    const preview = await readDiagnosticPreview(upstream)
    if (!preview) return details

    if (contentType.includes('json') || preview.trimStart().startsWith('{')) {
      try {
        const parsed = JSON.parse(preview)
        const errorObj = parsed && typeof parsed === 'object' && !Array.isArray(parsed)
          ? (parsed.error && typeof parsed.error === 'object' && !Array.isArray(parsed.error) ? parsed.error : parsed)
          : null
        if (errorObj) {
          details.errorCode = sanitizeDiagnosticText(errorObj.code, MAX_DIAGNOSTIC_CODE_LENGTH, sensitiveValues)
          details.errorMessage = sanitizeDiagnosticText(errorObj.message, MAX_DIAGNOSTIC_MESSAGE_LENGTH, sensitiveValues)
        }
        return details
      } catch {
        // Fall through to bounded pattern extraction for truncated or non-JSON bodies.
      }
    }

    const codeMatch = preview.match(/\b(?:TRUSTED_SOURCES_[A-Z0-9_]+|DEPLOYMENT_[A-Z0-9_]+|VERCEL_[A-Z0-9_]+)\b/)
    if (codeMatch) {
      details.errorCode = sanitizeDiagnosticText(codeMatch[0], MAX_DIAGNOSTIC_CODE_LENGTH, sensitiveValues)
    }

    if (contentType.includes('html') || /^\s*<!doctype|^\s*<html/i.test(preview)) {
      const titleMatch = preview.match(/<title[^>]*>([\s\S]*?)<\/title>/i)
      if (titleMatch) {
        details.errorMessage = sanitizeDiagnosticText(
          titleMatch[1].replace(/<[^>]*>/g, ' '),
          MAX_DIAGNOSTIC_MESSAGE_LENGTH,
          sensitiveValues,
        )
      }
    } else if (contentType.includes('text/plain')) {
      details.errorMessage = sanitizeDiagnosticText(preview, MAX_DIAGNOSTIC_MESSAGE_LENGTH, sensitiveValues)
    }
  } catch {
    // Diagnostics must never affect the retryable webhook response.
  }

  return details
}

export function isAllowedDestination(destination) {
  return destination === PREVIEW_WEBHOOK_TARGET
}

export function createWebhookRelayHandler({
  env = process.env,
  getOidcToken,
  fetchImpl = fetch,
  logger = console.error,
  timeoutMs = UPSTREAM_TIMEOUT_MS,
} = {}) {
  return async function handleWebhook(request) {
    if (request.method !== 'POST') return jsonResponse(405, { error: 'method_not_allowed' })
    if (!runtimeConfigurationIsValid(env) || !isAllowedDestination(PREVIEW_WEBHOOK_TARGET)) {
      return jsonResponse(503, { error: 'relay_unavailable' })
    }

    const contentType = request.headers.get('content-type') || ''
    if (!/^application\/json(?:\s*;.*)?$/i.test(contentType)) {
      return jsonResponse(415, { error: 'unsupported_media_type' })
    }

    const signature = request.headers.get('x-razorpay-signature') || ''
    if (!/^[a-f\d]{64}$/i.test(signature)) {
      return jsonResponse(401, { error: 'invalid_signature' })
    }

    const eventId = request.headers.get('x-razorpay-event-id') || ''
    if (!/^[A-Za-z0-9._:-]{1,200}$/.test(eventId)) {
      return jsonResponse(400, { error: 'invalid_event_id' })
    }

    const declaredLength = request.headers.get('content-length')
    if (declaredLength !== null) {
      if (!/^\d+$/.test(declaredLength) || !Number.isSafeInteger(Number(declaredLength))) {
        return jsonResponse(400, { error: 'invalid_content_length' })
      }
      if (Number(declaredLength) > MAX_BODY_BYTES) {
        return jsonResponse(413, { error: 'request_too_large' })
      }
    }

    let rawBody
    try {
      rawBody = await readLimitedBody(request)
    } catch (error) {
      return jsonResponse(error?.code === 'RELAY_BODY_TOO_LARGE' ? 413 : 400, {
        error: error?.code === 'RELAY_BODY_TOO_LARGE' ? 'request_too_large' : 'invalid_request_body',
      })
    }

    if (declaredLength !== null && Number(declaredLength) !== rawBody.length) {
      return jsonResponse(400, { error: 'invalid_content_length' })
    }
    if (!verifySignature(rawBody, signature, env.RAZORPAY_TEST_WEBHOOK_SECRET)) {
      return jsonResponse(401, { error: 'invalid_signature' })
    }

    let payload
    try {
      payload = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(rawBody))
    } catch {
      return jsonResponse(400, { error: 'invalid_json' })
    }
    if (!payload || typeof payload !== 'object' || Array.isArray(payload) || typeof payload.event !== 'string') {
      return jsonResponse(400, { error: 'invalid_event' })
    }
    if (!SUPPORTED_EVENTS.has(payload.event)) {
      return jsonResponse(200, { received: true, ignored: true })
    }

    if (typeof getOidcToken !== 'function') {
      safeLog(logger, 'razorpay_relay.oidc_unavailable')
      return jsonResponse(503, { error: 'relay_unavailable' })
    }

    let oidcToken
    try {
      oidcToken = await getOidcToken()
    } catch {
      safeLog(logger, 'razorpay_relay.oidc_unavailable')
      return jsonResponse(503, { error: 'relay_unavailable' })
    }
    if (typeof oidcToken !== 'string' || !oidcToken.trim()) {
      safeLog(logger, 'razorpay_relay.oidc_unavailable')
      return jsonResponse(503, { error: 'relay_unavailable' })
    }

    let upstream
    try {
      upstream = await fetchImpl(PREVIEW_WEBHOOK_TARGET, {
        method: 'POST',
        headers: {
          'content-type': contentType,
          'x-razorpay-signature': signature,
          'x-razorpay-event-id': eventId,
          'x-vercel-trusted-oidc-idp-token': oidcToken,
        },
        body: rawBody,
        redirect: 'manual',
        signal: AbortSignal.timeout(timeoutMs),
      })
    } catch {
      safeLog(logger, 'razorpay_relay.forward_failed', { reason: 'network_or_timeout' })
      return jsonResponse(503, { error: 'relay_unavailable' })
    }

    if (!upstream.ok) {
      const diagnostics = await readUpstreamDiagnostics(upstream, [
        env.RAZORPAY_TEST_WEBHOOK_SECRET,
        oidcToken,
        signature,
      ])
      safeLog(logger, 'razorpay_relay.forward_failed', {
        reason: 'upstream_rejected',
        status: Number.isInteger(upstream.status) ? upstream.status : null,
        ...diagnostics,
      })
      return jsonResponse(503, { error: 'relay_unavailable' })
    }

    return jsonResponse(200, { received: true })
  }
}
