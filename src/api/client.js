import { isValidRequestId } from './request-reference.js'

const configuredApiUrl = import.meta.env ? import.meta.env.VITE_API_URL : undefined
export const API_BASE_URL = (configuredApiUrl || '/api').replace(/\/+$/, '')
const DEFAULT_REQUEST_TIMEOUT_MS = 20000
const LEGACY_TOKEN_KEY = 'uvsprime_auth_token'
const PUBLIC_AUTH_PATHS = new Set([
  '/auth/admin-setup',
  '/auth/admin-login',
  '/auth/admin/forgot-password',
  '/auth/admin/reset-password',
  '/auth/forgot-password',
  '/auth/google',
  '/auth/login',
  '/auth/logout',
  '/auth/register',
  '/auth/reset-password',
])
let redirectingForExpiredSession = false

function purgeLegacyAuthToken() {
  try {
    if (typeof localStorage !== 'undefined') localStorage.removeItem(LEGACY_TOKEN_KEY)
  } catch {
    // Ignore storage access errors in restricted browser contexts.
  }
}

purgeLegacyAuthToken()

export class ApiError extends Error {
  constructor(message, status, details, requestId = null, code = null) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.details = details
    this.requestId = isValidRequestId(requestId) ? requestId : null
    if (code) this.code = code
  }
}

export const apiConfigured = configuredApiUrl !== 'false'

export function getAuthToken() {
  return null
}

export function saveAuthToken() {
  purgeLegacyAuthToken()
}

function normalizePath(path) {
  const pathname = path.split(/[?#]/, 1)[0]
  return pathname.startsWith('/') ? pathname : `/${pathname}`
}

function createRequestHeaders(extraHeaders) {
  const headers = new Headers(extraHeaders)
  headers.delete('Authorization')
  return { headers, token: null }
}

function handleUnauthorized(path) {
  if (redirectingForExpiredSession || PUBLIC_AUTH_PATHS.has(normalizePath(path))) return
  const currentPath = window.location.pathname

  saveAuthToken(null)
  if (currentPath === '/admin/login' || currentPath === '/login') return
  redirectingForExpiredSession = true
  const adminRequest = normalizePath(path).startsWith('/admin/') || currentPath.startsWith('/admin/')
  window.location.replace(adminRequest ? '/admin/login' : '/login')
}

export async function apiRequest(path, options = {}) {
  const {
    includeMetadata = false,
    skipUnauthorizedRedirect = false,
    timeoutMs = DEFAULT_REQUEST_TIMEOUT_MS,
    signal: callerSignal,
    ...requestOptions
  } = options
  const { headers } = createRequestHeaders(options.headers)
  if (options.body !== undefined) headers.set('Content-Type', 'application/json')
  const controller = new AbortController()
  let timedOut = false
  let timeoutId = null
  const onCallerAbort = () => controller.abort(callerSignal?.reason)
  if (callerSignal) {
    if (callerSignal.aborted) controller.abort(callerSignal.reason)
    else callerSignal.addEventListener('abort', onCallerAbort, { once: true })
  }
  if (Number.isFinite(timeoutMs) && timeoutMs > 0) {
    timeoutId = setTimeout(() => {
      timedOut = true
      controller.abort()
    }, timeoutMs)
  }
  let response
  try {
    response = await fetch(`${API_BASE_URL}${path.startsWith('/') ? path : `/${path}`}`, {
      ...requestOptions,
      credentials: 'same-origin',
      headers,
      signal: controller.signal,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    })
  } catch (error) {
    if (timedOut) {
      throw new ApiError('This request took too long. Please try again.', 0, error, null, 'REQUEST_TIMEOUT')
    }
    if (callerSignal?.aborted) {
      throw error
    }
    throw new ApiError('We couldn’t reach the store service. Please try again shortly.', 0, error)
  } finally {
    if (timeoutId !== null) clearTimeout(timeoutId)
    if (callerSignal) callerSignal.removeEventListener('abort', onCallerAbort)
  }
  if (response.status === 204) return null
  const contentType = response.headers.get('content-type') || ''
  const payload = contentType.includes('application/json') ? await response.json() : null
  if (!response.ok) {
    if (response.status === 401 && !skipUnauthorizedRedirect) handleUnauthorized(path)
    const message = payload?.error?.message || 'We couldn’t complete that request. Please try again.'
    throw new ApiError(message, response.status, payload?.error?.details, response.headers.get('x-request-id'))
  }
  return includeMetadata ? payload : payload?.data ?? payload
}

export function apiUploadFile(path, file, kind, onProgress = () => {}) {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest()
    request.open('POST', `${API_BASE_URL}${path.startsWith('/') ? path : `/${path}`}`)
    const { headers } = createRequestHeaders({
      'Content-Type': 'application/octet-stream',
      'X-Media-Kind': kind,
    })
    for (const [name, value] of headers.entries()) request.setRequestHeader(name, value)

    request.upload.addEventListener('progress', (event) => {
      if (event.lengthComputable) onProgress(Math.round((event.loaded / event.total) * 100))
    })
    request.addEventListener('load', () => {
      const contentType = request.getResponseHeader('content-type') || ''
      let payload = null
      if (contentType.includes('application/json')) {
        try {
          payload = JSON.parse(request.responseText)
        } catch (error) {
          reject(new ApiError('The upload service returned an invalid response.', request.status, error))
          return
        }
      }
      if (request.status < 200 || request.status >= 300) {
        if (request.status === 401) handleUnauthorized(path)
        reject(new ApiError(
          payload?.error?.message || 'We couldn’t upload that file. Please try again.',
          request.status,
          payload?.error?.details,
          request.getResponseHeader('x-request-id'),
        ))
        return
      }
      resolve(payload?.data ?? payload)
    })
    request.addEventListener('error', () => reject(new ApiError('We couldn’t reach the upload service. Please try again shortly.', 0)))
    request.addEventListener('abort', () => reject(new ApiError('The upload was cancelled.', 0)))
    request.send(file)
  })
}

export async function apiDownload(path, fallbackFilename = 'UVS-Prime-Invoice.pdf') {
  const { headers } = createRequestHeaders()
  let response
  try {
    response = await fetch(`${API_BASE_URL}${path.startsWith('/') ? path : `/${path}`}`, {
      credentials: 'same-origin',
      headers,
    })
  } catch (error) {
    throw new ApiError('We couldn’t reach the store service. Please try again shortly.', 0, error)
  }
  if (!response.ok) {
    const contentType = response.headers.get('content-type') || ''
    const payload = contentType.includes('application/json') ? await response.json() : null
    if (response.status === 401) handleUnauthorized(path)
    throw new ApiError(payload?.error?.message || 'We couldn’t download that file. Please try again.', response.status, payload?.error?.details)
  }
  return {
    blob: await response.blob(),
    filename: response.headers.get('content-disposition')?.match(/filename="([^"]+)"/i)?.[1] || fallbackFilename,
  }
}
