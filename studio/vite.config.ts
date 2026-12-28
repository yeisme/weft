import { fileURLToPath } from 'node:url'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

const mainEntry = fileURLToPath(new URL('./index.html', import.meta.url))
const capsuleEntry = fileURLToPath(new URL('./capsule.html', import.meta.url))

const FONT_FILE_RE = /\.(?:woff2?|ttf|otf|eot)$/i
const KATEX_CSS_RE = /node_modules\/katex\/dist\/katex(?:\.min)?\.css$/

/**
 * KaTeX lists woff2 + woff + ttf for every face (1.08 MB). Every engine Weft runs on (Chromium,
 * WebKit, WKWebView) reads woff2, so the stylesheet is trimmed to it before Vite resolves the URLs:
 * 260 KB of fonts end up in `dist` — and therefore inside the Go binary's `//go:embed`. If a future
 * KaTeX changes its `src` list the patterns simply stop matching and every format ships again.
 */
function katexWoff2Only(): Plugin {
  return {
    name: 'weft-katex-woff2-only',
    enforce: 'pre',
    transform(code, id) {
      if (!KATEX_CSS_RE.test(id.split('?')[0])) return null
      return {
        code: code.replace(/,url\([^)]*\.woff\) format\("woff"\)/g, '').replace(/,url\([^)]*\.ttf\) format\("truetype"\)/g, ''),
        map: null,
      }
    },
  }
}

/** React's names, answered by Preact. The tests use the same list. */
export const onPreact = [
  { find: /^react$/, replacement: 'preact/compat' },
  { find: /^react-dom$/, replacement: 'preact/compat' },
  { find: /^react-dom\/client$/, replacement: 'preact/compat/client' },
  { find: /^react-dom\/test-utils$/, replacement: 'preact/test-utils' },
  { find: /^react\/jsx-runtime$/, replacement: 'preact/jsx-runtime' },
  { find: /^react\/jsx-dev-runtime$/, replacement: 'preact/jsx-dev-runtime' },
]

export default defineConfig({
  plugins: [katexWoff2Only(), react(), tailwindcss()],
  resolve: { alias: onPreact },
  build: {
    // The app CSP has no `data:` in `font-src` (it falls back to `default-src 'self'`), and the smallest
    // KaTeX face (Size3, 3.6 KB) is under Vite's 4 KB inline threshold: fonts must always be emitted as files.
    assetsInlineLimit: (file) => (FONT_FILE_RE.test(file) ? false : undefined),
    rollupOptions: {
      input: {
        main: mainEntry,
        capsule: capsuleEntry,
      },
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/preact')) {
            return 'ui-runtime'
          }
          if (id.includes('node_modules/react-router')) {
            return 'react-router'
          }
          if (id.includes('node_modules/katex')) {
            return 'katex'
          }
          if (id.includes('node_modules/@tanstack/react-query') || id.includes('node_modules/zustand')) {
            return 'query-state'
          }
          return undefined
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
