import { clampAccent } from '../music/musicTint'
import { LIGHTBOX_VEIL } from './cardTokens'

/**
 * Darkroom ambience (#16): a 60% dark field with the asset's dominant colour blown up into a
 * soft radial glow (blur 80px) behind the stage. Decorative and pointer-transparent.
 */
export function LightboxAmbient({ color }: { color?: string }) {
  const accent = clampAccent(color)
  return (
    <div
      aria-hidden="true"
      data-testid="lightbox-ambient"
      className="pointer-events-none absolute inset-0 overflow-hidden"
    >
      <div className="absolute inset-0" style={{ backgroundColor: LIGHTBOX_VEIL }} />
      {accent && (
        <div
          className="absolute left-1/2 top-[45%] h-[72vh] w-[72vw] -translate-x-1/2 -translate-y-1/2 rounded-full"
          style={{
            background: `radial-gradient(closest-side, ${accent}, transparent)`,
            filter: 'blur(80px)',
            opacity: 0.55,
          }}
        />
      )}
    </div>
  )
}
