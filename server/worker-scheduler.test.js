import assert from 'node:assert/strict'
import test from 'node:test'
import { runWorkerCycle, startWorkerScheduler } from './worker-scheduler.js'
import { startWorkerProcess } from './worker-runtime.js'

const delay = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds))

test('worker cycle awaits jobs sequentially and runs outbox after cleanup failure', async () => {
  const calls = []
  await runWorkerCycle({
    cleanup: async () => {
      calls.push('cleanup-start')
      await delay(5)
      calls.push('cleanup-end')
      throw Object.assign(new Error('cleanup'), { code: 'CLEANUP_FAILED' })
    },
    processOutbox: async () => calls.push('outbox'),
    logger: { error() {} },
  })

  assert.deepEqual(calls, ['cleanup-start', 'cleanup-end', 'outbox'])
})

test('scheduled jobs enable per-item failure reporting and keep running after a failed cycle', async () => {
  const logs = []
  let cycles = 0
  const scheduler = startWorkerScheduler({
    intervalMs: 5,
    cleanup: async ({ failOnError }) => {
      assert.equal(failOnError, true)
      if (!cycles) throw new Error('sensitive failure message')
    },
    processOutbox: async ({ failOnError }) => {
      assert.equal(failOnError, true)
      cycles += 1
    },
    logger: {
      error() {},
      info: (_, result) => {
        logs.push(result)
        if (logs.length === 2) void scheduler.stop()
      },
    },
  })
  await scheduler.done
  assert.equal(cycles, 2)
  assert.deepEqual(logs.map((entry) => entry.failedJobs), [['Expired order cleanup'], []])
  assert.ok(logs.every((entry) => entry.durationMs >= 0))
})

test('worker cycle can surface failures to scheduled callers after all jobs run', async () => {
  const calls = []
  await assert.rejects(runWorkerCycle({
    cleanup: async () => {
      calls.push('cleanup')
      throw new Error('cleanup')
    },
    processOutbox: async () => calls.push('outbox'),
    logger: { error() {} },
    throwOnFailure: true,
  }), AggregateError)

  assert.deepEqual(calls, ['cleanup', 'outbox'])
})

test('worker scheduler waits one interval before its first cycle and does not overlap cycles', async () => {
  const calls = []
  let activeCycles = 0
  let maxActiveCycles = 0
  const scheduler = startWorkerScheduler({
    intervalMs: 20,
    cleanup: async () => {
      calls.push('cleanup')
      activeCycles += 1
      maxActiveCycles = Math.max(maxActiveCycles, activeCycles)
      await delay(25)
      activeCycles -= 1
    },
    processOutbox: async () => calls.push('outbox'),
    logger: { error: assert.fail },
  })

  await delay(5)
  assert.deepEqual(calls, [])
  await delay(72)
  assert.deepEqual(calls, ['cleanup', 'outbox', 'cleanup'])
  const stopping = scheduler.stop()
  await delay(5)
  assert.equal(activeCycles, 1)
  await stopping

  assert.deepEqual(calls, ['cleanup', 'outbox', 'cleanup', 'outbox'])
  assert.equal(maxActiveCycles, 1)
})

test('worker shutdown drains the active cycle and disconnects the database client', async () => {
  let releaseCleanup
  let disconnected = false
  let outboxRan = false
  const client = {
    async $connect() {},
    async $disconnect() { disconnected = true },
  }
  const runtime = await startWorkerProcess({
    config: { app: { processRole: 'worker' } },
    client,
    intervalMs: 5,
    cleanup: () => new Promise((resolve) => { releaseCleanup = resolve }),
    processOutbox: async () => { outboxRan = true },
    logger: { error: assert.fail },
  })

  await delay(10)
  const stopping = runtime.shutdown()
  await delay(5)
  assert.equal(disconnected, false)
  releaseCleanup()
  await stopping

  assert.equal(outboxRan, true)
  assert.equal(disconnected, true)
})

test('worker process rejects non-worker roles without connecting', async () => {
  let connected = false
  await assert.rejects(startWorkerProcess({
    config: { app: { processRole: 'api' } },
    client: { async $connect() { connected = true }, async $disconnect() {} },
    cleanup: async () => {},
    processOutbox: async () => {},
  }), /UVS_PROCESS_ROLE=worker/)
  assert.equal(connected, false)
})
