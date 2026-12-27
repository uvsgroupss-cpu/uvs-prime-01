import { getVercelOidcToken } from '@vercel/oidc'
import { createWebhookRelayHandler } from '../relay.js'

const handleWebhook = createWebhookRelayHandler({
  env: process.env,
  getOidcToken: () => getVercelOidcToken(),
})

export function POST(request) {
  return handleWebhook(request)
}

export function GET(request) {
  return handleWebhook(request)
}
