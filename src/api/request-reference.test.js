import assert from 'node:assert/strict'
import test from 'node:test'
import { requestReference } from './request-reference.js'

test('formats a reference for a validated request ID', () => {
  assert.equal(
    requestReference({ requestId: '4d13e9c2-6184-4af6-9aa9-968020f5f75a' }),
    ' Reference: 4d13e9c2-6184-4af6-9aa9-968020f5f75a.',
  )
})

test('omits a reference when the request ID is missing or invalid', () => {
  assert.equal(requestReference(null), '')
  assert.equal(requestReference({}), '')
  assert.equal(requestReference({ requestId: 'not-a-request-id' }), '')
})
