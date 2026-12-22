import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useI18n } from '../i18n'
import {
  getMaxLeftDrawerWidth,
  LEFT_DRAWER_WIDTH_DEFAULT,
  LEFT_DRAWER_WIDTH_MIN,
  startLeftDrawerDragResize,
  useUIStore,
} from '../state/ui'
import { LeftRail } from './LeftRail'

let pendingSidebarMeltX: number | null = null

export function recordSidebarMeltOrigin(clientX: number | null): void {
  pendingSidebarMeltX = clientX !== null && Number.isFinite(clientX) ? clientX : null
}

export function consumeSidebarMeltOrigin(): number | null {
  const val = pendingSidebarMeltX
  pendingSidebarMeltX = null
  return val
}

export function LeftDrawerHost() {
  const { locale } = useI18n()

  const sidebarCollapsed = useUIStore((s) => s.sidebarCollapsed)
  const leftDrawerWidth = useUIStore((s) => s.leftDrawerWidth)
  const setLeftDrawerWidth = useUIStore((s) => s.setLeftDrawerWidth)

  const [resizing, setResizing] = useState(false)
  const [viewportWidth, setViewportWidth] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1440,
  )
  const dragCleanupRef = useRef<(() => void) | null>(null)
  const prevCollapsedRef = useRef(sidebarCollapsed)

  useEffect(() => {
    if (typeof window === 'undefined') return
    const onResize = () => setViewportWidth(window.innerWidth)
    window.addEventListener('resize', onResize)
    return () => {
      window.removeEventListener('resize', onResize)
      dragCleanupRef.current?.()
    }
  }, [])

  const maxAllowedWidth = getMaxLeftDrawerWidth(viewportWidth)
  const effectiveWidth = Math.min(maxAllowedWidth, Math.max(LEFT_DRAWER_WIDTH_MIN, leftDrawerWidth))

  useLayoutEffect(() => {
    const wasCollapsed = prevCollapsedRef.current
    prevCollapsedRef.current = sidebarCollapsed
    if (typeof document === 'undefined') return

    // Expanding from collapsed: smoothly unmelt the pinned rail into place.
    if (wasCollapsed && !sidebarCollapsed) {
      consumeSidebarMeltOrigin()
      const rail = document.querySelector<HTMLElement>('[data-weft-shell] > [data-testid="left-rail"]')
      if (!rail) return
      rail.dataset.meltEnter = 'true'
      const clear = () => {
        delete rail.dataset.meltEnter
      }
      rail.addEventListener('animationend', clear, { once: true })
      const timer = window.setTimeout(clear, 320)
      return () => {
        window.clearTimeout(timer)
        rail.removeEventListener('animationend', clear)
      }
    }

    if (sidebarCollapsed) return

    // Record the collapse button's horizontal origin right before unmounting on collapse.
    const fallbackX = Math.max(24, effectiveWidth - 36)
    const captureOrigin = () => {
      const btn = document.querySelector<HTMLElement>('[data-testid="left-rail-collapse-btn"]')
      const rect = btn?.getBoundingClientRect()
      recordSidebarMeltOrigin(rect && rect.width > 0 ? rect.left : fallbackX)
    }
    return captureOrigin
  }, [effectiveWidth, sidebarCollapsed])

  const handleResizerPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    e.preventDefault()
    dragCleanupRef.current?.()
    setResizing(true)
    dragCleanupRef.current = startLeftDrawerDragResize(
      e.clientX,
      effectiveWidth,
      setLeftDrawerWidth,
      () => {
        setResizing(false)
        dragCleanupRef.current = null
      },
    )
  }

  // Expand control lives exclusively in TopQueryBar (`top-expand-left-btn`, Cmd/Ctrl+B) —
  // never render a duplicate floating ear handle inside the main canvas.
  if (sidebarCollapsed) {
    return null
  }

  const resizer = (
    <div
      role="separator"
      tabIndex={0}
      aria-orientation="vertical"
      aria-label={locale === 'zh-CN' ? '拖拽调整左侧栏宽度' : 'Resize left sidebar'}
      aria-valuenow={effectiveWidth}
      aria-valuemin={LEFT_DRAWER_WIDTH_MIN}
      aria-valuemax={maxAllowedWidth}
      data-testid="left-drawer-resizer"
      onPointerDown={handleResizerPointerDown}
      onDoubleClick={() => setLeftDrawerWidth(LEFT_DRAWER_WIDTH_DEFAULT)}
      onKeyDown={(e) => {
        if (e.key === 'ArrowRight') {
          e.preventDefault()
          setLeftDrawerWidth(Math.min(maxAllowedWidth, effectiveWidth + 24))
        } else if (e.key === 'ArrowLeft') {
          e.preventDefault()
          setLeftDrawerWidth(Math.max(LEFT_DRAWER_WIDTH_MIN, effectiveWidth - 24))
        }
      }}
      className="group absolute inset-y-0 right-0 z-20 flex w-[6px] cursor-col-resize select-none touch-none items-stretch justify-end focus-visible:outline-none"
    >
      <span
        aria-hidden="true"
        className={`h-full w-[2px] transition-colors ${
          resizing
            ? 'bg-[var(--signal)]'
            : 'bg-transparent group-hover:bg-[var(--signal)]/55 group-focus-visible:bg-[var(--signal)]'
        }`}
      />
    </div>
  )

  return (
    <LeftRail
      mode="pinned"
      width={effectiveWidth}
      resizing={resizing}
      resizer={resizer}
    />
  )
}
