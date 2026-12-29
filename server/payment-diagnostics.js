import { performance } from 'node:perf_hooks'
import { isPrismaDatabaseError } from './safe-log-metadata.js'

const transactionStages = new WeakMap()
const transactionTimings = new WeakMap()
const SAFE_STAGE = /^[a-z][a-z0-9._-]{0,79}$/
const SAFE_CART_TIMING_STAGES = new Set([
  'cart.user-lock',
  'cart.product-lookup',
  'cart.cart-upsert',
  'cart.item-lookup',
  'cart.item-write',
  'cart.inactive-cleanup',
  'cart.cart-load',
])
const MAX_TIMING_MS = 600_000

export async function paymentTransaction(client, stage, callback, options, stageTimings) {
  const startedAt = performance.now()
  try {
    return await client.$transaction(callback, options)
  } catch (error) {
    if (isPrismaDatabaseError(error)) {
      transactionStages.set(error, typeof stage === 'string' && SAFE_STAGE.test(stage) ? stage : 'unclassified')
      if (Array.isArray(stageTimings)) {
        const durationMs = Math.round(performance.now() - startedAt)
        const safeStages = stageTimings
          .filter((entry) => SAFE_CART_TIMING_STAGES.has(entry?.name)
            && Number.isSafeInteger(entry.durationMs)
            && entry.durationMs >= 0
            && entry.durationMs <= MAX_TIMING_MS)
          .slice(0, SAFE_CART_TIMING_STAGES.size)
          .map(({ name, durationMs }) => ({ name, durationMs }))
        transactionTimings.set(error, {
          ...(Number.isSafeInteger(durationMs) && durationMs >= 0 && durationMs <= MAX_TIMING_MS
            ? { durationMs }
            : {}),
          stages: safeStages,
        })
      }
    }
    throw error
  }
}

export function paymentTransactionStage(error) {
  return error && typeof error === 'object'
    ? transactionStages.get(error) || 'unclassified'
    : 'unclassified'
}

export function paymentTransactionTiming(error) {
  const timing = error && typeof error === 'object' ? transactionTimings.get(error) : undefined
  if (!timing) return undefined
  return {
    ...(Number.isSafeInteger(timing.durationMs) ? { durationMs: timing.durationMs } : {}),
    stages: timing.stages.map(({ name, durationMs }) => ({ name, durationMs })),
  }
}
