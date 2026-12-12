import { useCallback, useEffect, useRef } from 'react'
import { useI18n } from '../i18n'
import { useShellT } from '../i18n/m18ShellCopy'
import { useUIStore } from '../state/ui'
import { EdgePeekHandle } from './EdgePeekHandle'
import { LeftRail } from './LeftRail'

const HOVER_OPEN_DELAY_MS = 120
const HOVER_CLOSE_DELAY_MS = 260

export function LeftDrawerHost() {
  const { t } = useI18n()
  const st = useShellT()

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
      <EdgePeekHandle
        side="left"
        peeking={leftDrawerPeeking}
        zoneTestId="left-edge-zone"
        handleTestId="left-edge-handle"
        ariaLabel={t('drawer.leftEdgeHandleLabel')}
        tooltipLabel={st('leftEdgeTooltip')}
        tooltipKeys={['⌘', 'B']}
        onZoneEnter={() => {
          pointerInsideRef.current = true
          scheduleOpen()
        }}
        onZoneLeave={() => {
          pointerInsideRef.current = false
          scheduleClose()
        }}
        onOpen={() => {
          clearTimers()
          setLeftDrawerPeeking(true)
        }}
      />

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
          className="bg-[var(--bg-surface)] border border-[var(--line-strong)] shadow-[var(--shadow-float)] fixed top-[62px] bottom-2.5 left-2.5 z-40 flex w-[232px] flex-col overflow-hidden rounded-[18px] transition-transform duration-[var(--dur-drawer)] ease-[var(--ease-spring)]"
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
