import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  base: './',
  plugins: [react()],
  build: {
    outDir: fileURLToPath(new URL('../internal/share/viewerdist/', import.meta.url)),
    emptyOutDir: true,
    rollupOptions: {
      input: fileURLToPath(new URL('./viewer.html', import.meta.url)),
      output: { entryFileNames: 'viewer-[hash].js', chunkFileNames: 'viewer-[hash].js', assetFileNames: 'viewer-[hash][extname]' },
    },
  },
})
