import { clampAccent } from './musicTint'
import './musicCraft.css'

interface FluidPaletteBackdropProps {
  palette?: readonly string[]
}

const BLOB_LAYOUT = [
  { top: '-12%', left: '-10%', size: '56%', alt: false },
  { top: '10%', right: '-14%', size: '52%', alt: true },
  { bottom: '-14%', left: '12%', size: '58%', alt: false },
  { bottom: '6%', right: '8%', size: '44%', alt: true },
  { top: '34%', left: '28%', size: '42%', alt: false },
] as const

export function FluidPaletteBackdrop({ palette }: FluidPaletteBackdropProps) {
  if (!palette || palette.length === 0) return null

  const colors = palette
    .map((hex) => clampAccent(hex))
    .filter((hex): hex is string => Boolean(hex))
    .slice(0, 5)

  if (colors.length === 0) return null

  return (
    <div
      data-testid="fluid-palette-backdrop"
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden"
    >
      {colors.map((color, idx) => {
        const pos = BLOB_LAYOUT[idx % BLOB_LAYOUT.length]
        return (
          <div
            key={`${color}-${idx}`}
            className={`absolute rounded-full ${
              pos.alt ? 'music-fluid-blob-alt' : 'music-fluid-blob'
            }`}
            style={{
              width: pos.size,
              height: pos.size,
              ...('top' in pos ? { top: pos.top } : { bottom: pos.bottom }),
              ...('left' in pos ? { left: pos.left } : { right: pos.right }),
              background: `radial-gradient(circle, color-mix(in srgb, ${color} 12%, var(--bg-canvas)) 0%, transparent 72%)`,
            }}
          />
        )
      })}
    </div>
  )
}
