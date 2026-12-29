import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import bcrypt from 'bcryptjs'
import express from 'express'
import test from 'node:test'
import { createAuthMiddleware } from './auth.js'
import { createSupplementaryAuthRouter } from './auth-routes.js'
import { createAuthRouter } from './routes/auth.routes.js'

const PREVIEW_PROJECT_REFERENCE = 'oyxcobiuevowdxjlqjsn'
const PREVIEW_ADMIN_SETUP_TARGET = {
  nodeEnv: 'production',
  vercelEnv: 'preview',
  databaseUrl: `postgresql://postgres.${PREVIEW_PROJECT_REFERENCE}:synthetic-password@aws-0-region.pooler.supabase.com:6543/uvs_test`,
  directUrl: `postgresql://postgres:synthetic-password@db.${PREVIEW_PROJECT_REFERENCE}.supabase.co:5432/uvs_test`,
}
const DEVELOPMENT_ADMIN_SETUP_TARGET = {
  nodeEnv: 'development',
  databaseUrl: 'postgresql://developer:synthetic-password@127.0.0.1:5432/uvs_dev',
  directUrl: 'postgresql://developer:synthetic-password@127.0.0.1:5432/uvs_dev',
}

process.env.AUTH_JWT_SECRET = 'auth-test-signing-secret-32-bytes-minimum'

function selectFields(record, select) {
  if (!select) return { ...record }
  return Object.fromEntries(Object.keys(select).filter((key) => select[key]).map((key) => [key, record[key]]))
}

class MemoryPrisma {
  constructor() {
    this.users = new Map()
    this.sessions = new Map()
    this.resetTokens = new Map()
    this.nextId = 1
    this.user = {
      create: async ({ data, select }) => {
        if ([...this.users.values()].some((user) => user.email === data.email)) {
          const error = new Error('Unique constraint failed')
          error.code = 'P2002'
          throw error
        }
        const user = { id: `user-${this.nextId++}`, phone: null, role: 'customer', createdAt: new Date(), ...data }
        this.users.set(user.id, user)
        return selectFields(user, select)
      },
      upsert: async ({ where, create, update, select }) => {
        let user = [...this.users.values()].find((item) => item.email === where.email)
        if (user) Object.assign(user, update)
        else {
          user = { id: `user-${this.nextId++}`, phone: null, role: 'customer', createdAt: new Date(), ...create }
          this.users.set(user.id, user)
        }
        return selectFields(user, select)
      },
      findUnique: async ({ where, select }) => {
        const user = where.id ? this.users.get(where.id) : [...this.users.values()].find((item) => item.email === where.email)
        return user ? selectFields(user, select) : null
      },
      findFirst: async ({ where, select }) => {
        const matches = (item, condition) => Object.entries(condition).every(([key, value]) => {
          if (key === 'email' && value && typeof value === 'object') {
            return value.mode === 'insensitive'
              ? item.email.toLowerCase() === value.equals.toLowerCase()
              : item.email === value.equals
          }
          return item[key] === value
        })
        const user = [...this.users.values()].find((item) =>
          where.OR ? where.OR.some((condition) => matches(item, condition)) : matches(item, where))
        return user ? selectFields(user, select) : null
      },
      count: async ({ where }) => [...this.users.values()].filter((user) =>
        Object.entries(where).every(([key, value]) => user[key] === value)).length,
      update: async ({ where, data, select }) => {
        const user = this.users.get(where.id)
        if (!user) throw new Error('User not found')
        Object.assign(user, data)
        return selectFields(user, select)
      },
      updateMany: async ({ where, data }) => {
        const user = this.users.get(where.id)
        if (!user || (where.role && user.role !== where.role)) return { count: 0 }
        Object.assign(user, data)
        return { count: 1 }
      },
    }
    this.authSession = {
      create: async ({ data }) => {
        const session = { id: `session-${this.nextId++}`, revokedAt: null, createdAt: new Date(), ...data }
        this.sessions.set(session.id, session)
        return session
      },
      findUnique: async ({ where, include }) => {
        const session = [...this.sessions.values()].find((item) => item.tokenHash === where.tokenHash)
        if (!session) return null
        return { ...session, ...(include?.user ? { user: this.users.get(session.userId) ?? null } : {}) }
      },
      updateMany: async ({ where, data }) => {
        const matching = [...this.sessions.values()].filter((session) =>
          (!where.id || (typeof where.id === 'object' ? session.id !== where.id.not : session.id === where.id))
          && (!where.userId || session.userId === where.userId)
          && (where.revokedAt !== null || session.revokedAt === null))
        for (const session of matching) Object.assign(session, data)
        return { count: matching.length }
      },
    }
    this.passwordResetToken = {
      create: async ({ data }) => {
        const token = { id: `reset-${this.nextId++}`, consumedAt: null, createdAt: new Date(), ...data }
        this.resetTokens.set(token.id, token)
        return token
      },
      findUnique: async ({ where }) => [...this.resetTokens.values()].find((token) => token.tokenHash === where.tokenHash) ?? null,
      deleteMany: async ({ where }) => {
        const matching = [...this.resetTokens.values()].filter((token) =>
          (!where.userId || token.userId === where.userId)
          && (!where.tokenHash || token.tokenHash === where.tokenHash)
          && (where.consumedAt !== null || token.consumedAt === null))
        for (const token of matching) this.resetTokens.delete(token.id)
        return { count: matching.length }
      },
      updateMany: async ({ where, data }) => {
        const matching = [...this.resetTokens.values()].filter((token) =>
          (!where.id || token.id === where.id)
          && (!where.userId || token.userId === where.userId)
          && token.consumedAt === null
          && (!where.expiresAt || token.expiresAt > where.expiresAt.gt))
        for (const token of matching) Object.assign(token, data)
        return { count: matching.length }
      },
    }
  }

  async $transaction(operation) {
    return operation(this)
  }
}

async function startApi(t, {
  emailConfigured = false,
  sendResetEmail = async () => {},
  initialAdminSetupKey,
  googleIdentityClient,
  googleClientId,
  initialAdminSetupTarget = PREVIEW_ADMIN_SETUP_TARGET,
} = {}) {
  const prisma = new MemoryPrisma()
  const app = express()
  app.use(express.json())
  app.use('/api/auth', createAuthRouter({ prisma, authenticate: createAuthMiddleware(prisma) }))
  app.use('/api/auth', createSupplementaryAuthRouter({
    prisma,
    authenticate: createAuthMiddleware(prisma),
    isEmailConfigured: () => emailConfigured,
    sendResetEmail,
    initialAdminSetupKey,
    googleIdentityClient,
    googleClientId,
    initialAdminSetupTarget,
  }))
  app.use((error, _request, response, _next) => {
    const status = error.code === 'P2002' ? 409 : error.name === 'ZodError' ? 400 : error.status || 500
    response.status(status).json({ error: { message: status >= 500 ? 'Something went wrong.' : error.message } })
  })
  const server = createServer(app)
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())))
  return { prisma, baseUrl: `http://127.0.0.1:${address.port}/api/auth` }
}

async function createAccount(api, { email = 'buyer@example.test', password = 'Current-password-1' } = {}) {
  const response = await fetch(`${api.baseUrl}/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Test Buyer', email, password }),
  })
  return { response, body: await response.json() }
}

async function login(api, email = 'buyer@example.test', password = 'Current-password-1') {
  const response = await fetch(`${api.baseUrl}/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  })
  return { response, body: await response.json() }
}

async function adminLogin(api, identifier, password = 'Admin-password-1') {
  const response = await fetch(`${api.baseUrl}/admin-login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier, password }),
  })
  return { response, body: await response.json() }
}

async function requestReset(api, email = 'buyer@example.test') {
  const response = await fetch(`${api.baseUrl}/forgot-password`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email }),
  })
  return response
}

async function requestAdminReset(api, email = 'admin@example.test') {
  const response = await fetch(`${api.baseUrl}/admin-forgot-password`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email }),
  })
  return response
}

test('initial admin setup creates one hashed admin and disables itself afterward', async (t) => {
  const setupKey = 'test-only-owner-setup-key-1234567890'
  const api = await startApi(t, { initialAdminSetupKey: setupKey })
  const request = () => fetch(`${api.baseUrl}/admin-setup`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Admin-Setup-Key': setupKey },
    body: JSON.stringify({
      name: 'Initial Admin',
      email: 'initial-admin@example.test',
      password: 'Initial-admin-password-1',
      confirmPassword: 'Initial-admin-password-1',
      confirmDatabaseName: 'uvs_test',
      confirmProjectReference: PREVIEW_PROJECT_REFERENCE,
    }),
  })
  const response = await request()
  assert.equal(response.status, 201)
  const body = await response.json()
  assert.equal(body.data.message, 'Initial administrator created. Sign in to continue.')
  const admin = [...api.prisma.users.values()][0]
  assert.match(admin.id, /^user-/)
  assert.equal(admin.role, 'admin')
  assert.equal(await bcrypt.compare('Initial-admin-password-1', admin.passwordHash), true)
  assert.equal(JSON.stringify(body).includes('Initial-admin-password-1'), false)
  assert.equal(JSON.stringify(body).includes(admin.passwordHash), false)
  assert.equal(JSON.stringify(await (await request()).json()).includes(admin.passwordHash), false)
  const repeated = await request()
  assert.equal(repeated.status, 409)
  assert.equal(api.prisma.users.size, 1)
  assert.equal((await adminLogin(api, admin.email, 'Initial-admin-password-1')).response.status, 200)
})

test('a short initial admin setup key keeps provisioning unavailable', async (t) => {
  const setupKey = 'too-short'
  const api = await startApi(t, { initialAdminSetupKey: setupKey })
  const response = await fetch(`${api.baseUrl}/admin-setup`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Admin-Setup-Key': setupKey },
    body: JSON.stringify({}),
  })

  assert.equal(response.status, 404)
  assert.equal(api.prisma.users.size, 0)
})

test('Preview Admin setup provisions only through the existing keyed flow and approved target', async (t) => {
  const setupKey = 'test-only-preview-owner-setup-key-123456'
  const projectReference = PREVIEW_PROJECT_REFERENCE
  const api = await startApi(t, {
    initialAdminSetupKey: setupKey,
    initialAdminSetupTarget: {
      nodeEnv: 'production',
      vercelEnv: 'preview',
      databaseUrl: `postgresql://postgres.${projectReference}:synthetic-password@aws-0-region.pooler.supabase.com:6543/postgres`,
      directUrl: `postgresql://postgres:synthetic-password@db.${projectReference}.supabase.co:5432/postgres`,
    },
  })
  const body = {
    name: 'Preview Admin',
    email: 'preview-admin@example.test',
    password: 'Preview-admin-password-1',
    confirmPassword: 'Preview-admin-password-1',
    confirmDatabaseName: 'postgres',
    confirmProjectReference: projectReference,
  }
  const unauthorized = await fetch(`${api.baseUrl}/admin-setup`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  assert.equal(unauthorized.status, 404)
  assert.equal(api.prisma.users.size, 0)

  const developmentEndpoint = await fetch(`${api.baseUrl}/admin-setup-development`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Admin-Setup-Key': setupKey },
    body: JSON.stringify(body),
  })
  assert.equal(developmentEndpoint.status, 500)
  assert.equal(api.prisma.users.size, 0)

  const response = await fetch(`${api.baseUrl}/admin-setup`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Admin-Setup-Key': setupKey },
    body: JSON.stringify(body),
  })
  assert.equal(response.status, 201)
  assert.equal((await response.text()).includes(setupKey), false)
  const admin = [...api.prisma.users.values()][0]
  assert.equal(admin.role, 'admin')
  assert.equal((await adminLogin(api, admin.email, body.password)).response.status, 200)
})

test('Development Admin setup uses its separate local-only endpoint', async (t) => {
  const setupKey = 'test-only-development-owner-setup-key-123456'
  const api = await startApi(t, {
    initialAdminSetupKey: setupKey,
    initialAdminSetupTarget: DEVELOPMENT_ADMIN_SETUP_TARGET,
  })
  const body = {
    name: 'Development Admin',
    email: 'development-admin@example.test',
    password: 'Development-admin-password-1',
    confirmPassword: 'Development-admin-password-1',
    confirmDatabaseName: 'uvs_dev',
    confirmProjectReference: '',
  }
  const previewResponse = await fetch(`${api.baseUrl}/admin-setup`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Admin-Setup-Key': setupKey },
    body: JSON.stringify(body),
  })
  assert.equal(previewResponse.status, 500)
  assert.equal(api.prisma.users.size, 0)

  const response = await fetch(`${api.baseUrl}/admin-setup-development`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Admin-Setup-Key': setupKey },
    body: JSON.stringify(body),
  })
  assert.equal(response.status, 201)
  const admin = [...api.prisma.users.values()][0]
  assert.equal(admin.role, 'admin')
  assert.equal((await adminLogin(api, admin.email, body.password)).response.status, 200)
})

test('Development Admin setup rejects Production and Staging Supabase targets', async (t) => {
  const setupKey = 'test-only-development-owner-setup-key-123456'
  for (const projectReference of ['awsmydslvxuujzetlptc', PREVIEW_PROJECT_REFERENCE]) {
    const remoteUrl = `postgresql://postgres.${projectReference}:synthetic-password@aws-0-region.pooler.supabase.com:6543/postgres`
    const api = await startApi(t, {
      initialAdminSetupKey: setupKey,
      initialAdminSetupTarget: {
        nodeEnv: 'development',
        databaseUrl: remoteUrl,
        directUrl: remoteUrl,
      },
    })
    const response = await fetch(`${api.baseUrl}/admin-setup-development`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Admin-Setup-Key': setupKey },
      body: JSON.stringify({
        name: 'Rejected Admin',
        email: `rejected-${projectReference}@example.test`,
        password: 'Development-admin-password-1',
        confirmPassword: 'Development-admin-password-1',
        confirmDatabaseName: 'postgres',
        confirmProjectReference: '',
      }),
    })
    assert.equal(response.status, 500)
    assert.equal(api.prisma.users.size, 0)
  }
})

test('Preview Admin setup rejects Production environment configuration before querying users', async (t) => {
  const setupKey = 'test-only-preview-owner-setup-key-123456'
  const api = await startApi(t, {
    initialAdminSetupKey: setupKey,
    initialAdminSetupTarget: {
      ...PREVIEW_ADMIN_SETUP_TARGET,
      vercelEnv: 'production',
    },
  })
  let userCountCalls = 0
  const originalCount = api.prisma.user.count
  api.prisma.user.count = async (...args) => {
    userCountCalls += 1
    return originalCount(...args)
  }
  const response = await fetch(`${api.baseUrl}/admin-setup`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Admin-Setup-Key': setupKey },
    body: JSON.stringify({
      name: 'Preview Admin',
      email: 'preview-admin@example.test',
      password: 'Preview-admin-password-1',
      confirmPassword: 'Preview-admin-password-1',
      confirmDatabaseName: 'uvs_test',
      confirmProjectReference: PREVIEW_PROJECT_REFERENCE,
    }),
  })
  assert.equal(response.status, 500)
  assert.equal(userCountCalls, 0)
  assert.equal(api.prisma.users.size, 0)
})

test('initial admin setup rejects missing authorization and mismatched confirmation', async (t) => {
  const setupKey = 'test-only-owner-setup-key-1234567890'
  const api = await startApi(t, { initialAdminSetupKey: setupKey })
  const body = {
    name: 'Initial Admin',
    email: 'initial-admin@example.test',
    password: 'Initial-admin-password-1',
    confirmPassword: 'Different-password-2',
    confirmDatabaseName: 'uvs_test',
    confirmProjectReference: PREVIEW_PROJECT_REFERENCE,
  }
  const unauthorized = await fetch(`${api.baseUrl}/admin-setup`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  assert.equal(unauthorized.status, 404)
  const mismatch = await fetch(`${api.baseUrl}/admin-setup`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Admin-Setup-Key': setupKey },
    body: JSON.stringify(body),
  })
  assert.equal(mismatch.status, 400)
  assert.equal(api.prisma.users.size, 0)
})

test('initial admin setup cannot create a second administrator if one already exists', async (t) => {
  const setupKey = 'test-only-owner-setup-key-1234567890'
  const api = await startApi(t, { initialAdminSetupKey: setupKey })
  await createAccount(api)
  ;[...api.prisma.users.values()][0].role = 'admin'
  const response = await fetch(`${api.baseUrl}/admin-setup`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Admin-Setup-Key': setupKey },
    body: JSON.stringify({
      name: 'Second Admin',
      email: 'second-admin@example.test',
      password: 'Initial-admin-password-1',
      confirmPassword: 'Initial-admin-password-1',
      confirmDatabaseName: 'uvs_test',
      confirmProjectReference: PREVIEW_PROJECT_REFERENCE,
    }),
  })
  assert.equal(response.status, 409)
  assert.equal(api.prisma.users.size, 1)
})

test('initial admin setup does not promote or modify a customer whose email is supplied', async (t) => {
  const setupKey = 'test-only-owner-setup-key-1234567890'
  const api = await startApi(t, { initialAdminSetupKey: setupKey })
  await createAccount(api, { email: 'buyer@example.test' })
  const customer = [...api.prisma.users.values()][0]
  const originalHash = customer.passwordHash
  const response = await fetch(`${api.baseUrl}/admin-setup`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Admin-Setup-Key': setupKey },
    body: JSON.stringify({
      name: 'Attempted Admin',
      email: 'buyer@example.test',
      password: 'Initial-admin-password-1',
      confirmPassword: 'Initial-admin-password-1',
      confirmDatabaseName: 'uvs_test',
      confirmProjectReference: PREVIEW_PROJECT_REFERENCE,
    }),
  })
  assert.equal(response.status, 409)
  assert.equal(customer.role, 'customer')
  assert.equal(customer.passwordHash, originalHash)
  assert.equal(api.prisma.users.size, 1)
})

test('initial admin setup rejects a mismatched database confirmation before querying users', async (t) => {
  const setupKey = 'test-only-owner-setup-key-1234567890'
  const api = await startApi(t, { initialAdminSetupKey: setupKey })
  let userCountCalls = 0
  const originalCount = api.prisma.user.count
  api.prisma.user.count = async (...args) => {
    userCountCalls += 1
    return originalCount(...args)
  }
  const response = await fetch(`${api.baseUrl}/admin-setup`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Admin-Setup-Key': setupKey },
    body: JSON.stringify({
      name: 'Initial Admin',
      email: 'initial-admin@example.test',
      password: 'Initial-admin-password-1',
      confirmPassword: 'Initial-admin-password-1',
      confirmDatabaseName: 'different_database',
      confirmProjectReference: PREVIEW_PROJECT_REFERENCE,
    }),
  })
  assert.equal(response.status, 400)
  assert.equal(userCountCalls, 0)
  assert.equal(api.prisma.users.size, 0)
})

test('registration stores a password hash and returns a bearer token', async (t) => {
  const api = await startApi(t)
  const { response, body } = await createAccount(api)
  assert.equal(response.status, 201)
  assert.equal(body.data.user.email, 'buyer@example.test')
  assert.equal(typeof body.data.token, 'string')
  assert.equal(body.data.token.split('.').length, 3)
  const user = [...api.prisma.users.values()][0]
  assert.notEqual(user.passwordHash, 'Current-password-1')
  assert.equal(await bcrypt.compare('Current-password-1', user.passwordHash), true)
  assert.equal([...api.prisma.sessions.values()][0].tokenHash.length, 64)
  assert.notEqual([...api.prisma.sessions.values()][0].tokenHash, body.data.token)
  assert.equal(JSON.stringify(body).includes(user.passwordHash), false)
})

test('Google sign-in verifies the ID token, creates a customer profile, and returns a session', async (t) => {
  let verification
  const api = await startApi(t, {
    googleClientId: 'google-client-id',
    googleIdentityClient: {
      verifyIdToken: async (options) => {
        verification = options
        return { getPayload: () => ({ email: 'buyer@example.test', email_verified: true, name: 'Google Buyer' }) }
      },
    },
  })
  const response = await fetch(`${api.baseUrl}/google`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ credential: 'verified-id-token' }),
  })
  const body = await response.json()
  assert.equal(response.status, 200)
  assert.deepEqual(verification, { idToken: 'verified-id-token', audience: 'google-client-id' })
  assert.equal(body.data.user.email, 'buyer@example.test')
  assert.equal(body.data.user.name, 'Google Buyer')
  assert.equal(typeof body.data.token, 'string')
  assert.equal(api.prisma.users.size, 1)
  assert.equal(api.prisma.sessions.size, 1)
  assert.equal(await bcrypt.compare('verified-id-token', [...api.prisma.users.values()][0].passwordHash), false)
})

test('Google sign-in rejects unverified emails and does not grant administrator sessions', async (t) => {
  let verified = false
  const api = await startApi(t, {
    googleClientId: 'google-client-id',
    googleIdentityClient: {
      verifyIdToken: async () => ({
        getPayload: () => ({ email: 'buyer@example.test', email_verified: verified, name: 'Google Buyer' }),
      }),
    },
  })
  const requestGoogle = () => fetch(`${api.baseUrl}/google`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ credential: 'verified-id-token' }),
  })
  assert.equal((await requestGoogle()).status, 401)
  assert.equal(api.prisma.users.size, 0)

  verified = true
  await createAccount(api)
  ;[...api.prisma.users.values()][0].role = 'admin'
  const sessionsBeforeGoogleAdminLogin = api.prisma.sessions.size
  assert.equal((await requestGoogle()).status, 403)
  assert.equal(api.prisma.sessions.size, sessionsBeforeGoogleAdminLogin)
})

test('duplicate registration is rejected', async (t) => {
  const api = await startApi(t)
  assert.equal((await createAccount(api)).response.status, 201)
  const duplicate = await createAccount(api)
  assert.equal(duplicate.response.status, 409)
})

test('public registration and customer profile APIs reject administrator role assignment', async (t) => {
  const api = await startApi(t)
  const registration = await fetch(`${api.baseUrl}/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: 'Attempted Admin',
      email: 'attempted-admin@example.test',
      password: 'Customer-password-123',
      role: 'admin',
    }),
  })
  assert.equal(registration.status, 400)
  assert.equal(api.prisma.users.size, 0)

  const { body } = await createAccount(api)
  const headers = { Authorization: `Bearer ${body.data.token}`, 'Content-Type': 'application/json' }
  for (const [method, profile] of [
    ['PATCH', { phone: '+919876543210', role: 'admin' }],
    ['PUT', { name: 'Attempted Admin', role: 'admin' }],
  ]) {
    const response = await fetch(`${api.baseUrl}/me`, {
      method,
      headers,
      body: JSON.stringify(profile),
    })
    assert.equal(response.status, 400)
  }
  assert.equal(api.prisma.users.get(body.data.user.id).role, 'customer')
})

test('login issues a persisted session token', async (t) => {
  const api = await startApi(t)
  await createAccount(api)
  const { response, body } = await login(api)
  assert.equal(response.status, 200)
  assert.equal(body.data.user.email, 'buyer@example.test')
  assert.equal(typeof body.data.token, 'string')
  assert.equal(api.prisma.sessions.size, 2)
})

test('valid customer credentials need a session signing key to complete login', async (t) => {
  const api = await startApi(t)
  await createAccount(api)
  const user = [...api.prisma.users.values()][0]
  assert.equal(user.role, 'customer')
  assert.equal(await bcrypt.compare('Current-password-1', user.passwordHash), true)

  const signingSecret = process.env.AUTH_JWT_SECRET
  delete process.env.AUTH_JWT_SECRET
  try {
    const { response } = await login(api)
    assert.equal(response.status, 503)
    assert.equal(api.prisma.sessions.size, 1)
  } finally {
    if (signingSecret === undefined) delete process.env.AUTH_JWT_SECRET
    else process.env.AUTH_JWT_SECRET = signingSecret
  }
})

test('invalid login returns a generic unauthorized error', async (t) => {
  const api = await startApi(t)
  await createAccount(api)
  const { response, body } = await login(api, 'buyer@example.test', 'incorrect-password')
  assert.equal(response.status, 401)
  assert.equal(body.error.message, 'Email or password is incorrect.')
})

test('admin login accepts an existing admin email or user ID and rejects customers', async (t) => {
  const api = await startApi(t)
  const adminPasswordHash = await bcrypt.hash('Admin-password-1', 12)
  const admin = {
    id: 'admin-user-id',
    name: 'Test Admin',
    email: 'admin@example.test',
    passwordHash: adminPasswordHash,
    role: 'admin',
  }
  api.prisma.users.set(admin.id, admin)
  await createAccount(api)

  const byEmail = await adminLogin(api, ' ADMIN@EXAMPLE.TEST ')
  assert.equal(byEmail.response.status, 200)
  assert.equal(byEmail.body.data.user.id, admin.id)

  const byId = await adminLogin(api, admin.id)
  assert.equal(byId.response.status, 200)
  assert.equal(byId.body.data.user.id, admin.id)

  const customerAttempt = await adminLogin(api, 'buyer@example.test', 'Current-password-1')
  assert.equal(customerAttempt.response.status, 401)
  assert.equal(customerAttempt.body.error.message, 'Admin email, user ID, or password is incorrect.')

  const wrongPassword = await adminLogin(api, 'admin@example.test', 'Wrong-password-1')
  assert.equal(wrongPassword.response.status, 401)
})

test('authenticated GET /me returns only the public profile', async (t) => {
  const api = await startApi(t)
  const { body } = await createAccount(api)
  const response = await fetch(`${api.baseUrl}/me`, { headers: { Authorization: `Bearer ${body.data.token}` } })
  const result = await response.json()
  assert.equal(response.status, 200)
  assert.deepEqual(Object.keys(result.data).sort(), ['createdAt', 'email', 'id', 'name', 'phone'])
})

test('authenticated routes reject a JWT whose signature was changed', async (t) => {
  const api = await startApi(t)
  const { body } = await createAccount(api)
  const [header, payload, signature] = body.data.token.split('.')
  const tamperedToken = `${header}.${payload}.${signature[0] === 'a' ? 'b' : 'a'}${signature.slice(1)}`
  const response = await fetch(`${api.baseUrl}/me`, {
    headers: { Authorization: `Bearer ${tamperedToken}` },
  })
  assert.equal(response.status, 401)
})

test('GET /me requires an authenticated session', async (t) => {
  const api = await startApi(t)
  const response = await fetch(`${api.baseUrl}/me`)
  assert.equal(response.status, 401)
})

test('PATCH and PUT /me validate and update the profile', async (t) => {
  const api = await startApi(t)
  const { body } = await createAccount(api)
  const headers = { Authorization: `Bearer ${body.data.token}`, 'Content-Type': 'application/json' }
  const patched = await fetch(`${api.baseUrl}/me`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify({ phone: '+919876543210' }),
  })
  assert.equal(patched.status, 200)
  assert.equal((await patched.json()).data.phone, '+919876543210')

  const replaced = await fetch(`${api.baseUrl}/me`, {
    method: 'PUT',
    headers,
    body: JSON.stringify({ name: 'Updated Buyer' }),
  })
  const result = await replaced.json()
  assert.equal(replaced.status, 200)
  assert.equal(result.data.name, 'Updated Buyer')
  assert.equal(result.data.phone, null)

  for (const invalidBody of [{ name: ' ' }, { phone: 'not-a-phone' }, { userId: 'another-user' }, { passwordHash: 'unexpected' }]) {
    const invalid = await fetch(`${api.baseUrl}/me`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify(invalidBody),
    })
    assert.equal(invalid.status, 400)
  }
})

test('logout persistently revokes the current session', async (t) => {
  const api = await startApi(t)
  const { body } = await createAccount(api)
  const headers = { Authorization: `Bearer ${body.data.token}` }
  const logout = await fetch(`${api.baseUrl}/logout`, { method: 'POST', headers })
  assert.equal(logout.status, 204)
  const afterLogout = await fetch(`${api.baseUrl}/me`, { headers })
  assert.equal(afterLogout.status, 401)
  assert.ok([...api.prisma.sessions.values()][0].revokedAt instanceof Date)
})

test('revoked and expired sessions are rejected', async (t) => {
  const api = await startApi(t)
  const first = await createAccount(api)
  const firstSession = [...api.prisma.sessions.values()][0]
  firstSession.revokedAt = new Date()
  const revokedResponse = await fetch(`${api.baseUrl}/me`, { headers: { Authorization: `Bearer ${first.body.data.token}` } })
  assert.equal(revokedResponse.status, 401)

  const second = await createAccount(api, { email: 'second@example.test' })
  const secondSession = [...api.prisma.sessions.values()].find((session) => session.userId !== firstSession.userId)
  secondSession.expiresAt = new Date(Date.now() - 1000)
  const expiredResponse = await fetch(`${api.baseUrl}/me`, { headers: { Authorization: `Bearer ${second.body.data.token}` } })
  assert.equal(expiredResponse.status, 401)
})

test('change-password verifies the current password and revokes sessions', async (t) => {
  const api = await startApi(t)
  const { body } = await createAccount(api)
  const response = await fetch(`${api.baseUrl}/change-password`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${body.data.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ currentPassword: 'Current-password-1', newPassword: 'New-password-2' }),
  })
  assert.equal(response.status, 200)
  assert.ok([...api.prisma.sessions.values()].every((session) => session.revokedAt instanceof Date))
  assert.equal((await login(api)).response.status, 401)
  assert.equal((await login(api, 'buyer@example.test', 'New-password-2')).response.status, 200)
})

test('admin change-password rejects an incorrect current password without changing the account', async (t) => {
  const api = await startApi(t)
  const { body } = await createAccount(api, { email: 'admin@example.test' })
  const admin = [...api.prisma.users.values()][0]
  admin.role = 'admin'
  const previousHash = admin.passwordHash
  const currentSession = [...api.prisma.sessions.values()][0]
  const response = await fetch(`${api.baseUrl}/admin/change-password`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${body.data.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      currentPassword: 'Incorrect-password-1',
      newPassword: 'New-admin-password-2',
      confirmPassword: 'New-admin-password-2',
    }),
  })
  assert.equal(response.status, 400)
  assert.equal(admin.passwordHash, previousHash)
  assert.equal(currentSession.revokedAt, null)
})

test('admin change-password rejects a mismatched confirmation', async (t) => {
  const api = await startApi(t)
  const { body } = await createAccount(api, { email: 'admin@example.test' })
  ;[...api.prisma.users.values()][0].role = 'admin'
  const response = await fetch(`${api.baseUrl}/admin/change-password`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${body.data.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      currentPassword: 'Current-password-1',
      newPassword: 'New-admin-password-2',
      confirmPassword: 'Different-password-3',
    }),
  })
  assert.equal(response.status, 400)
  assert.equal((await adminLogin(api, 'admin@example.test', 'Current-password-1')).response.status, 200)
})

test('admin change-password updates the authenticated admin and revokes every session', async (t) => {
  const api = await startApi(t)
  const { body } = await createAccount(api, { email: 'admin@example.test' })
  const admin = [...api.prisma.users.values()][0]
  admin.role = 'admin'
  const currentSession = [...api.prisma.sessions.values()][0]
  const resetToken = await api.prisma.passwordResetToken.create({
    data: { userId: admin.id, tokenHash: 'd'.repeat(64), expiresAt: new Date(Date.now() + 60_000) },
  })
  const secondSession = await api.prisma.authSession.create({
    data: { userId: admin.id, tokenHash: 'b'.repeat(64), expiresAt: new Date(Date.now() + 60_000) },
  })
  const response = await fetch(`${api.baseUrl}/admin/change-password`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${body.data.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      currentPassword: 'Current-password-1',
      newPassword: 'New-admin-password-2',
      confirmPassword: 'New-admin-password-2',
    }),
  })
  assert.equal(response.status, 200)
  assert.equal(await bcrypt.compare('New-admin-password-2', admin.passwordHash), true)
  assert.equal(admin.role, 'admin')
  assert.ok(currentSession.revokedAt instanceof Date)
  assert.ok(secondSession.revokedAt instanceof Date)
  assert.ok(resetToken.consumedAt instanceof Date)
  const currentSessionResponse = await fetch(`${api.baseUrl}/me`, { headers: { Authorization: `Bearer ${body.data.token}` } })
  assert.equal(currentSessionResponse.status, 401)
  assert.equal((await adminLogin(api, 'admin@example.test', 'New-admin-password-2')).response.status, 200)
})

test('admin account update verifies password, rejects duplicate email, and revokes sessions after email change', async (t) => {
  const api = await startApi(t)
  const { body } = await createAccount(api, { email: 'admin@example.test' })
  const admin = [...api.prisma.users.values()][0]
  admin.role = 'admin'
  const customer = await createAccount(api, { email: 'customer@example.test' })
  const customerRecord = [...api.prisma.users.values()].find((user) => user.id === customer.body.data.user.id)
  const adminSession = [...api.prisma.sessions.values()].find((session) => session.userId === admin.id)
  const secondAdminSession = await api.prisma.authSession.create({
    data: { userId: admin.id, tokenHash: 'c'.repeat(64), expiresAt: new Date(Date.now() + 60_000) },
  })
  const request = (payload, token = body.data.token) => fetch(`${api.baseUrl}/admin/account`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })

  assert.equal((await request({
    name: 'Admin Updated',
    email: 'customer@example.test',
    currentPassword: 'Current-password-1',
  }, customer.body.data.token)).status, 403)
  assert.equal((await request({
    name: 'Admin Updated',
    email: 'customer@example.test',
    currentPassword: 'Wrong-password-2',
  })).status, 400)
  assert.equal((await request({
    name: 'Admin Updated',
    email: 'customer@example.test',
    currentPassword: 'Current-password-1',
  })).status, 409)
  assert.equal((await request({
    name: 'Admin Updated',
    email: 'new-admin@example.test',
    currentPassword: 'Current-password-1',
  })).status, 200)
  assert.equal(admin.email, 'new-admin@example.test')
  assert.equal(admin.name, 'Admin Updated')
  assert.equal(admin.role, 'admin')
  assert.ok(adminSession.revokedAt instanceof Date)
  assert.ok(secondAdminSession.revokedAt instanceof Date)
  assert.equal(customerRecord.email, 'customer@example.test')
  assert.equal(customerRecord.role, 'customer')
  assert.equal(await bcrypt.compare('Current-password-1', customerRecord.passwordHash), true)
})

test('customers cannot use the admin change-password endpoint', async (t) => {
  const api = await startApi(t)
  const { body } = await createAccount(api)
  const response = await fetch(`${api.baseUrl}/admin/change-password`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${body.data.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      currentPassword: 'Current-password-1',
      newPassword: 'New-admin-password-2',
      confirmPassword: 'New-admin-password-2',
    }),
  })
  assert.equal(response.status, 403)
})

test('forgot-password sends a reset token without disclosing the raw token', async (t) => {
  let deliveredToken
  const api = await startApi(t, {
    emailConfigured: true,
    sendResetEmail: async ({ token }) => { deliveredToken = token },
  })
  await createAccount(api)
  const response = await requestReset(api)
  const body = await response.json()
  const resetRecord = [...api.prisma.resetTokens.values()][0]
  assert.equal(response.status, 202)
  assert.match(body.data.message, /If an account matches/)
  assert.equal(typeof deliveredToken, 'string')
  assert.notEqual(resetRecord.tokenHash, deliveredToken)
  assert.equal(JSON.stringify(body).includes(deliveredToken), false)
  const unknownResponse = await requestReset(api, 'missing@example.test')
  assert.equal(unknownResponse.status, 202)
  assert.deepEqual(await unknownResponse.json(), body)
})

test('admin-only reset flow sends a single-use code and resets the existing admin password', async (t) => {
  let deliveredToken
  const api = await startApi(t, {
    emailConfigured: true,
    sendResetEmail: async ({ token }) => { deliveredToken = token },
  })
  await createAccount(api, { email: 'admin@example.test' })
  const admin = [...api.prisma.users.values()][0]
  admin.role = 'admin'

  const resetRequest = await requestAdminReset(api, 'ADMIN@example.test')
  const resetBody = await resetRequest.json()
  const resetRecord = [...api.prisma.resetTokens.values()][0]
  assert.equal(resetRequest.status, 202)
  assert.match(resetBody.data.message, /If an account matches/)
  assert.equal(JSON.stringify(resetBody).includes(deliveredToken), false)
  assert.notEqual(resetRecord.tokenHash, deliveredToken)
  assert.ok(resetRecord.expiresAt > new Date())
  assert.ok(resetRecord.expiresAt <= new Date(Date.now() + 60 * 60 * 1000))

  const resetResponse = await fetch(`${api.baseUrl}/reset-password`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token: deliveredToken, password: 'Replacement-password-3' }),
  })
  assert.equal(resetResponse.status, 200)
  assert.equal(admin.role, 'admin')
  assert.ok([...api.prisma.sessions.values()].every((session) => session.revokedAt instanceof Date))
  assert.equal((await adminLogin(api, admin.email, 'Replacement-password-3')).response.status, 200)
})

test('admin-only reset flow does not send codes to non-admin accounts', async (t) => {
  let sendCount = 0
  const api = await startApi(t, {
    emailConfigured: true,
    sendResetEmail: async () => { sendCount += 1 },
  })
  await createAccount(api)

  const response = await requestAdminReset(api, 'buyer@example.test')
  assert.equal(response.status, 202)
  assert.match((await response.json()).data.message, /If an account matches/)
  assert.equal(sendCount, 0)
  assert.equal(api.prisma.resetTokens.size, 0)
})

test('admin-only reset delivery failure does not disclose account or provider details', async (t) => {
  let deliveredToken
  const api = await startApi(t, {
    emailConfigured: true,
    sendResetEmail: async ({ token }) => {
      deliveredToken = token
      throw new Error('provider failure with private data')
    },
  })
  await createAccount(api, { email: 'admin@example.test' })
  ;[...api.prisma.users.values()][0].role = 'admin'

  const response = await requestAdminReset(api)
  const body = await response.json()
  assert.equal(response.status, 202)
  assert.match(body.data.message, /If an account matches/)
  assert.match(body.data.message, /contact the project owner/)
  assert.equal(JSON.stringify(body).includes(deliveredToken), false)
  assert.equal(api.prisma.resetTokens.size, 0)
})

test('forgot-password reports unavailable when email is not configured', async (t) => {
  const api = await startApi(t)
  await createAccount(api)
  const response = await requestReset(api)
  assert.equal(response.status, 503)
  assert.equal(api.prisma.resetTokens.size, 0)
})

test('forgot-password response does not disclose email delivery failures', async (t) => {
  const api = await startApi(t, {
    emailConfigured: true,
    sendResetEmail: async () => { throw new Error('provider failure') },
  })
  await createAccount(api)
  const knownResponse = await requestReset(api)
  const unknownResponse = await requestReset(api, 'missing@example.test')
  assert.equal(knownResponse.status, 202)
  assert.deepEqual(await knownResponse.json(), await unknownResponse.json())
  assert.equal(api.prisma.resetTokens.size, 0)
})

test('expired password-reset token is rejected', async (t) => {
  let deliveredToken
  const api = await startApi(t, {
    emailConfigured: true,
    sendResetEmail: async ({ token }) => { deliveredToken = token },
  })
  await createAccount(api, { email: 'admin@example.test' })
  ;[...api.prisma.users.values()][0].role = 'admin'
  await requestAdminReset(api)
  ;[...api.prisma.resetTokens.values()][0].expiresAt = new Date(Date.now() - 1000)
  const response = await fetch(`${api.baseUrl}/reset-password`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token: deliveredToken, password: 'Replacement-password-3' }),
  })
  assert.equal(response.status, 400)
})

test('used password-reset token is rejected on reuse', async (t) => {
  let deliveredToken
  const api = await startApi(t, {
    emailConfigured: true,
    sendResetEmail: async ({ token }) => { deliveredToken = token },
  })
  await createAccount(api, { email: 'admin@example.test' })
  ;[...api.prisma.users.values()][0].role = 'admin'
  await requestAdminReset(api)
  const options = {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token: deliveredToken, password: 'Replacement-password-3' }),
  }
  assert.equal((await fetch(`${api.baseUrl}/reset-password`, options)).status, 200)
  assert.equal((await fetch(`${api.baseUrl}/reset-password`, options)).status, 400)
})

test('password reset updates the password and revokes existing sessions', async (t) => {
  let deliveredToken
  const api = await startApi(t, {
    emailConfigured: true,
    sendResetEmail: async ({ token }) => { deliveredToken = token },
  })
  const registration = await createAccount(api)
  await requestReset(api)
  const response = await fetch(`${api.baseUrl}/reset-password`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token: deliveredToken, password: 'Replacement-password-3' }),
  })
  assert.equal(response.status, 200)
  assert.equal((await fetch(`${api.baseUrl}/me`, { headers: { Authorization: `Bearer ${registration.body.data.token}` } })).status, 401)
  assert.equal((await login(api, 'buyer@example.test', 'Replacement-password-3')).response.status, 200)
})


test('JWT verification allows up to 30 seconds of iat clock skew and rejects larger skew', async (t) => {
  const { createHmac } = await import('node:crypto')
  const api = await startApi(t)
  const user = await api.prisma.user.create({
    data: { name: 'Skew User', email: 'skew@example.test', passwordHash: 'placeholder' },
  })
  const makeSkewedToken = async (skewSeconds) => {
    const issuedAt = Math.floor(Date.now() / 1000) + skewSeconds
    const expiresAt = issuedAt + 7 * 24 * 60 * 60
    const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url')
    const unsigned = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({
      sub: user.id,
      iss: 'uvsprime-api',
      aud: 'uvsprime-customer-api',
      iat: issuedAt,
      exp: expiresAt,
      jti: `jti-${skewSeconds}`,
    })}`
    const signature = createHmac('sha256', process.env.AUTH_JWT_SECRET).update(unsigned).digest('base64url')
    const token = `${unsigned}.${signature}`
    const { hashToken } = await import('./auth.js')
    await api.prisma.authSession.create({
      data: { userId: user.id, tokenHash: hashToken(token), expiresAt: new Date(expiresAt * 1000) },
    })
    return token
  }

  const withinSkew = await makeSkewedToken(15)
  const beyondSkew = await makeSkewedToken(45)

  assert.equal((await fetch(`${api.baseUrl}/me`, { headers: { Authorization: `Bearer ${withinSkew}` } })).status, 200)
  assert.equal((await fetch(`${api.baseUrl}/me`, { headers: { Authorization: `Bearer ${beyondSkew}` } })).status, 401)
})


test('reset-password and existing-user Google sign-in avoid unnecessary bcrypt hashing', async (t) => {
  const originalHash = bcrypt.hash
  let hashCalls = 0
  bcrypt.hash = (...args) => {
    hashCalls += 1
    return originalHash.apply(bcrypt, args)
  }
  t.after(() => { bcrypt.hash = originalHash })

  const api = await startApi(t, {
    googleClientId: 'test-google-client-id',
    googleIdentityClient: {
      verifyIdToken: async () => ({
        getPayload: () => ({ email: 'existing-google@example.test', email_verified: true, name: 'Existing Google' }),
      }),
    },
  })

  // 1. Invalid reset token must NOT invoke bcrypt.hash
  hashCalls = 0
  const invalidReset = await fetch(`${api.baseUrl}/reset-password`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token: 'a'.repeat(64), password: 'Replacement-password-3' }),
  })
  assert.equal(invalidReset.status, 400)
  assert.equal(hashCalls, 0)

  // 2. Existing Google customer login must NOT invoke bcrypt.hash
  await api.prisma.user.create({
    data: { name: 'Existing Google', email: 'existing-google@example.test', passwordHash: 'existing-hash' },
  })
  hashCalls = 0
  const googleLogin = await fetch(`${api.baseUrl}/google`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ credential: 'fake-id-token' }),
  })
  assert.equal(googleLogin.status, 200)
  assert.equal(hashCalls, 0)
})

test('HttpOnly SameSite=Lax session cookie is issued on login/register/admin-login, authenticates /me, and clears on logout', async (t) => {
  const originalVercelEnv = process.env.VERCEL_ENV
  process.env.VERCEL_ENV = 'preview'
  t.after(() => {
    if (originalVercelEnv === undefined) delete process.env.VERCEL_ENV
    else process.env.VERCEL_ENV = originalVercelEnv
  })

  const api = await startApi(t)
  const reg = await fetch(`${api.baseUrl}/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Cookie Buyer', email: 'cookie@example.test', password: 'Cookie-password-1' }),
  })
  assert.equal(reg.status, 201)
  const regCookie = reg.headers.get('set-cookie')
  assert.ok(regCookie)
  assert.match(regCookie, /^uvsprime_session=/)
  assert.match(regCookie, /;\s*Path=\/api\b/)
  assert.match(regCookie, /;\s*HttpOnly\b/)
  assert.match(regCookie, /;\s*SameSite=Lax\b/)
  assert.match(regCookie, /;\s*Secure\b/)

  const cookiePair = regCookie.split(';', 1)[0]
  const meByCookie = await fetch(`${api.baseUrl}/me`, {
    headers: { Cookie: cookiePair },
  })
  assert.equal(meByCookie.status, 200)
  assert.equal((await meByCookie.json()).data.email, 'cookie@example.test')

  const logout = await fetch(`${api.baseUrl}/logout`, {
    method: 'POST',
    headers: { Cookie: cookiePair },
  })
  assert.equal(logout.status, 204)
  const clearCookie = logout.headers.get('set-cookie')
  assert.ok(clearCookie)
  assert.match(clearCookie, /^uvsprime_session=;\s*Path=\/api\b/)
  assert.match(clearCookie, /;\s*Max-Age=0\b/)
  assert.match(clearCookie, /;\s*HttpOnly\b/)
  assert.match(clearCookie, /;\s*Secure\b/)

  // Revoked cookie fails /me and logout clears even when expired/revoked
  const afterLogout = await fetch(`${api.baseUrl}/me`, { headers: { Cookie: cookiePair } })
  assert.equal(afterLogout.status, 401)
  const staleLogout = await fetch(`${api.baseUrl}/logout`, {
    method: 'POST',
    headers: { Cookie: cookiePair },
  })
  assert.equal(staleLogout.status, 401)
  assert.match(staleLogout.headers.get('set-cookie') || '', /Max-Age=0/)
})

test('admin login and password change manage HttpOnly session cookie properly', async (t) => {
  const api = await startApi(t)
  const adminPasswordHash = await bcrypt.hash('Admin-password-1', 12)
  api.prisma.users.set('admin-cookie-id', {
    id: 'admin-cookie-id',
    name: 'Cookie Admin',
    email: 'admin-cookie@example.test',
    passwordHash: adminPasswordHash,
    role: 'admin',
  })
  const adminResp = await fetch(`${api.baseUrl}/admin-login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier: 'admin-cookie@example.test', password: 'Admin-password-1' }),
  })
  assert.equal(adminResp.status, 200)
  const cookieHeader = adminResp.headers.get('set-cookie')
  assert.match(cookieHeader || '', /^uvsprime_session=.*HttpOnly.*SameSite=Lax/)
  const cookiePair = cookieHeader.split(';', 1)[0]

  const changed = await fetch(`${api.baseUrl}/admin/change-password`, {
    method: 'POST',
    headers: { Cookie: cookiePair, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      currentPassword: 'Admin-password-1',
      newPassword: 'New-admin-password-2',
      confirmPassword: 'New-admin-password-2',
    }),
  })
  assert.equal(changed.status, 200)
  assert.match(changed.headers.get('set-cookie') || '', /Max-Age=0/)
})
