import assert from 'node:assert/strict'
import test from 'node:test'
import {
  INITIALIZE_CONFIRMATION,
  resolveStagingDatabaseUrl,
  runStagingPaymentEnvironmentInitializer,
} from './initialize-staging-payment-environment.js'

const STAGING_REFERENCE = 'oyxcobiuevowdxjlqjsn'
const OTHER_REFERENCE = 'aaaaaaaaaaaaaaaaaaaa'
const DIRECT_URL = `postgresql://postgres:synthetic-password@db.${STAGING_REFERENCE}.supabase.co:5432/postgres`
const POOLER_URL = `postgresql://postgres.${STAGING_REFERENCE}:synthetic-password@aws-0-region.pooler.supabase.com:6543/postgres`

function createMockClient({
  markers = [],
  attempts = [],
  razorpayEvents = [],
  ordersWithPaymentState = 0,
  createError,
  transactionError,
} = {}) {
  const state = {
    markers: structuredClone(markers),
    creates: [],
    transactions: 0,
    transactionOptions: null,
    disconnected: false,
  }
  const tx = {
    paymentDataEnvironment: {
      findMany: async () => structuredClone(state.markers),
      create: async ({ data }) => {
        state.creates.push(structuredClone(data))
        state.markers.push(structuredClone(data))
        if (createError) throw createError
        return data
      },
    },
    paymentAttempt: {
      findMany: async () => structuredClone(attempts),
    },
    webhookEvent: {
      findMany: async () => structuredClone(razorpayEvents),
    },
    order: {
      count: async () => ordersWithPaymentState,
    },
  }
  const client = {
    $transaction: async (operation, options) => {
      state.transactions += 1
      state.transactionOptions = options
      const markersBefore = structuredClone(state.markers)
      try {
        const result = await operation(tx)
        if (transactionError) throw transactionError
        return result
      } catch (error) {
        state.markers = markersBefore
        throw error
      }
    },
    $disconnect: async () => { state.disconnected = true },
  }
  return { client, state }
}

function confirmationAnswers(values) {
  const answers = [...values]
  const questions = []
  return {
    questions,
    confirm: async (message, expected) => {
      questions.push({ message, expected })
      return answers.shift() === expected
    },
  }
}

function initializeWithMockClient(client) {
  const { confirm } = confirmationAnswers([STAGING_REFERENCE, INITIALIZE_CONFIRMATION])
  return runStagingPaymentEnvironmentInitializer({
    rawUrl: DIRECT_URL,
    confirm,
    createClient: async () => client,
  })
}

test('accepts only unambiguous Staging direct and pooler URLs', () => {
  assert.equal(resolveStagingDatabaseUrl(DIRECT_URL).projectReference, STAGING_REFERENCE)
  assert.equal(resolveStagingDatabaseUrl(POOLER_URL).projectReference, STAGING_REFERENCE)
})

test('rejects missing, malformed, non-PostgreSQL, and ambiguous database URLs', () => {
  const invalidUrls = [
    undefined,
    '',
    'not a URL',
    `https://db.${STAGING_REFERENCE}.supabase.co/postgres`,
    `postgresql://postgres:synthetic-password@db.${OTHER_REFERENCE}.supabase.co:5432/postgres`,
    `postgresql://postgres.${OTHER_REFERENCE}:synthetic-password@aws-0-region.pooler.supabase.com:6543/postgres`,
    `postgresql://postgres.${STAGING_REFERENCE}:synthetic-password@db.${OTHER_REFERENCE}.supabase.co:5432/postgres`,
    `postgresql://postgres:synthetic-password@unknown.example.test:5432/postgres`,
    `postgresql://postgres:synthetic-password@aws-0-region.pooler.supabase.com/postgres`,
    `postgresql://postgres:synthetic-password@db.${STAGING_REFERENCE}.supabase.co:6543/postgres`,
    `postgresql://postgres:synthetic-password@db.${STAGING_REFERENCE}.supabase.co:5432/`,
    `postgresql://postgres:synthetic-password@db.${STAGING_REFERENCE}.supabase.co:5432/postgres/extra`,
    `postgresql://postgres:synthetic-password@db.${STAGING_REFERENCE}.supabase.co:5432/postgres?HOST=db.${OTHER_REFERENCE}.supabase.co`,
  ]

  for (const rawUrl of invalidUrls) {
    assert.throws(() => resolveStagingDatabaseUrl(rawUrl), /no marker was written/)
  }
})

test('creates only the missing primary Test marker in a serializable transaction', async () => {
  const { client, state } = createMockClient()
  const result = await initializeWithMockClient(client)

  assert.equal(result, 'initialized')
  assert.deepEqual(state.creates, [{ id: 'primary', environment: 'test' }])
  assert.equal(state.transactions, 1)
  assert.deepEqual(state.transactionOptions, { isolationLevel: 'Serializable' })
})

test('never overwrites an existing primary Test marker', async () => {
  const { client, state } = createMockClient({
    markers: [{ id: 'primary', environment: 'test' }],
    attempts: [{ provider: 'razorpay', providerEnvironment: 'test' }],
  })

  assert.equal(await initializeWithMockClient(client), 'already-initialized')
  assert.deepEqual(state.creates, [])
})

test('rejects live, null, conflicting, and non-primary marker rows without writing', async () => {
  for (const markers of [
    [{ id: 'primary', environment: 'live' }],
    [{ id: 'primary', environment: null }],
    [{ id: 'primary', environment: 'other' }],
    [{ id: 'other', environment: 'test' }],
    [{ id: 'primary', environment: 'test' }, { id: 'other', environment: 'test' }],
  ]) {
    const { client, state } = createMockClient({ markers })
    await assert.rejects(initializeWithMockClient(client), /marker|markers conflict/)
    assert.deepEqual(state.creates, [])
  }
})

test('rejects ambiguous Razorpay and legacy order history without writing', async () => {
  for (const history of [
    { attempts: [{ provider: 'razorpay', providerEnvironment: 'live' }] },
    { attempts: [{ provider: 'razorpay', providerEnvironment: null }] },
    { attempts: [{ provider: null, providerEnvironment: null }] },
    { razorpayEvents: [{ providerEnvironment: 'live' }] },
    { razorpayEvents: [{ providerEnvironment: 'unclassified' }] },
    { ordersWithPaymentState: 1 },
  ]) {
    const { client, state } = createMockClient(history)
    await assert.rejects(initializeWithMockClient(client), /Payment history is ambiguous/)
    assert.deepEqual(state.creates, [])
  }
})

test('accepts payment history explicitly classified as Test or mock', async () => {
  const { client, state } = createMockClient({
    attempts: [
      { provider: 'razorpay', providerEnvironment: 'test' },
      { provider: 'mock', providerEnvironment: null },
    ],
    razorpayEvents: [{ providerEnvironment: 'test' }],
  })

  assert.equal(await initializeWithMockClient(client), 'initialized')
  assert.deepEqual(state.creates, [{ id: 'primary', environment: 'test' }])
})

test('refuses Production, blank, and unknown Vercel environments before prompting or creating a client', async () => {
  for (const vercelEnvironment of ['production', 'production-preview', '', '   ']) {
    let clientCreated = false
    let confirmationCalls = 0
    const { confirm } = confirmationAnswers([STAGING_REFERENCE, INITIALIZE_CONFIRMATION])
    await assert.rejects(
      runStagingPaymentEnvironmentInitializer({
        rawUrl: DIRECT_URL,
        vercelEnvironment,
        confirm: async (...args) => {
          confirmationCalls += 1
          return confirm(...args)
        },
        createClient: async () => {
          clientCreated = true
          return createMockClient().client
        },
      }),
      /VERCEL_ENV/,
    )
    assert.equal(clientCreated, false)
    assert.equal(confirmationCalls, 0)
  }
})

test('requires exact project and action confirmations before creating a client', async () => {
  for (const answers of [
    ['wrong-project', INITIALIZE_CONFIRMATION],
    [STAGING_REFERENCE, 'wrong-action'],
  ]) {
    let clientCreated = false
    const { confirm, questions } = confirmationAnswers(answers)
    await assert.rejects(
      runStagingPaymentEnvironmentInitializer({
        rawUrl: DIRECT_URL,
        confirm,
        createClient: async () => {
          clientCreated = true
          return createMockClient().client
        },
      }),
      /confirmation did not match/,
    )
    assert.equal(clientCreated, false)
    assert.equal(questions.length, answers[0] === STAGING_REFERENCE ? 2 : 1)
  }
})

test('uses the validated DIRECT_URL datasource and disconnects after initialization', async () => {
  const { client, state } = createMockClient()
  const { confirm, questions } = confirmationAnswers([STAGING_REFERENCE, INITIALIZE_CONFIRMATION])
  let validatedProjectReference
  const result = await runStagingPaymentEnvironmentInitializer({
    rawUrl: POOLER_URL,
    vercelEnvironment: 'preview',
    confirm,
    createClient: async (databaseUrl) => {
      validatedProjectReference = resolveStagingDatabaseUrl(databaseUrl).projectReference
      return client
    },
  })

  assert.equal(result, 'initialized')
  assert.equal(validatedProjectReference, STAGING_REFERENCE)
  assert.deepEqual(questions.map(({ expected }) => expected), [STAGING_REFERENCE, INITIALIZE_CONFIRMATION])
  assert.deepEqual(state.creates, [{ id: 'primary', environment: 'test' }])
  assert.equal(state.disconnected, true)
})

test('a concurrent marker creation error never falls back to update or upsert', async () => {
  const { client, state } = createMockClient({ createError: new Error('synthetic unique conflict') })
  await assert.rejects(initializeWithMockClient(client), /synthetic unique conflict/)
  assert.equal(state.creates.length, 1)
  assert.deepEqual(state.markers, [])
  assert.equal(state.disconnected, true)
})

test('a transaction failure rolls back marker writes', async () => {
  const { client, state } = createMockClient({
    transactionError: new Error('synthetic commit failure'),
  })

  await assert.rejects(initializeWithMockClient(client), /synthetic commit failure/)
  assert.deepEqual(state.creates, [{ id: 'primary', environment: 'test' }])
  assert.deepEqual(state.markers, [])
  assert.equal(state.disconnected, true)
})
