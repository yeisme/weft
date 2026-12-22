import type { ReactNode } from 'react'

/** Only the visual face moves. The native button keeps its full hit area and focus ring. */
export function MagneticFace({ children, className }: { children: ReactNode; className: string }) {
  return (
    <span
      className={`weft-magnetic-face pointer-events-none relative inline-flex w-full items-center justify-center overflow-hidden rounded-[inherit] at-ink ${className}`}
    >
      {children}
    </span>
  )
}
