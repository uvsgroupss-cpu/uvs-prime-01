import 'dotenv/config'
import { databaseConfigured, prisma } from '../server/db.js'

try {
  if (!databaseConfigured || !prisma) {
    throw new Error('DATABASE_URL is not configured.')
  }

  const rows = await prisma.$queryRaw`SELECT 1 AS result`
  if (rows.length !== 1 || Number(rows[0].result) !== 1) {
    throw new Error('The database returned an unexpected result.')
  }

  console.log('Database connection successful: SELECT 1 returned 1.')
} catch (error) {
  const code = typeof error?.code === 'string' && /^[A-Za-z0-9_]+$/.test(error.code)
    ? ` (${error.code})`
    : ''
  console.error(`Database connection failed${code}; check DATABASE_URL and Supabase connectivity. Error details withheld.`)
  process.exitCode = 1
} finally {
  if (prisma) {
    try {
      await prisma.$disconnect()
    } catch {
      console.error('Prisma disconnect failed; error details withheld.')
      process.exitCode = 1
    }
  }
}
