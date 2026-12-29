import 'dotenv/config'
import { loadConfig } from './config.js'
import { prisma } from './db.js'
import { releaseExpiredOnlineOrders } from './maintenance.js'
import { processPaymentOutbox } from './payment-outbox.js'
import { startWorkerProcess } from './worker-runtime.js'

async function start() {
  const config = loadConfig(process.env, { requireExplicitNodeEnv: true })
  const runtime = await startWorkerProcess({
    config,
    client: prisma,
    cleanup: releaseExpiredOnlineOrders,
    processOutbox: processPaymentOutbox,
  })
  console.log('UVS Prime background worker connected to the database.')

  let shuttingDown = false
  const shutdown = async (signal) => {
    if (shuttingDown) return
    shuttingDown = true
    console.log(`${signal} received; stopping the background worker.`)
    try {
      await runtime.shutdown()
      process.exit(0)
    } catch (error) {
      console.error('Background worker shutdown failed.', {
        errorCode: typeof error?.code === 'string' ? error.code : undefined,
        errorName: typeof error?.name === 'string' ? error.name : 'Error',
      })
      process.exitCode = 1
    }
  }
  process.once('SIGINT', () => { void shutdown('SIGINT') })
  process.once('SIGTERM', () => { void shutdown('SIGTERM') })
}

start().catch(async (error) => {
  console.error('Background worker failed to start.', {
    errorCode: typeof error?.code === 'string' ? error.code : undefined,
    errorName: typeof error?.name === 'string' ? error.name : 'Error',
  })
  if (prisma) {
    try {
      await prisma.$disconnect()
    } catch {
      console.error('Background worker database disconnect failed.')
    }
  }
  process.exitCode = 1
})
