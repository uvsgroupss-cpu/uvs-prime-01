import assert from 'node:assert/strict'
import test from 'node:test'
import { buildSafeRazorpayStartupDiagnostic, ConfigurationError, loadConfig } from './config.js'

const developmentConfig = {
  NODE_ENV: 'development',
  AUTH_JWT_SECRET: 'development-auth-secret-at-least-32-bytes',
  PAYMENT_MODE: 'mock',
  SHIPPING_MODE: 'mock',
  EMAIL_MODE: 'mock',
}

const productionFrontend = { FRONTEND_URL: 'https://store.example.test' }

const validRazorpay = {
  PAYMENT_MODE: 'razorpay',
  RAZORPAY_ENV: 'test',
  RAZORPAY_CAPTURE_MODE: 'automatic',
  RAZORPAY_TEST_KEY_ID: 'rzp_test_fixture',
  RAZORPAY_TEST_KEY_SECRET: 'test-key-secret',
  RAZORPAY_TEST_WEBHOOK_SECRET: 'test-webhook-secret',
}

function productionRazorpayConfig(overrides = {}) {
  return {
    NODE_ENV: 'production',
    VERCEL_ENV: 'production',
    UVS_PROCESS_ROLE: 'api',
    DATABASE_URL: 'postgresql://db.example.test:5432/uvs',
    FRONTEND_URL: productionFrontend.FRONTEND_URL,
    AUTH_JWT_SECRET: 'a'.repeat(32),
    PAYMENT_MODE: 'razorpay',
    RAZORPAY_ENV: 'live',
    RAZORPAY_CAPTURE_MODE: 'automatic',
    RAZORPAY_LIVE_KEY_ID: 'rzp_live_fixture',
    RAZORPAY_LIVE_KEY_SECRET: 'live-key-secret',
    RAZORPAY_LIVE_WEBHOOK_SECRET: 'live-webhook-secret',
    ...overrides,
  }
}

const validShiprocket = {
  SHIPPING_MODE: 'shiprocket',
  SHIPROCKET_TOKEN: 'shiprocket-token',
  SHIPROCKET_PICKUP_LOCATION: 'UVS Prime warehouse',
  SHIPROCKET_PICKUP_PINCODE: '560001',
  SHIPROCKET_WEBHOOK_TOKEN: 'shiprocket-webhook-token',
}

test('safe Razorpay startup diagnostic reports booleans and fixed reasons only', () => {
  const sensitiveEnvironmentValue = 'razorpay-environment-sentinel'
  const diagnostic = buildSafeRazorpayStartupDiagnostic({
    NODE_ENV: 'production',
    VERCEL_ENV: 'preview',
    RAZORPAY_ENV: sensitiveEnvironmentValue,
    AUTH_JWT_SECRET: 'auth-secret-sentinel',
    DATABASE_URL: 'database-url-sentinel',
    RAZORPAY_TEST_KEY_SECRET: 'razorpay-secret-sentinel',
  }, [
    { field: 'RAZORPAY_ENV', message: 'must be test or live.' },
    { field: 'RAZORPAY_ENV', message: sensitiveEnvironmentValue },
    { field: 'AUTH_JWT_SECRET', message: 'auth-secret-sentinel' },
  ])

  assert.deepEqual(diagnostic, {
    razorpayEnvExists: true,
    razorpayEnvEmptyOrWhitespaceOnly: false,
    razorpayEnvRecognizedAsTest: false,
    vercelEnvIsPreview: true,
    nodeEnvIsProduction: true,
    resolvedPaymentEnvironmentMatchesExpectedPreviewTest: false,
    failingConfiguration: [
      { field: 'RAZORPAY_ENV', reason: 'invalid_environment' },
      { field: 'RAZORPAY_ENV', reason: 'validation_failed' },
    ],
  })

  const normalizedTest = buildSafeRazorpayStartupDiagnostic({
    NODE_ENV: 'production',
    VERCEL_ENV: 'preview',
    RAZORPAY_ENV: ' test ',
  }, [])
  assert.equal(normalizedTest.razorpayEnvRecognizedAsTest, true)
  assert.equal(normalizedTest.resolvedPaymentEnvironmentMatchesExpectedPreviewTest, true)
  assert.equal(JSON.stringify(normalizedTest).includes('test'), false)

  const serialized = JSON.stringify(diagnostic)
  for (const sensitiveValue of [
    sensitiveEnvironmentValue,
    'auth-secret-sentinel',
    'database-url-sentinel',
    'razorpay-secret-sentinel',
  ]) {
    assert.equal(serialized.includes(sensitiveValue), false)
  }
})

test('safe Razorpay startup diagnostic distinguishes missing and blank variables', () => {
  const missing = buildSafeRazorpayStartupDiagnostic({
    NODE_ENV: 'production',
    VERCEL_ENV: 'preview',
  }, [{ field: 'RAZORPAY_ENV', message: 'is required when PAYMENT_MODE=razorpay.' }])
  const blank = buildSafeRazorpayStartupDiagnostic({
    NODE_ENV: 'production',
    VERCEL_ENV: 'preview',
    RAZORPAY_ENV: ' \t ',
  }, [{ field: 'RAZORPAY_ENV', message: 'is required when PAYMENT_MODE=razorpay.' }])

  assert.equal(missing.razorpayEnvExists, false)
  assert.equal(missing.razorpayEnvEmptyOrWhitespaceOnly, false)
  assert.equal(blank.razorpayEnvExists, true)
  assert.equal(blank.razorpayEnvEmptyOrWhitespaceOnly, true)
  assert.equal(blank.failingConfiguration[0].reason, 'required')
})

test('development mock configuration loads without provider credentials or a database', () => {
  const config = loadConfig({ ...developmentConfig, EMAIL_MODE: 'MOCK' })
  assert.equal(config.app.nodeEnv, 'development')
  assert.equal(config.app.port, 4001)
  assert.equal(config.app.processRole, 'api')
  assert.equal(config.app.backgroundJobsEnabled, false)
  assert.deepEqual(config.app.frontendUrls, ['http://localhost:5173'])
  assert.equal(config.database.configured, false)
  assert.equal(config.database.requiredForServerStartup, false)
  assert.equal(config.database.requiredForDatabaseBackedApi, true)
  assert.equal(config.database.requiredForPrismaCli, true)
  assert.equal(config.razorpay.mode, 'mock')
  assert.equal(config.shiprocket.mode, 'mock')
  assert.equal(config.email.mode, 'mock')
  assert.equal(config.media.provider, 'local')
  assert.equal(config.media.localFallback, true)
  assert.equal(config.media.uploadAvailable, true)
})

test('a short initial admin setup key disables setup without blocking API configuration', () => {
  const config = loadConfig({
    ...developmentConfig,
    ADMIN_INITIAL_SETUP_KEY: 'too-short',
  })

  assert.equal(config.app.processRole, 'api')
  assert.equal(config.auth.initialAdminSetupKey, undefined)
  assert.equal(config.auth.initialAdminSetupKeyInvalid, true)
})

test('a valid initial admin setup key remains available', () => {
  const setupKey = 'a'.repeat(32)
  const config = loadConfig({
    ...developmentConfig,
    ADMIN_INITIAL_SETUP_KEY: setupKey,
  })

  assert.equal(config.auth.initialAdminSetupKey, setupKey)
  assert.equal(config.auth.initialAdminSetupKeyInvalid, false)
})

test('production requires explicit separate API and worker roles', () => {
  for (const [processRole, schedulerEnabled] of [
    ['api', false],
    ['worker', true],
  ]) {
    const config = loadConfig({
      NODE_ENV: 'production',
      ...productionFrontend,
      PAYMENT_MODE: 'mock',
      UVS_PROCESS_ROLE: processRole,
      DATABASE_URL: 'postgresql://localhost:5432/uvs_prime',
      ...(processRole === 'api' ? { AUTH_JWT_SECRET: 'a'.repeat(32) } : {}),
    })
    assert.equal(config.app.processRole, processRole)
    assert.equal(config.app.backgroundJobsEnabled, schedulerEnabled)
    assert.equal(config.database.requiredForServerStartup, true)
  }

  assert.throws(
    () => loadConfig({ NODE_ENV: 'production', PAYMENT_MODE: 'mock' }),
    (error) => error instanceof ConfigurationError
      && error.issues.some(({ field }) => field === 'UVS_PROCESS_ROLE'),
  )
  assert.throws(
    () => loadConfig({
      NODE_ENV: 'production',
      PAYMENT_MODE: 'mock',
      UVS_PROCESS_ROLE: 'api',
      BACKGROUND_JOBS_ENABLED: 'true',
    }),
    (error) => error instanceof ConfigurationError
      && error.issues.some(({ field }) => field === 'BACKGROUND_JOBS_ENABLED'),
  )
  assert.throws(
    () => loadConfig({
      NODE_ENV: 'production',
      PAYMENT_MODE: 'mock',
      UVS_PROCESS_ROLE: 'unknown',
    }),
    (error) => error instanceof ConfigurationError
      && error.issues.some(({ field }) => field === 'UVS_PROCESS_ROLE'),
  )
  assert.throws(
    () => loadConfig({
      NODE_ENV: 'production',
      PAYMENT_MODE: 'mock',
      UVS_PROCESS_ROLE: 'combined',
      DATABASE_URL: 'postgresql://localhost:5432/uvs_prime',
      AUTH_JWT_SECRET: 'a'.repeat(32),
    }),
    (error) => error instanceof ConfigurationError
      && error.issues.some(({ field }) => field === 'UVS_PROCESS_ROLE'),
  )
})

test('development keeps API-only default and supports the legacy combined opt-in', () => {
  const api = loadConfig({ ...developmentConfig })
  assert.equal(api.app.processRole, 'api')
  assert.equal(api.app.backgroundJobsEnabled, false)

  const combined = loadConfig({ ...developmentConfig, BACKGROUND_JOBS_ENABLED: 'true' })
  assert.equal(combined.app.processRole, 'combined')
  assert.equal(combined.app.backgroundJobsEnabled, true)

  assert.throws(
    () => loadConfig({ ...developmentConfig, UVS_PROCESS_ROLE: 'api', BACKGROUND_JOBS_ENABLED: 'true' }),
    (error) => error instanceof ConfigurationError
      && error.issues.some(({ field }) => field === 'BACKGROUND_JOBS_ENABLED'),
  )
  assert.throws(
    () => loadConfig({ ...developmentConfig, BACKGROUND_JOBS_ENABLED: 'sometimes' }),
    (error) => error instanceof ConfigurationError
      && error.issues.some(({ field }) => field === 'BACKGROUND_JOBS_ENABLED'),
  )
})

test('API roles require a session signing key in every environment', () => {
  for (const processRole of ['api', 'combined']) {
    const env = { ...developmentConfig, UVS_PROCESS_ROLE: processRole }
    delete env.AUTH_JWT_SECRET
    assert.throws(
      () => loadConfig(env),
      (error) => error instanceof ConfigurationError
        && error.issues.some(({ field, message }) => (
          field === 'AUTH_JWT_SECRET' && message === 'is required for API authentication.'
        )),
    )
  }

  const workerEnv = { ...developmentConfig, UVS_PROCESS_ROLE: 'worker' }
  delete workerEnv.AUTH_JWT_SECRET
  assert.equal(loadConfig(workerEnv).auth.jwtSecret, undefined)
})

test('payment mode must be explicitly configured and supports only the existing modes', () => {
  for (const paymentMode of [undefined, '']) {
    const env = { ...developmentConfig }
    if (paymentMode === undefined) delete env.PAYMENT_MODE
    else env.PAYMENT_MODE = paymentMode
    assert.throws(
      () => loadConfig(env),
      (error) => error instanceof ConfigurationError
        && error.issues.some(({ field }) => field === 'PAYMENT_MODE'),
    )
  }

  assert.throws(
    () => loadConfig({ ...developmentConfig, PAYMENT_MODE: 'unsupported' }),
    (error) => error instanceof ConfigurationError
      && error.issues.some(({ field }) => field === 'PAYMENT_MODE'),
  )

  assert.equal(loadConfig({ ...developmentConfig, PAYMENT_MODE: 'mock' }).razorpay.mode, 'mock')
  assert.equal(loadConfig({ ...developmentConfig, ...validRazorpay }).razorpay.mode, 'razorpay')
})

test('production Worker requires a valid shared payment mode but not Razorpay credentials', () => {
  const workerBase = {
    NODE_ENV: 'production',
    UVS_PROCESS_ROLE: 'worker',
    DATABASE_URL: 'postgresql://localhost:5432/uvs_prime',
  }
  const config = loadConfig({ ...workerBase, PAYMENT_MODE: 'razorpay' })
  assert.equal(config.razorpay.mode, 'razorpay')
  assert.equal(config.razorpay.environment, undefined)
  assert.equal(config.razorpay.credentials.test.keySecret, undefined)

  for (const paymentMode of [undefined, '', 'unsupported']) {
    const env = { ...workerBase }
    if (paymentMode !== undefined) env.PAYMENT_MODE = paymentMode
    else delete env.PAYMENT_MODE
    assert.throws(
      () => loadConfig(env),
      (error) => error instanceof ConfigurationError
        && error.issues.some(({ field }) => field === 'PAYMENT_MODE'),
    )
  }
})

test('production API requires database and auth configuration; worker requires its database', () => {
  assert.throws(
    () => loadConfig({ NODE_ENV: 'production', PAYMENT_MODE: 'mock', UVS_PROCESS_ROLE: 'api' }),
    (error) => error instanceof ConfigurationError
      && error.issues.some(({ field }) => field === 'DATABASE_URL')
      && error.issues.some(({ field }) => field === 'AUTH_JWT_SECRET'),
  )

  assert.throws(
    () => loadConfig({ NODE_ENV: 'production', PAYMENT_MODE: 'mock', UVS_PROCESS_ROLE: 'worker' }),
    (error) => error instanceof ConfigurationError
      && error.issues.some(({ field }) => field === 'DATABASE_URL'),
  )

  assert.throws(
    () => loadConfig({
      UVS_PROCESS_ROLE: 'api',
      NODE_ENV: 'production',
      PAYMENT_MODE: 'mock',
      DATABASE_URL: 'postgresql://uvs-user:fake-password@localhost:5432/uvs_prime',
    }),
    (error) => error instanceof ConfigurationError
      && error.issues.some(({ field }) => field === 'AUTH_JWT_SECRET')
      && !error.issues.some(({ field }) => field === 'DATABASE_URL'),
  )
  const config = loadConfig({
    UVS_PROCESS_ROLE: 'api',
    NODE_ENV: 'production',
    ...productionFrontend,
    PAYMENT_MODE: 'mock',
    AUTH_JWT_SECRET: 'a'.repeat(32),
    DATABASE_URL: 'postgresql://uvs-user:fake-password@localhost:5432/uvs_prime',
  })
  assert.equal(config.database.configured, true)
})

test('production Worker accepts its database without API-only authentication configuration', () => {
  const config = loadConfig({
    UVS_PROCESS_ROLE: 'worker',
    NODE_ENV: 'production',
    PAYMENT_MODE: 'mock',
    DATABASE_URL: 'postgresql://localhost:5432/uvs_prime',
  })
  assert.equal(config.database.configured, true)
  assert.equal(config.auth.jwtSecret, undefined)
})

test('server startup requires an explicit valid NODE_ENV while config retains development defaults', () => {
  assert.equal(loadConfig(developmentConfig).app.nodeEnv, 'development')
  assert.equal(loadConfig(developmentConfig, { requireExplicitNodeEnv: true }).app.nodeEnv, 'development')

  assert.throws(
    () => loadConfig({ PAYMENT_MODE: 'mock' }, { requireExplicitNodeEnv: true }),
    (error) => error instanceof ConfigurationError
      && error.issues.some(({ field }) => field === 'NODE_ENV'),
  )
  assert.throws(
    () => loadConfig({ NODE_ENV: 'prod', PAYMENT_MODE: 'mock' }, { requireExplicitNodeEnv: true }),
    (error) => error instanceof ConfigurationError
      && error.issues.some(({ field }) => field === 'NODE_ENV'),
  )
})

test('production frontend origins are explicit HTTPS origins while development keeps HTTP support', () => {
  const productionConfig = {
    NODE_ENV: 'production',
    UVS_PROCESS_ROLE: 'api',
    PAYMENT_MODE: 'mock',
    DATABASE_URL: 'postgresql://localhost:5432/uvs_prime',
    AUTH_JWT_SECRET: 'a'.repeat(32),
  }
  const config = loadConfig({
    ...productionConfig,
    FRONTEND_URL: 'https://store.example.test/,https://admin.example.test',
  })
  assert.deepEqual(config.app.frontendUrls, [
    'https://store.example.test',
    'https://admin.example.test',
  ])

  for (const frontendUrl of [undefined, 'http://store.example.test', 'https://store.example.test/path']) {
    assert.throws(
      () => loadConfig({ ...productionConfig, ...(frontendUrl ? { FRONTEND_URL: frontendUrl } : {}) }),
      (error) => error instanceof ConfigurationError
        && error.issues.some(({ field }) => field === 'FRONTEND_URL'),
    )
  }

  assert.deepEqual(
    loadConfig({ ...developmentConfig, FRONTEND_URL: 'http://localhost:5173' }).app.frontendUrls,
    ['http://localhost:5173'],
  )
})

test('URLs, ports, and limits are validated without echoing supplied values', () => {
  const secretValue = 'do-not-echo-this-value'
  assert.throws(
    () => loadConfig({
      ...developmentConfig,
      PORT: '70000',
      FRONTEND_URL: 'not-a-url',
      DATABASE_URL: 'postgresql://db.example.test',
      MEDIA_MAX_IMAGE_BYTES: 'not-a-number',
      SUPABASE_SERVICE_ROLE_KEY: secretValue,
    }),
    (error) => {
      assert.ok(error instanceof ConfigurationError)
      const fields = error.issues.map(({ field }) => field)
      assert.ok(fields.includes('PORT'))
      assert.ok(fields.includes('FRONTEND_URL'))
      assert.ok(fields.includes('DATABASE_URL'))
      assert.ok(fields.includes('MEDIA_MAX_IMAGE_BYTES'))
      assert.ok(!error.message.includes(secretValue))
      assert.ok(!JSON.stringify(error.issues).includes(secretValue))
      return true
    },
  )
  assert.equal(loadConfig({ ...developmentConfig, COD_ENABLED: 'yes' }).app.codEnabled, true)
  assert.equal(loadConfig({ ...developmentConfig, COD_ENABLED: 'false' }).app.codEnabled, false)
})

test('PostgreSQL connection URLs allow credentials while provider URLs do not', () => {
  const config = loadConfig({
    ...developmentConfig,
    DATABASE_URL: 'postgresql://uvs-user:fake-password@localhost:5432/uvs_prime?schema=public',
    DIRECT_URL: 'postgresql://uvs-user:fake-password@localhost:5432/uvs_prime?schema=public',
  })
  assert.equal(config.database.configured, true)

  const providerPassword = 'do-not-echo-provider-password'
  const localFallback = loadConfig({
    ...developmentConfig,
    SUPABASE_URL: `https://user:${providerPassword}@project.supabase.co`,
    SUPABASE_SERVICE_ROLE_KEY: 'server-only-key',
    SUPABASE_MEDIA_BUCKET: 'product-media',
  })
  assert.equal(localFallback.media.provider, 'local')
  assert.equal(localFallback.media.localFallback, true)
  assert.equal(localFallback.media.supabaseUrl, undefined)
  assert.ok(!JSON.stringify(localFallback.media).includes(providerPassword))
})

test('Razorpay credentials are required only when Razorpay is selected and match runtime environment', () => {
  const config = loadConfig({ ...developmentConfig, ...validRazorpay })
  assert.equal(config.razorpay.environment, 'test')
  assert.equal(config.razorpay.captureMode, 'automatic')
  assert.equal(config.razorpay.orderExpirySeconds, 1800)

  assert.throws(
    () => loadConfig({
      NODE_ENV: 'production',
      UVS_PROCESS_ROLE: 'api',
      AUTH_JWT_SECRET: 'a'.repeat(32),
      PAYMENT_MODE: 'razorpay',
      RAZORPAY_ENV: 'live',
      RAZORPAY_CAPTURE_MODE: 'manual',
    }),
    (error) => error instanceof ConfigurationError
      && error.issues.some(({ field }) => field === 'RAZORPAY_LIVE_KEY_SECRET')
      && error.issues.some(({ field }) => field === 'RAZORPAY_LIVE_WEBHOOK_SECRET'),
  )
  assert.throws(
    () => loadConfig({
      NODE_ENV: 'production',
      UVS_PROCESS_ROLE: 'api',
      AUTH_JWT_SECRET: 'a'.repeat(32),
      PAYMENT_MODE: 'razorpay',
      RAZORPAY_ENV: 'test',
      RAZORPAY_CAPTURE_MODE: 'automatic',
      RAZORPAY_TEST_KEY_ID: 'rzp_test_fixture',
      RAZORPAY_TEST_KEY_SECRET: 'test-key-secret',
      RAZORPAY_TEST_WEBHOOK_SECRET: 'test-webhook-secret',
    }),
    (error) => error instanceof ConfigurationError
      && error.issues.some(({ field }) => field === 'RAZORPAY_ENV'),
  )
  assert.throws(
    () => loadConfig({
      ...developmentConfig,
      ...validRazorpay,
      RAZORPAY_TEST_WEBHOOK_SECRET: 'https://uvsprime.in/api/webhooks/razorpay',
    }),
    (error) => error instanceof ConfigurationError
      && error.issues.some(({ field, message }) => field === 'RAZORPAY_TEST_WEBHOOK_SECRET'
        && message.includes('signing secret')),
  )
  assert.doesNotThrow(() => loadConfig({ ...developmentConfig, PAYMENT_MODE: 'mock' }))
})

test('Vercel Preview uses Test Mode with production NODE_ENV and rejects Live credentials', () => {
  const config = loadConfig(productionRazorpayConfig({
    VERCEL_ENV: 'preview',
    ...validRazorpay,
    RAZORPAY_LIVE_KEY_ID: undefined,
    RAZORPAY_LIVE_KEY_SECRET: undefined,
    RAZORPAY_LIVE_WEBHOOK_SECRET: undefined,
  }))
  assert.equal(config.razorpay.environment, 'test')

  assert.throws(
    () => loadConfig({
      ...developmentConfig,
      ...validRazorpay,
      RAZORPAY_TEST_KEY_ID: 'rzp_live_wrong_environment',
    }),
    (error) => error instanceof ConfigurationError
      && error.issues.some(({ field }) => field === 'RAZORPAY_TEST_KEY_ID'),
  )

  assert.throws(
    () => loadConfig(productionRazorpayConfig({
      VERCEL_ENV: 'preview',
      RAZORPAY_ENV: 'live',
      RAZORPAY_LIVE_KEY_ID: 'rzp_live_fixture',
      RAZORPAY_LIVE_KEY_SECRET: 'live-key-secret',
      RAZORPAY_LIVE_WEBHOOK_SECRET: 'live-webhook-secret',
    })),
    (error) => error instanceof ConfigurationError
      && error.issues.some(({ field }) => field === 'RAZORPAY_ENV')
      && error.issues.some(({ field }) => field === 'RAZORPAY_LIVE_KEY_ID'),
  )

  assert.throws(
    () => loadConfig(productionRazorpayConfig({
      VERCEL_ENV: 'preview',
      PAYMENT_MODE: 'mock',
      RAZORPAY_LIVE_KEY_ID: 'rzp_live_fixture',
    })),
    (error) => error instanceof ConfigurationError
      && error.issues.some(({ field }) => field === 'RAZORPAY_LIVE_KEY_ID'),
  )
})

test('Vercel Production requires Live Mode and rejects mock, Test, and legacy credentials', () => {
  assert.equal(loadConfig(productionRazorpayConfig()).razorpay.environment, 'live')

  for (const overrides of [
    { RAZORPAY_ENV: 'test', RAZORPAY_TEST_KEY_ID: 'rzp_test_fixture' },
    { RAZORPAY_KEY_ID: 'legacy-key-id' },
    { PAYMENT_MODE: 'mock' },
    { PAYMENT_MODE: 'mock', RAZORPAY_TEST_KEY_ID: 'rzp_test_fixture' },
    { PAYMENT_MODE: 'mock', RAZORPAY_KEY_ID: 'legacy-key-id' },
    { SHIPPING_MODE: 'mock' },
    { ALLOW_PREVIEW_MOCK_SHIPPING: 'true' },
    { NODE_ENV: 'staging', RAZORPAY_ENV: 'test', RAZORPAY_TEST_KEY_ID: 'rzp_test_fixture' },
  ]) {
    assert.throws(
      () => loadConfig(productionRazorpayConfig(overrides)),
      (error) => error instanceof ConfigurationError,
    )
  }
})

test('Vercel Preview requires ALLOW_PREVIEW_MOCK_SHIPPING=true when SHIPPING_MODE=mock is set', () => {
  const previewBase = {
    VERCEL_ENV: 'preview',
    ...validRazorpay,
    RAZORPAY_LIVE_KEY_ID: undefined,
    RAZORPAY_LIVE_KEY_SECRET: undefined,
    RAZORPAY_LIVE_WEBHOOK_SECRET: undefined,
  }
  assert.throws(
    () => loadConfig(productionRazorpayConfig({ ...previewBase, SHIPPING_MODE: 'mock' })),
    (error) => error instanceof ConfigurationError
      && error.issues.some(({ field }) => field === 'ALLOW_PREVIEW_MOCK_SHIPPING'),
  )
  assert.doesNotThrow(() => loadConfig(productionRazorpayConfig({
    ...previewBase,
    SHIPPING_MODE: 'mock',
    ALLOW_PREVIEW_MOCK_SHIPPING: 'true',
  })))
})

test('RATE_LIMIT_STORE=redis validates REST/TLS URLs and token without leaking secrets', () => {
  assert.equal(loadConfig(developmentConfig).rateLimit.storeMode, 'memory')
  assert.throws(
    () => loadConfig(productionRazorpayConfig({ RATE_LIMIT_STORE: 'redis' })),
    (error) => error instanceof ConfigurationError
      && error.issues.some(({ field }) => field === 'RATE_LIMIT_REDIS_URL'),
  )
  assert.throws(
    () => loadConfig(productionRazorpayConfig({
      RATE_LIMIT_STORE: 'redis',
      RATE_LIMIT_REDIS_URL: 'https://redis.example.test',
    })),
    (error) => error instanceof ConfigurationError
      && error.issues.some(({ field }) => field === 'RATE_LIMIT_REDIS_TOKEN'),
  )
  assert.throws(
    () => loadConfig(productionRazorpayConfig({
      RATE_LIMIT_STORE: 'redis',
      RATE_LIMIT_REDIS_URL: 'http://redis.example.test',
      RATE_LIMIT_REDIS_TOKEN: 'secret-token-sentinel',
    })),
    (error) => error instanceof ConfigurationError
      && !error.message.includes('secret-token-sentinel'),
  )
  assert.throws(
    () => loadConfig(productionRazorpayConfig({
      RATE_LIMIT_STORE: 'redis',
      RATE_LIMIT_REDIS_URL: 'https://user:pass@redis.example.test',
      RATE_LIMIT_REDIS_TOKEN: 'secret-token-sentinel',
    })),
    (error) => error instanceof ConfigurationError
      && error.issues.some(({ field }) => field === 'RATE_LIMIT_REDIS_URL')
      && !error.message.includes('pass'),
  )
  const validRest = loadConfig(productionRazorpayConfig({
    RATE_LIMIT_STORE: 'redis',
    RATE_LIMIT_REDIS_URL: 'https://upstash.example.test',
    RATE_LIMIT_REDIS_TOKEN: 'synthetic-token',
  }))
  assert.equal(validRest.rateLimit.storeMode, 'redis')
  assert.doesNotThrow(() => loadConfig({
    NODE_ENV: 'production',
    VERCEL_ENV: 'production',
    UVS_PROCESS_ROLE: 'worker',
    DATABASE_URL: 'postgresql://db.example.test:5432/uvs',
    PAYMENT_MODE: 'razorpay',
    RATE_LIMIT_STORE: 'redis',
  }))
})

test('unknown and contradictory Vercel environments fail closed', () => {
  for (const env of [
    { ...developmentConfig, VERCEL_ENV: 'preview-deploy' },
    { ...developmentConfig, NODE_ENV: 'production', VERCEL_ENV: 'development' },
    { ...developmentConfig, NODE_ENV: 'staging', VERCEL_ENV: 'production' },
  ]) {
    assert.throws(
      () => loadConfig(env),
      (error) => error instanceof ConfigurationError,
    )
  }
})

test('Razorpay expiry preserves runtime defaults and clamps to the supported range', () => {
  const configForExpiry = (value) => loadConfig({
    ...developmentConfig,
    ...validRazorpay,
    RAZORPAY_ORDER_EXPIRY_SECONDS: value,
  }).razorpay.orderExpirySeconds

  assert.equal(loadConfig({ ...developmentConfig, ...validRazorpay }).razorpay.orderExpirySeconds, 1800)
  assert.equal(configForExpiry('invalid'), 1800)
  assert.equal(configForExpiry('0'), 1800)
  assert.equal(configForExpiry('-10'), 900)
  assert.equal(configForExpiry('7200'), 3600)
})

test('Shiprocket credentials and webhook configuration are conditional on selected shipping mode', () => {
  const config = loadConfig({
    ...developmentConfig,
    ...validShiprocket,
    SHIPROCKET_API_URL: 'https://shipping.example.test/v1///',
    MOCK_SHIPPING_UNSERVICEABLE_PINCODES: '123456, 654321',
  })
  assert.equal(config.shiprocket.mode, 'shiprocket')
  assert.equal(config.shiprocket.apiUrl, 'https://shipping.example.test/v1')
  assert.equal(config.shiprocket.timeoutMs, 15_000)
  assert.equal(config.shiprocket.pickupPincode, '560001')
  assert.deepEqual(config.shiprocket.mockUnserviceablePincodes, ['123456', '654321'])
  assert.equal(config.shiprocket.defaultWeightKg, 0.5)
  assert.equal(config.shiprocket.packageLengthCm, 20)

  assert.throws(
    () => loadConfig({ ...developmentConfig, SHIPPING_MODE: 'shiprocket' }),
    (error) => error instanceof ConfigurationError
      && error.issues.some(({ field }) => field === 'SHIPROCKET_TOKEN')
      && error.issues.some(({ field }) => field === 'SHIPROCKET_PICKUP_LOCATION')
      && error.issues.some(({ field }) => field === 'SHIPROCKET_PICKUP_PINCODE')
      && error.issues.some(({ field }) => field === 'SHIPROCKET_WEBHOOK_TOKEN'),
  )
  assert.throws(
    () => loadConfig({
      ...developmentConfig,
      ...validShiprocket,
      SHIPROCKET_TOKEN: 'never-show-this-shiprocket-token',
      SHIPROCKET_PICKUP_PINCODE: '123',
    }),
    (error) => error instanceof ConfigurationError
      && error.issues.some(({ field }) => field === 'SHIPROCKET_PICKUP_PINCODE')
      && !error.message.includes('never-show-this-shiprocket-token')
      && !JSON.stringify(error.issues).includes('never-show-this-shiprocket-token'),
  )
  const workerShiprocket = loadConfig({
    ...developmentConfig,
    UVS_PROCESS_ROLE: 'worker',
    SHIPPING_MODE: 'shiprocket',
    SHIPROCKET_TOKEN: 'worker-shipment-token',
    SHIPROCKET_PICKUP_LOCATION: 'UVS Prime warehouse',
    SHIPROCKET_PICKUP_PINCODE: '560001',
  })
  assert.equal(workerShiprocket.shiprocket.mode, 'shiprocket')
  assert.equal(workerShiprocket.shiprocket.webhookToken, undefined)

  assert.throws(
    () => loadConfig({
      ...developmentConfig,
      SHIPPING_MODE: 'shiprocket',
      SHIPROCKET_TOKEN: 'api-shipment-token',
      SHIPROCKET_PICKUP_LOCATION: 'UVS Prime warehouse',
      SHIPROCKET_PICKUP_PINCODE: '560001',
    }),
    (error) => error instanceof ConfigurationError
      && error.issues.some(({ field }) => field === 'SHIPROCKET_WEBHOOK_TOKEN'),
  )
  assert.throws(
    () => loadConfig({ ...developmentConfig, MOCK_SHIPPING_UNSERVICEABLE_PINCODES: 'abc' }),
    (error) => error instanceof ConfigurationError
      && error.issues.some(({ field }) => field === 'MOCK_SHIPPING_UNSERVICEABLE_PINCODES'),
  )
})

test('inactive mock PIN settings are ignored in Shiprocket mode, while live requirements remain enforced', () => {
  const configuredShiprocket = loadConfig({
    ...developmentConfig,
    ...validShiprocket,
    MOCK_SHIPPING_UNSERVICEABLE_PINCODES: 'not-a-pin',
  })
  assert.equal(configuredShiprocket.shiprocket.mode, 'shiprocket')

  assert.throws(
    () => loadConfig({
      ...developmentConfig,
      UVS_PROCESS_ROLE: 'worker',
      SHIPPING_MODE: 'shiprocket',
      MOCK_SHIPPING_UNSERVICEABLE_PINCODES: 'not-a-pin',
    }),
    (error) => error instanceof ConfigurationError
      && error.issues.some(({ field }) => field === 'SHIPROCKET_TOKEN')
      && error.issues.some(({ field }) => field === 'SHIPROCKET_PICKUP_LOCATION')
      && error.issues.some(({ field }) => field === 'SHIPROCKET_PICKUP_PINCODE')
      && !error.issues.some(({ field }) => field === 'SHIPROCKET_WEBHOOK_TOKEN')
      && !error.issues.some(({ field }) => field === 'MOCK_SHIPPING_UNSERVICEABLE_PINCODES'),
  )
})

test('production SMTP delivery requires valid SMTP credentials and a sender only when selected', () => {
  assert.doesNotThrow(() => loadConfig({
    NODE_ENV: 'production',
    ...productionFrontend,
    UVS_PROCESS_ROLE: 'api',
    PAYMENT_MODE: 'mock',
    DATABASE_URL: 'postgresql://localhost:5432/uvs_prime',
    AUTH_JWT_SECRET: 'a'.repeat(32),
    EMAIL_MODE: 'mock',
  }))
  const config = loadConfig({
    NODE_ENV: 'production',
    ...productionFrontend,
    UVS_PROCESS_ROLE: 'api',
    PAYMENT_MODE: 'mock',
    DATABASE_URL: 'postgresql://localhost:5432/uvs_prime',
    AUTH_JWT_SECRET: 'a'.repeat(32),
    EMAIL_MODE: 'smtp',
    SMTP_PORT: '465',
    SMTP_USER: 'mailer@example.test',
    SMTP_PASS: 'smtp-test-password',
    EMAIL_FROM: 'orders@example.test',
    PUBLIC_SITE_URL: 'https://store.example.test',
    PASSWORD_RESET_URL: 'https://store.example.test/reset-password',
  })
  assert.equal(config.email.mode, 'smtp')
  assert.equal(config.email.smtpHost, 'smtp.hostinger.com')
  assert.equal(config.email.smtpPort, 465)
  assert.equal(config.email.smtpUser, 'mailer@example.test')
  assert.equal(config.email.senderDomain, 'example.test')
  assert.equal(config.email.passwordResetUrl, 'https://store.example.test/reset-password')

  const gmailConfig = loadConfig({
    NODE_ENV: 'production',
    ...productionFrontend,
    UVS_PROCESS_ROLE: 'api',
    PAYMENT_MODE: 'mock',
    DATABASE_URL: 'postgresql://localhost:5432/uvs_prime',
    AUTH_JWT_SECRET: 'a'.repeat(32),
    EMAIL_MODE: 'smtp',
    SMTP_HOST: 'SMTP.GMAIL.COM',
    SMTP_PORT: '465',
    SMTP_USER: 'owner@gmail.com',
    SMTP_PASS: 'synthetic-app-pass',
    EMAIL_FROM: 'UVS Prime <owner@gmail.com>',
    PUBLIC_SITE_URL: 'https://store.example.test',
    PASSWORD_RESET_URL: 'https://store.example.test/reset-password',
  })
  assert.equal(gmailConfig.email.smtpHost, 'smtp.gmail.com')

  assert.throws(
    () => loadConfig({
      NODE_ENV: 'production',
      ...productionFrontend,
      UVS_PROCESS_ROLE: 'api',
      PAYMENT_MODE: 'mock',
      DATABASE_URL: 'postgresql://localhost:5432/uvs_prime',
      AUTH_JWT_SECRET: 'a'.repeat(32),
      EMAIL_MODE: 'smtp',
      SMTP_HOST: 'https://smtp.gmail.com:465',
      SMTP_PORT: '465',
      SMTP_USER: 'owner@gmail.com',
      SMTP_PASS: 'synthetic-app-pass',
      EMAIL_FROM: 'UVS Prime <owner@gmail.com>',
      PUBLIC_SITE_URL: 'https://store.example.test',
    }),
    (error) => error instanceof ConfigurationError
      && error.issues.some(({ field }) => field === 'SMTP_HOST'),
  )

  assert.throws(
    () => loadConfig({
      NODE_ENV: 'production',
      UVS_PROCESS_ROLE: 'api',
      PAYMENT_MODE: 'mock',
      AUTH_JWT_SECRET: 'a'.repeat(32),
      EMAIL_MODE: 'smtp',
    }),
    (error) => error instanceof ConfigurationError
      && error.issues.some(({ field }) => field === 'SMTP_USER')
      && error.issues.some(({ field }) => field === 'SMTP_PASS')
      && error.issues.some(({ field }) => field === 'SMTP_PORT')
      && error.issues.some(({ field }) => field === 'EMAIL_FROM'),
  )

  for (const processRole of ['api', 'worker']) {
    const base = {
      NODE_ENV: 'production',
      UVS_PROCESS_ROLE: processRole,
      PAYMENT_MODE: 'mock',
      DATABASE_URL: 'postgresql://localhost:5432/uvs_prime',
      EMAIL_MODE: 'smtp',
    }
    if (processRole === 'api') {
      base.AUTH_JWT_SECRET = 'a'.repeat(32)
      base.FRONTEND_URL = productionFrontend.FRONTEND_URL
    }

    assert.throws(
      () => loadConfig(base),
      (error) => error instanceof ConfigurationError
        && error.issues.some(({ field }) => field === 'SMTP_USER')
        && error.issues.some(({ field }) => field === 'SMTP_PASS')
        && error.issues.some(({ field }) => field === 'SMTP_PORT')
        && error.issues.some(({ field }) => field === 'EMAIL_FROM'),
    )
    const delivery = {
      ...base,
      SMTP_PORT: '465',
      SMTP_USER: 'mailer@example.test',
      SMTP_PASS: 'synthetic-smtp-password',
      EMAIL_FROM: 'orders@example.test',
    }
    for (const url of [undefined, 'http://store.example.test', 'https://localhost']) {
      assert.throws(() => loadConfig({ ...delivery, PUBLIC_SITE_URL: url }),
        (error) => error instanceof ConfigurationError
          && error.issues.some(({ field }) => field === 'PUBLIC_SITE_URL'))
    }
    assert.doesNotThrow(() => loadConfig({ ...delivery, PUBLIC_SITE_URL: 'https://store.example.test' }))
  }
})

test('mock email keeps optional SMTP settings and invalid optional URLs from blocking startup', () => {
  const config = loadConfig({
    ...developmentConfig,
    EMAIL_MODE: 'mock',
    EMAIL_FROM: 'not-an-email',
    PASSWORD_RESET_URL: 'not a URL',
    PUBLIC_SITE_URL: 'http://insecure.example.test',
    EMAIL_LOGO_URL: 'https://user:password@example.test/logo.png',
  })

  assert.equal(config.email.mode, 'mock')
  assert.equal(config.email.smtpPass, undefined)
  assert.equal(config.email.from, 'not-an-email')
  assert.equal(config.email.passwordResetUrl, undefined)
  assert.equal(config.email.publicSiteUrl, undefined)
  assert.equal(config.email.logoUrl, undefined)
})

test('selected production providers still require credentials without revealing supplied secrets', () => {
  const secretValue = 'never-show-this-provider-secret'
  assert.throws(
    () => loadConfig({
      NODE_ENV: 'production',
      UVS_PROCESS_ROLE: 'api',
      AUTH_JWT_SECRET: 'a'.repeat(32),
      PAYMENT_MODE: 'razorpay',
      RAZORPAY_ENV: 'live',
      RAZORPAY_CAPTURE_MODE: 'automatic',
      RAZORPAY_LIVE_KEY_ID: 'rzp_live_fixture',
      RAZORPAY_LIVE_KEY_SECRET: secretValue,
    }),
    (error) => error instanceof ConfigurationError
      && error.issues.some(({ field }) => field === 'RAZORPAY_LIVE_WEBHOOK_SECRET')
      && !error.message.includes(secretValue)
      && !JSON.stringify(error.issues).includes(secretValue),
  )

  assert.throws(
    () => loadConfig({
      NODE_ENV: 'production',
      UVS_PROCESS_ROLE: 'api',
      PAYMENT_MODE: 'mock',
      AUTH_JWT_SECRET: 'a'.repeat(32),
      EMAIL_MODE: 'smtp',
      SMTP_PASS: secretValue,
    }),
    (error) => error instanceof ConfigurationError
      && error.issues.some(({ field }) => field === 'EMAIL_FROM')
      && error.issues.some(({ field }) => field === 'SMTP_USER')
      && error.issues.some(({ field }) => field === 'SMTP_PORT')
      && !error.message.includes(secretValue)
      && !JSON.stringify(error.issues).includes(secretValue),
  )
})

test('Google client IDs are validated separately and must match when both are provided', () => {
  const clientId = '1234567890-example.apps.googleusercontent.com'
  const config = loadConfig({
    ...developmentConfig,
    GOOGLE_CLIENT_ID: clientId,
    VITE_GOOGLE_CLIENT_ID: clientId,
  })
  assert.equal(config.google.backendAudienceClientId, clientId)
  assert.equal(config.google.publicFrontendClientId, clientId)
  assert.equal(config.google.clientSecretSupported, false)

  assert.throws(
    () => loadConfig({
      ...developmentConfig,
      GOOGLE_CLIENT_ID: clientId,
      VITE_GOOGLE_CLIENT_ID: 'another.apps.googleusercontent.com',
    }),
    (error) => error instanceof ConfigurationError
      && error.issues.some(({ field }) => field === 'VITE_GOOGLE_CLIENT_ID'),
  )
})

test('Supabase media stays optional and reports local fallback without requiring Cloudinary', () => {
  const local = loadConfig(developmentConfig)
  assert.equal(local.media.provider, 'local')
  assert.equal(local.media.supabaseConfigured, false)
  assert.equal(local.media.localFallback, true)
  assert.deepEqual(local.media.allowedImageTypes, ['image/jpeg', 'image/png', 'image/webp', 'image/avif'])

  const partial = loadConfig({
    ...developmentConfig,
    SUPABASE_URL: 'https://project.supabase.co',
    SUPABASE_MEDIA_BUCKET: 'product-media',
  })
  assert.equal(partial.media.provider, 'local')
  assert.equal(partial.media.supabaseConfigured, false)
  assert.equal(partial.media.localFallback, true)

  const invalidStorage = loadConfig({
    ...developmentConfig,
    SUPABASE_URL: 'https://project.supabase.co?unsafe=true',
    SUPABASE_SERVICE_ROLE_KEY: 'server-only-key',
    SUPABASE_MEDIA_BUCKET: 'invalid bucket',
  })
  assert.equal(invalidStorage.media.provider, 'local')
  assert.equal(invalidStorage.media.localFallback, true)

  const remote = loadConfig({
    ...developmentConfig,
    SUPABASE_URL: 'https://project.supabase.co',
    SUPABASE_SERVICE_ROLE_KEY: 'server-only-key',
    SUPABASE_MEDIA_BUCKET: 'product-media',
  })
  assert.equal(remote.media.supabaseConfigured, true)
  assert.equal(remote.media.provider, 'supabase')
  assert.equal(remote.media.localFallback, false)
  assert.equal(remote.media.uploadAvailable, true)
})

test('production media configuration keeps API config loadable but marks missing or invalid durable storage unavailable', () => {
  const productionApi = {
    NODE_ENV: 'production',
    UVS_PROCESS_ROLE: 'api',
    FRONTEND_URL: 'https://store.example.test',
    PAYMENT_MODE: 'mock',
    DATABASE_URL: 'postgresql://localhost:5432/uvs_prime',
    AUTH_JWT_SECRET: 'a'.repeat(32),
    EMAIL_MODE: 'mock',
  }
  const missing = loadConfig(productionApi)
  assert.equal(missing.media.provider, 'unavailable')
  assert.equal(missing.media.supabaseConfigured, false)
  assert.equal(missing.media.localFallback, false)
  assert.equal(missing.media.uploadAvailable, false)

  const invalid = loadConfig({
    ...productionApi,
    MEDIA_STORAGE_PROVIDER: 'local',
    SUPABASE_URL: 'http://project.supabase.co',
    SUPABASE_SERVICE_ROLE_KEY: 'synthetic-server-key',
    SUPABASE_MEDIA_BUCKET: 'invalid bucket',
  })
  assert.equal(invalid.media.provider, 'unavailable')
  assert.equal(invalid.media.supabaseConfigured, false)
  assert.equal(invalid.media.localFallback, false)
  assert.equal(invalid.media.uploadAvailable, false)
  assert.equal(JSON.stringify(invalid.media).includes('synthetic-server-key'), false)

  const configured = loadConfig({
    ...productionApi,
    MEDIA_STORAGE_PROVIDER: 'supabase',
    SUPABASE_URL: 'https://project.supabase.co',
    SUPABASE_SERVICE_ROLE_KEY: 'synthetic-server-key',
    SUPABASE_MEDIA_BUCKET: 'product-media',
  })
  assert.equal(configured.media.provider, 'supabase')
  assert.equal(configured.media.supabaseConfigured, true)
  assert.equal(configured.media.uploadAvailable, true)
})

test('media upload limits preserve runtime caps', () => {
  const config = loadConfig({
    ...developmentConfig,
    MEDIA_MAX_IMAGE_BYTES: String(25 * 1024 * 1024),
    MEDIA_MAX_VIDEO_BYTES: String(125 * 1024 * 1024),
  })
  assert.equal(config.media.imageLimitBytes, 20 * 1024 * 1024)
  assert.equal(config.media.videoLimitBytes, 100 * 1024 * 1024)
})
