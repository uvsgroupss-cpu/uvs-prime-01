import { Router } from 'express'
import bcrypt from 'bcryptjs'
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { OAuth2Client } from 'google-auth-library'
import { z } from 'zod'
import { clearSessionCookie, createOpaqueToken, createSession, hashToken, setSessionCookie } from './auth.js'
import { passwordResetEmailConfigured, sendPasswordResetEmail } from './email.js'
import { hashPassword, passwordSchema } from './password.js'
import {
  provisionFirstAdmin,
  validateDevelopmentAdminSetupTarget,
  validatePreviewAdminSetupTarget,
} from './admin-provisioning.js'

const SESSION_USER = { id: true, name: true, email: true }
const PASSWORD_RESET_LIFETIME_MS = 60 * 60 * 1000
const genericResetResponse = { data: { message: 'If an account matches this email and is eligible, reset instructions will be sent. Check your spam folder or contact the project owner if no email arrives.' } }
const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID
const googleClient = GOOGLE_CLIENT_ID ? new OAuth2Client(GOOGLE_CLIENT_ID) : null

function asyncRoute(handler) {
  return (request, response, next) => Promise.resolve(handler(request, response, next)).catch(next)
}

function authUnavailableError() {
  const error = new Error('Password reset is temporarily unavailable.')
  error.status = 503
  return error
}

function matchesSetupKey(provided, expected) {
  if (typeof provided !== 'string' || typeof expected !== 'string' || expected.length < 32) return false
  const providedHash = createHash('sha256').update(provided).digest()
  const expectedHash = createHash('sha256').update(expected).digest()
  return timingSafeEqual(providedHash, expectedHash) && provided.length > 0
}

export function createSupplementaryAuthRouter({
  prisma,
  authenticate,
  sendResetEmail = sendPasswordResetEmail,
  isEmailConfigured = passwordResetEmailConfigured,
  initialAdminSetupKey = process.env.ADMIN_INITIAL_SETUP_KEY,
  googleIdentityClient = googleClient,
  googleClientId = GOOGLE_CLIENT_ID,
  initialAdminSetupTarget = {
    nodeEnv: process.env.NODE_ENV,
    vercelEnv: process.env.VERCEL_ENV,
    databaseUrl: process.env.DATABASE_URL,
    directUrl: process.env.DIRECT_URL,
  },
}) {
  const router = Router()

  async function setupInitialAdmin(request, response, validateTarget) {
    if (!matchesSetupKey(request.get('x-admin-setup-key'), initialAdminSetupKey)) {
      return response.status(404).json({ error: { message: 'Initial administrator setup is unavailable.' } })
    }
    const input = z.object({
      name: z.string().trim().min(2).max(100),
      email: z.string().trim().email().max(254),
      password: passwordSchema,
      confirmPassword: z.string().min(1).max(72),
      confirmDatabaseName: z.string().trim().min(1).max(63),
      confirmProjectReference: z.string().trim().max(20),
    }).strict().parse(request.body)
    const databaseTarget = validateTarget(initialAdminSetupTarget)
    if (input.confirmDatabaseName !== databaseTarget.databaseName
      || (input.confirmProjectReference || null) !== databaseTarget.projectReference) {
      return response.status(400).json({ error: { message: 'Database target confirmation did not match; no account was created.' } })
    }
    if (input.password !== input.confirmPassword) {
      return response.status(400).json({ error: { message: 'Password and confirmation do not match.' } })
    }

    let result
    try {
      result = await provisionFirstAdmin(prisma, {
        name: input.name,
        email: input.email,
        password: input.password,
      })
    } catch (error) {
      if (error.code === 'ADMIN_SETUP_EMAIL_IN_USE') {
        return response.status(409).json({ error: { message: 'That email already belongs to an account.' } })
      }
      throw error
    }
    if (!result.created) {
      return response.status(409).json({ error: { message: 'Initial administrator setup is no longer available.' } })
    }
    response.status(201).json({ data: { message: 'Initial administrator created. Sign in to continue.' } })
  }

  router.post('/admin-setup', asyncRoute((request, response) =>
    setupInitialAdmin(request, response, validatePreviewAdminSetupTarget)))
  router.post('/admin-setup-development', asyncRoute((request, response) =>
    setupInitialAdmin(request, response, validateDevelopmentAdminSetupTarget)))

  router.post('/google', asyncRoute(async (request, response) => {
    if (!googleIdentityClient || !googleClientId) {
      return response.status(503).json({ error: { message: 'Google sign-in is not configured.' } })
    }
    const input = z.object({ credential: z.string().min(1).max(8192) }).strict().parse(request.body)
    const ticket = await googleIdentityClient.verifyIdToken({ idToken: input.credential, audience: googleClientId })
    const identity = ticket.getPayload()
    if (!identity?.email || identity.email_verified !== true) {
      return response.status(401).json({ error: { message: 'Google could not verify this email address.' } })
    }

    const email = identity.email.trim().toLowerCase()
    const name = (identity.name || email.split('@')[0]).trim().slice(0, 100) || 'UVS Prime customer'
    const existingUser = await prisma.user.findUnique({
      where: { email },
      select: { ...SESSION_USER, role: true },
    })
    if (existingUser && existingUser.role !== 'customer') {
      return response.status(403).json({ error: { message: 'Google sign-in is only available for customer accounts.' } })
    }
    const passwordHash = existingUser ? null : await hashPassword(randomBytes(32).toString('hex'))
    const result = await prisma.$transaction(async (tx) => {
      const user = existingUser
        ? await tx.user.findUnique({ where: { id: existingUser.id }, select: { ...SESSION_USER, role: true } })
        : await tx.user.upsert({
            where: { email },
            create: { name, email, passwordHash },
            update: {},
            select: { ...SESSION_USER, role: true },
          })
      if (!user) {
        const error = new Error('Account could not be loaded. Please try again.')
        error.status = 409
        throw error
      }
      if (user.role !== 'customer') {
        const error = new Error('Google sign-in is only available for customer accounts.')
        error.status = 403
        throw error
      }
      const session = await createSession(tx, user.id)
      return { user, session }
    })
    setSessionCookie(response, result.session)
    response.json({ data: { user: { id: result.user.id, name: result.user.name, email: result.user.email }, token: result.session.token } })
  }))

  router.post('/admin-login', asyncRoute(async (request, response) => {
    const input = z.object({
      identifier: z.string().trim().min(1).max(254),
      password: z.string().min(1).max(72).refine((value) => Buffer.byteLength(value, 'utf8') <= 72),
    }).strict().parse(request.body)
    const identifier = input.identifier.toLowerCase()
    const user = await prisma.user.findFirst({
      where: { OR: [{ email: identifier }, { id: input.identifier }] },
      select: { id: true, name: true, email: true, role: true, passwordHash: true },
    })
    if (!user || user.role !== 'admin' || !(await bcrypt.compare(input.password, user.passwordHash))) {
      return response.status(401).json({ error: { message: 'Admin email, user ID, or password is incorrect.' } })
    }
    const session = await createSession(prisma, user.id)
    setSessionCookie(response, session)
    response.json({ data: { user: { id: user.id, name: user.name, email: user.email }, token: session.token } })
  }))

  router.patch('/admin/account', authenticate, asyncRoute(async (request, response) => {
    if (request.user.role !== 'admin') {
      return response.status(403).json({ error: { message: 'Administrator access is required.' } })
    }
    const input = z.object({
      name: z.string().trim().min(2).max(100),
      email: z.string().trim().email().max(254),
      currentPassword: z.string().min(1).max(72).refine((value) => Buffer.byteLength(value, 'utf8') <= 72),
    }).strict().parse(request.body)
    const email = input.email.toLowerCase()
    const admin = await prisma.user.findUnique({ where: { id: request.user.id } })
    if (!admin || admin.role !== 'admin' || !(await bcrypt.compare(input.currentPassword, admin.passwordHash))) {
      return response.status(400).json({ error: { message: 'Current password is incorrect.' } })
    }

    const emailChanged = email !== admin.email.toLowerCase()
    try {
      await prisma.$transaction(async (tx) => {
        const emailOwner = await tx.user.findFirst({
          where: { email: { equals: email, mode: 'insensitive' } },
          select: { id: true },
        })
        if (emailOwner && emailOwner.id !== admin.id) {
          const error = new Error('That email is already in use.')
          error.status = 409
          throw error
        }
      const updated = await tx.user.updateMany({
        where: { id: admin.id, role: 'admin' },
        data: { name: input.name, email },
      })
      if (updated.count !== 1) {
        const error = new Error('Administrator account changed while processing. Please sign in and try again.')
        error.status = 409
        throw error
      }
      if (emailChanged) {
        const now = new Date()
        await tx.authSession.updateMany({
          where: { userId: admin.id, revokedAt: null },
          data: { revokedAt: now },
        })
        await tx.passwordResetToken.updateMany({
          where: { userId: admin.id, consumedAt: null },
          data: { consumedAt: now },
        })
      }
      }, { isolationLevel: 'Serializable' })
    } catch (error) {
      if (error.code === 'P2002') {
        return response.status(409).json({ error: { message: 'That email is already in use.' } })
      }
      throw error
    }

    if (emailChanged) clearSessionCookie(response)
    response.json({
      data: {
        message: emailChanged
          ? 'Admin login email updated. All sessions were signed out; log in again with the new email.'
          : 'Admin profile updated.',
        reauthenticate: emailChanged,
        user: { id: admin.id, name: input.name, email },
      },
    })
  }))

  async function changePassword(request, response, adminOnly = false) {
    if (adminOnly && request.user.role !== 'admin') {
      return response.status(403).json({ error: { message: 'Administrator access is required.' } })
    }
    const passwordInput = z.object({
      currentPassword: z.string().min(1).max(72).refine((value) => Buffer.byteLength(value, 'utf8') <= 72),
      newPassword: passwordSchema,
      ...(adminOnly ? { confirmPassword: z.string().min(1).max(72) } : {}),
    }).strict().parse(request.body)
    if (adminOnly && passwordInput.newPassword !== passwordInput.confirmPassword) {
      return response.status(400).json({ error: { message: 'New password and confirmation do not match.' } })
    }

    const user = await prisma.user.findUnique({ where: { id: request.user.id } })
    if (!user || !(await bcrypt.compare(passwordInput.currentPassword, user.passwordHash))) {
      return response.status(400).json({ error: { message: 'Current password is incorrect.' } })
    }

    const passwordHash = await hashPassword(passwordInput.newPassword)
    const now = new Date()
    await prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: user.id }, data: { passwordHash } })
      await tx.authSession.updateMany({
        where: {
          userId: user.id,
          revokedAt: null,
        },
        data: { revokedAt: now },
      })
      if (adminOnly) {
        await tx.passwordResetToken.updateMany({
          where: { userId: user.id, consumedAt: null },
          data: { consumedAt: now },
        })
      }
    })
    clearSessionCookie(response)
    response.json({
      data: { message: adminOnly ? 'Password updated. All sessions have been signed out; log in again.' : 'Password updated. Please sign in again.' },
    })
  }

  router.post('/change-password', authenticate, asyncRoute((request, response) => changePassword(request, response)))
  router.post('/admin/change-password', authenticate, asyncRoute((request, response) => changePassword(request, response, true)))

  async function requestPasswordReset(request, response, adminOnly = false) {
    const { email } = z.object({ email: z.string().trim().email().max(254) }).strict().parse(request.body)
    if (!isEmailConfigured()) throw authUnavailableError()

    const user = await prisma.user.findFirst({
      where: { email: email.toLowerCase(), ...(adminOnly ? { role: 'admin' } : {}) },
      select: { id: true, email: true },
    })
    if (!user) return response.status(202).json(genericResetResponse)

    const rawToken = createOpaqueToken()
    const tokenHash = hashToken(rawToken)
    await prisma.$transaction(async (tx) => {
      await tx.passwordResetToken.deleteMany({ where: { userId: user.id, consumedAt: null } })
      await tx.passwordResetToken.create({
        data: {
          userId: user.id,
          tokenHash,
          expiresAt: new Date(Date.now() + PASSWORD_RESET_LIFETIME_MS),
        },
      })
    })

    try {
      await sendResetEmail({ to: user.email, token: rawToken, isAdmin: adminOnly })
    } catch {
      await prisma.passwordResetToken.deleteMany({ where: { tokenHash } })
      console.error('Password reset email delivery failed.')
      return response.status(202).json(genericResetResponse)
    }
    response.status(202).json(genericResetResponse)
  }

  router.post('/forgot-password', asyncRoute((request, response) => requestPasswordReset(request, response)))
  router.post('/admin-forgot-password', asyncRoute((request, response) => requestPasswordReset(request, response, true)))

  router.post('/reset-password', asyncRoute(async (request, response) => {
    const input = z.object({
      token: z.string().regex(/^[a-f0-9]{64}$/i),
      password: passwordSchema,
    }).strict().parse(request.body)
    const tokenHash = hashToken(input.token)
    const reset = await prisma.passwordResetToken.findUnique({ where: { tokenHash } })
    if (!reset || reset.consumedAt || reset.expiresAt <= new Date()) {
      return response.status(400).json({ error: { message: 'This password reset link is invalid or expired.' } })
    }
    const passwordHash = await hashPassword(input.password)

    const now = new Date()
    const consumed = await prisma.$transaction(async (tx) => {
      const result = await tx.passwordResetToken.updateMany({
        where: { id: reset.id, consumedAt: null, expiresAt: { gt: now } },
        data: { consumedAt: now },
      })
      if (result.count !== 1) return false
      await tx.user.update({ where: { id: reset.userId }, data: { passwordHash } })
      await tx.authSession.updateMany({
        where: { userId: reset.userId, revokedAt: null },
        data: { revokedAt: now },
      })
      return true
    })
    if (!consumed) return response.status(400).json({ error: { message: 'This password reset link is invalid or expired.' } })
    response.json({ data: { message: 'Password has been reset. Please sign in.' } })
  }))

  return router
}
