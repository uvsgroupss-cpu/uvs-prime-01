import assert from 'node:assert/strict'
import test from 'node:test'
import { PROVIDER_OUTCOMES } from '../server/provider-outcomes.js'
import { runStagingEmailTest } from './send-staging-email-test.js'

const EMAIL_TEST_ENV = {
  NODE_ENV: 'staging',
  EMAIL_MODE: 'mock',
  EMAIL_TEST_MODE: 'true',
  EMAIL_TEST_RESEND_API_KEY: 'staging-test-secret',
  EMAIL_TEST_FROM: 'UVS Prime Staging <no-reply@staging.example.test>',
  EMAIL_TEST_ALLOWED_RECIPIENTS: 'qa-inbox@example.test,second-inbox@example.test',
  EMAIL_TEST_ASSET_URLS: [
    'https://staging.example.test/Brand/uvs-prime-logo.png',
    'https://staging.example.test/assets/product-one.webp',
    'https://staging.example.test/assets/product-two.webp',
  ].join(','),
  PUBLIC_SITE_URL: 'https://staging.example.test',
  PASSWORD_RESET_URL: 'https://staging.example.test/reset-password',
}
const ENVIRONMENT_KEYS = Object.keys(EMAIL_TEST_ENV)

async function withEnvironment(values, operation) {
  const original = new Map(ENVIRONMENT_KEYS.map((key) => [key, process.env[key]]))
  for (const key of ENVIRONMENT_KEYS) {
    const value = Object.hasOwn(values, key) ? values[key] : EMAIL_TEST_ENV[key]
    if (value === undefined) delete process.env[key]
    else process.env[key] = value
  }
  try {
    return await operation()
  } finally {
    for (const [key, value] of original) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  }
}

async function withMockFetch(fetch, operation) {
  const originalFetch = globalThis.fetch
  globalThis.fetch = fetch
  try {
    return await operation()
  } finally {
    globalThis.fetch = originalFetch
  }
}

test('staging test sender fails closed unless staging, mock mode, and explicit enablement are set', async () => {
  const invalidEnvironments = [
    { NODE_ENV: 'production' },
    { NODE_ENV: 'development' },
    { EMAIL_MODE: 'resend' },
    { EMAIL_TEST_MODE: undefined },
    { EMAIL_TEST_MODE: 'false' },
    { EMAIL_TEST_MODE: 'yes' },
  ]
  let fetchCalls = 0
  await withMockFetch(async () => {
    fetchCalls += 1
    return { ok: true, status: 200 }
  }, async () => {
    for (const environment of invalidEnvironments) {
      await withEnvironment(environment, async () => {
        await assert.rejects(
          runStagingEmailTest({ template: 'order-confirmation', recipient: 'qa-inbox@example.test' }),
          /not enabled|configuration is incomplete/,
        )
      })
    }
  })
  assert.equal(fetchCalls, 0)
})

test('staging test sender requires complete dedicated credentials, sender, and exact recipient allowlist', async () => {
  const invalidEnvironments = [
    { EMAIL_TEST_RESEND_API_KEY: undefined },
    { EMAIL_TEST_RESEND_API_KEY: 'staging-test-secret\r\ninjected' },
    { EMAIL_TEST_FROM: undefined },
    { EMAIL_TEST_FROM: 'invalid sender' },
    { EMAIL_TEST_FROM: 'UVS Prime <no-reply@example.test>\r\nBcc: other@example.test' },
    { EMAIL_TEST_ALLOWED_RECIPIENTS: undefined },
    { EMAIL_TEST_ALLOWED_RECIPIENTS: 'qa-inbox@example.test,*@example.test' },
    { EMAIL_TEST_ALLOWED_RECIPIENTS: 'qa-inbox@example.test,qa-inbox@example.test' },
  ]
  let fetchCalls = 0
  await withMockFetch(async () => {
    fetchCalls += 1
    return { ok: true, status: 200 }
  }, async () => {
    for (const environment of invalidEnvironments) {
      await withEnvironment(environment, async () => {
        await assert.rejects(
          runStagingEmailTest({ template: 'order-confirmation', recipient: 'qa-inbox@example.test' }),
          /configuration is incomplete|allowlist/,
        )
      })
    }
    await withEnvironment({}, async () => {
      await assert.rejects(
        runStagingEmailTest({ template: 'order-confirmation', recipient: 'QA-inbox@example.test' }),
        /allowlist/,
      )
    })
  })
  assert.equal(fetchCalls, 0)
})

test('only the six fixed synthetic templates send to the exact allowlisted recipient and approved assets', async () => {
  await withEnvironment({}, async () => withMockFetch(async (url, options) => {
    assert.equal(url, 'https://api.resend.com/emails')
    assert.equal(options.method, 'POST')
    assert.equal(options.headers.Authorization, 'Bearer staging-test-secret')
    const body = JSON.parse(options.body)
    assert.deepEqual(body.to, ['qa-inbox@example.test'])
    assert.equal(body.from, EMAIL_TEST_ENV.EMAIL_TEST_FROM)
    return { ok: true, status: 200 }
  }, async () => {
    const templates = [
      'order-confirmation',
      'payment-success',
      'payment-failure',
      'order-cancellation',
      'refund',
      'password-reset',
    ]
    for (const template of templates) {
      const result = await runStagingEmailTest({ template, recipient: 'qa-inbox@example.test' })
      assert.deepEqual(result, {
        delivered: true,
        outcome: PROVIDER_OUTCOMES.CONFIRMED_SUCCESS,
      })
    }
    await assert.rejects(
      runStagingEmailTest({ template: 'shipment', recipient: 'qa-inbox@example.test' }),
      /Unsupported staging email test template/,
    )
  }))
})

test('password reset test uses only the fixed dummy code and logs do not disclose private data', async () => {
  await withEnvironment({}, async () => {
    const originalInfo = console.info
    const logLines = []
    console.info = (...args) => logLines.push(JSON.stringify(args))
    try {
      await withMockFetch(async (_url, options) => {
        const body = JSON.parse(options.body)
        assert.match(body.text, /0000000000000000000000000000000000000000000000000000000000000000/)
        assert.match(body.html, /https:\/\/staging\.example\.test\/Brand\/uvs-prime-logo\.png/)
        return { ok: true, status: 200 }
      }, () => runStagingEmailTest({ template: 'password-reset', recipient: 'qa-inbox@example.test' }))
      const logs = logLines.join('\n')
      assert.doesNotMatch(logs, /qa-inbox@example\.test|staging-test-secret|000000000000|Reset Your Password/)
    } finally {
      console.info = originalInfo
    }
  })
})

test('non-password templates use only the two approved HTTPS synthetic product image URLs', async () => {
  await withEnvironment({}, async () => withMockFetch(async (_url, options) => {
    const body = JSON.parse(options.body)
    assert.match(body.html, /https:\/\/staging\.example\.test\/Brand\/uvs-prime-logo\.png/)
    assert.match(body.html, /https:\/\/staging\.example\.test\/assets\/product-one\.webp/)
    assert.match(body.html, /https:\/\/staging\.example\.test\/assets\/product-two\.webp/)
    return { ok: true, status: 200 }
  }, () => runStagingEmailTest({ template: 'order-confirmation', recipient: 'qa-inbox@example.test' })))
})

test('invalid or unapproved assets fail before fetch', async () => {
  const invalidEnvironments = [
    { EMAIL_TEST_ASSET_URLS: 'http://staging.example.test/Brand/uvs-prime-logo.png,https://staging.example.test/a.webp,https://staging.example.test/b.webp' },
    { EMAIL_TEST_ASSET_URLS: 'https://staging.example.test/not-the-logo.png,https://staging.example.test/a.webp,https://staging.example.test/b.webp' },
    { EMAIL_TEST_ASSET_URLS: 'https://staging.example.test/Brand/uvs-prime-logo.png,https://staging.example.test/a.webp?token=secret,https://staging.example.test/b.webp' },
    { PASSWORD_RESET_URL: 'https://other.example.test/reset-password' },
  ]
  let fetchCalls = 0
  await withMockFetch(async () => {
    fetchCalls += 1
    return { ok: true, status: 200 }
  }, async () => {
    for (const environment of invalidEnvironments) {
      await withEnvironment(environment, async () => {
        await assert.rejects(
          runStagingEmailTest({ template: 'order-confirmation', recipient: 'qa-inbox@example.test' }),
          /configuration is incomplete|asset list/,
        )
      })
    }
  })
  assert.equal(fetchCalls, 0)
})

test('confirmed provider rejection and uncertain outcomes retain their outcome codes without logging response data', async () => {
  await withEnvironment({}, async () => {
    const originalError = console.error
    const logLines = []
    console.error = (...args) => logLines.push(JSON.stringify(args))
    try {
      await withMockFetch(async () => ({ ok: false, status: 400, text: async () => 'private provider body' }), async () => {
        await assert.rejects(
          runStagingEmailTest({ template: 'order-confirmation', recipient: 'qa-inbox@example.test' }),
          (error) => error.outcome === PROVIDER_OUTCOMES.CONFIRMED_UNSUCCESSFUL
            && error.code === 'EMAIL_PROVIDER_REJECTED',
        )
      })
      await withMockFetch(async () => ({ ok: false, status: 503, text: async () => 'private provider body' }), async () => {
        await assert.rejects(
          runStagingEmailTest({ template: 'order-confirmation', recipient: 'qa-inbox@example.test' }),
          (error) => error.outcome === PROVIDER_OUTCOMES.UNKNOWN
            && error.code === 'EMAIL_PROVIDER_OUTCOME_UNKNOWN',
        )
      })
      await withMockFetch(async () => { throw new Error('private credential recipient body') }, async () => {
        await assert.rejects(
          runStagingEmailTest({ template: 'order-confirmation', recipient: 'qa-inbox@example.test' }),
          (error) => error.outcome === PROVIDER_OUTCOMES.UNKNOWN
            && error.code === 'EMAIL_PROVIDER_OUTCOME_UNKNOWN',
        )
      })
      const logs = logLines.join('\n')
      assert.doesNotMatch(logs, /private provider body|private credential|qa-inbox@example\.test|staging-test-secret/)
    } finally {
      console.error = originalError
    }
  })
})
