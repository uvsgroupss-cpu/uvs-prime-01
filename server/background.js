import { waitUntil } from '@vercel/functions'
import { safeErrorMetadata } from './safe-log-metadata.js'

/**
 * Schedules durable follow-up work (e.g. outbox processing) after the HTTP
 * response is ready without blocking the customer or payment webhook caller.
 * Uses Vercel's waitUntil on Fluid Compute / Serverless so work continues
 * safely after the response completes; falls back to a caught promise locally.
 */
export function runInBackground(operation, task) {
  let promise
  try {
    promise = Promise.resolve().then(task)
  } catch (error) {
    console.error('Background task failed to start.', {
      operation,
      ...safeErrorMetadata(error, { operation }),
    })
    return
  }

  const guarded = promise.catch((error) => {
    console.error('Background task failed.', {
      operation,
      ...safeErrorMetadata(error, { operation }),
    })
  })

  if (process.env.VERCEL) {
    try {
      waitUntil(guarded)
    } catch (error) {
      console.error('waitUntil registration failed; running detached.', {
        operation,
        ...safeErrorMetadata(error, { operation }),
      })
    }
  }
}
