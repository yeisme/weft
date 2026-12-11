import type { GuideLine } from './smartGuides'

export interface CanvasSmartGuidesProps {
  guides: readonly GuideLine[]
}

const GUIDE_COLOR = 'var(--signal)'

/**
 * 1px `--signal` alignment lines drawn in WORLD space inside the transformed layer, so they
 * stretch with the dragged cards. `pointer-events-none` keeps the stage drag alive underneath.
 */
export function CanvasSmartGuides({ guides }: CanvasSmartGuidesProps) {
  if (guides.length === 0) return null
  return (
    <div
      data-testid="canvas-smart-guides"
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-40 overflow-visible"
    >
      {guides.map((g, idx) =>
        g.axis === 'x' ? (
          <div
            key={`gx-${idx}`}
            data-guide-axis="x"
            className="absolute w-px"
            style={{
              left: g.pos,
              top: g.from,
              height: Math.max(1, g.to - g.from),
              backgroundColor: GUIDE_COLOR,
            }}
          />
        ) : (
          <div
            key={`gy-${idx}`}
            data-guide-axis="y"
            className="absolute h-px"
            style={{
              top: g.pos,
              left: g.from,
              width: Math.max(1, g.to - g.from),
              backgroundColor: GUIDE_COLOR,
            }}
          />
        ),
      )}
    </div>
  )
}
