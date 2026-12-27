import assert from 'node:assert/strict'
import test from 'node:test'
import { createAuthController } from './controllers/auth.controller.js'

const requestId = 'c49201c7-41e9-4ac2-8e44-ef1234567890'
const user = { id: 'user-1', name: 'Test Buyer', email: 'buyer@example.test', passwordHash: 'mock-hash' }

function createLoginHarness({
  findUnique = async () => user,
  comparePassword = async () => true,
  signToken = () => ({ token: 'mock-token', expiresAt: new Date('2030-01-01T00:00:00.000Z') }),
  writeSession = async () => {},
  json = (body) => body,
} = {}) {
  const prisma = { user: { findUnique } }
  const response = {
    statusCode: 200,
    status(code) {
      this.statusCode = code
      return this
    },
    json,
  }
  const controller = createAuthController({ prisma, comparePassword, signToken, writeSession })
  const request = {
    correlationId: requestId,
    body: { email: 'buyer@example.test', password: 'synthetic-password' },
  }
  return { controller, request, response }
}

async function assertFailureLoggedAt(t, stage, options = {}, requestOverrides = {}) {
  const entries = []
  t.mock.method(console, 'error', (...args) => entries.push(args))
  const harness = createLoginHarness(options)
  harness.request = { ...harness.request, ...requestOverrides }

  let thrown
  try {
    await harness.controller.login(harness.request, harness.response)
  } catch (error) {
    thrown = error
  }

  assert.ok(thrown)
  assert.equal(entries.length, 1)
  assert.equal(entries[0].length, 1)
  const metadata = entries[0][0]
  assert.equal(metadata.requestId, requestId)
  assert.equal(metadata.stage, stage)
  assert.equal(typeof metadata.errorClass, 'string')
  assert.match(metadata.stackLocation, /^server\/[A-Za-z0-9_./-]+:\d+:\d+$/)
  assert.deepEqual(
    Object.keys(metadata).sort(),
    ['errorClass', 'requestId', 'stage', 'stackLocation', ...(metadata.prismaErrorCode ? ['prismaErrorCode'] : [])].sort(),
  )

  const serialized = JSON.stringify(metadata)
  for (const secret of ['buyer@example.test', 'synthetic-password', 'mock-token', 'private-error-message', 'database-url-secret']) {
    assert.equal(serialized.includes(secret), false)
  }
  return { error: thrown, metadata, response: harness.response }
}

test('logs validation failures using only safe metadata', async (t) => {
  const { error, metadata } = await assertFailureLoggedAt(
    t,
    'input-validation',
    {},
    { body: { email: 'private-error-message', password: 'synthetic-password' } },
  )

  assert.equal(error.name, 'ZodError')
  assert.equal(metadata.errorClass, 'ZodError')
})

test('logs user lookup failures and a valid Prisma error code', async (t) => {
  const error = Object.assign(new Error('private-error-message database-url-secret'), { code: 'P1001' })
  const result = await assertFailureLoggedAt(t, 'user-lookup', {
    findUnique: async () => { throw error },
  })

  assert.equal(result.error, error)
  assert.equal(result.metadata.prismaErrorCode, 'P1001')
})

test('logs password comparison failures without logging credentials', async (t) => {
  const error = new Error('private-error-message synthetic-password')
  const result = await assertFailureLoggedAt(t, 'password-comparison', {
    comparePassword: async () => { throw error },
  })

  assert.equal(result.error, error)
})

test('logs token signing failures at the token-signing stage', async (t) => {
  const error = new Error('private-error-message')
  const result = await assertFailureLoggedAt(t, 'token-signing', {
    signToken: () => { throw error },
  })

  assert.equal(result.error, error)
})

test('logs session persistence failures at the session-write stage', async (t) => {
  const error = new Error('private-error-message')
  const result = await assertFailureLoggedAt(t, 'session-creation-write', {
    writeSession: async () => { throw error },
  })

  assert.equal(result.error, error)
})

test('logs response handling failures without changing the thrown error', async (t) => {
  const error = new Error('private-error-message')
  const result = await assertFailureLoggedAt(t, 'response-handling', {
    json: () => { throw error },
  })

  assert.equal(result.error, error)
})

test('preserves successful login response and does not log expected invalid credentials', async (t) => {
  const entries = []
  t.mock.method(console, 'error', (...args) => entries.push(args))
  const calls = []
  const successful = createLoginHarness({
    findUnique: async (query) => {
      calls.push(['lookup', query.where.email])
      return user
    },
    comparePassword: async (password, hash) => {
      calls.push(['compare', password, hash])
      return true
    },
    signToken: (userId) => {
      calls.push(['sign', userId])
      return { token: 'mock-token', expiresAt: new Date('2030-01-01T00:00:00.000Z') }
    },
    writeSession: async (_prisma, userId, session) => {
      calls.push(['persist', userId, session.token])
    },
  })

  const body = await successful.controller.login(successful.request, successful.response)
  assert.deepEqual(body, { data: { user: { id: 'user-1', name: 'Test Buyer', email: 'buyer@example.test' }, token: 'mock-token' } })
  assert.deepEqual(calls.map(([stage]) => stage), ['lookup', 'compare', 'sign', 'persist'])

  const invalid = createLoginHarness({ comparePassword: async () => false })
  const invalidBody = await invalid.controller.login(invalid.request, invalid.response)
  assert.equal(invalid.response.statusCode, 401)
  assert.deepEqual(invalidBody, { error: { message: 'Email or password is incorrect.' } })
  assert.deepEqual(entries, [])
})
