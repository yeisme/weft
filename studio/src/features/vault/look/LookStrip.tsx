import { useLayoutEffect, useRef } from 'react'
import { AudioLines, BookOpen, Box, Code2, File, FileText, Film, Image, Link2, Minus, Plus, Presentation, Shapes, Table2, Type, type LucideIcon } from 'lucide-react'
import type { AssetDTO } from '../../../api/types.gen'
import { useGalleryT } from '../../../i18n/m18GalleryCopy'
import { useUIStore } from '../../../state/ui'
import { pictureUrl } from '../media/mediaKind'
import { objectKind, pictureAspect, type ObjectKind } from '../objects/objectKind'

const MARKS: Partial<Record<ObjectKind, LucideIcon>> = {
  photo: Image, design: Shapes, vector: Shapes, video: Film, audio: AudioLines, font: Type, model: Box, book: BookOpen, slides: Presentation, table: Table2, code: Code2, link: Link2, note: FileText, quote: FileText,
}
/** Only this many on each side are drawn, in blocks, so that stepping along does not shift the ones that are. */
const BLOCK = 40

interface LookStripProps {
  items: readonly AssetDTO[]
  /** -1 when the thing was opened by a link and is not part of the list. */
  currentIndex: number
  onSelect: (assetId: string) => void
  zoom?: { percent: number; fits: boolean; onIn: () => void; onOut: () => void; onReset: () => void }
}

/** The neighbours in the order of the list with the current one in the middle, and how large it is shown. */
export function LookStrip({ items, currentIndex, onSelect, zoom }: LookStripProps) {
  const g = useGalleryT()
  const still = useUIStore((s) => s.reducedMotion)
  const strip = useRef<HTMLDivElement>(null)
  const shown = useRef(false)
  const listed = currentIndex >= 0 && items.length > 1
  const from = Math.max(0, (Math.floor(currentIndex / BLOCK) - 1) * BLOCK)

  useLayoutEffect(() => {
    const row = strip.current
    const now = row?.querySelector<HTMLElement>('[data-current]')
    if (!row || !now) return
    row.scrollTo?.({ left: now.offsetLeft + now.offsetWidth / 2 - row.clientWidth / 2, behavior: shown.current && !still ? 'smooth' : 'auto' })
    shown.current = true
  }, [currentIndex, listed, still])

  if (!listed && !zoom) return null
  return (
    <div className="weft-look-foot">
      {listed && (
        <div ref={strip} className="weft-look-strip" data-testid="lightbox-filmstrip" role="group" aria-label={g('lightbox.filmstrip')}>
          {items.slice(from, from + BLOCK * 3).map((asset, i) => {
            const picture = pictureUrl(asset)
            const kind = objectKind(asset)
            const Mark = MARKS[kind] ?? File
            const now = from + i === currentIndex
            const title = asset.title || asset.id
            return (
              <button key={asset.id} type="button" tabIndex={now ? 0 : -1} data-testid={`lightbox-filmstrip-${asset.id}`} data-current={now ? 'true' : undefined} aria-current={now ? 'true' : undefined} aria-label={g('lightbox.filmstripItem', { title })} title={title}
                style={{ aspectRatio: picture ? pictureAspect(asset) : 0.8 }} onClick={() => onSelect(asset.id)}>
                {picture ? <img src={picture} alt="" loading="lazy" draggable={false} /> : <Mark size={15} strokeWidth={1.7} />}
              </button>
            )
          })}
        </div>
      )}
      {zoom && (
        <div className="weft-look-zoom" role="group" aria-label={g('lightbox.zoomPill', { percent: zoom.percent })}>
          <button type="button" aria-label={g('lightbox.zoomOut')} disabled={zoom.percent <= 25} onClick={zoom.onOut}><Minus size={14} /></button>
          <button type="button" data-testid="lightbox-zoom-pill" title={g('lightbox.zoomResetAria')} aria-label={g('lightbox.zoomResetAria')} onClick={zoom.onReset}><span data-testid="image-zoom-readout">{zoom.fits ? g('lightbox.zoomFit') : `${zoom.percent}%`}</span></button>
          <button type="button" aria-label={g('lightbox.zoomIn')} disabled={zoom.percent >= 800} onClick={zoom.onIn}><Plus size={14} /></button>
        </div>
      )}
    </div>
  )
}
