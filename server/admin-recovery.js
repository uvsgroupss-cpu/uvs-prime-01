import { hashPassword, passwordSchema } from './password.js'
import { getDevelopmentDatabaseTarget } from './admin-provisioning.js'

export function captureRecoveryPassword(environment = process.env) {
  return environment.ADMIN_RECOVERY_PASSWORD
}

export function validateAdminRecoveryTarget({
  nodeEnv,
  databaseUrl,
  directUrl,
}) {
  const databaseTarget = getDevelopmentDatabaseTarget({
    nodeEnv,
    databaseUrl,
  })
  const directTarget = getDevelopmentDatabaseTarget({
    nodeEnv,
    databaseUrl: directUrl,
  })

  if (databaseTarget.databaseName !== directTarget.databaseName
    || databaseTarget.host !== directTarget.host
    || databaseTarget.port !== directTarget.port) {
    throw new Error('Admin recovery requires matching local Development database targets.')
  }

  return databaseTarget
}

export function createValidatedRecoveryClient(targetConfig, createClient) {
  validateAdminRecoveryTarget(targetConfig)
  return createClient()
}

export async function verifySingleAdminExists(prisma) {
  const adminCount = await prisma.user.count({ where: { role: 'admin' } })
  if (adminCount !== 1) {
    throw new Error('Admin recovery requires exactly one existing admin; no account was changed.')
  }
}

export async function recoverExistingAdminPassword(prisma, password) {
  passwordSchema.parse(password)
  const passwordHash = await hashPassword(password)

  try {
    await prisma.$transaction(async (tx) => {
      const adminCount = await tx.user.count({ where: { role: 'admin' } })
      if (adminCount !== 1) {
        throw new Error('Admin recovery requires exactly one existing admin; no account was changed.')
      }

      const admin = await tx.user.findFirst({
        where: { role: 'admin' },
        select: { id: true },
      })
      if (!admin) {
        throw new Error('Admin recovery requires exactly one existing admin; no account was changed.')
      }

      const now = new Date()
      await tx.user.update({
        where: { id: admin.id },
        data: { passwordHash },
      })
      await tx.authSession.updateMany({
        where: { userId: admin.id, revokedAt: null },
        data: { revokedAt: now },
      })
      await tx.passwordResetToken.updateMany({
        where: { userId: admin.id, consumedAt: null },
        data: { consumedAt: now },
      })
    }, { isolationLevel: 'Serializable' })
  } catch (error) {
    if (error.code === 'P2034') {
      throw new Error('Admin data changed concurrently; no recovery was completed.')
    }
    throw error
  }
}
