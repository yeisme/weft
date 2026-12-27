import type { DragEventHandler, ReactNode } from 'react'
import './page.css'

export interface PartProps {
  name: ReactNode
  count?: number
  countTestId?: string
  /** A sentence under the name, for whoever is here the first time. */
  note?: ReactNode
  /** Stands beside the name: a date, a button that adds to this part. */
  beside?: ReactNode
  tone?: 'late'
  id?: string
  testId?: string
  over?: boolean
  className?: string
  onDragOver?: DragEventHandler
  onDragLeave?: DragEventHandler
  onDrop?: DragEventHandler
  children: ReactNode
}

/** A part of a page: its name in the column on the left, what belongs to it on the right. */
export function Part({ name, count, countTestId, note, beside, tone, id, testId, over, className = '', children, ...drop }: PartProps) {
  return (
    <section id={id} className={`weft-part ${className}`.trim()} data-testid={testId} data-drag-over={over ? 'true' : undefined} {...drop}>
      <header className="weft-part-head" data-tone={tone}>
        <h2>{name}</h2>
        {count !== undefined && <small data-testid={countTestId}>{count.toLocaleString()}</small>}
        {beside}
        {note && <p>{note}</p>}
      </header>
      <div className="weft-part-body">{children}</div>
    </section>
  )
}

/** What a page with parts is set on. `narrow` is for reading and settings. */
export function Sheet({ narrow = false, testId, className = '', children }: { narrow?: boolean; testId?: string; className?: string; children: ReactNode }) {
  return <div className={`weft-sheet ${className}`.trim()} data-narrow={narrow || undefined} data-testid={testId}>{children}</div>
}

/** One setting: what it is, a sentence about it, and the control. `tall` puts the control under the words. */
export function SetRow({ name, help, tall = false, testId, htmlFor, children }: { name: ReactNode; help?: ReactNode; tall?: boolean; testId?: string; htmlFor?: string; children?: ReactNode }) {
  return (
    <div className="weft-set" data-tall={tall || undefined} data-testid={testId}>
      <div className="weft-set-words">
        <b>{htmlFor ? <label htmlFor={htmlFor}>{name}</label> : name}</b>
        {help && <small>{help}</small>}
      </div>
      {children && <div className="weft-set-control">{children}</div>}
    </div>
  )
}

/** A sentence somebody should know, with its sign. */
export function Say({ tone, icon, testId, role, children }: { tone?: 'warn' | 'bad' | 'good'; icon?: ReactNode; testId?: string; role?: 'alert' | 'status'; children: ReactNode }) {
  return <div className="weft-say" data-tone={tone} data-testid={testId} role={role}>{icon}{children}</div>
}
