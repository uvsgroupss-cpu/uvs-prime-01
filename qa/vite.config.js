import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { fileURLToPath } from 'node:url'

const projectRoot = fileURLToPath(new URL('../', import.meta.url))
const isolatedEnvironmentDirectory = fileURLToPath(new URL('./fixtures/', import.meta.url))
const placeholderImage = 'data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%2264%22 height=%2264%22 viewBox=%220 0 64 64%22%3E%3Crect width=%2264%22 height=%2264%22 fill=%22%23e8edf5%22/%3E%3C/svg%3E'

const noExternalFontImports = {
  name: 'qa-disable-external-font-imports',
  enforce: 'pre',
  transform(code, id) {
    const sourcePath = id.split('?', 1)[0]
    if (sourcePath.endsWith('/src/index.css') || sourcePath.endsWith('/src/Login.css')) {
      return code.replace(/^\s*@import\s+url\(["']?https?:\/\/[^)]+\)\s*;?\s*$/gm, '')
    }
    if (sourcePath.endsWith('/src/App.jsx')) {
      return code.replace(/https:\/\/images\.unsplash\.com\/[^'"]+/g, placeholderImage)
    }
    return null
  },
}

export default defineConfig({
  root: projectRoot,
  envDir: isolatedEnvironmentDirectory,
  envPrefix: [],
  plugins: [noExternalFontImports, react()],
  server: {
    host: '127.0.0.1',
    port: 4187,
    strictPort: true,
    open: false,
    hmr: false,
    watch: {
      ignored: ['**/node_modules/**', '**/server/**', '**/prisma/**'],
    },
  },
})
