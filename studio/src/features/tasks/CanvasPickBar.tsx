import { useRef, useState } from 'react'
import { AlignLeft, AlignStartHorizontal, AlignStartVertical, Copy, Palette, Spline, Trash2, X } from 'lucide-react'
import { Popover } from '../../components/ui/Popover'
import { Tooltip } from '../../components/ui/Tooltip'
import { useDockStack } from '../../components/ui/useDockStack'
import { getSwatchLabel } from '../../design/swatches'
import { useI18n } from '../../i18n'
import { useM20CanvasT } from '../../i18n/m20CanvasCopy'
import { useCanvasCopyT } from './canvasCopy'
import { CANVAS_SWATCHES, type CanvasNoteColor } from './canvasHelpers'

export interface CanvasPickBarProps {
  count: number
  /** A line is chosen instead of cards, with what is said about it. */
  line?: string | null
  onColor: (color: CanvasNoteColor | '') => void
  onAlign: (axis: 'left' | 'top') => void
  onDuplicate: () => void
  /** Draws a line between the two that are chosen. */
  onConnect?: () => void
  onDelete: () => void
  onClear: () => void
}

/** What can be done with all that is chosen, at the same place and in the same form as for files and tasks. */
export function CanvasPickBar({ count, line: words = null, onColor, onAlign, onDuplicate, onConnect, onDelete, onClear }: CanvasPickBarProps) {
  const { locale } = useI18n()
  const { m20t } = useM20CanvasT()
  const ct = useCanvasCopyT()
  const { batchDock } = useDockStack({ floatingAgentVisible: true })
  const [open, setOpen] = useState<'color' | 'align' | null>(null)
  const refs = { color: useRef<HTMLButtonElement>(null), align: useRef<HTMLButtonElement>(null) }
  const line = words !== null
  const said = !line ? m20t('canvas.batchSelected', { count }) : words ? ct('edgeNamed', { label: words }) : ct('edgeChosen')
  const pick = (run: () => void) => () => { setOpen(null); run() }
  const tool = (what: 'color' | 'align', Icon: typeof Copy) => (
    <button ref={refs[what]} type="button" className="weft-tool" data-testid={`canvas-batch-${what}`} aria-haspopup="menu" aria-expanded={open === what} onClick={() => setOpen((was) => (was === what ? null : what))}><Icon size={15} strokeWidth={1.8} aria-hidden="true" /><span>{ct(what)}</span></button>
  )
  return (
    <div className={`pointer-events-none absolute inset-x-0 flex justify-center px-4 ${batchDock.className}`} style={{ bottom: 'var(--composer-clear, 100px)' }} onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
      <div role="toolbar" aria-label={said} className="weft-pick-bar" data-testid={line ? 'canvas-edge-selected-hint' : 'canvas-batch-bar'}>
        <span className="weft-pick-count" data-testid="canvas-batch-count">{said}</span>
        {!line && tool('color', Palette)}
        {!line && tool('align', AlignLeft)}
        {onConnect && <button type="button" className="weft-tool" data-testid="canvas-batch-connect" onClick={onConnect}><Spline size={15} strokeWidth={1.8} aria-hidden="true" /><span>{ct('connectTwo')}</span></button>}
        {!line && <button type="button" className="weft-tool" data-testid="canvas-batch-duplicate" onClick={onDuplicate}><Copy size={15} strokeWidth={1.8} aria-hidden="true" /><span>{m20t('canvas.batchDuplicate')}</span></button>}
        <button type="button" className="weft-tool" data-danger="" data-testid="canvas-batch-delete" onClick={onDelete}><Trash2 size={15} strokeWidth={1.8} aria-hidden="true" /><span>{m20t('canvas.batchDelete')}</span></button>
        <hr />
        <Tooltip label={m20t('canvas.batchClear')} keys={['Esc']}><button type="button" className="weft-icon-btn" data-testid="canvas-batch-clear" aria-label={m20t('canvas.batchClear')} onClick={onClear}><X size={16} strokeWidth={1.9} /></button></Tooltip>
      </div>
      {open && (
        <Popover open anchorRef={refs[open]} onClose={() => setOpen(null)} name="canvas-pick" role="menu" label={ct(open)} align="start" side="top" width={open === 'color' ? 216 : 168} className="p-1.5">
          {open === 'color' ? (
            <div className="flex items-center gap-0.5">
              <button type="button" role="menuitem" className="weft-dot-pick" data-plain="" data-testid="canvas-batch-color-none" aria-label={ct('noColor')} title={ct('noColor')} onClick={pick(() => onColor(''))} />
              {CANVAS_SWATCHES.map(({ id, hex }) => <button key={id} type="button" role="menuitem" className="weft-dot-pick" style={{ color: hex }} data-testid={`canvas-batch-color-${id}`} aria-label={getSwatchLabel(hex, locale)} title={getSwatchLabel(hex, locale)} onClick={pick(() => onColor(id))} />)}
            </div>
          ) : (['left', 'top'] as const).map((axis) => (
            <button key={axis} type="button" role="menuitem" className="weft-menu-row" data-testid={`canvas-batch-align-${axis}`} onClick={pick(() => onAlign(axis))}>
              {axis === 'left' ? <AlignStartVertical size={16} strokeWidth={1.8} /> : <AlignStartHorizontal size={16} strokeWidth={1.8} />}{m20t(axis === 'left' ? 'canvas.batchAlignLeft' : 'canvas.batchAlignTop')}
            </button>
          ))}
        </Popover>
      )}
    </div>
  )
}
