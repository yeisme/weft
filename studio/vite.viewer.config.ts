import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  base: './',
  // The icons and the manifest of the Studio are not for a page that goes along with every export.
  publicDir: false,
  plugins: [react()],
  build: {
    outDir: fileURLToPath(new URL('../internal/share/viewerdist/', import.meta.url)),
    emptyOutDir: true,
    rollupOptions: {
      input: fileURLToPath(new URL('./viewer.html', import.meta.url)),
      // `viewer-` names what the page begins with (internal/share/viewer.go), `chunk-` what is loaded only when it is needed.
      output: { entryFileNames: 'viewer-[hash].js', chunkFileNames: 'chunk-[hash].js', assetFileNames: 'viewer-[hash][extname]' },
    },
  },
})
