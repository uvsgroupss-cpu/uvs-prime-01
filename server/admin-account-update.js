import { z } from 'zod'
import { hashPassword, passwordSchema } from './password.js'

const adminAccountUpdateSchema = z.object({
  userId: z.string().trim().min(1).max(191),
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().email().max(254),
  password: passwordSchema,
}).strict()

export const ADMIN_ACCOUNT_UPDATE_OWNER_CONFIRMATION = 'I CONFIRM I AM AUTHORIZED TO UPDATE THIS ADMIN'

export function validateAdminAccountUpdateOwnerConfirmation(confirmation) {
  if (confirmation !== ADMIN_ACCOUNT_UPDATE_OWNER_CONFIRMATION) {
    throw new Error('Owner authorization confirmation did not match; no account was changed.')
  }
}

export function validateAdminAccountUpdate(input) {
  const validated = adminAccountUpdateSchema.parse(input)
  return { ...validated, email: validated.email.toLowerCase() }
}

export async function updateExistingAdminAccount(prisma, input) {
  const validated = validateAdminAccountUpdate(input)
  const passwordHash = await hashPassword(validated.password)

  try {
    await prisma.$transaction(async (tx) => {
      const admin = await tx.user.findUnique({
        where: { id: validated.userId },
        select: { id: true, role: true },
      })
      if (!admin || admin.role !== 'admin') {
        throw new Error('The verified user ID does not belong to an existing admin; no account was changed.')
      }

      const emailOwner = await tx.user.findFirst({
        where: { email: { equals: validated.email, mode: 'insensitive' } },
        select: { id: true },
      })
      if (emailOwner && emailOwner.id !== validated.userId) {
        throw new Error('The new email is already used by another account; no account was changed.')
      }

      const updated = await tx.user.updateMany({
        where: { id: validated.userId, role: 'admin' },
        data: {
          name: validated.name,
          email: validated.email,
          passwordHash,
        },
      })
      if (updated.count !== 1) {
        throw new Error('The verified user ID is no longer an admin; no account was changed.')
      }

      const now = new Date()
      await tx.authSession.updateMany({
        where: { userId: validated.userId, revokedAt: null },
        data: { revokedAt: now },
      })
      await tx.passwordResetToken.updateMany({
        where: { userId: validated.userId, consumedAt: null },
        data: { consumedAt: now },
      })
    }, { isolationLevel: 'Serializable' })
  } catch (error) {
    if (error.code === 'P2034') {
      throw new Error('Admin data changed concurrently; no account was changed.')
    }
    if (error.code === 'P2002') {
      throw new Error('The new email is already used by another account; no account was changed.')
    }
    throw error
  }
}
