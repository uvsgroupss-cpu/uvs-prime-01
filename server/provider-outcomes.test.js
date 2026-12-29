import assert from 'node:assert/strict'
import test from 'node:test'
import { normalizeProviderOutcome, PROVIDER_OUTCOMES } from './provider-outcomes.js'

test('normalizes confirmed provider success and unsuccessful responses', () => {
  assert.deepEqual(normalizeProviderOutcome({ delivered: true }), {
    outcome: PROVIDER_OUTCOMES.CONFIRMED_SUCCESS,
  })
  assert.deepEqual(normalizeProviderOutcome({ status: 'rejected' }), {
    outcome: PROVIDER_OUTCOMES.CONFIRMED_UNSUCCESSFUL,
  })
})

test('preserves explicit outcomes and leaves ambiguous results unknown', () => {
  assert.deepEqual(normalizeProviderOutcome({ outcome: 'confirmed_success' }), {
    outcome: PROVIDER_OUTCOMES.CONFIRMED_SUCCESS,
  })
  assert.deepEqual(normalizeProviderOutcome({ outcome: 'confirmed_unsuccessful' }), {
    outcome: PROVIDER_OUTCOMES.CONFIRMED_UNSUCCESSFUL,
  })
  assert.deepEqual(normalizeProviderOutcome({ outcome: 'unknown' }), {
    outcome: PROVIDER_OUTCOMES.UNKNOWN,
  })
  assert.deepEqual(normalizeProviderOutcome({ status: 'failed' }), {
    outcome: PROVIDER_OUTCOMES.UNKNOWN,
  })
  assert.deepEqual(normalizeProviderOutcome({ status: 'simulated' }), {
    outcome: PROVIDER_OUTCOMES.UNKNOWN,
  })
  assert.deepEqual(normalizeProviderOutcome(new Error('The provider response was lost.')), {
    outcome: PROVIDER_OUTCOMES.UNKNOWN,
  })
  for (const properties of [
    { status: 'rejected' },
    { status: 'declined' },
    { delivered: true },
  ]) {
    const error = Object.assign(new Error('Provider response is ambiguous.'), properties)
    assert.deepEqual(normalizeProviderOutcome(error), {
      outcome: PROVIDER_OUTCOMES.UNKNOWN,
    })
  }
})
