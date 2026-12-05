import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

const mainEntry = fileURLToPath(new URL('./index.html', import.meta.url))
const capsuleEntry = fileURLToPath(new URL('./capsule.html', import.meta.url))

export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    rollupOptions: {
      input: {
        main: mainEntry,
        capsule: capsuleEntry,
      },
      output: {
        manualChunks: {
          'react-vendor': ['react', 'react-dom', 'react-router-dom'],
          'query-state': ['@tanstack/react-query', 'zustand'],
          codemirror: [
            'codemirror',
            '@codemirror/view',
            '@codemirror/state',
            '@codemirror/lang-markdown',
            '@codemirror/language',
            '@codemirror/commands',
            '@lezer/highlight',
          ],
        },
      },
    },
  },
  server: {
    host: '127.0.0.1',
    port: 5178,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:18990',
        changeOrigin: true,
      },
      '/media': {
        target: 'http://127.0.0.1:18990',
        changeOrigin: true,
      },
    },
  },
})
