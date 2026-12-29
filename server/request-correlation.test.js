import assert from 'node:assert/strict'
import test from 'node:test'
import { requestCorrelation } from './request-correlation.js'

test('assigns a fresh request correlation ID and response header', () => {
  const request = {}
  const headers = {}
  let continued = false
  requestCorrelation(request, {
    setHeader(name, value) {
      headers[name] = value
    },
  }, () => { continued = true })

  assert.match(request.correlationId, /^[0-9a-f-]{36}$/i)
  assert.equal(headers['X-Request-Id'], request.correlationId)
  assert.equal(continued, true)
})
