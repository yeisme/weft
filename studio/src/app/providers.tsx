import { useEffect, type ReactNode } from 'react'
import { QueryClientProvider } from '@tanstack/react-query'
import { WeftEventStream } from '../api/sse'
import { ToastViewport } from '../components/ui/Toast'
import { host } from '../host'
import { useI18nStore } from '../i18n'
import { installBeforeUnloadGuard, useDraftsStore } from '../state/drafts'
import { queryClient } from '../state/queryClient'
import { applyThemeToDocument, useUIStore } from '../state/ui'
import { ErrorBoundary } from './ErrorBoundary'

interface ProvidersProps {
  children: ReactNode
}

export function AppProviders({ children }: ProvidersProps) {
  const theme = useUIStore((s) => s.theme)
  const locale = useI18nStore((s) => s.locale)

  useEffect(() => {
    applyThemeToDocument(theme)
  }, [theme])

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = locale
    }
  }, [locale])

  useEffect(() => {
    void host.refreshCapabilities?.()
    void useDraftsStore.getState().hydrateFromStorage()
    const uninstallGuard = installBeforeUnloadGuard()
    const stream = new WeftEventStream(queryClient)
    stream.start()
    return () => {
      stream.stop()
      uninstallGuard()
    }
  }, [])

  return (
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        {children}
        <ToastViewport />
      </QueryClientProvider>
    </ErrorBoundary>
  )
}
