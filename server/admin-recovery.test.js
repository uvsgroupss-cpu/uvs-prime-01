import assert from 'node:assert/strict'
import bcrypt from 'bcryptjs'
import test from 'node:test'
import {
  captureRecoveryPassword,
  createValidatedRecoveryClient,
  recoverExistingAdminPassword,
  validateAdminRecoveryTarget,
  verifySingleAdminExists,
} from './admin-recovery.js'

const PRODUCTION_PROJECT_REFERENCE = 'awsmydslvxuujzetlptc'
const STAGING_PROJECT_REFERENCE = 'oyxcobiuevowdxjlqjsn'
const makeUrl = (host = '127.0.0.1', port = '5432', database = 'uvs_dev') =>
  `postgresql://developer:not-a-real-secret@${host}:${port}/${database}`
const validTarget = {
  nodeEnv: 'development',
  databaseUrl: makeUrl(),
  directUrl: makeUrl(),
}

test('recovery password is captured before dotenv can add an .env-only value', () => {
  const processEnvironmentBeforeDotenv = {}
  const capturedPassword = captureRecoveryPassword(processEnvironmentBeforeDotenv)

  processEnvironmentBeforeDotenv.ADMIN_RECOVERY_PASSWORD = 'dotenv-only-password'
  assert.equal(capturedPassword, undefined)
  assert.equal(captureRecoveryPassword({}), undefined)
})

class RecoveryPrisma {
  constructor(adminCount = 1) {
    this.users = Array.from({ length: adminCount }, (_, index) => ({
      id: `admin-${index + 1}`,
      role: 'admin',
      passwordHash: 'old-hash',
    })).concat({
      id: 'customer-1',
      role: 'customer',
      passwordHash: 'customer-hash',
    })
    this.sessions = [{ userId: 'admin-1', revokedAt: null }]
    this.resetTokens = [{ userId: 'admin-1', consumedAt: null }]
    this.writeCount = 0
    this.user = { count: async ({ where }) => this.users.filter((user) => user.role === where.role).length }
  }

  async $transaction(operation, options) {
    assert.deepEqual(options, { isolationLevel: 'Serializable' })
    return operation({
      user: {
        count: this.user.count,
        findFirst: async ({ where, select }) => {
          const user = this.users.find((candidate) => candidate.role === where.role)
          return user ? Object.fromEntries(Object.keys(select).map((key) => [key, user[key]])) : null
        },
        update: async ({ where, data }) => {
          this.writeCount += 1
          Object.assign(this.users.find((user) => user.id === where.id), data)
        },
      },
      authSession: {
        updateMany: async ({ where, data }) => {
          this.writeCount += 1
          for (const session of this.sessions) {
            if (session.userId === where.userId && session.revokedAt === where.revokedAt) Object.assign(session, data)
          }
        },
      },
      passwordResetToken: {
        updateMany: async ({ where, data }) => {
          this.writeCount += 1
          for (const token of this.resetTokens) {
            if (token.userId === where.userId && token.consumedAt === where.consumedAt) Object.assign(token, data)
          }
        },
      },
    })
  }
}

test('recovery accepts only matching loopback Development database URLs', () => {
  assert.deepEqual(validateAdminRecoveryTarget(validTarget), {
    databaseName: 'uvs_dev',
    projectReference: null,
    host: '127.0.0.1',
    port: '5432',
  })

  for (const invalidTarget of [
    { ...validTarget, nodeEnv: 'production' },
    { ...validTarget, databaseUrl: makeUrl('127.0.0.1', '5433') },
    { ...validTarget, directUrl: makeUrl('[::1]') },
    { ...validTarget, directUrl: makeUrl('127.0.0.1', '5432', 'otherdb') },
    ...[PRODUCTION_PROJECT_REFERENCE, STAGING_PROJECT_REFERENCE].map((projectReference) => ({
      ...validTarget,
      databaseUrl: `postgresql://postgres.${projectReference}:synthetic-password@aws-0-region.pooler.supabase.com:6543/postgres`,
      directUrl: `postgresql://postgres.${projectReference}:synthetic-password@aws-0-region.pooler.supabase.com:6543/postgres`,
    })),
  ]) {
    assert.throws(() => validateAdminRecoveryTarget(invalidTarget))
  }
})

test('invalid target is rejected before a Prisma client can be constructed', () => {
  let clientCreated = false
  assert.throws(() => createValidatedRecoveryClient(
    { ...validTarget, nodeEnv: 'production' },
    () => {
      clientCreated = true
      return {}
    },
  ))
  assert.equal(clientCreated, false)
})

test('dry-run accepts exactly one admin and performs no writes', async () => {
  const prisma = new RecoveryPrisma()
  await verifySingleAdminExists(prisma)
  assert.equal(prisma.writeCount, 0)
})

test('zero or multiple admins abort without writes', async () => {
  for (const adminCount of [0, 2]) {
    const prisma = new RecoveryPrisma(adminCount)
    await assert.rejects(verifySingleAdminExists(prisma), /exactly one existing admin/)
    await assert.rejects(
      recoverExistingAdminPassword(prisma, 'Secure-recovery-password-123'),
      /exactly one existing admin/,
    )
    assert.equal(prisma.writeCount, 0)
  }
})

test('recovery changes only the existing admin password and invalidates its sessions and reset tokens', async () => {
  const prisma = new RecoveryPrisma()
  const customerBefore = { ...prisma.users[1] }
  const password = 'Secure-recovery-password-123'
  await recoverExistingAdminPassword(prisma, password)

  assert.equal(await bcrypt.compare(password, prisma.users[0].passwordHash), true)
  assert.equal(prisma.users[0].role, 'admin')
  assert.deepEqual(prisma.users[1], customerBefore)
  assert.equal(prisma.sessions[0].revokedAt instanceof Date, true)
  assert.equal(prisma.resetTokens[0].consumedAt instanceof Date, true)
  assert.equal(prisma.writeCount, 3)
})
