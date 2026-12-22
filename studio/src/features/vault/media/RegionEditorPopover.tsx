import { useEffect, useRef, type FormEvent } from 'react'
import { MapPin, Square, Trash2, X } from 'lucide-react'
import type { AssetRegionKind } from '../../../api/types.gen'
import { Button } from '../../../components/ui/Button'
import { Tooltip } from '../../../components/ui/Tooltip'
import { getSwatchLabel, PAPER_SWATCHES } from '../../../design/swatches'
import { useI18n } from '../../../i18n'
import { useRegionCompanionT } from '../../../i18n/regionCompanionCopy'

const QUICK_TAGS = ['nav', 'cta', 'typography', 'color'] as const
const REGION_SWATCHES = PAPER_SWATCHES.slice(0, 8)

export interface RegionDraftShape {
  kind: AssetRegionKind
  x: number
  y: number
  w: number
  h: number
}

export interface RegionEditorState {
  regionId?: string
  shape: RegionDraftShape
  label: string
  tagsText: string
  note: string
  colorHex: string
}

export function parseRegionTags(raw: string): string[] {
  return Array.from(
    new Set(
      raw
        .split(/[,，]/)
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  )
}

interface RegionEditorPopoverProps {
  editor: RegionEditorState
  invScale: number
  saving: boolean
  canDelete: boolean
  onChange: (updater: (prev: RegionEditorState | null) => RegionEditorState | null) => void
  onSubmit: (e: FormEvent) => void
  onDelete: () => void
  onCancel: () => void
}

/** Floating Editorial Atelier popover for naming, tagging, noting, and colouring a pinned region. */
export function RegionEditorPopover({
  editor,
  invScale,
  saving,
  canDelete,
  onChange,
  onSubmit,
  onDelete,
  onCancel,
}: RegionEditorPopoverProps) {
  const { locale } = useI18n()
  const rc = useRegionCompanionT()
  const labelInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    labelInputRef.current?.focus()
  }, [editor.regionId, editor.shape.x, editor.shape.y])

  const anchorX = editor.shape.kind === 'rect' ? editor.shape.x + editor.shape.w / 2 : editor.shape.x
  const anchorY = editor.shape.kind === 'rect' ? editor.shape.y + editor.shape.h : editor.shape.y

  return (
    <form
      data-region-interactive="true"
      data-testid="region-editor-popover"
      onSubmit={onSubmit}
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault()
          e.stopPropagation()
          onCancel()
        }
      }}
      style={{
        left: `${Math.min(76, Math.max(24, anchorX * 100))}%`,
        top: `${Math.min(78, Math.max(18, anchorY * 100))}%`,
        transform: `translate(-50%, ${anchorY > 0.62 ? '-108%' : '12px'}) scale(${invScale})`,
      }}
      className="weft-glass-float pointer-events-auto absolute z-30 w-[264px] space-y-2.5 rounded-[var(--radius-card,14px)] border border-[var(--line-strong)] p-3 text-left text-xs text-[var(--ink)] shadow-[var(--shadow-float)]"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold">
          {editor.shape.kind === 'pin' ? (
            <MapPin className="h-3.5 w-3.5 text-[var(--signal)]" />
          ) : (
            <Square className="h-3.5 w-3.5 text-[var(--signal)]" />
          )}
          <span>{rc(editor.regionId ? 'region.editorTitleEdit' : 'region.editorTitleNew')}</span>
        </span>
        <Tooltip label={rc('region.cancel')}>
          <button
            type="button"
            aria-label={rc('region.cancel')}
            onClick={onCancel}
            className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-[6px] text-[var(--ink-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </Tooltip>
      </div>

      <label className="block space-y-1">
        <span className="text-[11px] text-[var(--ink-2)]">{rc('region.label')}</span>
        <input
          ref={labelInputRef}
          data-testid="region-input-label"
          type="text"
          value={editor.label}
          onChange={(e) => onChange((prev) => (prev ? { ...prev, label: e.target.value } : null))}
          placeholder={rc('region.labelPlaceholder')}
          className="w-full rounded-[var(--radius-control-sm,8px)] border border-[var(--line-control)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs text-[var(--ink)] placeholder:text-[var(--ink-3)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
        />
      </label>

      <label className="block space-y-1">
        <span className="text-[11px] text-[var(--ink-2)]">{rc('region.tags')}</span>
        <input
          data-testid="region-input-tags"
          type="text"
          value={editor.tagsText}
          onChange={(e) => onChange((prev) => (prev ? { ...prev, tagsText: e.target.value } : null))}
          placeholder={rc('region.tagsPlaceholder')}
          className="w-full rounded-[var(--radius-control-sm,8px)] border border-[var(--line-control)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs text-[var(--ink)] placeholder:text-[var(--ink-3)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
        />
        <div className="flex flex-wrap gap-1 pt-0.5">
          {QUICK_TAGS.map((tg) => (
            <button
              key={tg}
              type="button"
              onClick={() =>
                onChange((prev) => {
                  if (!prev) return null
                  const existing = parseRegionTags(prev.tagsText)
                  if (existing.includes(tg)) return prev
                  return { ...prev, tagsText: [...existing, tg].join(', ') }
                })
              }
              className="cursor-pointer rounded-[var(--radius-chip,6px)] bg-[var(--bg-well)] px-1.5 py-0.5 text-[10px] text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]"
            >
              +{tg}
            </button>
          ))}
        </div>
      </label>

      <label className="block space-y-1">
        <span className="text-[11px] text-[var(--ink-2)]">{rc('region.note')}</span>
        <textarea
          data-testid="region-input-note"
          rows={2}
          value={editor.note}
          onChange={(e) => onChange((prev) => (prev ? { ...prev, note: e.target.value } : null))}
          placeholder={rc('region.notePlaceholder')}
          className="w-full resize-none rounded-[var(--radius-control-sm,8px)] border border-[var(--line-control)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs text-[var(--ink)] placeholder:text-[var(--ink-3)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
        />
      </label>

      <div className="space-y-1">
        <span className="text-[11px] text-[var(--ink-2)]">{rc('region.color')}</span>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            aria-label={rc('region.colorNone')}
            aria-pressed={editor.colorHex === ''}
            onClick={() => onChange((prev) => (prev ? { ...prev, colorHex: '' } : null))}
            className={`h-5 w-5 cursor-pointer rounded-full bg-[var(--bg-well)] text-[10px] text-[var(--ink-3)] ${
              editor.colorHex === '' ? 'ring-2 ring-[var(--focus-ring)] ring-offset-1 ring-offset-[var(--bg-elevated)]' : ''
            }`}
          >
            /
          </button>
          {REGION_SWATCHES.map((sw) => (
            <button
              key={sw.id}
              type="button"
              aria-label={getSwatchLabel(sw.hex, locale)}
              aria-pressed={editor.colorHex.toLowerCase() === sw.hex.toLowerCase()}
              onClick={() => onChange((prev) => (prev ? { ...prev, colorHex: sw.hex } : null))}
              style={{ backgroundColor: sw.hex }}
              className={`h-5 w-5 cursor-pointer rounded-full ${
                editor.colorHex.toLowerCase() === sw.hex.toLowerCase()
                  ? 'ring-2 ring-[var(--focus-ring)] ring-offset-1 ring-offset-[var(--bg-elevated)]'
                  : ''
              }`}
            />
          ))}
        </div>
      </div>

      <div className="flex items-center justify-between gap-2 border-t border-[var(--line)] pt-2">
        {canDelete ? (
          <Button type="button" size="xs" variant="danger" data-testid="region-delete-btn" disabled={saving} onClick={onDelete}>
            <Trash2 className="h-3 w-3" />
            <span>{rc('region.delete')}</span>
          </Button>
        ) : (
          <span />
        )}
        <div className="flex items-center gap-1.5">
          <Button type="button" size="xs" variant="ghost" data-testid="region-cancel-btn" onClick={onCancel}>
            {rc('region.cancel')}
          </Button>
          <Button type="submit" size="xs" variant="primary" data-testid="region-save-btn" disabled={saving}>
            {rc('region.save')}
          </Button>
        </div>
      </div>
    </form>
  )
}
