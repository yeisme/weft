import type { ReactNode } from 'react'
import type { HoverPreviewPlacement } from './useHoverPreview'
import './peek.css'

/** What opens over a word in a text that stands for something: the thing, its name, and what it is. */
export function Peek({ testId, name, placement, previewProps, children, thing, about, state, openLabel, openTestId, onOpen }: {
  testId: string
  name: string
  placement: HoverPreviewPlacement
  previewProps: { onMouseEnter: () => void; onMouseLeave: () => void }
  /** How it looks, when it has looks. */
  thing?: ReactNode
  /** What is said about it. */
  about?: ReactNode
  /** What it is, and how far it is. */
  state?: ReactNode
  openLabel?: string
  openTestId?: string
  onOpen?: () => void
  children?: ReactNode
}) {
  return (
    <div role="dialog" aria-label={name} data-testid={testId} {...previewProps} tabIndex={-1} style={{ ...placement }} className="weft-peek weft-popover-enter">
      {thing}
      <strong>{name}</strong>
      {about && <p>{about}</p>}
      {children}
      {(state || onOpen) && (
        <footer>
          <span>{state}</span>
          {onOpen && <button type="button" data-testid={openTestId} onClick={(e) => { e.stopPropagation(); onOpen() }}>{openLabel}</button>}
        </footer>
      )}
    </div>
  )
}
