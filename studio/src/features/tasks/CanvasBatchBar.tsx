import { AlignStartHorizontal, AlignStartVertical, Copy, Trash2, X } from 'lucide-react'
import { PAPER_SWATCHES, getSwatchLabel } from '../../design/swatches'
import { useI18nStore } from '../../i18n'
import { useM20CanvasT } from '../../i18n/m20CanvasCopy'
import { CANVAS_NOTE_SWATCH_IDS, type CanvasNoteColor } from './canvasHelpers'

/** Recolor chips read the shared identity palette — never hardcoded hexes or semantic tokens. */
const BATCH_COLORS: Array<{ id: CanvasNoteColor; hex: string }> = CANVAS_NOTE_SWATCH_IDS.flatMap(
  (id) => {
    const swatch = PAPER_SWATCHES.find((s) => s.id === id)
    return swatch ? [{ id, hex: swatch.hex }] : []
  },
)

export interface CanvasBatchBarProps {
  selectedCount: number
  readOnly: boolean
  onBatchColor: (color: CanvasNoteColor) => void
  onAlignLeft: () => void
  onAlignTop: () => void
  onDuplicate: () => void
  onDelete: () => void
  onClear: () => void
}

export function CanvasBatchBar({
  selectedCount,
  readOnly,
  onBatchColor,
  onAlignLeft,
  onAlignTop,
  onDuplicate,
  onDelete,
  onClear,
}: CanvasBatchBarProps) {
  const { m20t } = useM20CanvasT()
  const locale = useI18nStore((s) => s.locale)

  if (selectedCount < 2 || readOnly) return null

  return (
    <div
      data-testid="canvas-batch-bar"
      role="toolbar"
      aria-label={m20t('canvas.batchSelected', { count: selectedCount })}
      onPointerDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      className="pointer-events-auto absolute bottom-5 left-1/2 z-[35] flex -translate-x-1/2 items-center gap-1.5 whitespace-nowrap rounded-full border border-[var(--line-strong)] bg-[var(--bg-surface)] px-3 py-1.5 shadow-[var(--shadow-float)]"
    >
      <span
        data-testid="canvas-batch-count"
        className="rounded-full bg-[var(--signal-bg)] px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-[var(--signal)]"
      >
        {m20t('canvas.batchSelected', { count: selectedCount })}
      </span>

      <span className="mx-0.5 h-4 w-px bg-[var(--line)]" />

      <div className="flex items-center gap-1" aria-label={m20t('canvas.batchColor')} role="group">
        {BATCH_COLORS.map((c) => (
          <button
            key={c.id}
            type="button"
            data-testid={`canvas-batch-color-${c.id}`}
            title={`${m20t('canvas.batchColor')}: ${getSwatchLabel(c.hex, locale)}`}
            aria-label={`${m20t('canvas.batchColor')}: ${getSwatchLabel(c.hex, locale)}`}
            onClick={() => onBatchColor(c.id)}
            className="flex h-11 w-11 items-center justify-center rounded-full transition-transform duration-[var(--dur-micro)] hover:scale-110 md:h-4 md:w-4 cursor-pointer"
          >
            <span
              aria-hidden="true"
              className="h-4 w-4 rounded-full border border-[var(--line-strong)]"
              style={{ backgroundColor: c.hex }}
            />
          </button>
        ))}
      </div>

      <span className="mx-0.5 h-4 w-px bg-[var(--line)]" />

      <button
        type="button"
        data-testid="canvas-batch-align-left"
        title={m20t('canvas.batchAlignLeft')}
        aria-label={m20t('canvas.batchAlignLeft')}
        onClick={onAlignLeft}
        className="inline-flex h-11 items-center gap-1 rounded-full px-2 text-[11px] font-medium text-[var(--ink-2)] transition-colors duration-[var(--dur-micro)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] md:h-7 cursor-pointer"
      >
        <AlignStartVertical className="h-3.5 w-3.5" />
        <span className="hidden md:inline">{m20t('canvas.batchAlignLeft')}</span>
      </button>

      <button
        type="button"
        data-testid="canvas-batch-align-top"
        title={m20t('canvas.batchAlignTop')}
        aria-label={m20t('canvas.batchAlignTop')}
        onClick={onAlignTop}
        className="inline-flex h-11 items-center gap-1 rounded-full px-2 text-[11px] font-medium text-[var(--ink-2)] transition-colors duration-[var(--dur-micro)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] md:h-7 cursor-pointer"
      >
        <AlignStartHorizontal className="h-3.5 w-3.5" />
        <span className="hidden md:inline">{m20t('canvas.batchAlignTop')}</span>
      </button>

      <button
        type="button"
        data-testid="canvas-batch-duplicate"
        title={m20t('canvas.batchDuplicate')}
        aria-label={m20t('canvas.batchDuplicate')}
        onClick={onDuplicate}
        className="inline-flex h-11 items-center gap-1 rounded-full px-2 text-[11px] font-medium text-[var(--ink-2)] transition-colors duration-[var(--dur-micro)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] md:h-7 cursor-pointer"
      >
        <Copy className="h-3.5 w-3.5" />
        <span className="hidden md:inline">{m20t('canvas.batchDuplicate')}</span>
      </button>

      <button
        type="button"
        data-testid="canvas-batch-delete"
        title={m20t('canvas.batchDelete')}
        aria-label={m20t('canvas.batchDelete')}
        onClick={onDelete}
        className="inline-flex h-11 items-center gap-1 rounded-full px-2 text-[11px] font-medium text-[var(--danger)] transition-colors duration-[var(--dur-micro)] hover:bg-[var(--danger-bg)] md:h-7 cursor-pointer"
      >
        <Trash2 className="h-3.5 w-3.5" />
        <span className="hidden md:inline">{m20t('canvas.batchDelete')}</span>
      </button>

      <button
        type="button"
        data-testid="canvas-batch-clear"
        title={m20t('canvas.batchClear')}
        aria-label={m20t('canvas.batchClear')}
        onClick={onClear}
        className="flex h-11 w-11 items-center justify-center rounded-full text-[var(--ink-3)] transition-colors duration-[var(--dur-micro)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] md:h-7 md:w-7 cursor-pointer"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  )
}
