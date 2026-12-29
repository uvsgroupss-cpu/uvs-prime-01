import { createHash, timingSafeEqual } from 'node:crypto'
import { runWorkerCycle } from './worker-scheduler.js'

function matchesCronSecret(authorization, secret) {
  const actual = createHash('sha256').update(authorization || '').digest()
  const expected = createHash('sha256').update(`Bearer ${secret}`).digest()
  return timingSafeEqual(actual, expected)
}

export function createCronWorkerHandler({
  getSecret = () => process.env.CRON_SECRET,
  client,
  cleanup,
  processOutbox,
  logger = console,
}) {
  let activeCycle
  return async (request, response, next) => {
    const secret = getSecret()
    if (typeof secret !== 'string' || Buffer.byteLength(secret) < 32) {
      return response.status(503).json({
        error: { message: 'Scheduled task authentication is not configured.' },
      })
    }

    const authorization = typeof request.get === 'function'
      ? request.get('authorization')
      : request.headers?.authorization
    if (!matchesCronSecret(authorization, secret)) {
      return response.status(401).json({ error: { message: 'Unauthorized.' } })
    }
    if (!client) {
      return response.status(503).json({ error: { message: 'Database is unavailable.' } })
    }

    try {
      activeCycle ??= runWorkerCycle({
        cleanup: (options) => cleanup({ client, ...options }),
        processOutbox: (options) => processOutbox({ client, ...options }),
        logger,
        throwOnFailure: true,
      }).finally(() => { activeCycle = undefined })
      const result = await activeCycle
      return response.status(200).json({
        data: { status: 'completed', failedJobs: result.failedJobs },
      })
    } catch (error) {
      return next(error)
    }
  }
}
