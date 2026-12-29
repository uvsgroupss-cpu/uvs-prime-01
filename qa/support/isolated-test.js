import { expect, test as base } from '@playwright/test'
import { MOCK_ADMIN, MOCK_CUSTOMER } from '../fixtures/mock-data.js'
import { createMockApi } from './mock-api.js'

const APP_ORIGIN = 'http://127.0.0.1:4187'

function safeLocalPath(url) {
  if (url.origin !== APP_ORIGIN) return '[external]'
  return url.pathname
    .replace(/\/(qa-[^/]+)/g, '/:id')
    .replace(/\/[0-9a-f]{8}-[0-9a-f-]{27,}/gi, '/:id')
}

export const test = base.extend({
  qa: async ({ browser }, provide, testInfo) => {
    const context = await browser.newContext({
      baseURL: APP_ORIGIN,
      viewport: { width: 1440, height: 1000 },
      serviceWorkers: 'block',
      reducedMotion: 'reduce',
    })
    const records = []
    const unexpected = []
    const pageErrors = []
    const consoleErrors = []
    const mockApi = createMockApi()

    await context.route('**/*', async (route) => {
      const request = route.request()
      const url = new URL(request.url())
      const method = request.method().toUpperCase()
      const path = safeLocalPath(url)

      if (url.origin !== APP_ORIGIN) {
        const record = { method, path, fixture: null, status: null, result: 'blocked-external' }
        records.push(record)
        unexpected.push(record)
        await route.abort('blockedbyclient')
        return
      }

      if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
        const response = await mockApi(request, url)
        if (!response) {
          const record = { method, path, fixture: null, status: null, result: 'blocked-unmocked-api' }
          records.push(record)
          unexpected.push(record)
          await route.abort('blockedbyclient')
          return
        }
        records.push({
          method,
          path: path.replace(/^\/api(?=\/|$)/, '') || '/',
          fixture: response.fixture,
          status: response.status,
          result: 'fulfilled-mock',
        })
        await route.fulfill({
          status: response.status,
          contentType: response.contentType || 'application/json',
          ...(response.headers ? { headers: response.headers } : {}),
          body: response.body === null ? '' : response.contentType ? response.body : JSON.stringify(response.body),
        })
        return
      }

      if (['GET', 'HEAD'].includes(method)) {
        records.push({ method, path, fixture: 'qa-vite-local-app', status: null, result: 'local-app-resource' })
        await route.continue()
        return
      }

      const record = { method, path, fixture: null, status: null, result: 'blocked-unexpected-local-request' }
      records.push(record)
      unexpected.push(record)
      await route.abort('blockedbyclient')
    })

    const page = await context.newPage()
    page.on('pageerror', (error) => pageErrors.push(error.message))
    page.on('console', (message) => {
      if (message.type() === 'error') consoleErrors.push(message.text())
    })
    const role = testInfo.annotations.find((annotation) => annotation.type === 'qa-role')?.description
      || 'guest'
    const token = role === 'customer' ? 'qa-only-customer-token' : role === 'admin' ? 'qa-only-admin-token' : null
    await page.addInitScript(({ authToken }) => {
      if (authToken) localStorage.setItem('uvsprime_auth_token', authToken)
    }, { authToken: token })

    const fixture = {
      page,
      context,
      records,
      unexpected,
      pageErrors,
      consoleErrors,
      mockApi,
      customer: MOCK_CUSTOMER,
      admin: MOCK_ADMIN,
      async goto(path) {
        await page.goto(path)
      },
      async seedIdentity(role) {
        const identityToken = role === 'admin' ? 'qa-only-admin-token' : 'qa-only-customer-token'
        await context.addInitScript(({ authToken }) => {
          localStorage.setItem('uvsprime_auth_token', authToken)
        }, { authToken: identityToken })
      },
      overrideApi(method, path, response) {
        mockApi.setOverride(method, path, response)
      },
      overrideApiSequence(method, path, responses) {
        mockApi.setOverrideSequence(method, path, responses)
      },
      acknowledgeBlocked(method, path) {
        const index = unexpected.findIndex((record) => record.method === method.toUpperCase() && record.path === path)
        expect(index, `Expected blocked request ${method} ${path} to exist`).toBeGreaterThanOrEqual(0)
        unexpected.splice(index, 1)
      },
      expectRequest(method, path) {
        return expect.poll(() => records.some((record) => (
          record.method === method.toUpperCase()
          && record.path === path
          && record.result === 'fulfilled-mock'
        ))).toBe(true)
      },
      async attachEvidence() {
        await testInfo.attach('qa-mock-request-log.json', {
          body: JSON.stringify(records, null, 2),
          contentType: 'application/json',
        })
        await testInfo.attach('qa-page-errors.json', {
          body: JSON.stringify(pageErrors, null, 2),
          contentType: 'application/json',
        })
        await testInfo.attach('qa-console-errors.json', {
          body: JSON.stringify(consoleErrors, null, 2),
          contentType: 'application/json',
        })
      },
    }

    try {
      await provide(fixture)
      await fixture.attachEvidence()
      expect(unexpected, 'Unexpected network request was blocked by the QA fail-closed guard').toEqual([])
      expect(pageErrors, 'Uncaught browser errors occurred during the test').toEqual([])
    } finally {
      await context.close()
    }
  },
})

export { expect }
