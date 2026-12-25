import { useEffect, useLayoutEffect, useRef, type FormEvent } from 'react'
import { Trash2 } from 'lucide-react'
import type { AssetRegionKind } from '../../../api/types.gen'
import { Button } from '../../../components/ui/Button'
import { getSwatchLabel, PAPER_SWATCHES } from '../../../design/swatches'
import { useI18n } from '../../../i18n'
import { useRegionCompanionT } from '../../../i18n/regionCompanionCopy'
import '../look/marks.css'
import '../place/place.css'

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

const GAP = 14
const EDGE = 8

interface Box { left: number; top: number; right: number; bottom: number }

/** Beside the mark, on the side with room, and never outside what can be seen. All in client pixels. */
export function besideMark(mark: Box, seen: Box, size: { width: number; height: number }): { x: number; y: number } {
  const within = (at: number, from: number, to: number) => Math.max(from, Math.min(at, to))
  const right = mark.right + GAP
  const left = mark.left - GAP - size.width
  const x = right + size.width <= seen.right - EDGE || left < seen.left + EDGE ? right : left
  return {
    x: within(x, seen.left + EDGE, seen.right - EDGE - size.width),
    y: within((mark.top + mark.bottom - size.height) / 2, seen.top + EDGE, seen.bottom - EDGE - size.height),
  }
}

/** What a mark is called, what there is to say about it, and its colour. */
export function RegionEditorPopover({ editor, invScale, saving, canDelete, onChange, onSubmit, onDelete, onCancel }: RegionEditorPopoverProps) {
  const { locale } = useI18n()
  const rc = useRegionCompanionT()
  const labelInputRef = useRef<HTMLInputElement>(null)
  const formRef = useRef<HTMLFormElement>(null)

  // It stands in the enlarged picture, so its place is worked out on the screen and carried back.
  const { x, y, w, h } = editor.shape
  useLayoutEffect(() => {
    const form = formRef.current
    const picture = form?.parentElement
    if (!form || !picture) return
    const at = picture.getBoundingClientRect()
    const zoom = at.width / (picture.offsetWidth || 1) || 1
    const stage = form.closest<HTMLElement>('.weft-look-stage')
    const room = stage?.getBoundingClientRect() ?? at
    const clear = stage ? parseFloat(getComputedStyle(stage).getPropertyValue('--lightbox-bottom-clear')) || 0 : 0
    const left = at.left + x * at.width
    const top = at.top + y * at.height
    const place = besideMark(
      { left, top, right: left + w * at.width, bottom: top + h * at.height },
      { left: room.left, top: room.top, right: room.right, bottom: room.bottom - clear },
      { width: form.offsetWidth * invScale * zoom, height: form.offsetHeight * invScale * zoom },
    )
    form.style.left = `${(place.x - at.left) / zoom}px`
    form.style.top = `${(place.y - at.top) / zoom}px`
  }, [h, invScale, w, x, y])

  useEffect(() => {
    labelInputRef.current?.focus()
  }, [editor.regionId, editor.shape.x, editor.shape.y])

  const set = (change: Partial<RegionEditorState>) => onChange((prev) => (prev ? { ...prev, ...change } : null))

  return (
    <form
      ref={formRef}
      className="weft-mark-form"
      data-region-interactive="true"
      data-testid="region-editor-popover"
      aria-label={rc(editor.regionId ? 'region.editorTitleEdit' : 'region.editorTitleNew')}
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
      style={{ transform: `scale(${invScale})` }}
    >
      <h3>{rc(editor.regionId ? 'region.editorTitleEdit' : 'region.editorTitleNew')}</h3>
      <input ref={labelInputRef} type="text" className="weft-panel-field" data-testid="region-input-label" aria-label={rc('region.label')} value={editor.label} placeholder={rc('region.labelPlaceholder')} onChange={(e) => set({ label: e.target.value })} />
      <textarea rows={2} className="weft-panel-field" data-testid="region-input-note" aria-label={rc('region.note')} value={editor.note} placeholder={rc('region.notePlaceholder')} onChange={(e) => set({ note: e.target.value })} />
      <input type="text" className="weft-panel-field" data-testid="region-input-tags" aria-label={rc('region.tags')} value={editor.tagsText} placeholder={rc('region.tagsPlaceholder')} onChange={(e) => set({ tagsText: e.target.value })} />
      <div role="group" aria-label={rc('region.color')}>
        <button type="button" className="weft-swatch" data-none="" aria-label={rc('region.colorNone')} title={rc('region.colorNone')} aria-pressed={editor.colorHex === ''} onClick={() => set({ colorHex: '' })} />
        {REGION_SWATCHES.map((sw) => (
          <button key={sw.id} type="button" className="weft-swatch" aria-label={getSwatchLabel(sw.hex, locale)} title={getSwatchLabel(sw.hex, locale)} aria-pressed={editor.colorHex.toLowerCase() === sw.hex.toLowerCase()} onClick={() => set({ colorHex: sw.hex })} style={{ backgroundColor: sw.hex }} />
        ))}
      </div>
      <div>
        {canDelete && <button type="button" className="weft-icon-btn -ml-2" data-testid="region-delete-btn" aria-label={rc('region.delete')} title={rc('region.delete')} disabled={saving} onClick={onDelete}><Trash2 size={15} strokeWidth={1.8} /></button>}
        <Button type="button" size="sm" variant="ghost" className="ml-auto" data-testid="region-cancel-btn" onClick={onCancel}>{rc('region.cancel')}</Button>
        <Button type="submit" size="sm" variant="primary" data-testid="region-save-btn" disabled={saving}>{rc('region.save')}</Button>
      </div>
    </form>
  )
}
