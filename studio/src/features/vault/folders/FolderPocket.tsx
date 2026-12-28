import { useState, type CSSProperties, type DragEvent, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react'
import './pocket.css'

export interface FolderPocketProps {
  name: ReactNode
  /** One quiet line under the name. */
  note?: string
  /** Small pictures of what is inside, newest first. */
  pictures: readonly string[]
  color?: string
  smart?: boolean
  picked?: boolean
  over?: boolean
  lifted?: boolean
  testId?: string
  label: string
  draggable?: boolean
  onPick?: (e: MouseEvent) => void
  onOpen: () => void
  onContextMenu?: (e: MouseEvent) => void
  onKeyDown?: (e: KeyboardEvent) => void
  onDragStart?: (e: DragEvent) => void
  onDragEnd?: () => void
  onDragOver?: (e: DragEvent) => void
  onDragLeave?: (e: DragEvent) => void
  onDrop?: (e: DragEvent) => void
}

/** A folder among the pictures: a flat pocket with three prints looking out. They rise when somebody comes near. */
export function FolderPocket({ name, note, pictures, color, smart = false, picked, over, lifted, testId, label, onPick, onOpen, onKeyDown, ...rest }: FolderPocketProps) {
  const [lost, setLost] = useState<readonly string[]>([])
  const prints = pictures.filter((src) => !lost.includes(src)).slice(0, 3)
  return (
    <div className="weft-pocket" role="button" tabIndex={0} aria-label={label} data-testid={testId} data-picked={picked || undefined} data-over={over || undefined} data-lifted={lifted || undefined}
      data-prints={prints.length} style={color ? ({ '--folder': color } as CSSProperties) : undefined}
      onClick={(e) => (onPick ? onPick(e) : onOpen())} onDoubleClick={onPick ? onOpen : undefined}
      onKeyDown={(e) => {
        onKeyDown?.(e)
        if (!e.defaultPrevented && e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onOpen() }
      }} {...rest}>
      <div className="weft-pocket-body" aria-hidden="true">
        <svg className="weft-pocket-back" viewBox="0 0 200 140" preserveAspectRatio="none"><path d="M0 22C0 14 6 8 14 8h48c5 0 9 2 12 5l6 7c3 3 7 5 11 5h95c8 0 14 6 14 14v87c0 8-6 14-14 14H14c-8 0-14-6-14-14z" /></svg>
        {prints.map((src) => <img key={src} src={src} alt="" loading="lazy" draggable={false} onError={() => setLost((was) => [...was, src])} />)}
        <span className="weft-pocket-front">{smart && <svg width="15" height="15" viewBox="0 0 10 10" fill="currentColor"><path d="M5 .3c.3 0 .5.2.6.5l.6 2c.1.5.5.9 1 1l2 .6c.7.2.7 1.1 0 1.3l-2 .6c-.5.1-.9.5-1 1l-.6 2c-.2.7-1 .7-1.2 0l-.6-2c-.1-.5-.5-.9-1-1l-2-.6c-.7-.2-.7-1.1 0-1.3l2-.6c.5-.1.9-.5 1-1l.6-2c.1-.3.3-.5.6-.5z" /></svg>}</span>
      </div>
      <p className="weft-pocket-name">{name}</p>
      {note && <p className="weft-pocket-note">{note}</p>}
    </div>
  )
}
