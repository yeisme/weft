import { useState, type ReactNode } from 'react'
import { ChevronRight } from 'lucide-react'
import './place.css'

const KEY = 'weft-panel-folds'
const read = (): Record<string, boolean> => { try { return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, boolean> } catch { return {} } }

interface FoldProps {
  id: string
  title: string
  /** The one thing worth knowing while it is folded in. */
  hint?: ReactNode
  children: ReactNode
  open?: boolean
  /** Test id of the line that is pressed. */
  testId?: string
}

/** A part of the panel that is folded in until somebody wants it, and stays the way they left it. */
export function Fold({ id, title, hint, children, open: first = false, testId }: FoldProps) {
  const [open, setOpen] = useState(() => read()[id] ?? first)
  return (
    <section className="weft-fold" data-testid={`fold-${id}`}>
      <button type="button" aria-expanded={open} data-testid={testId} onClick={() => {
        setOpen(!open)
        try { localStorage.setItem(KEY, JSON.stringify({ ...read(), [id]: !open })) } catch { /* works without */ }
      }}>
        <span>{title}</span><span>{hint}<ChevronRight size={13} strokeWidth={2.2} aria-hidden="true" /></span>
      </button>
      {open && <div>{children}</div>}
    </section>
  )
}
