const NODE_ENVIRONMENTS = new Set(['development', 'test', 'staging', 'production'])
const VERCEL_ENVIRONMENTS = new Set(['development', 'preview', 'production'])

function configuredEnvironment(value) {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

export function isKnownVercelEnvironment(value) {
  const environment = configuredEnvironment(value)
  return environment === undefined || VERCEL_ENVIRONMENTS.has(environment)
}

export function resolveRazorpayEnvironment(env) {
  const nodeEnvironment = configuredEnvironment(env.NODE_ENV)
  const vercelEnvironment = configuredEnvironment(env.VERCEL_ENV)
  if (!NODE_ENVIRONMENTS.has(nodeEnvironment) || !isKnownVercelEnvironment(vercelEnvironment)) return null

  if (vercelEnvironment === 'production') {
    return nodeEnvironment === 'production' ? 'live' : null
  }
  if (vercelEnvironment === 'preview') return 'test'
  if (vercelEnvironment === 'development') {
    return nodeEnvironment === 'development' ? 'test' : null
  }

  if (nodeEnvironment === 'production') return 'live'
  return ['development', 'test', 'staging'].includes(nodeEnvironment) ? 'test' : null
}
