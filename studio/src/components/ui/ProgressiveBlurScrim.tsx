import type { CSSProperties } from 'react'
import './progressiveBlur.css'

export type ProgressiveBlurEdge = 'top' | 'bottom' | 'left' | 'right'
export type ProgressiveBlurTone = 'canvas' | 'surface' | 'glass' | 'backdrop'
export type ProgressiveBlurIntensity = 'subtle' | 'normal' | 'strong'

export const PROGRESSIVE_BLUR_LAYERS = 4

export interface ProgressiveBlurScrimProps {
  /** Edge where blur peaks and fades away from (e.g. 'top' blurs hardest at the top edge). */
  edge: ProgressiveBlurEdge
  /** Thickness along the fade axis (px number or CSS length). Defaults to 48px. */
  size?: number | string
  /** Theme surface token used for the gentle tint ramp underneath the blur. Defaults to 'canvas'. */
  tone?: ProgressiveBlurTone
  /** Blur step profile across the 4 stacked mask layers. Defaults to 'normal'. */
  intensity?: ProgressiveBlurIntensity
  /** Additional positioning / z-index classes (e.g. 'inset-x-0 top-0 z-[18]'). */
  className?: string
  /** Optional inline style overrides. */
  style?: CSSProperties
  /** Optional data-testid for component and visual QA tests. */
  testId?: string
}

function formatSize(size: number | string): string {
  return typeof size === 'number' ? `${size}px` : size
}

/**
 * 4-layer CSS `backdrop-filter` + `mask-image` progressive blur scrim.
 * Automatically degrades to a smooth translucent linear tint under
 * `prefers-reduced-transparency: reduce`, `forced-colors: active`, or
 * browsers lacking `backdrop-filter`.
 */
export function ProgressiveBlurScrim({
  edge,
  size = 48,
  tone = 'canvas',
  intensity = 'normal',
  className = '',
  style,
  testId,
}: ProgressiveBlurScrimProps) {
  const isVertical = edge === 'top' || edge === 'bottom'
  const dim = formatSize(size)
  const dimensionStyle: CSSProperties = isVertical
    ? { height: dim }
    : { width: dim }

  return (
    <div
      aria-hidden="true"
      data-testid={testId ?? `progressive-blur-scrim-${edge}`}
      data-progressive-blur-edge={edge}
      data-progressive-blur-tone={tone}
      data-progressive-blur-intensity={intensity}
      style={{ ...dimensionStyle, ...style }}
      className={`weft-pblur-scrim ${className}`.trim()}
    >
      <span data-pblur-layer="1" className="weft-pblur-layer weft-pblur-l1" />
      <span data-pblur-layer="2" className="weft-pblur-layer weft-pblur-l2" />
      <span data-pblur-layer="3" className="weft-pblur-layer weft-pblur-l3" />
      <span data-pblur-layer="4" className="weft-pblur-layer weft-pblur-l4" />
      <span data-pblur-tint="true" className="weft-pblur-tint" />
    </div>
  )
}
