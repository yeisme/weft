import { useSyncExternalStore } from 'react'

/** Below Tailwind's `md` breakpoint (768px). Keep in sync with the `max-md:` / `md:` utilities. */
export const MOBILE_MEDIA_QUERY = '(max-width: 767px)'

const canMatchMedia = () => typeof window !== 'undefined' && typeof window.matchMedia === 'function'

function subscribe(onChange: () => void): () => void {
  if (!canMatchMedia()) return () => undefined
  const media = window.matchMedia(MOBILE_MEDIA_QUERY)
  media.addEventListener('change', onChange)
  return () => media.removeEventListener('change', onChange)
}

const getSnapshot = () => (canMatchMedia() ? window.matchMedia(MOBILE_MEDIA_QUERY).matches : false)

/**
 * True below 768px. Backed by `useSyncExternalStore`, so it is correct on first render (no desktop
 * flash on phones) and never tears. Environments without `matchMedia` (jsdom) are treated as desktop.
 */
export function useIsMobile(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot, () => false)
}
