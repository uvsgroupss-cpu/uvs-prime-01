import assert from 'node:assert/strict'
import test from 'node:test'
import { createCronWorkerHandler } from './cron-handler.js'

const secret = 'a'.repeat(32)

test('overlapping authorized ticks share a cycle and a later tick recovers after failure', async () => {
  let release
  let runs = 0
  const handler = createCronWorkerHandler({
    getSecret: () => secret,
    client: {},
    cleanup: async () => {
      runs += 1
      if (runs === 1) await new Promise((resolve) => { release = resolve })
    },
    processOutbox: async () => {
      if (runs === 1) throw new Error('temporary failure')
    },
    logger: { error() {} },
  })
  const invoke = () => handler({ get: () => `Bearer ${secret}` }, createResponse(), (error) => error)
  const first = invoke()
  const second = invoke()
  assert.equal(runs, 1)
  release()
  for (const result of await Promise.all([first, second])) assert.ok(result instanceof AggregateError)
  assert.equal((await invoke()).statusCode, 200)
  assert.equal(runs, 2)
})

function createResponse() {
  return {
    statusCode: null,
    body: null,
    status(statusCode) {
      this.statusCode = statusCode
      return this
    },
    json(body) {
      this.body = body
      return this
    },
  }
}

test('cron handler rejects requests without the configured bearer secret', async () => {
  let jobsRun = 0
  const response = createResponse()
  const handler = createCronWorkerHandler({
    getSecret: () => secret,
    client: {},
    cleanup: async () => { jobsRun += 1 },
    processOutbox: async () => { jobsRun += 1 },
  })

  await handler({ get: () => 'Bearer wrong' }, response, assert.fail)

  assert.equal(response.statusCode, 401)
  assert.equal(jobsRun, 0)
})

test('cron handler fails closed when its secret is absent or too short', async () => {
  for (const configuredSecret of [undefined, 'short']) {
    const response = createResponse()
    const handler = createCronWorkerHandler({
      getSecret: () => configuredSecret,
      client: {},
      cleanup: async () => assert.fail('cleanup must not run'),
      processOutbox: async () => assert.fail('outbox must not run'),
    })

    await handler({ get: () => `Bearer ${secret}` }, response, assert.fail)

    assert.equal(response.statusCode, 503)
  }
})

test('authorized cron runs cleanup and payment outbox once with the database client', async () => {
  const client = {}
  const calls = []
  const response = createResponse()
  const handler = createCronWorkerHandler({
    getSecret: () => secret,
    client,
    cleanup: async (options) => calls.push(['cleanup', options]),
    processOutbox: async (options) => calls.push(['outbox', options]),
    logger: { error: assert.fail },
  })

  await handler({ get: () => `Bearer ${secret}` }, response, assert.fail)

  assert.equal(response.statusCode, 200)
  assert.deepEqual(response.body.data, { status: 'completed', failedJobs: [] })
  assert.deepEqual(calls, [
    ['cleanup', { client, failOnError: true }],
    ['outbox', { client, failOnError: true }],
  ])
})

test('cron reports job failures through the Express error handler after attempting both jobs', async () => {
  const calls = []
  const response = createResponse()
  let forwardedError
  const handler = createCronWorkerHandler({
    getSecret: () => secret,
    client: {},
    cleanup: async () => {
      calls.push('cleanup')
      throw new Error('cleanup failure')
    },
    processOutbox: async () => calls.push('outbox'),
    logger: { error() {} },
  })

  await handler(
    { get: () => `Bearer ${secret}` },
    response,
    (error) => { forwardedError = error },
  )

  assert.deepEqual(calls, ['cleanup', 'outbox'])
  assert.equal(forwardedError?.name, 'AggregateError')
  assert.equal(response.statusCode, null)
})
