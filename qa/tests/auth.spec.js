import { test, expect } from '../support/isolated-test.js'
import { MOCK_CUSTOMER } from '../fixtures/mock-data.js'

const FAKE_PASSWORD = 'QA_ONLY_FAKE_PASSWORD_123'
const FAKE_RESET_CODE = 'a'.repeat(64)

async function submitLogin(page, { email = 'qa-existing@example.invalid', password = FAKE_PASSWORD } = {}) {
  await page.getByLabel('Email address').fill(email)
  await page.locator('#prime-login-password').fill(password)
  await page.getByRole('button', { name: 'Sign In' }).click()
}

async function submitRegistration(page, { name = 'QA New Customer', email = 'qa-new@example.invalid', password = FAKE_PASSWORD } = {}) {
  await page.getByLabel('Full name').fill(name)
  await page.getByLabel('Email address').fill(email)
  await page.locator('#prime-login-password').fill(password)
  await page.getByRole('button', { name: 'Create Account' }).click()
}

async function expectNoAuthRequest(qa, path) {
  expect(qa.records.filter((record) => record.method === 'POST' && record.path === path)).toHaveLength(0)
}

test('AU01 login requires valid email and password before sending a request', async ({ qa }) => {
  await qa.goto('/login')
  const email = qa.page.getByLabel('Email address')
  const password = qa.page.locator('#prime-login-password')
  await qa.page.getByRole('button', { name: 'Sign In' }).click()
  expect(await email.evaluate((input) => input.validity.valueMissing)).toBe(true)
  expect(await password.evaluate((input) => input.validity.valueMissing)).toBe(true)

  await email.fill('not-an-email')
  await password.fill(FAKE_PASSWORD)
  await qa.page.getByRole('button', { name: 'Sign In' }).click()
  expect(await email.evaluate((input) => input.validity.typeMismatch)).toBe(true)
  await expectNoAuthRequest(qa, '/auth/login')
})

test('AU02 incorrect login credentials show the existing generic error', async ({ qa }) => {
  qa.overrideApi('POST', '/auth/login', {
    status: 401,
    fixture: 'qa-login-rejected',
    message: 'QA-only credentials rejected.',
  })
  await qa.goto('/login')
  await submitLogin(qa.page)
  await expect(qa.page.getByRole('alert')).toContainText('We couldn’t verify those sign-in details.')
  await qa.expectRequest('POST', '/auth/login')
  expect(qa.page.url()).toContain('/login')
})

test('AU03 login server error displays a recoverable generic message', async ({ qa }) => {
  qa.overrideApi('POST', '/auth/login', {
    status: 503,
    fixture: 'qa-login-unavailable',
    message: 'Account services are temporarily unavailable. Please try again shortly.',
  })
  await qa.goto('/login')
  await submitLogin(qa.page)
  await expect(qa.page.getByRole('alert')).toContainText('Account services are temporarily unavailable. Please try again shortly.')
  await qa.expectRequest('POST', '/auth/login')
})

test('AU04 password visibility toggles and keyboard submission signs in', async ({ qa }) => {
  await qa.goto('/login')
  const email = qa.page.getByLabel('Email address')
  const password = qa.page.locator('#prime-login-password')
  await expect(email).toHaveAttribute('type', 'email')
  await expect(email).toHaveAttribute('autocomplete', 'email')
  await expect(password).toHaveAttribute('autocomplete', 'current-password')
  const visibilityToggle = qa.page.getByRole('button', { name: 'Show password' })
  await password.fill(FAKE_PASSWORD)
  await visibilityToggle.click()
  await expect(password).toHaveAttribute('type', 'text')
  await expect(qa.page.getByRole('button', { name: 'Hide password' })).toHaveAttribute('aria-pressed', 'true')
  await qa.page.getByRole('button', { name: 'Hide password' }).click()
  await expect(password).toHaveAttribute('type', 'password')

  const submit = qa.page.getByRole('button', { name: 'Sign In' })
  await qa.page.getByRole('button', { name: 'Show password' }).focus()
  await qa.page.keyboard.press('Tab')
  expect(await submit.evaluate((button) => button.matches(':focus-visible'))).toBe(true)

  await qa.page.getByLabel('Email address').fill('qa-customer@example.invalid')
  await password.press('Enter')
  await expect(qa.page).toHaveURL(/\/account$/)
  await expect(qa.page.getByText('qa-customer@example.invalid').first()).toBeVisible()
  await qa.expectRequest('POST', '/auth/login')
  await qa.expectRequest('GET', '/auth/me')
})

test('AU05 duplicate login submission is disabled while the mocked request is pending', async ({ qa }) => {
  qa.overrideApi('POST', '/auth/login', {
    status: 200,
    fixture: 'qa-delayed-login',
    data: { user: MOCK_CUSTOMER, token: 'qa-only-auth-token' },
    delayMs: 400,
  })
  await qa.goto('/login')
  await qa.page.getByLabel('Email address').fill('qa-customer@example.invalid')
  await qa.page.locator('#prime-login-password').fill(FAKE_PASSWORD)
  await qa.page.getByRole('button', { name: 'Sign In' }).click()
  const submit = qa.page.getByRole('button', { name: 'Signing in...' })
  await expect(submit).toBeDisabled()
  await expect(qa.page.locator('.prime-login-form')).toHaveAttribute('aria-busy', 'true')
  await expect(qa.page).toHaveURL(/\/account$/)
  expect(qa.records.filter((record) => record.method === 'POST' && record.path === '/auth/login')).toHaveLength(1)
})

test('AU06 an existing signed-in customer can still open the login screen', async ({ qa }) => {
  await qa.seedIdentity('customer')
  await qa.goto('/login')
  await expect(qa.page.getByRole('heading', { name: 'Welcome Back' })).toBeVisible()
  await expect(qa.page.getByLabel('Email address')).toBeVisible()
  await qa.expectRequest('GET', '/auth/me')
})

test('AU07 registration enforces required fields, valid email, and minimum password length', async ({ qa }) => {
  await qa.goto('/register')
  const name = qa.page.getByLabel('Full name')
  const email = qa.page.getByLabel('Email address')
  const password = qa.page.locator('#prime-login-password')
  await qa.page.getByRole('button', { name: 'Create Account' }).click()
  expect(await name.evaluate((input) => input.validity.valueMissing)).toBe(true)
  expect(await email.evaluate((input) => input.validity.valueMissing)).toBe(true)
  expect(await password.evaluate((input) => input.validity.valueMissing)).toBe(true)

  await name.fill('QA Customer')
  await email.fill('invalid-address')
  await password.fill('short')
  await qa.page.getByRole('button', { name: 'Create Account' }).click()
  expect(await email.evaluate((input) => input.validity.typeMismatch)).toBe(true)
  expect(await password.evaluate((input) => input.validity.tooShort)).toBe(true)
  await expectNoAuthRequest(qa, '/auth/register')
})

test('AU08 valid registration submits a mocked identity and redirects to the account', async ({ qa }) => {
  await qa.goto('/register')
  await submitRegistration(qa.page)
  await expect(qa.page).toHaveURL(/\/account$/)
  await expect(qa.page.getByRole('heading', { name: /your account|account overview/i })).toBeVisible()
  await qa.expectRequest('POST', '/auth/register')
  await qa.expectRequest('GET', '/auth/me')
})

test('AU09 duplicate registration email shows the existing non-specific response', async ({ qa }) => {
  qa.overrideApi('POST', '/auth/register', {
    status: 409,
    fixture: 'qa-registration-conflict',
    message: 'QA-only duplicate email response.',
  })
  await qa.goto('/register')
  await submitRegistration(qa.page)
  await expect(qa.page.getByRole('alert')).toContainText('We couldn’t create your account with those details.')
  await qa.expectRequest('POST', '/auth/register')
})

test('AU10 registration server error is visible and allows another attempt', async ({ qa }) => {
  qa.overrideApi('POST', '/auth/register', {
    status: 500,
    fixture: 'qa-registration-error',
    message: 'QA-only registration server error.',
  })
  await qa.goto('/register')
  await submitRegistration(qa.page)
  await expect(qa.page.getByRole('alert')).toContainText('We couldn’t create your account right now.')
  await expect(qa.page.getByRole('button', { name: 'Create Account' })).toBeEnabled()
  await qa.expectRequest('POST', '/auth/register')
})

test('AU11 registration password visibility uses accessible toggle state', async ({ qa }) => {
  await qa.goto('/register')
  const email = qa.page.getByLabel('Email address')
  const password = qa.page.locator('#prime-login-password')
  await expect(email).toHaveAttribute('type', 'email')
  await expect(email).toHaveAttribute('autocomplete', 'email')
  await expect(password).toHaveAttribute('autocomplete', 'new-password')
  await qa.page.getByRole('button', { name: 'Show password' }).click()
  await expect(password).toHaveAttribute('type', 'text')
  await qa.page.getByRole('button', { name: 'Hide password' }).click()
  await expect(password).toHaveAttribute('type', 'password')
})

test('AU12 duplicate registration submission is blocked during the pending mock', async ({ qa }) => {
  qa.overrideApi('POST', '/auth/register', {
    status: 200,
    fixture: 'qa-delayed-registration',
    data: { user: MOCK_CUSTOMER, token: 'qa-only-auth-token' },
    delayMs: 400,
  })
  await qa.goto('/register')
  await qa.page.getByLabel('Full name').fill('QA New Customer')
  await qa.page.getByLabel('Email address').fill('qa-new@example.invalid')
  await qa.page.locator('#prime-login-password').fill(FAKE_PASSWORD)
  await qa.page.getByRole('button', { name: 'Create Account' }).click()
  await expect(qa.page.getByRole('button', { name: 'Creating account...' })).toBeDisabled()
  await expect(qa.page).toHaveURL(/\/account$/)
  expect(qa.records.filter((record) => record.method === 'POST' && record.path === '/auth/register')).toHaveLength(1)
})

test('AU13 forgot-password rejects empty and invalid email without sending requests', async ({ qa }) => {
  await qa.goto('/forgot-password')
  const email = qa.page.getByLabel('Email address')
  await expect(email).toHaveAttribute('type', 'email')
  await expect(email).toHaveAttribute('autocomplete', 'email')
  await qa.page.getByRole('button', { name: 'Send reset instructions' }).click()
  await expect(qa.page.getByRole('alert')).toContainText('Enter a valid email address')
  await email.fill('invalid-address')
  await qa.page.getByRole('button', { name: 'Send reset instructions' }).click()
  await expect(qa.page.getByRole('alert')).toContainText('Enter a valid email address')
  await expectNoAuthRequest(qa, '/auth/forgot-password')
})

test('AU14 forgot-password gives identical generic feedback for either account scenario', async ({ qa }) => {
  const genericResponse = {
    status: 200,
    fixture: 'qa-generic-reset-response',
    data: { message: 'If an account exists for this address, reset instructions will be sent.' },
  }
  qa.overrideApiSequence('POST', '/auth/forgot-password', [genericResponse, genericResponse])
  await qa.goto('/forgot-password')
  const email = qa.page.getByLabel('Email address')
  const submit = qa.page.getByRole('button', { name: 'Send reset instructions' })

  await email.fill('qa-existing@example.invalid')
  await submit.click()
  const firstFeedback = await qa.page.getByRole('status').filter({ hasText: 'If an account exists' }).textContent()
  await email.fill('qa-no-account@example.invalid')
  await submit.click()
  const secondFeedback = await qa.page.getByRole('status').filter({ hasText: 'If an account exists' }).textContent()

  expect(firstFeedback).toBe(secondFeedback)
  await qa.expectRequest('POST', '/auth/forgot-password')
  expect(qa.records.filter((record) => record.method === 'POST' && record.path === '/auth/forgot-password')).toHaveLength(2)
})

test('AU15 forgot-password server failure is generic, retryable, and duplicate submission is disabled', async ({ qa }) => {
  qa.overrideApiSequence('POST', '/auth/forgot-password', [
    { status: 503, fixture: 'qa-reset-unavailable', message: 'QA-only reset service failure.', delayMs: 300 },
    {
      status: 200,
      fixture: 'qa-generic-reset-response',
      data: { message: 'If an account exists for this address, reset instructions will be sent.' },
    },
  ])
  await qa.goto('/forgot-password')
  await qa.page.getByLabel('Email address').fill('qa-customer@example.invalid')
  await qa.page.getByRole('button', { name: 'Send reset instructions' }).click()
  await expect(qa.page.getByRole('button', { name: 'Sending instructions…' })).toBeDisabled()
  await expect(qa.page.getByRole('alert')).toContainText('We couldn’t send reset instructions right now.')
  await qa.page.getByRole('button', { name: 'Send reset instructions' }).click()
  await expect(qa.page.getByRole('status')).toContainText('If an account exists')
  expect(qa.records.filter((record) => record.method === 'POST' && record.path === '/auth/forgot-password')).toHaveLength(2)
})

test('AU16 reset-password validates code, password length, and matching confirmation locally', async ({ qa }) => {
  await qa.goto('/reset-password')
  await expect(qa.page.getByLabel('One-time reset code')).toHaveAttribute('autocomplete', 'one-time-code')
  await expect(qa.page.getByLabel('New password', { exact: true })).toHaveAttribute('autocomplete', 'new-password')
  await qa.page.getByRole('button', { name: 'Reset password' }).click()
  await expect(qa.page.getByRole('alert')).toContainText('valid 64-character reset code')

  await qa.page.getByLabel('One-time reset code').fill(FAKE_RESET_CODE)
  await qa.page.getByLabel('New password', { exact: true }).fill('short')
  await qa.page.getByLabel('Confirm new password').fill('different')
  await qa.page.getByRole('button', { name: 'Reset password' }).click()
  await expect(qa.page.getByRole('alert')).toContainText('between 8 and 72 bytes')

  await qa.page.getByLabel('New password', { exact: true }).fill(FAKE_PASSWORD)
  await qa.page.getByLabel('Confirm new password').fill('QA_ONLY_ANOTHER_FAKE_PASSWORD_456')
  await qa.page.getByRole('button', { name: 'Reset password' }).click()
  await expect(qa.page.getByRole('alert')).toContainText('Your passwords do not match')
  await expectNoAuthRequest(qa, '/auth/reset-password')
})

test('AU17 expired reset code response is generic and allows retry', async ({ qa }) => {
  qa.overrideApi('POST', '/auth/reset-password', {
    status: 400,
    fixture: 'qa-expired-reset-code',
    message: 'QA-only invalid or expired reset code.',
  })
  await qa.goto('/reset-password')
  await qa.page.getByLabel('One-time reset code').fill(FAKE_RESET_CODE)
  await qa.page.getByLabel('New password', { exact: true }).fill(FAKE_PASSWORD)
  await qa.page.getByLabel('Confirm new password').fill(FAKE_PASSWORD)
  await qa.page.getByRole('button', { name: 'Reset password' }).click()
  await expect(qa.page.getByRole('alert')).toContainText('That reset code is invalid or has expired')
  await expect(qa.page.getByRole('button', { name: 'Reset password' })).toBeEnabled()
  await qa.expectRequest('POST', '/auth/reset-password')
})

test('AU18 valid reset succeeds through a mock and redirects to sign in', async ({ qa }) => {
  await qa.goto('/reset-password')
  await qa.page.getByLabel('One-time reset code').fill(FAKE_RESET_CODE)
  await qa.page.getByLabel('New password', { exact: true }).fill(FAKE_PASSWORD)
  await qa.page.getByLabel('Confirm new password').fill(FAKE_PASSWORD)
  await qa.page.getByRole('button', { name: 'Reset password' }).click()
  await expect(qa.page.getByRole('status')).toContainText('Your password has been reset')
  await expect(qa.page.getByLabel('One-time reset code')).toHaveValue('')
  await expect(qa.page.getByLabel('New password', { exact: true })).toHaveValue('')
  await qa.expectRequest('POST', '/auth/reset-password')
  await expect(qa.page).toHaveURL(/\/login$/, { timeout: 5000 })
})

for (const width of [320, 390, 430, 768, 1024, 1440]) {
  test(`AU-R${width} login, registration, recovery, and reset fit the viewport`, async ({ qa }, testInfo) => {
    await qa.page.setViewportSize({ width, height: 900 })
    const screens = [
      { path: '/login', id: 'login', heading: 'Welcome Back' },
      { path: '/register', id: 'register', heading: 'Create your account' },
      { path: '/forgot-password', id: 'forgot-password', heading: 'Reset your password.' },
      { path: '/reset-password', id: 'reset-password', heading: 'Choose a new password.' },
    ]

    for (const screen of screens) {
      await qa.goto(screen.path)
      await expect(qa.page.getByRole('heading', { name: screen.heading })).toBeVisible()
      await expect.poll(() => qa.page.evaluate(() => (
        document.documentElement.scrollWidth <= document.documentElement.clientWidth
      ))).toBe(true)
      const { viewportWidth, fields, controls } = await qa.page.evaluate(() => ({
        viewportWidth: window.innerWidth,
        fields: [...document.querySelectorAll('.prime-login-form input, .auth-form input')].map((input) => {
          const bounds = input.getBoundingClientRect()
          return {
            left: bounds.left,
            right: bounds.right,
            width: bounds.width,
            height: bounds.height,
            visible: bounds.width > 0 && bounds.height > 0,
          }
        }),
        controls: [...document.querySelectorAll('.prime-login-form button, .auth-form button')].map((button) => {
          const bounds = button.getBoundingClientRect()
          return {
            left: bounds.left,
            right: bounds.right,
            width: bounds.width,
            height: bounds.height,
            visible: bounds.width > 0 && bounds.height > 0,
          }
        }),
      }))
      expect(fields.length).toBeGreaterThan(0)
      expect(fields.every((bounds) => (
        bounds.visible && bounds.left >= 0 && bounds.right <= viewportWidth && bounds.height >= 44
      ))).toBe(true)
      expect(controls.length).toBeGreaterThan(0)
      expect(controls.every((bounds) => (
        bounds.visible && bounds.left >= 0 && bounds.right <= viewportWidth
      ))).toBe(true)
      await qa.page.screenshot({ path: testInfo.outputPath(`${screen.id}.png`), fullPage: true })
    }

    await qa.goto('/login')
    const passwordToggle = qa.page.getByRole('button', { name: 'Show password' })
    const targetBounds = await passwordToggle.evaluate((button) => {
      const bounds = button.getBoundingClientRect()
      return { width: bounds.width, height: bounds.height }
    })
    expect(targetBounds.width).toBeGreaterThanOrEqual(44)
    expect(qa.unexpected).toEqual([])
    expect(qa.pageErrors).toEqual([])
  })
}
