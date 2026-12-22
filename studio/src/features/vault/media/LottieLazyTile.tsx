import { useEffect, useRef, useState } from 'react'
import { Pause, Play, Sparkles, Star } from 'lucide-react'
import { getSessionToken } from '../../../api/client'
import { resolveAssetMediaUrl } from '../../../api/endpoints/vault'
import type { AssetDTO } from '../../../api/types.gen'
import { Tooltip } from '../../../components/ui/Tooltip'
import { useRegionCompanionT } from '../../../i18n/regionCompanionCopy'
import { useUIStore } from '../../../state/ui'
import { CardTags } from '../AssetCardDocPreviews'
import { isLottieAnimationData } from './mediaKind'

export interface LottieAnimationLike {
  play: () => void
  pause: () => void
  goToAndStop: (value: number, isFrame?: boolean) => void
  destroy: () => void
}

export interface LottieLightPlayer {
  loadAnimation: (params: {
    container: Element
    renderer: 'svg'
    loop: boolean
    autoplay: boolean
    animationData: Record<string, unknown>
  }) => LottieAnimationLike
}

let cachedPlayerPromise: Promise<LottieLightPlayer> | null = null

/** Dynamically loads `lottie-web/build/player/lottie_light` as an independent lazy Vite chunk. */
async function defaultLoadLottieLight(): Promise<LottieLightPlayer> {
  if (!cachedPlayerPromise) {
    cachedPlayerPromise = import('lottie-web/build/player/lottie_light').then((mod) => {
      const candidate = (mod as unknown as { default?: LottieLightPlayer }).default ?? (mod as unknown as LottieLightPlayer)
      return candidate
    })
  }
  return cachedPlayerPromise
}

export interface LottieLazyTileProps {
  asset: AssetDTO
  isHero?: boolean
  topTags?: string[]
  extraTagCount?: number
  /** Test seam to inject a mock Lottie player without changing production lazy import. */
  playerLoader?: () => Promise<LottieLightPlayer>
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
 * Lazy-chunked Lottie JSON card: renders a calm vector placeholder by default (0 KiB of
 * `lottie_light` loaded on initial Studio boot), dynamically imports `lottie_light` only when
 * hovered or manually played, resets cleanly to frame 0 on leave, and honors `prefers-reduced-motion`.
 */
export function LottieLazyTile({
  asset,
  isHero = false,
  topTags = [],
  extraTagCount = 0,
  playerLoader = defaultLoadLottieLight,
}: LottieLazyTileProps) {
  const rc = useRegionCompanionT()
  const reducedMotion = usePrefersReducedMotion()
  const rootRef = useRef<HTMLDivElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const animRef = useRef<LottieAnimationLike | null>(null)
  const dataRef = useRef<Record<string, unknown> | null>(null)

  const [hovered, setHovered] = useState(false)
  const [playbackOverride, setPlaybackOverride] = useState<'play' | 'pause' | null>(null)
  const [status, setStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle')

  const shouldPlay =
    playbackOverride === 'play'
      ? true
      : playbackOverride === 'pause'
        ? false
        : !reducedMotion && hovered
  const contentUrl = asset.content_url || resolveAssetMediaUrl(asset.id, 'original')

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

  useEffect(() => {
    if (!shouldPlay) {
      if (animRef.current) {
        animRef.current.goToAndStop(0, true)
      }
      return
    }

    if (animRef.current) {
      animRef.current.play()
      return
    }

    let cancelled = false
    const controller = new AbortController()

    const mountPlayer = async () => {
      setStatus('loading')
      try {
        let animationData = dataRef.current
        if (!animationData) {
          const token = getSessionToken()
          const headers: Record<string, string> = { Accept: 'application/json' }
          if (token) headers['X-Weft-Token'] = token
          const res = await fetch(contentUrl, {
            credentials: 'same-origin',
            headers,
            signal: controller.signal,
          })
          if (!res.ok) throw new Error(`HTTP ${res.status}`)
          const parsed: unknown = await res.json()
          if (!isLottieAnimationData(parsed)) throw new Error('Invalid Lottie JSON')
          animationData = parsed
          dataRef.current = parsed
        }

        const player = await playerLoader()
        if (cancelled || !stageRef.current) return
        const instance = player.loadAnimation({
          container: stageRef.current,
          renderer: 'svg',
          loop: true,
          autoplay: true,
          animationData,
        })
        animRef.current = instance
        setStatus('ready')
      } catch {
        if (!cancelled) setStatus('error')
      }
    }

    void mountPlayer()
    return () => {
      cancelled = true
      controller.abort()
    }
  }, [contentUrl, playerLoader, shouldPlay])

  useEffect(() => {
    return () => {
      animRef.current?.destroy()
      animRef.current = null
    }
  }, [])

  return (
    <div
      ref={rootRef}
      data-testid={`lottie-lazy-tile-${asset.id}`}
      data-lottie-status={status}
      data-lottie-playing={shouldPlay && status === 'ready' ? 'true' : 'false'}
      className="weft-doc-sheet flex h-full w-full flex-col overflow-hidden"
    >
      <div className="weft-doc-front flex h-full flex-col gap-2">
        <div className="flex min-w-0 items-center justify-between gap-2 pr-6">
          <span className="inline-flex items-center gap-1 rounded-[var(--radius-chip,6px)] bg-[var(--bg-well)] px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-[0.06em] text-[var(--ink-2)]">
            <Sparkles className="h-2.5 w-2.5 text-[var(--signal)]" />
            <span>{rc('mediaTile.lottieBadge')}</span>
          </span>
          {asset.rating > 0 && (
            <span
              data-testid={`tile-rating-${asset.id}`}
              className="inline-flex shrink-0 items-center gap-0.5 font-mono text-[10px] tabular-nums text-[var(--star)]"
            >
              <Star className="h-2.5 w-2.5 fill-current" />
              {asset.rating}
            </span>
          )}
        </div>

        <div
          className={`relative flex min-h-0 flex-1 items-center justify-center overflow-hidden rounded-[var(--radius-control-sm,8px)] bg-[var(--bg-well)] ${
            isHero ? 'min-h-[120px]' : 'min-h-[76px]'
          }`}
        >
          <div
            ref={stageRef}
            data-testid={`lottie-stage-${asset.id}`}
            className="h-full w-full"
          />

          {status !== 'ready' && (
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-1 px-2 text-center">
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--bg-surface)] text-[var(--signal)] shadow-[var(--shadow-card)]">
                <Play className="h-3.5 w-3.5 translate-x-px fill-current" />
              </span>
              <span className="text-[10px] font-medium text-[var(--ink-2)]">
                {status === 'loading'
                  ? rc('mediaTile.lottieLoading')
                  : status === 'error'
                    ? rc('mediaTile.lottieError')
                    : reducedMotion
                      ? rc('mediaTile.lottieReducedHint')
                      : rc('mediaTile.lottieIdleHint')}
              </span>
            </div>
          )}

          <div className="absolute right-1.5 top-1.5 z-20">
            <Tooltip label={shouldPlay ? rc('mediaTile.lottiePause') : rc('mediaTile.lottiePlay')}>
              <button
                type="button"
                data-weft-no-drag="true"
                data-testid={`lottie-play-toggle-${asset.id}`}
                aria-label={shouldPlay ? rc('mediaTile.lottiePause') : rc('mediaTile.lottiePlay')}
                aria-pressed={shouldPlay}
                onClick={(e) => {
                  e.stopPropagation()
                  setPlaybackOverride(shouldPlay ? 'pause' : 'play')
                }}
                onKeyDown={(e) => e.stopPropagation()}
                className={`flex h-7 w-7 cursor-pointer items-center justify-center rounded-full bg-[var(--bg-glass-strong)] text-[var(--ink)] shadow-[var(--shadow-card)] transition-opacity duration-[var(--dur-micro)] hover:bg-[var(--bg-elevated)] focus-visible:opacity-100 motion-reduce:transition-none ${
                  reducedMotion || playbackOverride !== null ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                }`}
              >
                {shouldPlay ? (
                  <Pause className="h-3 w-3 fill-current" />
                ) : (
                  <Play className="h-3 w-3 translate-x-px fill-current" />
                )}
              </button>
            </Tooltip>
          </div>
        </div>

        <div className="weft-doc-title line-clamp-1 text-[var(--ink)]">{asset.title || asset.id}</div>
        {topTags.length > 0 && (
          <div className="weft-doc-meta text-[var(--ink-2)]">
            <CardTags tags={topTags} extra={extraTagCount} />
          </div>
        )}
      </div>
    </div>
  )
}
