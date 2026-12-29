
import concurrently from 'concurrently'
import { loadConfig } from '../server/config.js'
import { assertRuntimeDatabaseTarget } from '../server/database-target.js'

export function localCommands(env) {
  if (
    env.NODE_ENV !== 'development'
    || env.VERCEL_ENV !== undefined
    || env.VERCEL
  ) {
    throw new Error(
      'Local development only. Check NODE_ENV and deployment settings.',
    )
  }

  const backend = {
    UVS_PROCESS_ROLE: 'api',
    PORT: '4001',
  }

  const settings = { ...env, ...backend }

  // Validate database target before loading configuration.
  assertRuntimeDatabaseTarget(settings)
  console.log('[CHECK 1] Database target validation passed')

  // Load and validate application configuration.
  const config = loadConfig(settings)
  console.log('[CHECK 2] Configuration loaded successfully')

  // Safe diagnostics: never print URLs, passwords, or credentials.
  console.log('[LOCAL CONFIG DIAGNOSTIC]', {
    databaseConfigured: config.database.configured,
    backgroundJobsEnabled: config.app.backgroundJobsEnabled,
    shiprocketMode: config.shiprocket.mode,
    emailMode: config.email.mode,
    razorpayMode: config.razorpay.mode,
    razorpayEnvironment: config.razorpay.environment,
  })

  // Preserve local development safety requirements.
  if (
    !config.database.configured
    || config.app.backgroundJobsEnabled
    || config.shiprocket.mode !== 'mock'
    || config.email.mode !== 'mock'
    || (
      config.razorpay.mode === 'razorpay'
      && config.razorpay.environment !== 'test'
    )
  ) {
    throw new Error(
      'Requires a local database, mock shipping and email, and mock or Test payments.',
    )
  }

  return [
    {
      name: 'backend',
      command: 'npm run server',
      env: backend,
    },
    {
      name: 'frontend',
      command: 'npm run dev -- --host 127.0.0.1 --strictPort',
      env: {
        VITE_API_URL: '/api',
      },
    },
  ]
}

if (import.meta.main) {
  try {
    const commands = localCommands(process.env)

    console.log(
      'Local API only. Payments = %s. Scheduler disabled.',
      process.env.PAYMENT_MODE === 'razorpay'
        ? 'Razorpay Test'
        : 'mock',
    )

    const { result } = concurrently(commands, {
      killOthers: ['failure', 'success'],
    })

    await result.catch(() => {
      process.exitCode = 1
    })
  } catch (error) {
    console.error('Local startup blocked.')
    console.error('Error type:', error.name)
    console.error('Reason:', error.message)

    if (error.issues?.length) {
      console.error(
        'Configuration issues:',
        error.issues.map((issue) => ({
          field: issue.field,
          message: issue.message,
        })),
      )
    }

    process.exitCode = 1
  }
}
