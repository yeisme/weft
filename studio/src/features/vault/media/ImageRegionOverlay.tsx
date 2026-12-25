import { useCallback, useEffect, useRef, useState, type CSSProperties, type FormEvent } from 'react'
import type {
  AssetRegionDTO,
  CreateAssetRegionRequest,
  UpdateAssetRegionRequest,
} from '../../../api/types.gen'
import { useRegionCompanionT } from '../../../i18n/regionCompanionCopy'
import { contrastInkForHex } from './colorSpace'
import '../look/marks.css'
import {
  parseRegionTags,
  RegionEditorPopover,
  type RegionDraftShape,
  type RegionEditorState,
} from './RegionEditorPopover'

const DRAG_THRESHOLD_PX = 6
const clamp01 = (v: number) => Math.max(0, Math.min(1, Math.round(v * 10000) / 10000))

export interface ImageRegionOverlayProps {
  regions: AssetRegionDTO[]
  drawingEnabled: boolean
  readOnly: boolean
  zoom: number
  activeRegionId?: string | null
  onSelectRegion?: (region: AssetRegionDTO) => void
  onCreateRegion?: (req: CreateAssetRegionRequest) => Promise<AssetRegionDTO | void>
  onUpdateRegion?: (regionId: string, req: UpdateAssetRegionRequest) => Promise<AssetRegionDTO | void>
  onDeleteRegion?: (regionId: string) => Promise<void>
}

interface DragState {
  x0: number
  y0: number
  x1: number
  y1: number
  clientX0: number
  clientY0: number
  clientX1: number
  clientY1: number
}

/**
 * Normalized [0..1] image region pin & rect overlay, mounted inside the tightly-fitted
 * transformed image container so every annotation stays synced with zoom & pan.
 */
export function ImageRegionOverlay({
  regions,
  drawingEnabled,
  readOnly,
  zoom,
  activeRegionId,
  onSelectRegion,
  onCreateRegion,
  onUpdateRegion,
  onDeleteRegion,
}: ImageRegionOverlayProps) {
  const rc = useRegionCompanionT()
  const overlayRef = useRef<HTMLDivElement>(null)
  const [drag, setDrag] = useState<DragState | null>(null)
  const dragRef = useRef<DragState | null>(null)
  const [editor, setEditor] = useState<RegionEditorState | null>(null)
  const [saving, setSaving] = useState(false)

  const invScale = 1 / Math.max(0.5, Math.min(4, zoom))

  const getNormalizedPoint = useCallback((clientX: number, clientY: number): { x: number; y: number } | null => {
    const box = overlayRef.current?.getBoundingClientRect()
    if (!box || box.width <= 0 || box.height <= 0) return null
    return {
      x: clamp01((clientX - box.left) / box.width),
      y: clamp01((clientY - box.top) / box.height),
    }
  }, [])

  const openEditorForExisting = (region: AssetRegionDTO) => {
    if (readOnly) return
    setEditor({
      regionId: region.id,
      shape: { kind: region.kind, x: region.x, y: region.y, w: region.w, h: region.h },
      label: region.label || '',
      tagsText: (region.tags ?? []).join(', '),
      note: region.note || '',
      colorHex: region.color_hex || '',
    })
  }

  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!drawingEnabled || readOnly || e.button !== 0) return
    if ((e.target as HTMLElement).closest('[data-region-interactive]')) return
    const pt = getNormalizedPoint(e.clientX, e.clientY)
    if (!pt) return
    e.preventDefault()
    e.stopPropagation()
    setEditor(null)
    const initial: DragState = {
      x0: pt.x,
      y0: pt.y,
      x1: pt.x,
      y1: pt.y,
      clientX0: e.clientX,
      clientY0: e.clientY,
      clientX1: e.clientX,
      clientY1: e.clientY,
    }
    dragRef.current = initial
    setDrag(initial)
  }

  const isDragging = drag !== null
  useEffect(() => {
    if (!isDragging) return
    const onMove = (e: MouseEvent) => {
      const current = dragRef.current
      if (!current) return
      const pt = getNormalizedPoint(e.clientX, e.clientY)
      if (!pt) return
      const next: DragState = {
        ...current,
        x1: pt.x,
        y1: pt.y,
        clientX1: e.clientX,
        clientY1: e.clientY,
      }
      dragRef.current = next
      setDrag(next)
    }
    const onUp = () => {
      const finished = dragRef.current
      dragRef.current = null
      setDrag(null)
      if (!finished) return
      const dist = Math.hypot(finished.clientX1 - finished.clientX0, finished.clientY1 - finished.clientY0)
      const w = clamp01(Math.abs(finished.x1 - finished.x0))
      const h = clamp01(Math.abs(finished.y1 - finished.y0))
      const shape: RegionDraftShape =
        dist >= DRAG_THRESHOLD_PX && w > 0 && h > 0
          ? {
              kind: 'rect',
              x: clamp01(Math.min(finished.x0, finished.x1)),
              y: clamp01(Math.min(finished.y0, finished.y1)),
              w,
              h,
            }
          : { kind: 'pin', x: finished.x0, y: finished.y0, w: 0, h: 0 }
      setEditor({ shape, label: '', tagsText: '', note: '', colorHex: '' })
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
    return () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
    }
  }, [getNormalizedPoint, isDragging])

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!editor || saving) return
    setSaving(true)
    const tags = parseRegionTags(editor.tagsText)
    const fallbackLabel =
      editor.shape.kind === 'pin'
        ? rc('region.defaultPinLabel', { index: regions.length + 1 })
        : rc('region.defaultLabel', { index: regions.length + 1 })
    const payload = {
      kind: editor.shape.kind,
      x: editor.shape.x,
      y: editor.shape.y,
      w: editor.shape.w,
      h: editor.shape.h,
      label: editor.label.trim() || fallbackLabel,
      note: editor.note.trim(),
      color_hex: editor.colorHex || undefined,
      tags,
    }
    try {
      if (editor.regionId) await onUpdateRegion?.(editor.regionId, payload)
      else await onCreateRegion?.(payload)
      setEditor(null)
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async () => {
    if (!editor?.regionId || !onDeleteRegion || saving) return
    setSaving(true)
    try {
      await onDeleteRegion(editor.regionId)
      setEditor(null)
    } finally {
      setSaving(false)
    }
  }

  // What is being drawn, and what was drawn while it is being described.
  const drawn = editor && !editor.regionId ? editor.shape : null
  const liveRect = drag
    ? {
        x: Math.min(drag.x0, drag.x1),
        y: Math.min(drag.y0, drag.y1),
        w: Math.abs(drag.x1 - drag.x0),
        h: Math.abs(drag.y1 - drag.y0),
      }
    : drawn?.kind === 'rect' ? drawn : null

  return (
    <div
      ref={overlayRef}
      data-testid="image-region-overlay"
      data-drawing={drawingEnabled ? 'true' : 'false'}
      aria-label={rc('region.overlayAria')}
      onMouseDown={handleMouseDown}
      className={`absolute inset-0 z-10 select-none ${
        drawingEnabled && !readOnly ? 'pointer-events-auto cursor-crosshair' : 'pointer-events-none'
      }`}
    >
      {regions.map((region, idx) => {
        const label =
          region.label ||
          (region.kind === 'pin'
            ? rc('region.defaultPinLabel', { index: idx + 1 })
            : rc('region.defaultLabel', { index: idx + 1 }))
        const rect = region.kind === 'rect'
        // Whatever the zoom, the number keeps its size.
        const steady = { transform: `scale(${invScale})`, transformOrigin: rect ? '12px 12px' : undefined }
        return (
          <button
            key={region.id}
            type="button"
            className="weft-mark"
            data-region-interactive="true"
            data-kind={region.kind}
            data-testid={`region-marker-${region.id}`}
            data-active={region.id === activeRegionId ? 'true' : undefined}
            aria-label={label}
            onClick={(e) => {
              e.stopPropagation()
              onSelectRegion?.(region)
              if (drawingEnabled) openEditorForExisting(region)
            }}
            onDoubleClick={(e) => {
              e.stopPropagation()
              openEditorForExisting(region)
            }}
            style={{
              left: `${region.x * 100}%`,
              top: `${region.y * 100}%`,
              ...(rect
                ? { width: `${Math.max(region.w * 100, 1)}%`, height: `${Math.max(region.h * 100, 1)}%` }
                : { transform: `translate(-50%, -50%) scale(${invScale})` }),
              ...(region.color_hex ? { '--mark': region.color_hex, '--mark-ink': contrastInkForHex(region.color_hex) } : undefined),
            } as CSSProperties}
          >
            <b style={rect ? steady : undefined}>{idx + 1}</b>
            <span style={rect ? steady : undefined}>{label}</span>
          </button>
        )
      })}

      {liveRect && (
        <div
          data-testid="region-draft-rect"
          style={{
            left: `${liveRect.x * 100}%`,
            top: `${liveRect.y * 100}%`,
            width: `${liveRect.w * 100}%`,
            height: `${liveRect.h * 100}%`,
          }}
          className="weft-mark-draft"
        />
      )}

      {drawn?.kind === 'pin' && !drag && (
        <span className="weft-mark" style={{ left: `${drawn.x * 100}%`, top: `${drawn.y * 100}%`, transform: `translate(-50%, -50%) scale(${invScale})` }}><b>{regions.length + 1}</b></span>
      )}

      {editor && (
        <RegionEditorPopover
          editor={editor}
          invScale={invScale}
          saving={saving}
          canDelete={Boolean(editor.regionId && onDeleteRegion)}
          onChange={setEditor}
          onSubmit={(e) => void handleSubmit(e)}
          onDelete={() => void handleDelete()}
          onCancel={() => setEditor(null)}
        />
      )}
    </div>
  )
}
