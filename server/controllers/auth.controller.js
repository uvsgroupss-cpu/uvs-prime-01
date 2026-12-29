import bcrypt from 'bcryptjs'
import { z } from 'zod'
import { clearSessionCookie, createSession, persistSession, setSessionCookie, signSessionToken } from '../auth.js'
import { hashPassword, passwordSchema } from '../password.js'
import { safeAuthFailureMetadata } from '../safe-log-metadata.js'

const SESSION_USER = { id: true, name: true, email: true }
const PROFILE_USER = { ...SESSION_USER, phone: true, createdAt: true }

export function createAuthController({
  prisma,
  comparePassword = bcrypt.compare.bind(bcrypt),
  signToken = signSessionToken,
  writeSession = persistSession,
}) {
  return {
    register: async (request, response) => {
      const input = z.object({
        name: z.string().trim().min(2).max(100),
        email: z.string().trim().email().max(254),
        password: passwordSchema,
      }).strict().parse(request.body)
      const email = input.email.toLowerCase()
      const passwordHash = await hashPassword(input.password)
      const result = await prisma.$transaction(async (tx) => {
        const user = await tx.user.create({
          data: { name: input.name, email, passwordHash },
          select: SESSION_USER,
        })
        const session = await createSession(tx, user.id)
        return { user, session }
      })
      setSessionCookie(response, result.session)
      response.status(201).json({ data: { user: result.user, token: result.session.token } })
    },

    login: async (request, response) => {
      let stage = 'input-validation'
      try {
        const input = z.object({
          email: z.string().trim().email().max(254),
          password: z.string().min(1).max(72).refine((value) => Buffer.byteLength(value, 'utf8') <= 72),
        }).strict().parse(request.body)
        stage = 'user-lookup'
        const user = await prisma.user.findUnique({ where: { email: input.email.toLowerCase() } })
        if (!user) {
          stage = 'response-handling'
          return response.status(401).json({ error: { message: 'Email or password is incorrect.' } })
        }
        stage = 'password-comparison'
        if (!(await comparePassword(input.password, user.passwordHash))) {
          stage = 'response-handling'
          return response.status(401).json({ error: { message: 'Email or password is incorrect.' } })
        }
        stage = 'token-signing'
        const session = signToken(user.id, Date.now())
        stage = 'session-creation-write'
        await writeSession(prisma, user.id, session)
        stage = 'response-handling'
        setSessionCookie(response, session)
        return response.json({ data: { user: { id: user.id, name: user.name, email: user.email }, token: session.token } })
      } catch (error) {
        console.error(safeAuthFailureMetadata(error, {
          requestId: request.correlationId,
          stage,
        }))
        throw error
      }
    },

    logout: async (request, response) => {
      await prisma.authSession.updateMany({
        where: { id: request.authSession.id, revokedAt: null },
        data: { revokedAt: new Date() },
      })
      clearSessionCookie(response)
      response.status(204).end()
    },

    getProfile: async (request, response) => {
      const user = await prisma.user.findUnique({ where: { id: request.user.id }, select: PROFILE_USER })
      if (!user) return response.status(401).json({ error: { message: 'Your session is no longer valid. Please sign in again.' } })
      response.json({ data: user })
    },

    patchProfile: async (request, response) => {
      const input = z.object({
        name: z.string().trim().min(2).max(100).optional(),
        phone: z.string().trim().regex(/^\+?[0-9]{10,14}$/).nullable().optional(),
      }).strict().refine((value) => Object.keys(value).length > 0).parse(request.body)
      const user = await prisma.user.update({
        where: { id: request.user.id },
        data: input,
        select: PROFILE_USER,
      })
      response.json({ data: user })
    },

    replaceProfile: async (request, response) => {
      const input = z.object({
        name: z.string().trim().min(2).max(100),
        phone: z.string().trim().regex(/^\+?[0-9]{10,14}$/).nullable().optional(),
      }).strict().parse(request.body)
      const user = await prisma.user.update({
        where: { id: request.user.id },
        data: { name: input.name, phone: input.phone ?? null },
        select: PROFILE_USER,
      })
      response.json({ data: user })
    },
  }
}
