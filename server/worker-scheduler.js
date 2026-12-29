const DEFAULT_INTERVAL_MS = 60_000

async function runJob(name, job, logger) {
  try {
    await job({ failOnError: true })
    return null
  } catch (error) {
    logger.error(`${name} failed.`, {
      errorCode: typeof error?.code === 'string' && /^[A-Z0-9_]{1,80}$/.test(error.code) ? error.code : undefined,
    })
    return { name, error }
  }
}

export async function runWorkerCycle({
  cleanup,
  processOutbox,
  logger = console,
  throwOnFailure = false,
}) {
  const failures = []
  const cleanupFailure = await runJob('Expired order cleanup', cleanup, logger)
  const outboxFailure = await runJob('Payment follow-up processing', processOutbox, logger)
  if (cleanupFailure) failures.push(cleanupFailure)
  if (outboxFailure) failures.push(outboxFailure)
  if (throwOnFailure && failures.length) {
    throw new AggregateError(
      failures.map(({ error }) => error),
      `Worker cycle failed: ${failures.map(({ name }) => name).join(', ')}.`,
    )
  }
  return { failedJobs: failures.map(({ name }) => name) }
}

export function startWorkerScheduler({
  cleanup,
  processOutbox,
  intervalMs = DEFAULT_INTERVAL_MS,
  logger = console,
}) {
  if (!Number.isSafeInteger(intervalMs) || intervalMs <= 0) {
    throw new Error('Worker interval must be a positive integer.')
  }
  if (typeof cleanup !== 'function' || typeof processOutbox !== 'function') {
    throw new Error('Worker cleanup and outbox jobs must be functions.')
  }

  let stopping = false
  let delayTimer
  let cancelDelay
  const done = (async () => {
    while (!stopping) {
      await new Promise((resolve) => {
        delayTimer = setTimeout(() => {
          delayTimer = undefined
          cancelDelay = undefined
          resolve()
        }, intervalMs)
        cancelDelay = () => {
          clearTimeout(delayTimer)
          delayTimer = undefined
          cancelDelay = undefined
          resolve()
        }
      })
      if (stopping) break
      const started = Date.now()
      const { failedJobs } = await runWorkerCycle({ cleanup, processOutbox, logger })
      logger.info?.('Worker cycle finished.', { durationMs: Date.now() - started, failedJobs })
    }
  })()

  return {
    done,
    async stop() {
      stopping = true
      cancelDelay?.()
      await done
    },
  }
}
