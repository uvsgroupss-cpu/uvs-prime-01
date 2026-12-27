import { PrismaClient } from '@prisma/client'
import { createRuntimeDatabaseClient } from './database-target.js'

export const prisma = createRuntimeDatabaseClient({
  createClient: () => new PrismaClient(),
})
export const databaseConfigured = Boolean(prisma)

export function requireDatabase(_request, _response, next) {
  if (!prisma) {
    const error = new Error('Database is not configured. Set DATABASE_URL in the server environment.')
    error.status = 503
    return next(error)
  }
  next()
}
