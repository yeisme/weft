import type { ReactNode } from 'react'
import './page.css'

/** The one line above what a page shows: what there is on the left, how to look at it on the right. */
export function PageBar({ left, right, testId }: { left?: ReactNode; right?: ReactNode; testId?: string }) {
  return (
    <div className="weft-page-bar" data-testid={testId}>
      <div className="weft-page-left">{left}</div>
      {right && <div className="weft-page-tools">{right}</div>}
    </div>
  )
}

export interface Kind<T extends string> {
  value: T
  label: string
  count?: number
  testId?: string
}

/** A few kinds of things of which one, or all, are shown. */
export function Kinds<T extends string>({ label, value, onChange, options }: {
  label: string
  value: T
  onChange: (value: T) => void
  options: readonly Kind<T>[]
}) {
  return (
    <div role="group" aria-label={label} className="weft-tabs">
      {options.map((option) => (
        <button key={option.value} type="button" className="weft-chip" data-testid={option.testId} aria-pressed={option.value === value}
          onClick={() => { if (option.value !== value) onChange(option.value) }}>
          {option.label}
          {option.count !== undefined && <small>{option.count.toLocaleString()}</small>}
        </button>
      ))}
    </div>
  )
}
