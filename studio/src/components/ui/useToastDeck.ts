import { useEffect, useRef, useState } from 'react'
import type { ToastItem, ToastTone } from '../../state/ui'

const TONE_DURATION_MS: Record<ToastTone, number> = {
  info: 4200,
  success: 4200,
  warning: 6000,
  error: 8000,
}

export interface UseToastDeckResult {
  visibleToasts: ToastItem[]
  expanded: boolean
  setExpanded: (expanded: boolean) => void
}

export function useToastDeck(
  toasts: ToastItem[],
  dismissToast: (id: string) => void,
): UseToastDeckResult {
  const [expanded, setExpanded] = useState(false)
  const [docHidden, setDocHidden] = useState(
    typeof document !== 'undefined' ? document.hidden : false,
  )
  const dismissRef = useRef(dismissToast)
  useEffect(() => {
    dismissRef.current = dismissToast
  })

  useEffect(() => {
    if (typeof document === 'undefined') return
    const onVisibility = () => setDocHidden(document.hidden)
    document.addEventListener('visibilitychange', onVisibility)
    return () => document.removeEventListener('visibilitychange', onVisibility)
  }, [])

  useEffect(() => {
    if (toasts.length === 0 || expanded || docHidden) return

    const timers = toasts.map((toast) => {
      const duration = TONE_DURATION_MS[toast.tone]
      return setTimeout(() => {
        dismissRef.current(toast.id)
      }, duration)
    })

    return () => {
      for (const timer of timers) clearTimeout(timer)
    }
  }, [toasts, expanded, docHidden])

  return {
    visibleToasts: toasts.slice(-3),
    expanded: toasts.length > 0 && expanded,
    setExpanded,
  }
}
