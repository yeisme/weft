import type { GuideLine } from './smartGuides'

/** Fine lines that show what a card that is being moved is in line with. */
export function CanvasSmartGuides({ guides }: { guides: readonly GuideLine[] }) {
  if (guides.length === 0) return null
  return (
    <div className="weft-guides" data-testid="canvas-smart-guides" aria-hidden="true">
      {guides.map((guide, i) => <i key={i} data-guide-axis={guide.axis} style={guide.axis === 'x' ? { left: guide.pos, top: guide.from, height: Math.max(1, guide.to - guide.from) } : { top: guide.pos, left: guide.from, width: Math.max(1, guide.to - guide.from) }} />)}
    </div>
  )
}
