import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import express from 'express'
import test from 'node:test'
import {
  createProductImageStorage,
  createProductImageUploadMiddleware,
  uploadProductImage,
} from './middlewares/upload.middleware.js'

const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00])

async function startServer(t, app) {
  const server = createServer(app)
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve())
  }))
  return `http://127.0.0.1:${server.address().port}`
}

test('product image uploader targets the configured SUPABASE_MEDIA_BUCKET', async () => {
  let uploadedRequest
  const storage = createProductImageStorage({
    env: {
      SUPABASE_URL: 'https://project.supabase.co',
      SUPABASE_SERVICE_ROLE_KEY: 'test-only-storage-key',
      SUPABASE_MEDIA_BUCKET: 'uvsprime-product-media',
    },
    createId: () => 'product-image',
    fetchImpl: async (url, options) => {
      uploadedRequest = { url, options }
      return { ok: true }
    },
  })

  const publicUrl = await uploadProductImage(png, storage)

  assert.equal(uploadedRequest.url, 'https://project.supabase.co/storage/v1/object/uvsprime-product-media/image/product-image.png')
  assert.equal(uploadedRequest.options.body, png)
  assert.equal(publicUrl, 'https://project.supabase.co/storage/v1/object/public/uvsprime-product-media/image/product-image.png')
})

test('multipart middleware attaches the uploaded URL and leaves JSON PATCH bodies unchanged', async (t) => {
  const uploads = []
  const storage = {
    async upload(input) {
      uploads.push(input)
      return { url: 'https://project.supabase.co/storage/v1/object/public/product-photos/image/new.png' }
    },
  }
  const app = express()
  app.use(express.json())
  const uploadImage = createProductImageUploadMiddleware({ storage })
  app.post('/products', uploadImage, (request, response) => {
    response.json({ name: request.body.name, image: request.body.image })
  })
  app.patch('/products/:id', uploadImage, (request, response) => {
    response.json({ name: request.body.name, image: request.body.image })
  })
  app.use((error, _request, response, _next) => {
    response.status(error.status || 500).json({ error: error.message })
  })
  const baseUrl = await startServer(t, app)

  const form = new FormData()
  form.set('name', 'Reading lamp')
  form.set('image', new Blob([png], { type: 'image/png' }), 'lamp.png')
  const created = await fetch(`${baseUrl}/products`, { method: 'POST', body: form })
  assert.equal(created.status, 200)
  assert.deepEqual(await created.json(), {
    name: 'Reading lamp',
    image: 'https://project.supabase.co/storage/v1/object/public/product-photos/image/new.png',
  })
  assert.equal(uploads.length, 1)
  assert.equal(uploads[0].kind, 'image')
  assert.deepEqual(uploads[0].buffer, png)

  const updated = await fetch(`${baseUrl}/products/product-1`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Updated lamp', image: '/images/existing.png' }),
  })
  assert.equal(updated.status, 200)
  assert.deepEqual(await updated.json(), { name: 'Updated lamp', image: '/images/existing.png' })
  assert.equal(uploads.length, 1)
})

test('multipart middleware rejects oversized product images before uploading', async (t) => {
  let uploadCount = 0
  const app = express()
  app.post('/products', createProductImageUploadMiddleware({
    env: { MEDIA_MAX_IMAGE_BYTES: '8' },
    storage: { async upload() { uploadCount += 1; return { url: 'unused' } } },
  }), (_request, response) => response.sendStatus(204))
  app.use((error, _request, response, _next) => {
    response.status(error.status || 500).json({ error: error.message })
  })
  const baseUrl = await startServer(t, app)
  const form = new FormData()
  form.set('image', new Blob([png], { type: 'image/png' }), 'large.png')

  const response = await fetch(`${baseUrl}/products`, { method: 'POST', body: form })

  assert.equal(response.status, 413)
  assert.deepEqual(await response.json(), { error: 'Product image exceeds the upload size limit.' })
  assert.equal(uploadCount, 0)
})
