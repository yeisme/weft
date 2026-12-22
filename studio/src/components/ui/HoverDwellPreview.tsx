import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import type { AssetDTO } from '../../api/types.gen'
import { useI18nStore } from '../../i18n'
import {
  DEFAULT_DWELL_MS,
  HoverDwellPreviewBody,
  HoverDwellRing,
  PreviewLoadingOrbit,
  detectPreviewMode,
  extractHostname,
  isHttpUrl,
} from './HoverDwellPreviewBody'

export { DEFAULT_DWELL_MS, HoverDwellRing, PreviewLoadingOrbit, detectPreviewMode, extractHostname, isHttpUrl }

const PREVIEW_WIDTH = 340
const PREVIEW_HEIGHT = 312
const CLOSE_GRACE_MS = 120

function computeDwellPlacement(rect: DOMRect | null): { top: number; left: number; width: number } {
  if (!rect || typeof window === 'undefined') return { top: 16, left: 16, width: PREVIEW_WIDTH }
  const margin = 12
  const vw = window.innerWidth
  const vh = window.innerHeight
  const width = Math.min(PREVIEW_WIDTH, Math.max(240, vw - margin * 2))
  let left = rect.right + 12
  if (left + width > vw - margin) {
    left = rect.left - width - 12
  }
  if (left < margin) {
    left = Math.max(margin, Math.min(rect.left + rect.width / 2 - width / 2, vw - width - margin))
  }
  let top = rect.top - 8
  if (top + PREVIEW_HEIGHT > vh - margin) {
    top = Math.max(margin, vh - PREVIEW_HEIGHT - margin)
  }
  return { top: Math.max(margin, top), left, width }
}

export interface HoverDwellRenderContext {
  dwelling: boolean
  open: boolean
  ring: ReactNode
}

export interface HoverDwellPreviewProps {
  asset: AssetDTO
  dwellMs?: number
  ringTestId?: string
  onOpenAsset?: (asset: AssetDTO) => void
  className?: string
  children: ReactNode | ((ctx: HoverDwellRenderContext) => ReactNode)
}

export function HoverDwellPreview({
  asset,
  dwellMs = DEFAULT_DWELL_MS,
  ringTestId,
  onOpenAsset,
  className = '',
  children,
}: HoverDwellPreviewProps) {
  const locale = useI18nStore((s) => s.locale)
  const zh = locale === 'zh-CN'
  const anchorRef = useRef<HTMLDivElement | null>(null)
  const dialogRef = useRef<HTMLDivElement | null>(null)
  const dwellTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const hoveringRef = useRef(false)
  const insideRef = useRef(false)

  const [dwelling, setDwelling] = useState(false)
  const [placement, setPlacement] = useState<{ top: number; left: number; width: number } | null>(null)
  const open = placement !== null

  const clearTimers = useCallback(() => {
    if (dwellTimerRef.current !== null) {
      clearTimeout(dwellTimerRef.current)
      dwellTimerRef.current = null
    }
    if (closeTimerRef.current !== null) {
      clearTimeout(closeTimerRef.current)
      closeTimerRef.current = null
    }
  }, [])

  const closeNow = useCallback(() => {
    hoveringRef.current = false
    insideRef.current = false
    clearTimers()
    setDwelling(false)
    setPlacement(null)
  }, [clearTimers])

  const scheduleCloseIfLeft = useCallback(() => {
    if (closeTimerRef.current !== null) clearTimeout(closeTimerRef.current)
    closeTimerRef.current = setTimeout(() => {
      closeTimerRef.current = null
      if (!hoveringRef.current && !insideRef.current) setPlacement(null)
    }, CLOSE_GRACE_MS)
  }, [])

  useEffect(() => () => clearTimers(), [clearTimers])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeNow()
    }
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node
      if (anchorRef.current?.contains(target) || dialogRef.current?.contains(target)) return
      closeNow()
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('mousedown', onDown)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('mousedown', onDown)
    }
  }, [closeNow, open])

  const handleMouseEnter = () => {
    hoveringRef.current = true
    if (closeTimerRef.current !== null) {
      clearTimeout(closeTimerRef.current)
      closeTimerRef.current = null
    }
    if (placement !== null) return
    if (dwellTimerRef.current !== null) clearTimeout(dwellTimerRef.current)
    setDwelling(true)
    dwellTimerRef.current = setTimeout(() => {
      dwellTimerRef.current = null
      setDwelling(false)
      if (hoveringRef.current) {
        setPlacement(computeDwellPlacement(anchorRef.current?.getBoundingClientRect() ?? null))
      }
    }, dwellMs)
  }

  const handleMouseLeave = () => {
    hoveringRef.current = false
    if (dwellTimerRef.current !== null) {
      clearTimeout(dwellTimerRef.current)
      dwellTimerRef.current = null
    }
    setDwelling(false)
    if (placement !== null) scheduleCloseIfLeft()
  }

  const ring = (
    <HoverDwellRing
      active={dwelling}
      open={open}
      dwellMs={dwellMs}
      testId={ringTestId ?? `hover-dwell-ring-${asset.id}`}
    />
  )

  const dialog =
    open && placement ? (
      <div
        ref={dialogRef}
        role="dialog"
        aria-label={asset.title || asset.id}
        data-testid={`hover-dwell-preview-${asset.id}`}
        style={{ top: placement.top, left: placement.left, width: placement.width }}
        onMouseEnter={() => {
          insideRef.current = true
          if (closeTimerRef.current !== null) {
            clearTimeout(closeTimerRef.current)
            closeTimerRef.current = null
          }
        }}
        onMouseLeave={() => {
          insideRef.current = false
          scheduleCloseIfLeft()
        }}
        className="weft-glass-float weft-popover-enter fixed z-[65] overflow-hidden rounded-[14px] border border-[var(--line-strong)] p-2 shadow-[var(--shadow-float)]"
      >
        <HoverDwellPreviewBody
          asset={asset}
          zh={zh}
          onOpenAsset={
            onOpenAsset
              ? (a) => {
                  closeNow()
                  onOpenAsset(a)
                }
              : undefined
          }
        />
      </div>
    ) : null

  return (
    <div ref={anchorRef} onMouseEnter={handleMouseEnter} onMouseLeave={handleMouseLeave} className={`relative ${className}`}>
      {typeof children === 'function' ? (
        children({ dwelling, open, ring })
      ) : (
        <>
          {children}
          <span className="pointer-events-none absolute top-2 right-2 z-10">{ring}</span>
        </>
      )}
      {dialog && typeof document !== 'undefined' ? createPortal(dialog, document.body) : dialog}
    </div>
  )
}
