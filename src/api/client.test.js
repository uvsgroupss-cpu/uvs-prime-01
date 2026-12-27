import assert from 'node:assert/strict'
import test from 'node:test'
import { apiUploadFile } from './client.js'

test('apiUploadFile propagates x-request-id into ApiError on failed uploads', async (context) => {
  const originalXmlHttpRequest = globalThis.XMLHttpRequest
  const originalLocalStorage = globalThis.localStorage
  const requestId = '4d13e9c2-6184-4af6-9aa9-968020f5f75a'

  context.after(() => {
    globalThis.XMLHttpRequest = originalXmlHttpRequest
    globalThis.localStorage = originalLocalStorage
  })

  globalThis.localStorage = {
    getItem: () => null,
    setItem: () => {},
    removeItem: () => {},
  }

  class FakeXmlHttpRequest {
    constructor() {
      this.listeners = new Map()
      this.upload = { addEventListener: () => {} }
      this.status = 500
      this.responseText = JSON.stringify({ error: { message: 'Upload failed.' } })
    }
    open() {}
    setRequestHeader() {}
    addEventListener(name, handler) {
      this.listeners.set(name, handler)
    }
    getResponseHeader(name) {
      const lower = String(name).toLowerCase()
      if (lower === 'content-type') return 'application/json'
      if (lower === 'x-request-id') return requestId
      return null
    }
    send() {
      this.listeners.get('load')?.()
    }
  }

  globalThis.XMLHttpRequest = FakeXmlHttpRequest

  await assert.rejects(
    () => apiUploadFile('/admin/media/upload', new Blob(['x']), 'image'),
    (error) => error.name === 'ApiError'
      && error.status === 500
      && error.requestId === requestId
      && error.message === 'Upload failed.',
  )
})
