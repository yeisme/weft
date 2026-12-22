import type { CSSProperties } from 'react'
import { useCraftT } from '../../i18n/m18CraftCopy'

export interface SkeletonProps {
  shape?: 'line' | 'block' | 'circle'
  w?: number | string
  h?: number | string
  radius?: number | string
  lines?: number
  className?: string
  label?: string
}

function toCssSize(value: number | string | undefined): string | undefined {
  if (value === undefined) return undefined
  return typeof value === 'number' ? `${value}px` : value
}

export function Skeleton({
  shape = 'line',
  w,
  h,
  radius,
  lines = 1,
  className = '',
  label,
}: SkeletonProps) {
  const t = useCraftT()
  const ariaLabel = label ?? t('loading')

  if (shape === 'circle') {
    const size = toCssSize(w ?? h ?? 40)
    const style: CSSProperties = {
      width: size,
      height: size,
      borderRadius: 'var(--radius-pill)',
    }
    return (
      <div aria-busy="true" className={`inline-flex items-center justify-center ${className}`}>
        <span className="sr-only">{ariaLabel}</span>
        <span aria-hidden="true" className="weft-skeleton at-well block shrink-0" style={style} />
      </div>
    )
  }

  if (shape === 'block') {
    const style: CSSProperties = {
      width: toCssSize(w) ?? '100%',
      height: toCssSize(h) ?? '80px',
      borderRadius: toCssSize(radius) ?? 'var(--radius-card)',
    }
    return (
      <div aria-busy="true" className={className}>
        <span className="sr-only">{ariaLabel}</span>
        <div aria-hidden="true" className="weft-skeleton at-well" style={style} />
      </div>
    )
  }

  const count = Math.max(1, Math.floor(lines))
  const lineHeight = toCssSize(h) ?? '12px'
  const lineRadius = toCssSize(radius) ?? 'var(--radius-micro)'

  return (
    <div aria-busy="true" className={`flex flex-col gap-2 ${className}`}>
      <span className="sr-only">{ariaLabel}</span>
      {Array.from({ length: count }).map((_, idx) => {
        const isLastMulti = count > 1 && idx === count - 1
        const style: CSSProperties = {
          width: isLastMulti ? '60%' : toCssSize(w) ?? '100%',
          height: lineHeight,
          borderRadius: lineRadius,
        }
        return <div key={idx} aria-hidden="true" className="weft-skeleton at-well" style={style} />
      })}
    </div>
  )
}
