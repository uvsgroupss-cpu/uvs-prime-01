import assert from 'node:assert/strict'
import test from 'node:test'
import { paymentFailureOutcome, paymentVerificationOutcome } from './payment-status.js'

test('only an explicitly paid response confirms checkout payment', () => {
  assert.equal(paymentVerificationOutcome({ paymentStatus: 'paid' }), 'paid')
  assert.equal(paymentVerificationOutcome({ paymentStatus: 'failed' }), 'failed')
  assert.equal(paymentVerificationOutcome({ paymentStatus: 'processing', authorizationPending: true }), 'authorization_pending')
  assert.equal(paymentVerificationOutcome({ paymentStatus: 'processing', reconciliationRequired: true }), 'reconciliation_required')
  assert.equal(paymentVerificationOutcome({}), 'reconciliation_required')
})

test('failure callbacks authorize retry only after a provider-confirmed failure', () => {
  assert.equal(paymentFailureOutcome({ paymentStatus: 'failed' }), 'failed')
  assert.equal(paymentFailureOutcome({ paymentStatus: 'paid' }), 'paid')
  assert.equal(paymentFailureOutcome({ authorizationPending: true }), 'authorization_pending')
  assert.equal(paymentFailureOutcome({ paymentStatus: 'processing' }), 'reconciliation_required')
})
