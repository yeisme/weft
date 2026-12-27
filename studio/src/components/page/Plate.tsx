import type { DragEventHandler, MouseEvent, ReactNode } from 'react'
import { Ellipsis } from 'lucide-react'
import { useI18n } from '../../i18n'
import './page.css'

export interface PlateProps {
  /** The picture, drawn by whoever knows what it is. */
  face: ReactNode
  name: ReactNode
  /** What it is called for whoever cannot see it, when the name is more than words. */
  words?: string
  facts?: ReactNode
  dot?: string
  testId?: string
  openTestId?: string
  moreTestId?: string
  current?: boolean
  onOpen: () => void
  /** Opens everything that can be done with it. */
  onMenu?: (at: { x: number; y: number }) => void
  draggable?: boolean
  onDragStart?: DragEventHandler
  onDragEnd?: DragEventHandler
  onDragOver?: DragEventHandler
  onDragLeave?: DragEventHandler
  onDrop?: DragEventHandler
  children?: ReactNode
}

/** A picture on the wall with its caption. The whole of it opens, and its menu is on the corner and under the right button. */
export function Plate({ face, name, words, facts, dot, testId, openTestId, moreTestId, current, onOpen, onMenu, children, ...drag }: PlateProps) {
  const zh = useI18n().locale === 'zh-CN'
  const said = words ?? (typeof name === 'string' ? name : '')
  return (
    <article className="weft-plate" data-testid={testId} data-current={current || undefined} onContextMenu={onMenu && ((e: MouseEvent) => { e.preventDefault(); onMenu({ x: e.clientX, y: e.clientY }) })} {...drag}>
      {face}
      <button type="button" className="weft-plate-name" data-stop="" data-testid={openTestId} aria-label={words} onClick={onOpen}>
        {dot && <i className="weft-dot" style={{ background: dot }} />}<span>{name}</span>
      </button>
      {facts && <p className="weft-plate-facts">{facts}</p>}
      {onMenu && (
        <button type="button" className="weft-icon-btn weft-plate-more" data-testid={moreTestId} aria-haspopup="menu" aria-label={`${zh ? '更多' : 'More'} · ${said}`}
          onClick={(e) => { const box = e.currentTarget.getBoundingClientRect(); onMenu({ x: box.right - 208, y: box.bottom + 5 }) }}><Ellipsis size={17} /></button>
      )}
      {children}
    </article>
  )
}
