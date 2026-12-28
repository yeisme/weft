import type { ReactNode } from 'react'
import './place.css'

/** Names on the left, values on the right. A row without a value is left out. */
export function Facts({ rows, className = '' }: { rows: readonly (readonly [label: string, value: ReactNode])[]; className?: string }) {
  const full = rows.filter(([, value]) => value !== '' && value !== undefined && value !== null && value !== false)
  if (!full.length) return null
  return <dl className={`weft-facts ${className}`}>{full.map(([label, value]) => <div key={label}><dt>{label}</dt><dd title={typeof value === 'string' ? value : undefined}>{value}</dd></div>)}</dl>
}
