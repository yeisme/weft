import type { MouseEvent, ReactNode } from 'react'
import './embeds.css'

/**
 * Something that lies in a document as itself, and one quiet line below it: its name, and what can be done with it. A press on one
 * of its buttons stays there; a press beside them reaches the block of the editor, which then opens to be written in.
 */
export function EmbedFrame({ testId, label, name, open, aside, actions, footer, children }: {
  testId: string
  /** What the whole of it is called for whoever cannot see it. */
  label: string
  name: ReactNode
  /** Its name leads there. */
  open?: { label: string; testId?: string; run: () => void }
  /** Said after the name. */
  aside?: ReactNode
  actions?: ReactNode
  footer?: ReactNode
  children: ReactNode
}) {
  return (
    <div data-testid={testId} role="group" aria-label={label} className="weft-embed">
      {children}
      <div className="weft-embed-line">
        <EmbedName open={open}>{name}</EmbedName>
        {aside && <span className="weft-embed-aside">{aside}</span>}
        {actions && <div className="weft-embed-acts">{actions}</div>}
      </div>
      {footer}
    </div>
  )
}

/** The name of a thing. It opens the thing itself where there is somewhere to open it. */
export function EmbedName({ open, children }: { open?: { label: string; testId?: string; run: () => void }; children: ReactNode }) {
  if (!open) return <span className="weft-embed-name">{children}</span>
  return (
    <button type="button" data-testid={open.testId} title={open.label} className="weft-embed-name" onClick={(e) => { e.stopPropagation(); open.run() }}>
      {children}
    </button>
  )
}

export function EmbedAction({ label, icon, onClick, testId, pressed, disabled, withLabel = false }: {
  label: string
  icon: ReactNode
  onClick: (e: MouseEvent<HTMLButtonElement>) => void
  testId: string
  /** On or off. Left out for something that is done once. */
  pressed?: boolean
  disabled?: boolean
  /** Says its words beside the icon. */
  withLabel?: boolean
}) {
  return (
    <button
      type="button"
      data-testid={testId}
      data-size={withLabel ? undefined : 'sm'}
      title={label}
      aria-label={label}
      aria-pressed={pressed}
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation()
        onClick(e)
      }}
      className={withLabel ? 'weft-tool' : 'weft-icon-btn'}
    >
      {icon}
      {withLabel && <span>{label}</span>}
    </button>
  )
}

/** What there is to know about it: that something was left out, that it is still being written. */
export function EmbedNote({ children, tone = 'muted', testId }: { children: ReactNode; tone?: 'muted' | 'warn'; testId?: string }) {
  return <div data-testid={testId} role="status" data-tone={tone} className="weft-embed-note">{children}</div>
}

/** The words it is written in, for when it cannot be drawn or somebody wants to read them. */
export function EmbedSource({ code, testId }: { code: string; testId: string }) {
  return <pre data-testid={testId} className="weft-embed-source">{code}</pre>
}
