import assert from 'node:assert/strict'
import test from 'node:test'
import { safeDashboardQueryErrorMetadata, safeErrorMetadata } from './safe-log-metadata.js'

test('Dashboard diagnostics include only allowlisted operation and safe error metadata', () => {
  const error = Object.assign(new Error('customer@example.test password=private token=secret SELECT * FROM orders'), {
    name: 'PrismaClientKnownRequestError',
    code: 'P2022',
    meta: { query: 'SELECT * FROM orders WHERE email = customer@example.test', token: 'secret' },
    stack: [
      'PrismaClientKnownRequestError: customer@example.test password=private',
      '    at query (server/controllers/admin-analytics.controller.js:401:12)',
      '    at internal (C:\\Users\\private\\node_modules\\@prisma\\client\\runtime\\library.js:100:20)',
    ].join('\n'),
  })

  const metadata = safeDashboardQueryErrorMetadata(error, {
    operation: 'dashboard.revenue.today',
    requestId: '4d13e9c2-6184-4af6-9aa9-968020f5f75a',
  })

  assert.deepEqual(metadata, {
    operation: 'dashboard.revenue.today',
    errorClass: 'PrismaClientKnownRequestError',
    prismaErrorCode: 'P2022',
    stackLocation: 'server/controllers/admin-analytics.controller.js:401:12',
    requestId: '4d13e9c2-6184-4af6-9aa9-968020f5f75a',
  })
  const serialized = JSON.stringify(metadata)
  for (const secret of ['customer@example.test', 'private', 'secret', 'SELECT', 'orders WHERE']) {
    assert.equal(serialized.includes(secret), false)
  }
})

test('Dashboard diagnostics replace unrecognized metadata with safe defaults', () => {
  const metadata = safeDashboardQueryErrorMetadata(Object.assign(new Error('Bearer leaked-token'), {
    name: 'SecretValueClass',
    code: 'P202x',
    stack: 'at query (C:\\secret\\dashboard@example.test.js:1:2)',
  }), {
    operation: 'dashboard.customer@example.test',
    requestId: 'Bearer private-token',
  })

  assert.deepEqual(metadata, {
    operation: 'unknown',
    errorClass: 'Error',
    requestId: 'unavailable',
  })
  assert.equal(JSON.stringify(metadata).includes('leaked-token'), false)
})

test('Dashboard diagnostics include stack locations only from approved relative source files', () => {
  const allowed = safeDashboardQueryErrorMetadata(Object.assign(new Error('query failed'), {
    stack: 'at query (server/controllers/admin-analytics.controller.js:401:12)',
  }), { operation: 'dashboard.orders.total' })
  assert.equal(allowed.stackLocation, 'server/controllers/admin-analytics.controller.js:401:12')

  const rejectedPaths = [
    'server/controllers/unknown.controller.js:1:2',
    '/var/task/server/controllers/admin-analytics.controller.js:1:2',
    'C:\\app\\server\\controllers\\admin-analytics.controller.js:1:2',
    'server/controllers/../admin-analytics.controller.js:1:2',
    'src/controllers/admin-analytics.controller.js:1:2',
  ]
  for (const path of rejectedPaths) {
    const metadata = safeDashboardQueryErrorMetadata(Object.assign(new Error('query failed'), {
      stack: `at query (${path})`,
    }), { operation: 'dashboard.orders.total' })
    assert.equal(Object.hasOwn(metadata, 'stackLocation'), false, path)
  }
})

test('safe error metadata retains only bounded error codes and HTTP statuses', () => {
  assert.deepEqual(safeErrorMetadata({
    code: 'P2002',
    status: 503,
    message: 'connection string contains credentials',
    stack: 'private stack',
    cause: 'provider request payload',
  }), {
    errorCode: 'P2002',
    status: 503,
  })
})

test('safe error metadata omits invalid codes, non-error values, and non-HTTP statuses', () => {
  assert.deepEqual(safeErrorMetadata({ code: 'token=private-value', status: 200 }), {})
  assert.deepEqual(safeErrorMetadata({ code: 'x'.repeat(81), status: 600 }), {})
  assert.deepEqual(safeErrorMetadata(null), {})
  assert.deepEqual(safeErrorMetadata('private exception text'), {})
})

test('Prisma diagnostics retain classified details but omit message, meta, and stack secrets', () => {
  const error = Object.assign(new Error('P2028 transaction timed out for customer@example.test, password=private'), {
    code: 'P2028',
    meta: {
      modelName: 'CartItem',
      timeout: 5000,
      target: ['cartId', 'email=private'],
      error: 'Transaction expired after 6000ms for customer@example.test',
      database_error: 'postgresql://user:private@db.example.test/store',
      customer: 'customer@example.test',
    },
    stack: [
      'PrismaClientKnownRequestError: private stack message',
      '    at callback (file:///var/task/server/controllers/order.controller.js:1028:10)',
      '    at Proxy._transactionWithCallback (file:///var/task/node_modules/@prisma/client/runtime/library.js:100:20)',
      '    at internal (node:internal/process/task_queues:95:5)',
    ].join('\n'),
  })

  const metadata = safeErrorMetadata(error, {
    operation: 'checkout.cart.read',
    requestId: '4d13e9c2-6184-4af6-9aa9-968020f5f75a',
  })

  assert.deepEqual(metadata, {
    errorCode: 'P2028',
    safeMessage: 'Interactive transaction timed out or expired.',
    prismaMeta: {
      modelName: 'CartItem',
      timeout: 5000,
      target: ['cartId'],
      errorCategory: 'timeout',
    },
    stackLocation: [
      'server/controllers/order.controller.js:1028:10',
      'node_modules/@prisma/client/runtime/library.js:100:20',
    ],
    operation: 'checkout.cart.read',
    requestId: '4d13e9c2-6184-4af6-9aa9-968020f5f75a',
  })

  const serialized = JSON.stringify(metadata)
  for (const secret of ['customer@example.test', 'private', 'db.example.test', 'postgresql://']) {
    assert.equal(serialized.includes(secret), false)
  }
})

test('safe error metadata includes only allowlisted cart stage durations', () => {
  const error = Object.assign(new Error('Interactive transaction timed out.'), { code: 'P2028', stack: '' })
  assert.deepEqual(safeErrorMetadata(error, {
    transactionTiming: {
      durationMs: 5_012,
      stages: [
        { name: 'cart.user-lock', durationMs: 10 },
        { name: 'cart.user@example.test', durationMs: 500 },
        { name: 'cart.product-lookup', durationMs: 'private' },
      ],
    },
  }), {
    errorCode: 'P2028',
    safeMessage: 'Interactive transaction timed out or expired.',
    prismaMeta: {},
    stackLocation: [],
    transactionDurationMs: 5_012,
    transactionStages: [{ name: 'cart.user-lock', durationMs: 10 }],
  })
})

test('Prisma initialization diagnostics classify connection errors and validate context', () => {
  const error = Object.assign(new Error('Could not reach host db.private.example:5432'), {
    name: 'PrismaClientInitializationError',
    errorCode: 'P1001',
    meta: { database_error: 'connection refused at db.private.example', host: 'db.private.example' },
    stack: 'PrismaClientInitializationError: private host\n    at connect (C:\\app\\server\\db.js:14:2)',
  })

  assert.deepEqual(safeErrorMetadata(error, {
    operation: 'GET /api/health',
    requestId: 'request_123',
  }), {
    errorCode: 'P1001',
    safeMessage: 'Database server connection failed.',
    prismaMeta: { errorCategory: 'connection' },
    stackLocation: ['server/db.js:14:2'],
    operation: 'GET /api/health',
    requestId: 'request_123',
  })
})
