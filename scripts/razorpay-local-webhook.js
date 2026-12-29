import 'dotenv/config'
import { createServer } from 'node:http'
import express from 'express'
import rateLimit from 'express-rate-limit'
import { prisma } from '../server/db.js'
import { assertPaymentDataEnvironment, razorpayEnvironment } from '../server/payment.js'
import { razorpayWebhook } from '../server/razorpay-webhook.js'

export const webhookPath = '/api/webhooks/razorpay'

export function checkTestSettings(env, environment) {
  const database = new URL(env.DATABASE_URL)
  if (env.NODE_ENV !== 'development' || env.VERCEL_ENV || env.VERCEL
    || env.RAZORPAY_ENV !== 'test'
    || !['127.0.0.1', 'localhost', '[::1]'].includes(database.hostname)
    || env.PAYMENT_MODE !== 'razorpay' || environment !== 'test'
    || env.SHIPPING_MODE !== 'mock' || (env.EMAIL_MODE || 'mock') !== 'mock'
    || Buffer.byteLength(env.RAZORPAY_TEST_WEBHOOK_SECRET?.trim() || '') < 32
    || env.RAZORPAY_TEST_WEBHOOK_SECRET.trim() === env.RAZORPAY_TEST_KEY_SECRET?.trim()) {
    throw new Error('Requires local development, Razorpay Test, a separate webhook secret and simulated shipping and email.')
  }
}

// Only this port may be shared for local tests. It has no storefront, admin, or database routes.
export function localWebhookApp(handler = razorpayWebhook) {
  const app = express()
  app.disable('x-powered-by')
  app.enable('case sensitive routing')
  app.use((_request, response, next) => {
    response.set('Cache-Control', 'no-store')
    next()
  })
  app.post(webhookPath, rateLimit({ windowMs: 60_000, limit: 100 }),
    express.raw({ type: 'application/json', limit: '1mb', inflate: false }),
    async (request, response) => {
      if (!Buffer.isBuffer(request.body)) return response.sendStatus(415)
      await handler(request, response)
      if (response.statusCode === 200) {
        const event = JSON.parse(request.body.toString('utf8'))?.event
        console.log('Signed Razorpay Test callback acknowledged.',
          ['payment.authorized', 'payment.captured', 'payment.failed', 'order.paid'].includes(event) ? event : 'other')
      }
    })
  app.use((_request, response) => response.sendStatus(404))
  app.use((error, _request, response, _next) => {
    const status = [400, 413, 415, 503].includes(error.status) ? error.status : 500
    response.sendStatus(status)
  })
  return app
}

async function start() {
  checkTestSettings(process.env, razorpayEnvironment())
  await assertPaymentDataEnvironment(prisma, 'test')
  const server = createServer(localWebhookApp())
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(4011, '127.0.0.1', resolve)
  })
  console.log('Test receiver ready at http://127.0.0.1:4011' + webhookPath)
  console.log('Keep this process open during the test. Share only port 4011.')
  const stop = () => server.close(() => { void prisma.$disconnect() })
  process.once('SIGINT', stop)
  process.once('SIGTERM', stop)
}

if (import.meta.main) {
  start().catch(async (error) => {
    console.error(error.code === 'EADDRINUSE'
      ? 'Port 4011 is already in use. Verify the existing receiver before sharing it.'
      : 'Test receiver unavailable. Check local Test settings and the database environment marker.')
    await prisma?.$disconnect()
    process.exitCode = 1
  })
}
