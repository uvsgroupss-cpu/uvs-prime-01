import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

export const PRODUCTION_BUILD_MODE = 'production-target'

export function manualChunkForModule(id) {
  const moduleId = id.replace(/\\/g, '/')
  if (!moduleId.includes('/node_modules/')) return undefined
  if (/\/node_modules\/(?:react|react-dom|scheduler)\//.test(moduleId)) return 'react-vendor'
  if (/\/node_modules\/(?:lucide-react|react-icons|@heroicons\/react|@fortawesome\/)/.test(moduleId)) return 'icons-vendor'
  return 'vendor'
}

export function validateProductionApiUrl(value) {
  const apiUrl = typeof value === 'string' ? value.trim() : ''
  if (!apiUrl || apiUrl === '/api' || apiUrl === '/api/') return

  let parsedUrl
  try {
    parsedUrl = new URL(apiUrl)
  } catch {
    throw new Error('Production-targeted builds require VITE_API_URL to be /api or an absolute HTTPS URL without credentials.')
  }
  const hasCredentials = parsedUrl.username || parsedUrl.password || /^https:\/\/[^/?#]*@/i.test(apiUrl)
  if (parsedUrl.protocol !== 'https:' || !parsedUrl.hostname || hasCredentials) {
    throw new Error('Production-targeted builds require VITE_API_URL to be /api or an absolute HTTPS URL without credentials.')
  }
}

export function createViteConfiguration({ mode, apiUrl }) {
  if (mode === PRODUCTION_BUILD_MODE) validateProductionApiUrl(apiUrl)

  return {
    plugins: [react(), {
      name: 'optimized-image-cache',
      configurePreviewServer(server) {
        server.middlewares.use((request, response, next) => {
          if (/^\/media\/optimized\/[a-zA-Z0-9-]+\.webp(?:\?|$)/.test(request.url || '')) {
            response.setHeader('Cache-Control', 'public, max-age=604800')
          }
          next()
        })
      },
    }],
    build: {
      rolldownOptions: {
        output: {
          manualChunks: manualChunkForModule,
        },
      },
    },
    server: {
      watch: {
        ignored: ['**/node_modules/**', '**/server/**', '**/prisma/**'],
      },
      proxy: {
        '/api': {
          target: 'http://localhost:4001',
          changeOrigin: true,
        },
      },
    },
  }
}

export default defineConfig(({ command, mode }) => {
  // The local API shares .env with Vite and runs in development even when building the storefront.
  if (command === 'build') {
    process.env.NODE_ENV = 'production'
    // Vite records .env's NODE_ENV here and reapplies it after resolving the config.
    process.env.VITE_USER_NODE_ENV = ''
  }
  const env = loadEnv(mode, process.cwd(), 'VITE_API_URL')
  return createViteConfiguration({ mode, apiUrl: env.VITE_API_URL })
})
