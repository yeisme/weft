import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import {
  Clock,
  Eye,
  EyeOff,
  Keyboard,
  Layers,
  LayoutGrid,
  List,
  Minus,
  Plus,
  Rows3,
  Table2,
} from 'lucide-react'
import { SegmentedPill } from '../components/ui/SegmentedPill'
import { useI18n } from '../i18n'
import { useM13SpatialT } from '../i18n/m13SpatialCopy'
import { useShellT } from '../i18n/m18ShellCopy'
import { useM20VaultT } from '../i18n/m20VaultCopy'
import {
  getTileDensity,
  TILE_SIZE_MAX,
  TILE_SIZE_MIN,
  tileSizeToCardScale,
  useLibraryZoomStore,
} from '../state/libraryZoom'
import { useUIStore, type CardScale, type LibraryViewMode } from '../state/ui'

export interface TopDisplayPopoverProps {
  open: boolean
  anchorRef: RefObject<HTMLButtonElement | null>
  onClose: () => void
  frameless?: boolean
  onToggleFrameless?: () => void
  kbdHintOpen?: boolean
  onToggleKbdHint?: () => void
}

const DENSITY_PRESETS: readonly { scale: CardScale; px: number; testId: string }[] = [
  { scale: 'sm', px: 148, testId: 'card-scale-sm' },
  { scale: 'md', px: 236, testId: 'card-scale-md' },
  { scale: 'lg', px: 340, testId: 'card-scale-lg' },
]

const VISUAL_VIEWS = new Set<LibraryViewMode>(['justified', 'grid', 'deck'])

export function TopDisplayPopover({
  open,
  anchorRef,
  onClose,
  frameless = false,
  onToggleFrameless,
  kbdHintOpen = false,
  onToggleKbdHint,
}: TopDisplayPopoverProps) {
  const { locale } = useI18n()
  const zh = locale === 'zh-CN'
  const st = useShellT()
  const { st: spatialT } = useM13SpatialT()
  const v = useM20VaultT()
  const viewMode = useUIStore((s) => s.viewMode)
  const setViewMode = useUIStore((s) => s.setViewMode)
  const lastQueryMs = useUIStore((s) => s.lastQueryMs)
  const tileSizePx = useLibraryZoomStore((s) => s.tileSizePx)
  const setTileSizePx = useLibraryZoomStore((s) => s.setTileSizePx)
  const stepZoom = useLibraryZoomStore((s) => s.stepZoom)
  const popoverRef = useRef<HTMLDivElement>(null)
  const [coords, setCoords] = useState({ top: 56, left: 16, width: 304 })

  useLayoutEffect(() => {
    if (!open || typeof window === 'undefined') return
    const updatePosition = () => {
      const vw = window.innerWidth || 1280
      const vh = window.innerHeight || 800
      const width = Math.min(304, Math.max(240, vw - 16))
      const rect = anchorRef.current?.getBoundingClientRect()
      if (!rect) {
        setCoords({ top: 56, left: Math.max(8, vw - width - 8), width })
        return
      }
      const left = Math.max(8, Math.min(rect.right - width, vw - width - 8))
      const top = Math.max(8, Math.min(rect.bottom + 8, vh - 140))
      setCoords({ top, left, width })
    }
    updatePosition()
    window.addEventListener('resize', updatePosition)
    window.addEventListener('scroll', updatePosition, { capture: true, passive: true })
    return () => {
      window.removeEventListener('resize', updatePosition)
      window.removeEventListener('scroll', updatePosition, { capture: true })
    }
  }, [anchorRef, open])

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node
      if (popoverRef.current?.contains(target) || anchorRef.current?.contains(target)) return
      onClose()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose()
        anchorRef.current?.focus()
      }
    }
    const onClosePopovers = (e: Event) => {
      if ((e as CustomEvent<{ except?: string }>).detail?.except !== 'display') onClose()
    }
    window.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey)
    window.addEventListener('weft:close-popovers', onClosePopovers)
    return () => {
      window.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('weft:close-popovers', onClosePopovers)
    }
  }, [open, anchorRef, onClose])

  const viewOptions = useMemo(
    () => [
      { value: 'justified' as LibraryViewMode, icon: Rows3, label: zh ? '画廊' : 'Wall' },
      { value: 'grid' as LibraryViewMode, icon: LayoutGrid, label: zh ? '网格' : 'Grid' },
      { value: 'deck' as LibraryViewMode, icon: Layers, label: zh ? '叠卡' : 'Deck' },
      { value: 'list' as LibraryViewMode, icon: List, label: zh ? '列表' : 'List' },
      { value: 'ledger' as LibraryViewMode, icon: Table2, label: zh ? '台账' : 'Ledger' },
      { value: 'timeline' as LibraryViewMode, icon: Clock, label: zh ? '时间流' : 'Timeline' },
    ],
    [zh],
  )

  const densityOptions = useMemo(
    () =>
      DENSITY_PRESETS.map((preset) => ({
        value: preset.scale,
        testId: preset.testId,
        label:
          preset.scale === 'sm'
            ? st('densityCompact')
            : preset.scale === 'lg'
              ? st('densityGallery')
              : st('densityStandard'),
      })),
    [st],
  )

  if (!open) return null

  const isVisualView = VISUAL_VIEWS.has(viewMode)
  const canToggleFrameless = (viewMode === 'justified' || viewMode === 'grid') && Boolean(onToggleFrameless)
  const activeScale = tileSizeToCardScale(tileSizePx)
  const density = getTileDensity(tileSizePx)
  const densityLabel =
    density === 'compact'
      ? spatialT('zoom.densityCompact')
      : density === 'hero'
        ? spatialT('zoom.densityHero')
        : spatialT('zoom.densityStandard')
  const zoomPct = ((tileSizePx - TILE_SIZE_MIN) / (TILE_SIZE_MAX - TILE_SIZE_MIN)) * 100
  const msText =
    lastQueryMs === null
      ? null
      : lastQueryMs < 1
        ? lastQueryMs.toFixed(2)
        : String(Math.round(lastQueryMs))

  const popoverNode = (
    <div
      ref={popoverRef}
      role="dialog"
      aria-label={st('displayTitle')}
      data-testid="top-display-popover"
      style={{ top: coords.top, left: coords.left, width: coords.width }}
      className="weft-elevated-surface weft-popover-enter fixed z-[var(--z-popover)] rounded-[var(--radius-card,14px)] p-3"
    >
      <div className="space-y-3">
        <div className="space-y-1.5">
          <div className="text-[10px] font-semibold uppercase tracking-[0.06em] text-[var(--ink-3)]">
            {st('displayViewLabel')}
          </div>
          <div role="group" aria-label={st('displayViewLabel')} className="grid grid-cols-3 gap-1">
            {viewOptions.map(({ value, icon: Icon, label }) => {
              const active = viewMode === value
              return (
                <button
                  key={value}
                  type="button"
                  data-testid={`view-mode-${value}`}
                  aria-pressed={active}
                  onClick={() => setViewMode(value)}
                  className={`inline-flex h-8 cursor-pointer items-center justify-center gap-1.5 rounded-[var(--radius-control-sm,8px)] px-2 text-[11.5px] font-medium transition-colors ${
                    active
                      ? 'bg-[var(--bg-active)] text-[var(--ink)]'
                      : 'text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{label}</span>
                </button>
              )
            })}
          </div>
        </div>

        {isVisualView && (
          <>
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-semibold uppercase tracking-[0.06em] text-[var(--ink-3)]">
                  {st('displayDensityLabel')}
                </span>
                <span className="font-mono text-[10px] tabular-nums text-[var(--ink-3)]">
                  {tileSizePx}px · {densityLabel}
                </span>
              </div>
              <SegmentedPill
                size="xs"
                value={activeScale}
                onChange={(scale) => {
                  const found = DENSITY_PRESETS.find((p) => p.scale === scale)
                  if (found) setTileSizePx(found.px)
                }}
                options={densityOptions}
                ariaLabel={st('displayDensityLabel')}
                fullWidth
              />
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                aria-label={spatialT('zoom.zoomOut')}
                disabled={tileSizePx <= TILE_SIZE_MIN}
                onClick={() => stepZoom(-28)}
                className="flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-[6px] text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] disabled:pointer-events-none disabled:opacity-35"
              >
                <Minus className="h-3 w-3" />
              </button>
              <div className="relative flex flex-1 items-center">
                <div className="pointer-events-none h-[3px] w-full overflow-hidden rounded-full bg-[var(--line-strong)]">
                  <div
                    className="h-full origin-left rounded-full bg-[var(--ink)]"
                    style={{ transform: `scaleX(${zoomPct / 100})` }}
                  />
                </div>
                <div
                  className="pointer-events-none absolute inset-x-0 top-1/2"
                  style={{ transform: `translateX(${zoomPct}%)` }}
                >
                  <div className="h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border border-[var(--line-control)] bg-[var(--bg-surface)] shadow-xs" />
                </div>
                <input
                  type="range"
                  min={TILE_SIZE_MIN}
                  max={TILE_SIZE_MAX}
                  step={4}
                  value={tileSizePx}
                  aria-label={spatialT('zoom.sliderAria')}
                  data-testid="display-zoom-slider"
                  onChange={(e) => setTileSizePx(Number(e.target.value))}
                  className="absolute inset-0 h-5 w-full cursor-pointer opacity-0"
                />
              </div>
              <button
                type="button"
                aria-label={spatialT('zoom.zoomIn')}
                disabled={tileSizePx >= TILE_SIZE_MAX}
                onClick={() => stepZoom(28)}
                className="flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-[6px] text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] disabled:pointer-events-none disabled:opacity-35"
              >
                <Plus className="h-3 w-3" />
              </button>
            </div>
          </>
        )}

        {(canToggleFrameless || onToggleKbdHint) && (
          <div className="space-y-1 border-t border-[var(--line)] pt-2">
            {canToggleFrameless && (
              <button
                type="button"
                data-testid="library-frameless-toggle"
                aria-pressed={frameless}
                onClick={onToggleFrameless}
                className="flex w-full cursor-pointer items-center justify-between rounded-[var(--radius-control-sm,8px)] px-2 py-1.5 text-left text-[12px] text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]"
              >
                <span className="inline-flex items-center gap-2">
                  {frameless ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  <span>{zh ? '纯图模式（隐藏标题）' : v('density.captionsHide')}</span>
                </span>
                <span
                  className={`inline-flex h-4 w-7 items-center rounded-full p-0.5 transition-colors ${
                    frameless ? 'bg-[var(--ink)] justify-end' : 'bg-[var(--bg-well)] justify-start'
                  }`}
                >
                  <span className="h-3 w-3 rounded-full bg-[var(--bg-surface)] shadow-xs" />
                </span>
              </button>
            )}
            {onToggleKbdHint && (
              <button
                type="button"
                data-testid="vault-kbd-hint-toggle"
                aria-pressed={kbdHintOpen}
                onClick={onToggleKbdHint}
                className="flex w-full cursor-pointer items-center justify-between rounded-[var(--radius-control-sm,8px)] px-2 py-1.5 text-left text-[12px] text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]"
              >
                <span className="inline-flex items-center gap-2">
                  <Keyboard className="h-3.5 w-3.5" />
                  <span>{v('kbd.toggleHint')}</span>
                </span>
                <kbd className="weft-kbd">?</kbd>
              </button>
            )}
          </div>
        )}

        {msText && (
          <div className="border-t border-[var(--line)] pt-2 font-mono text-[11px] tabular-nums text-[var(--ink-3)]">
            {st('queryTimingMs', { ms: msText })}
          </div>
        )}
      </div>
    </div>
  )

  return typeof document !== 'undefined' ? createPortal(popoverNode, document.body) : popoverNode
}
