import { useLayoutEffect, useRef, type ReactNode } from 'react'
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

interface KindsProps<T extends string> {
  label: string
  value: T
  onChange: (value: T) => void
  options: readonly Kind<T>[]
}

/** A few kinds of things of which one, or all, are shown. They are words on the line of the page, not buttons. */
export function Kinds<T extends string>({ label, value, onChange, options }: KindsProps<T>) {
  const track = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const row = track.current
    if (!row) return
    // A font change can move the last word without resizing the row.
    const update = () => row.toggleAttribute('data-at-end', row.scrollWidth - row.clientWidth - row.scrollLeft < 1)
    update()
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update)
    observer?.observe(row)
    for (const tab of row.children) observer?.observe(tab)
    row.addEventListener('scroll', update, { passive: true })
    return () => {
      row.removeEventListener('scroll', update)
      observer?.disconnect()
    }
  }, [options.length])
  return (
    <div ref={track} role="group" aria-label={label} className="weft-tabs" data-kinds="">
      {options.map((option) => (
        <button key={option.value} type="button" className="weft-tab" data-testid={option.testId} aria-pressed={option.value === value}
          onClick={() => { if (option.value !== value) onChange(option.value) }}>
          {option.label}
          {option.count !== undefined && <small>{option.count.toLocaleString()}</small>}
        </button>
      ))}
    </div>
  )
}

/** One of a few, where it is a setting and not a place: a track with a face on the one that is on. */
export function Choice<T extends string>({ label, value, onChange, options, wide = false }: KindsProps<T> & { /** Fills its line. */ wide?: boolean }) {
  return (
    <div role="group" aria-label={label} className={wide ? 'weft-seg weft-seg-wide' : 'weft-seg'}>
      {options.map((option) => (
        <button key={option.value} type="button" data-testid={option.testId} aria-pressed={option.value === value} onClick={() => { if (option.value !== value) onChange(option.value) }}>{option.label}</button>
      ))}
    </div>
  )
}
