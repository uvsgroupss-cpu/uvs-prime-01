import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import express from 'express'
import test from 'node:test'
import { createVendorProductRouter } from './routes/vendor-product.routes.js'

async function startVendorMediaApi(t, mediaStorage) {
  const app = express()
  app.use('/api/vendor/products', createVendorProductRouter({
    prisma: {},
    authenticate(request, response, next) {
      if (request.get('Authorization') !== 'Bearer vendor-token') {
        return response.status(401).json({ error: { message: 'Authentication required.' } })
      }
      request.user = { id: 'vendor-user' }
      next()
    },
    authorizeVendor(request, _response, next) {
      request.vendorId = 'vendor-a'
      next()
    },
    mediaStorage,
  }))
  app.use((error, _request, response, _next) => {
    response.status(error.status || 500).json({ error: { message: error.message } })
  })

  const server = createServer(app)
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())))
  return `http://127.0.0.1:${server.address().port}/api/vendor/products/media/upload`
}

test('vendor product image uploads require a vendor session and use shared media storage', async (t) => {
  const bytes = Buffer.from('RIFFxxxxWEBPsample')
  let uploadedInput
  const endpoint = await startVendorMediaApi(t, {
    getStatus: () => ({ uploadAvailable: true }),
    async upload(input) {
      uploadedInput = input
      return { url: 'https://project.supabase.co/storage/v1/object/public/store-media/image/vendor.webp', mimeType: 'image/webp', size: bytes.length }
    },
  })
  const headers = { 'Content-Type': 'application/octet-stream', 'X-Media-Kind': 'image' }

  const unauthorized = await fetch(endpoint, { method: 'POST', headers, body: bytes })
  assert.equal(unauthorized.status, 401)

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { ...headers, Authorization: 'Bearer vendor-token' },
    body: bytes,
  })
  assert.equal(response.status, 201)
  assert.equal((await response.json()).data.url, 'https://project.supabase.co/storage/v1/object/public/store-media/image/vendor.webp')
  assert.deepEqual(uploadedInput, { buffer: bytes, kind: 'image' })

  const rejected = await fetch(endpoint, {
    method: 'POST',
    headers: { ...headers, Authorization: 'Bearer vendor-token' },
    body: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  })
  assert.equal(rejected.status, 415)
})

test('vendor product image upload enforces the 200 KB request limit', async (t) => {
  let uploadCalled = false
  const endpoint = await startVendorMediaApi(t, {
    getStatus: () => ({ uploadAvailable: true }),
    async upload() {
      uploadCalled = true
      return { url: 'https://media.example.test/image/vendor.png' }
    },
  })
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: 'Bearer vendor-token',
      'Content-Type': 'application/octet-stream',
    },
    body: Buffer.from(`RIFF${'x'.repeat(200 * 1024)}WEBP`),
  })
  assert.equal(response.status, 413)
  assert.equal(uploadCalled, false)
})
