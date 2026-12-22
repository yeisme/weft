import { useEffect, useRef, useState } from 'react'
import { Image as ImageIcon, Pause, Play } from 'lucide-react'
import { resolveAssetMediaUrl } from '../../../api/endpoints/vault'
import type { AssetDTO } from '../../../api/types.gen'
import { Tooltip } from '../../../components/ui/Tooltip'
import { useRegionCompanionT } from '../../../i18n/regionCompanionCopy'
import { useUIStore } from '../../../state/ui'
import { AssetMediaCaption } from '../AssetMediaCaption'
import { isScriptedSvgAsset } from './mediaKind'

export interface SandboxedAnimatedSvgTileProps {
  asset: AssetDTO
  frameless?: boolean
  isCompact?: boolean
  isMobile?: boolean
  palette: string[]
  /** Force opaque sandboxed iframe mode (`sandbox="allow-scripts"`, strictly opaque origin). */
  sandboxIframe?: boolean
}

function usePrefersReducedMotion(): boolean {
  const storeReduced = useUIStore((s) => s.reducedMotion)
  const [systemReduced, setSystemReduced] = useState(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false,
  )
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)')
    const onChange = (e: MediaQueryListEvent) => setSystemReduced(e.matches)
    mq.addEventListener?.('change', onChange)
    return () => mq.removeEventListener?.('change', onChange)
  }, [])
  return storeReduced || systemReduced
}

/**
 * Animated SVG grid tile with strict sandboxing: renders declarative SMIL/CSS SVGs via `<img>`
 * (zero script execution) or scripted SVGs inside an opaque `sandbox="allow-scripts"` iframe.
 * Activates only while in viewport + hovered/manual-play.
 */
export function SandboxedAnimatedSvgTile({
  asset,
  frameless = false,
  isCompact = false,
  isMobile = false,
  palette,
  sandboxIframe,
}: SandboxedAnimatedSvgTileProps) {
  const rc = useRegionCompanionT()
  const reducedMotion = usePrefersReducedMotion()
  const rootRef = useRef<HTMLDivElement>(null)

  const [inView, setInView] = useState(
    () => typeof IntersectionObserver === 'undefined',
  )
  const [hovered, setHovered] = useState(false)
  const [playbackOverride, setPlaybackOverride] = useState<'play' | 'pause' | null>(null)
  const [failedThumb, setFailedThumb] = useState<string | null>(null)

  const thumbUrl = asset.thumb_url || resolveAssetMediaUrl(asset.id, 'thumb256')
  const originalUrl = asset.content_url || resolveAssetMediaUrl(asset.id, 'original')
  const useIframe = sandboxIframe ?? isScriptedSvgAsset(asset)
  const thumbFailed = failedThumb === thumbUrl
  const captionInline = isMobile && !isCompact

  useEffect(() => {
    const el = rootRef.current
    if (!el || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0]
        if (!entry) return
        setInView(entry.isIntersecting)
        if (!entry.isIntersecting) setPlaybackOverride(null)
      },
      { threshold: 0.1 },
    )
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    const root = rootRef.current
    if (!root) return
    const hostEl = (root.closest('[data-asset-tile]') as HTMLElement | null) ?? root
    const onEnter = () => setHovered(true)
    const onLeave = () => {
      setHovered(false)
      setPlaybackOverride((prev) => (prev === 'pause' ? null : prev))
    }
    hostEl.addEventListener('mouseenter', onEnter)
    hostEl.addEventListener('mouseleave', onLeave)
    return () => {
      hostEl.removeEventListener('mouseenter', onEnter)
      hostEl.removeEventListener('mouseleave', onLeave)
    }
  }, [])

  const isAnimating =
    inView &&
    (playbackOverride === 'play'
      ? true
      : playbackOverride === 'pause'
        ? false
        : !reducedMotion && hovered)

  return (
    <div
      ref={rootRef}
      data-testid={`animated-svg-tile-${asset.id}`}
      data-svg-playing={isAnimating ? 'true' : 'false'}
      data-in-view={inView ? 'true' : 'false'}
      className="flex h-full w-full flex-col overflow-hidden rounded-[inherit]"
    >
      <div className="weft-media-mat at-mat relative min-h-0 flex-1 overflow-hidden bg-[var(--bg-rail)]">
        {isAnimating ? (
          useIframe ? (
            <iframe
              data-testid={`animated-svg-iframe-${asset.id}`}
              src={originalUrl}
              title={asset.title || asset.id}
              sandbox="allow-scripts"
              referrerPolicy="no-referrer"
              className="pointer-events-none h-full w-full border-0 bg-[var(--bg-surface)]"
            />
          ) : (
            <img
              data-testid={`animated-svg-live-${asset.id}`}
              src={originalUrl}
              alt={asset.title || asset.id}
              className="h-full w-full object-contain weft-tile-media"
            />
          )
        ) : thumbFailed ? (
          <div
            data-testid={`asset-thumb-fallback-${asset.id}`}
            className="flex h-full w-full flex-col items-center justify-center gap-1.5 bg-[var(--bg-well)] text-[var(--ink-3)]"
          >
            <ImageIcon className="h-6 w-6 opacity-70" />
            <span className="max-w-[82%] truncate text-[10px] font-medium text-[var(--ink-2)]">
              {asset.title || asset.id}
            </span>
          </div>
        ) : (
          <img
            src={thumbUrl}
            alt={asset.title || asset.id}
            loading="lazy"
            onError={() => setFailedThumb(thumbUrl)}
            className="h-full w-full object-cover weft-tile-media"
          />
        )}

        <span
          aria-hidden="true"
          className="pointer-events-none absolute left-8 top-2 rounded-[var(--radius-chip,6px)] bg-[var(--bg-glass-strong)] px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-[0.06em] text-[var(--ink)]"
        >
          {rc('mediaTile.svgBadge')}
        </span>

        {!isCompact && (
          <div className="absolute right-2 top-10 z-20">
            <Tooltip label={isAnimating ? rc('mediaTile.svgPause') : rc('mediaTile.svgPlay')}>
              <button
                type="button"
                data-weft-no-drag="true"
                data-testid={`svg-play-toggle-${asset.id}`}
                aria-label={isAnimating ? rc('mediaTile.svgPause') : rc('mediaTile.svgPlay')}
                aria-pressed={isAnimating}
                onClick={(e) => {
                  e.stopPropagation()
                  setPlaybackOverride(isAnimating ? 'pause' : 'play')
                }}
                onKeyDown={(e) => e.stopPropagation()}
                className={`flex h-7 w-7 cursor-pointer items-center justify-center rounded-full bg-[var(--bg-glass-strong)] text-[var(--ink)] shadow-[var(--shadow-card)] transition-opacity duration-[var(--dur-micro)] hover:bg-[var(--bg-elevated)] focus-visible:opacity-100 motion-reduce:transition-none ${
                  reducedMotion || playbackOverride !== null ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                }`}
              >
                {isAnimating ? <Pause className="h-3 w-3 fill-current" /> : <Play className="h-3 w-3 translate-x-px fill-current" />}
              </button>
            </Tooltip>
          </div>
        )}

        {!frameless && !captionInline && (
          <AssetMediaCaption
            asset={asset}
            variant="image"
            palette={isCompact ? [] : palette}
            tone="scrim"
          />
        )}
      </div>
      {!frameless && captionInline && (
        <AssetMediaCaption asset={asset} variant="image" palette={[]} tone="surface" />
      )}
    </div>
  )
}
