export const PROVIDER_OUTCOMES = Object.freeze({
  CONFIRMED_SUCCESS: 'confirmed_success',
  CONFIRMED_UNSUCCESSFUL: 'confirmed_unsuccessful',
  UNKNOWN: 'unknown',
})

const VALID_OUTCOMES = new Set(Object.values(PROVIDER_OUTCOMES))

export function normalizeProviderOutcome(result) {
  if (result instanceof Error) return { outcome: PROVIDER_OUTCOMES.UNKNOWN }
  if (result && VALID_OUTCOMES.has(result.outcome)) return { outcome: result.outcome }
  if (result?.delivered === true || ['accepted', 'delivered'].includes(result?.status)) {
    return { outcome: PROVIDER_OUTCOMES.CONFIRMED_SUCCESS }
  }
  if (['rejected', 'declined'].includes(result?.status)) {
    return { outcome: PROVIDER_OUTCOMES.CONFIRMED_UNSUCCESSFUL }
  }
  return { outcome: PROVIDER_OUTCOMES.UNKNOWN }
}
