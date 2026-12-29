import assert from 'node:assert/strict'
import test from 'node:test'
import { runAuthenticationFlow } from './login-flow.js'

test('reports authentication request failures without calling the callback', async () => {
  const error = new Error('request failed')
  let callbackCalled = false

  const outcome = await runAuthenticationFlow(
    async () => { throw error },
    async () => { callbackCalled = true },
  )

  assert.deepEqual(outcome, { type: 'request-error', error })
  assert.equal(callbackCalled, false)
})

test('reports post-authentication callback failures separately', async () => {
  const result = { user: { id: 'user-1' }, token: 'mock-token' }
  const error = new Error('callback failed')
  let callbackResult

  const outcome = await runAuthenticationFlow(
    async () => result,
    async (value) => {
      callbackResult = value
      throw error
    },
  )

  assert.deepEqual(outcome, { type: 'callback-error', error })
  assert.equal(callbackResult, result)
})

test('completes when authentication and callback succeed', async () => {
  const result = { user: { id: 'user-1' }, token: 'mock-token' }
  let callbackResult

  const outcome = await runAuthenticationFlow(
    async () => result,
    async (value) => { callbackResult = value },
  )

  assert.deepEqual(outcome, { type: 'success' })
  assert.equal(callbackResult, result)
})
