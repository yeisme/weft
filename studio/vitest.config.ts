import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'
import { onPreact } from './vite.config'

const page = { environment: 'jsdom', globals: true, css: false } as const
// The libraries come in as modules and are processed like the app itself, or each of them would bring React along.
const conditions = ['module-sync', 'module', 'browser', 'development']

export default defineConfig({
  test: {
    projects: [
      {
        // Studio runs on Preact, so its tests do too.
        plugins: [react()],
        resolve: {
          alias: [{ find: /^@testing-library\/react$/, replacement: '@testing-library/react/dist/@testing-library/react.esm.js' }, ...onPreact],
          dedupe: ['preact'],
          mainFields: ['module', 'main'],
          conditions,
        },
        ssr: { resolve: { conditions } },
        test: {
          ...page,
          name: 'studio',
          setupFiles: ['./src/test/setup.ts'],
          include: ['src/**/*.test.{ts,tsx}'],
          exclude: ['src/viewer/**'],
          server: { deps: { inline: true } },
        },
      },
      {
        // The reader that goes along with a share is built with React.
        plugins: [react()],
        test: { ...page, name: 'viewer', setupFiles: ['./src/test/viewerSetup.ts'], include: ['src/viewer/**/*.test.{ts,tsx}'] },
      },
    ],
  },
})
