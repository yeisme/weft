import { useEffect, useMemo, useRef, type RefObject } from 'react'
import { LayoutGrid, List, Rows3 } from 'lucide-react'
import { SegmentedPill } from '../components/ui/SegmentedPill'
import { useI18n } from '../i18n'
import { useShellT } from '../i18n/m18ShellCopy'
import { tileSizeToCardScale, useLibraryZoomStore } from '../state/libraryZoom'
import { useUIStore, type CardScale, type LibraryViewMode } from '../state/ui'

export interface TopDisplayPopoverProps {
  open: boolean
  anchorRef: RefObject<HTMLButtonElement | null>
  onClose: () => void
}

const DENSITY_PRESETS: readonly { scale: CardScale; px: number; testId: string }[] = [
  { scale: 'sm', px: 148, testId: 'card-scale-sm' },
  { scale: 'md', px: 236, testId: 'card-scale-md' },
  { scale: 'lg', px: 340, testId: 'card-scale-lg' },
]

export function TopDisplayPopover({ open, anchorRef, onClose }: TopDisplayPopoverProps) {
  const { t } = useI18n()
  const st = useShellT()
  const viewMode = useUIStore((s) => s.viewMode)
  const setViewMode = useUIStore((s) => s.setViewMode)
  const lastQueryMs = useUIStore((s) => s.lastQueryMs)
  const tileSizePx = useLibraryZoomStore((s) => s.tileSizePx)
  const setTileSizePx = useLibraryZoomStore((s) => s.setTileSizePx)
  const popoverRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node
      if (
        popoverRef.current &&
        !popoverRef.current.contains(target) &&
        anchorRef.current &&
        !anchorRef.current.contains(target)
      ) {
        onClose()
      }
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose()
        anchorRef.current?.focus()
      }
    }
    window.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [open, anchorRef, onClose])

  const viewOptions = useMemo(
    () => [
      {
        value: 'justified' as LibraryViewMode,
        testId: 'view-mode-justified',
        icon: <Rows3 className="h-3.5 w-3.5" />,
        label: t('query.viewJustified'),
      },
      {
        value: 'grid' as LibraryViewMode,
        testId: 'view-mode-grid',
        icon: <LayoutGrid className="h-3.5 w-3.5" />,
        label: t('query.viewGrid'),
      },
      {
        value: 'list' as LibraryViewMode,
        testId: 'view-mode-list',
        icon: <List className="h-3.5 w-3.5" />,
        label: t('query.viewList'),
      },
    ],
    [t],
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

  const activeScale = tileSizeToCardScale(tileSizePx)
  const msText =
    lastQueryMs === null
      ? null
      : lastQueryMs < 1
        ? lastQueryMs.toFixed(2)
        : String(Math.round(lastQueryMs))

  return (
    <div
      ref={popoverRef}
      role="dialog"
      aria-label={st('displayTitle')}
      data-testid="top-display-popover"
      className="absolute right-0 top-full z-[80] mt-2 w-[300px] rounded-[var(--radius-card,14px)] border border-[var(--line-strong)] bg-[var(--bg-elevated)] p-3 shadow-[var(--shadow-popover)]"
    >
      <div className="space-y-3">
        <div className="space-y-1.5">
          <div className="text-[10px] font-semibold uppercase tracking-[0.06em] text-[var(--ink-3)]">
            {st('displayViewLabel')}
          </div>
          <SegmentedPill
            size="xs"
            value={viewMode}
            onChange={setViewMode}
            options={viewOptions}
            ariaLabel={st('displayViewLabel')}
            className="w-full"
          />
        </div>

        <div className="space-y-1.5">
          <div className="text-[10px] font-semibold uppercase tracking-[0.06em] text-[var(--ink-3)]">
            {st('displayDensityLabel')}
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
            className="w-full"
          />
        </div>

        {msText && (
          <div className="border-t border-[var(--line)] pt-2 font-mono text-[11px] tabular-nums text-[var(--ink-3)]">
            {st('queryTimingMs', { ms: msText })}
          </div>
        )}
      </div>
    </div>
  )
}
