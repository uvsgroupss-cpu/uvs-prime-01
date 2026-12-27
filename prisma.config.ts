import 'dotenv/config'
import { defineConfig } from 'prisma/config'
import { preparePrismaCliDatabaseUrl } from './server/database-target.js'

preparePrismaCliDatabaseUrl()

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    seed: 'node prisma/seed.js',
  },
})
