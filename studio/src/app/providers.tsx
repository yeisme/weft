import { useEffect, useLayoutEffect, type ReactNode } from 'react'
import { QueryClientProvider } from '@tanstack/react-query'
import { WeftEventStream } from '../api/eventStream'
import { ToastViewport } from '../components/ui/Toast'
import { host } from '../host'
import { useI18nStore } from '../i18n'
import { queryClient } from '../state/queryClient'
import {
  applyFontPairingToDocument,
  applyReducedMotionToDocument,
  applyThemeToDocument,
  useUIStore,
} from '../state/ui'
import { ErrorBoundary } from './ErrorBoundary'

interface ProvidersProps {
  children: ReactNode
}

export function AppProviders({ children }: ProvidersProps) {
  const theme = useUIStore((s) => s.theme)
  const fontPairing = useUIStore((s) => s.fontPairing)
  const reducedMotion = useUIStore((s) => s.reducedMotion)
  const locale = useI18nStore((s) => s.locale)

  useEffect(() => {
    applyThemeToDocument(theme)
  }, [theme])

  useEffect(() => {
    applyFontPairingToDocument(fontPairing)
  }, [fontPairing])

  useLayoutEffect(() => {
    applyReducedMotionToDocument(reducedMotion)
  }, [reducedMotion])

  useLayoutEffect(() => {
    // An occluded desktop WebView may pause transitions even as the DOM updates.
    const root = document.documentElement
    const sync = () => root.toggleAttribute('data-page-hidden', document.hidden)
    sync()
    document.addEventListener('visibilitychange', sync)
    return () => {
      document.removeEventListener('visibilitychange', sync)
      root.removeAttribute('data-page-hidden')
    }
  }, [])

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = locale
    }
  }, [locale])

  useEffect(() => {
    void host.refreshCapabilities?.()
    const stream = new WeftEventStream(queryClient)
    stream.start()
    return () => {
      stream.stop()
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
