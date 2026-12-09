import { useCallback, useEffect, useRef } from 'react'
import { useI18n } from '../i18n'
import { useUIStore } from '../state/ui'
import { LeftRail } from './LeftRail'

const HOVER_OPEN_DELAY_MS = 120
const HOVER_CLOSE_DELAY_MS = 260

export function LeftDrawerHost() {
  const { t } = useI18n()

  const sidebarCollapsed = useUIStore((s) => s.sidebarCollapsed)
  const leftDrawerPeeking = useUIStore((s) => s.leftDrawerPeeking)
  const setSidebarCollapsed = useUIStore((s) => s.setSidebarCollapsed)
  const setLeftDrawerPeeking = useUIStore((s) => s.setLeftDrawerPeeking)

  const peekRef = useRef<HTMLElement>(null)
  const openTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pointerInsideRef = useRef(false)
  const hasFocusInsideRef = useRef(false)

  const clearTimers = useCallback(() => {
    if (openTimerRef.current !== null) {
      clearTimeout(openTimerRef.current)
      openTimerRef.current = null
    }
    if (closeTimerRef.current !== null) {
      clearTimeout(closeTimerRef.current)
      closeTimerRef.current = null
    }
  }, [])

  const isPeekLocked = useCallback((): boolean => {
    if (hasFocusInsideRef.current) return true
    if (
      typeof document !== 'undefined' &&
      document.querySelector('[data-testid="left-rail-context-menu"]')
    ) {
      return true
    }
    const el = peekRef.current
    if (!el) return false
    return Boolean(el.querySelector('[role="listbox"], [data-popover-open="true"]'))
  }, [])

  const scheduleOpen = useCallback(() => {
    if (closeTimerRef.current !== null) {
      clearTimeout(closeTimerRef.current)
      closeTimerRef.current = null
    }
    if (openTimerRef.current !== null) return
    openTimerRef.current = setTimeout(() => {
      openTimerRef.current = null
      setLeftDrawerPeeking(true)
    }, HOVER_OPEN_DELAY_MS)
  }, [setLeftDrawerPeeking])

  const scheduleClose = useCallback(() => {
    if (openTimerRef.current !== null) {
      clearTimeout(openTimerRef.current)
      openTimerRef.current = null
    }
    if (isPeekLocked()) return
    if (closeTimerRef.current !== null) {
      clearTimeout(closeTimerRef.current)
    }
    closeTimerRef.current = setTimeout(() => {
      closeTimerRef.current = null
      if (!pointerInsideRef.current && !isPeekLocked()) {
        setLeftDrawerPeeking(false)
      }
    }, HOVER_CLOSE_DELAY_MS)
  }, [isPeekLocked, setLeftDrawerPeeking])

  useEffect(() => clearTimers, [clearTimers])

  if (!sidebarCollapsed) {
    return <LeftRail mode="pinned" />
  }

  return (
    <>
      {/* 6px invisible left-edge hover hot zone */}
      <div
        data-testid="left-edge-zone"
        aria-hidden="true"
        onMouseEnter={() => {
          pointerInsideRef.current = true
          scheduleOpen()
        }}
        onMouseLeave={() => {
          pointerInsideRef.current = false
          scheduleClose()
        }}
        className="fixed bottom-3 left-0 top-3 z-30 w-[6px]"
      />

      {/* Symmetrical vertically centered 20x64px pill handle */}
      {!leftDrawerPeeking && (
        <button
          type="button"
          data-testid="left-edge-handle"
          title={t('drawer.leftEdgeHandleLabel')}
          aria-label={t('drawer.leftEdgeHandleLabel')}
          onMouseEnter={() => {
            pointerInsideRef.current = true
            scheduleOpen()
          }}
          onMouseLeave={() => {
            pointerInsideRef.current = false
            scheduleClose()
          }}
          onClick={() => {
            clearTimers()
            setLeftDrawerPeeking(true)
          }}
          className="bg-[var(--bg-surface)] border border-[var(--line-strong)] shadow-[var(--shadow-float)] fixed left-2 top-1/2 z-30 flex h-[64px] w-[20px] -translate-y-1/2 flex-col items-center justify-center gap-1.5 rounded-full transition-all duration-200 hover:w-[24px] hover:border-[var(--line-strong)] cursor-pointer"
        >
          <span className="h-5 w-[2.5px] rounded-full bg-[var(--line-strong)]" />
        </button>
      )}

      {/* Floating frosted glass navigation drawer */}
      {leftDrawerPeeking && (
        <aside
          ref={peekRef}
          data-testid="left-drawer-peek"
          onMouseEnter={() => {
            pointerInsideRef.current = true
            if (closeTimerRef.current !== null) {
              clearTimeout(closeTimerRef.current)
              closeTimerRef.current = null
            }
          }}
          onMouseLeave={() => {
            pointerInsideRef.current = false
            scheduleClose()
          }}
          onFocusCapture={() => {
            hasFocusInsideRef.current = true
            if (closeTimerRef.current !== null) {
              clearTimeout(closeTimerRef.current)
              closeTimerRef.current = null
            }
          }}
          onBlurCapture={(e) => {
            const next = e.relatedTarget as Node | null
            const stillInside = Boolean(next && peekRef.current?.contains(next))
            hasFocusInsideRef.current = stillInside
            if (!stillInside && !pointerInsideRef.current) {
              scheduleClose()
            }
          }}
          className="bg-[var(--bg-surface)] border border-[var(--line-strong)] shadow-[var(--shadow-float)] fixed inset-y-3 left-3 z-40 flex w-[232px] flex-col overflow-hidden rounded-[18px] transition-transform duration-200"
          style={{ transitionTimingFunction: 'var(--ease-spring)' }}
        >
          <LeftRail
            mode="peek"
            onPin={() => {
              clearTimers()
              pointerInsideRef.current = false
              hasFocusInsideRef.current = false
              setSidebarCollapsed(false)
            }}
            onClosePeek={() => {
              clearTimers()
              pointerInsideRef.current = false
              hasFocusInsideRef.current = false
              setLeftDrawerPeeking(false)
            }}
          />
        </aside>
      )}
    </>
  )
}
