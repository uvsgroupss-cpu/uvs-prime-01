import { startWorkerScheduler } from './worker-scheduler.js'

export async function startWorkerProcess({
  config,
  client,
  cleanup,
  processOutbox,
  intervalMs,
  logger = console,
}) {
  if (config?.app?.processRole !== 'worker') {
    throw new Error('UVS_PROCESS_ROLE=worker is required to start the background worker.')
  }
  if (!client) throw new Error('DATABASE_URL is required to start the background worker.')

  await client.$connect()
  let scheduler
  try {
    scheduler = startWorkerScheduler({
      cleanup,
      processOutbox,
      intervalMs,
      logger,
    })
  } catch (error) {
    await client.$disconnect()
    throw error
  }

  let shutdownPromise
  return {
    done: scheduler.done,
    shutdown() {
      if (!shutdownPromise) {
        shutdownPromise = scheduler.stop().finally(() => client.$disconnect())
      }
      return shutdownPromise
    },
  }
}
