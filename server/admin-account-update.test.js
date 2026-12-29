import assert from 'node:assert/strict'
import bcrypt from 'bcryptjs'
import test from 'node:test'
import {
  ADMIN_ACCOUNT_UPDATE_OWNER_CONFIRMATION,
  updateExistingAdminAccount,
  validateAdminAccountUpdate,
  validateAdminAccountUpdateOwnerConfirmation,
} from './admin-account-update.js'

class MemoryPrisma {
  constructor(users) {
    this.users = new Map(users.map((user) => [user.id, { ...user }]))
    this.sessions = [
      { userId: 'admin-1', revokedAt: null },
      { userId: 'admin-1', revokedAt: new Date('2026-01-01T00:00:00.000Z') },
      { userId: 'customer-1', revokedAt: null },
    ]
    this.resetTokens = [
      { userId: 'admin-1', consumedAt: null },
      { userId: 'customer-1', consumedAt: null },
    ]
    this.createdUsers = 0
  }

  async $transaction(operation, options) {
    assert.deepEqual(options, { isolationLevel: 'Serializable' })
    return operation({
      user: {
        findUnique: async ({ where, select }) => {
          const found = where.id
            ? this.users.get(where.id)
            : [...this.users.values()].find((user) => user.email === where.email)
          return found
            ? Object.fromEntries(Object.keys(select).map((key) => [key, found[key]]))
            : null
        },
        findFirst: async ({ where, select }) => {
          const found = [...this.users.values()].find((user) =>
            user.email.toLowerCase() === where.email.equals.toLowerCase())
          return found
            ? Object.fromEntries(Object.keys(select).map((key) => [key, found[key]]))
            : null
        },
        updateMany: async ({ where, data }) => {
          const user = this.users.get(where.id)
          if (!user || user.role !== where.role) return { count: 0 }
          Object.assign(user, data)
          return { count: 1 }
        },
      },
      authSession: {
        updateMany: async ({ where, data }) => {
          const matching = this.sessions.filter((session) =>
            session.userId === where.userId && session.revokedAt === where.revokedAt)
          matching.forEach((session) => Object.assign(session, data))
          return { count: matching.length }
        },
      },
      passwordResetToken: {
        updateMany: async ({ where, data }) => {
          const matching = this.resetTokens.filter((token) =>
            token.userId === where.userId && token.consumedAt === where.consumedAt)
          matching.forEach((token) => Object.assign(token, data))
          return { count: matching.length }
        },
      },
    })
  }
}

const initialUsers = () => [
  {
    id: 'admin-1',
    name: 'Existing Admin',
    email: 'old-admin@example.test',
    passwordHash: 'old-hash',
    role: 'admin',
  },
  {
    id: 'customer-1',
    name: 'Existing Customer',
    email: 'Customer@Example.Test',
    passwordHash: 'customer-hash',
    role: 'customer',
  },
]

const validUpdate = {
  userId: 'admin-1',
  name: 'Updated Admin',
  email: ' UPDATED-ADMIN@EXAMPLE.TEST ',
  password: 'Secure-update-password-123',
}

test('admin update validates inputs and normalizes the email', () => {
  assert.deepEqual(validateAdminAccountUpdate(validUpdate), {
    ...validUpdate,
    email: 'updated-admin@example.test',
  })
  assert.throws(() => validateAdminAccountUpdate({ ...validUpdate, email: 'not-an-email' }))
  assert.throws(() => validateAdminAccountUpdate({ ...validUpdate, password: 'short' }))
  assert.throws(() => validateAdminAccountUpdate({ ...validUpdate, password: 'é'.repeat(37) }))
})

test('admin update requires the explicit owner authorization confirmation', () => {
  assert.equal(
    validateAdminAccountUpdateOwnerConfirmation(ADMIN_ACCOUNT_UPDATE_OWNER_CONFIRMATION),
    undefined,
  )
  assert.throws(
    () => validateAdminAccountUpdateOwnerConfirmation(''),
    /Owner authorization confirmation did not match/,
  )
})

test('admin update changes only the targeted admin and invalidates its sessions and reset links', async () => {
  const prisma = new MemoryPrisma(initialUsers())
  const customerBefore = { ...prisma.users.get('customer-1') }

  await updateExistingAdminAccount(prisma, validUpdate)

  const updatedAdmin = prisma.users.get('admin-1')
  assert.equal(updatedAdmin.name, 'Updated Admin')
  assert.equal(updatedAdmin.email, 'updated-admin@example.test')
  assert.equal(updatedAdmin.role, 'admin')
  assert.equal(await bcrypt.compare(validUpdate.password, updatedAdmin.passwordHash), true)
  assert.notEqual(updatedAdmin.passwordHash, validUpdate.password)
  assert.deepEqual(prisma.users.get('customer-1'), customerBefore)
  assert.equal(prisma.createdUsers, 0)
  assert.ok(prisma.sessions[0].revokedAt instanceof Date)
  assert.ok(prisma.sessions[1].revokedAt instanceof Date)
  assert.equal(prisma.sessions[2].revokedAt, null)
  assert.ok(prisma.resetTokens[0].consumedAt instanceof Date)
  assert.equal(prisma.resetTokens[1].consumedAt, null)
})

test('admin update rejects a missing ID or customer ID without modifying accounts', async () => {
  for (const userId of ['missing-user', 'customer-1']) {
    const prisma = new MemoryPrisma(initialUsers())
    const usersBefore = structuredClone([...prisma.users])
    await assert.rejects(
      updateExistingAdminAccount(prisma, { ...validUpdate, userId }),
      /does not belong to an existing admin/,
    )
    assert.deepEqual([...prisma.users], usersBefore)
    assert.equal(prisma.createdUsers, 0)
  }
})

test('admin update rejects an email owned by another account without changing either account', async () => {
  const prisma = new MemoryPrisma(initialUsers())
  const usersBefore = structuredClone([...prisma.users])

  await assert.rejects(
    updateExistingAdminAccount(prisma, { ...validUpdate, email: 'customer@example.test' }),
    /already used by another account/,
  )

  assert.deepEqual([...prisma.users], usersBefore)
  assert.ok(prisma.sessions.every((session) => session.revokedAt === null
    || session.revokedAt.getTime() === new Date('2026-01-01T00:00:00.000Z').getTime()))
  assert.ok(prisma.resetTokens.every((token) => token.consumedAt === null))
  assert.equal(prisma.createdUsers, 0)
})
