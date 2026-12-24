import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { ExternalLink, FileCode2, FileText, Film, Globe, Image as ImageIcon, Maximize2, Music, Play, Square } from 'lucide-react'
import { formatTagLabel, resolveAssetMediaUrl } from '../../api/endpoints/vault'
import type { AssetDTO } from '../../api/types.gen'
import { FileCover } from '../../features/vault/FileCard'
import { needsFileCard, pictureUrl, formatDurationMs, isSandboxedHtmlOrSvg, resolveAssetMediaKind } from '../../features/vault/media/mediaKind'
import { host } from '../../host'

export const DEFAULT_DWELL_MS = 520
const WEB_TIMEOUT_MS = 4000
const RING_RADIUS = 8
const RING_CIRC = Number((2 * Math.PI * RING_RADIUS).toFixed(2))

export function extractHostname(url?: string): string {
  if (!url) return ''
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}

export function isHttpUrl(url?: string): boolean {
  return Boolean(url && /^https?:\/\//i.test(url.trim()))
}

export function PreviewLoadingOrbit({
  label,
  compact = false,
  className = '',
  testId = 'preview-loading-orbit',
}: {
  label?: string
  compact?: boolean
  className?: string
  testId?: string
}) {
  return (
    <div
      data-testid={testId}
      role="status"
      aria-live="polite"
      className={`flex flex-col items-center justify-center gap-2 ${compact ? '' : 'weft-preview-shimmer h-full w-full'} ${className}`}
    >
      <div className="relative flex h-9 w-9 items-center justify-center">
        <svg viewBox="0 0 36 36" className="weft-preview-orbit-outer absolute inset-0 h-full w-full" aria-hidden="true">
          <circle cx="18" cy="18" r="14" fill="none" stroke="var(--line-strong)" strokeWidth="1.5" opacity="0.5" />
          <circle cx="18" cy="18" r="14" fill="none" stroke="var(--signal)" strokeWidth="2" strokeLinecap="round" strokeDasharray="24 64" />
        </svg>
        <svg viewBox="0 0 36 36" className="weft-preview-orbit-inner absolute inset-1.5 h-6 w-6" aria-hidden="true">
          <circle cx="18" cy="18" r="12" fill="none" stroke="var(--ink-2)" strokeWidth="1.75" strokeLinecap="round" strokeDasharray="16 60" opacity="0.65" />
        </svg>
        <span className="h-1.5 w-1.5 rounded-full bg-[var(--signal)]" />
      </div>
      {label ? <span className="relative z-10 text-[10.5px] font-medium text-[var(--ink-3)]">{label}</span> : null}
    </div>
  )
}

export function HoverDwellRing({
  active,
  open = false,
  dwellMs = DEFAULT_DWELL_MS,
  size = 20,
  testId,
  className = '',
}: {
  active: boolean
  open?: boolean
  dwellMs?: number
  size?: number
  testId?: string
  className?: string
}) {
  const visible = active || open
  const arcStyle = { '--dwell-circ': String(RING_CIRC), '--dwell-duration': `${dwellMs}ms` } as CSSProperties
  return (
    <span
      data-testid={testId}
      data-dwelling={active ? 'true' : 'false'}
      data-open={open ? 'true' : 'false'}
      aria-hidden="true"
      style={{ width: size, height: size }}
      className={`inline-flex shrink-0 items-center justify-center rounded-full transition-opacity duration-[var(--dur-micro)] ${
        visible ? 'opacity-100' : 'opacity-0 pointer-events-none'
      } ${className}`}
    >
      <svg viewBox="0 0 22 22" width={size} height={size} className="block -rotate-90 overflow-visible">
        <circle cx="11" cy="11" r={RING_RADIUS} fill="var(--bg-surface)" stroke="var(--line-strong)" strokeWidth="2" />
        {active ? (
          <circle
            key="dwell-active"
            cx="11"
            cy="11"
            r={RING_RADIUS}
            fill="none"
            stroke="var(--signal)"
            strokeWidth="2.2"
            strokeLinecap="round"
            style={arcStyle}
            className="weft-dwell-ring-arc"
          />
        ) : open ? (
          <circle cx="11" cy="11" r={RING_RADIUS} fill="none" stroke="var(--signal)" strokeWidth="2.2" />
        ) : null}
        <circle cx="11" cy="11" r="2.2" fill={visible ? 'var(--signal)' : 'var(--ink-3)'} />
      </svg>
    </span>
  )
}

export type PreviewMode = 'web' | 'interactive' | 'pdf' | 'image' | 'audio' | 'video' | 'document'

export function detectPreviewMode(asset: AssetDTO): PreviewMode {
  const mime = (asset.blob?.mime ?? '').toLowerCase()
  const kind = resolveAssetMediaKind(asset)
  if (isSandboxedHtmlOrSvg(mime, asset.blob?.media_kind)) return 'interactive'
  if (mime === 'application/pdf') return 'pdf'
  if (isHttpUrl(asset.source_url) && (asset.source_type === 'web' || !asset.blob)) return 'web'
  if (asset.blob && kind === 'image') return 'image'
  if (asset.blob && kind === 'audio') return 'audio'
  if (asset.blob && kind === 'video') return 'video'
  return 'document'
}

export function HoverDwellPreviewBody({
  asset,
  zh,
  onOpenAsset,
}: {
  asset: AssetDTO
  zh: boolean
  onOpenAsset?: (a: AssetDTO) => void
}) {
  const mode = detectPreviewMode(asset)
  const sourceUrl = isHttpUrl(asset.source_url) ? asset.source_url!.trim() : ''
  const hostLabel = extractHostname(sourceUrl)
  const tags = (asset.tags ?? []).map(formatTagLabel).slice(0, 4)
  const excerpt = (asset.note || asset.excerpt || asset.summary || '').trim()
  const previewSrc = pictureUrl(asset, 'preview1024') || asset.preview_url || resolveAssetMediaUrl(asset.id, 'preview1024')
  const thumbSrc = asset.thumb_url || resolveAssetMediaUrl(asset.id, 'thumb256')
  const originalSrc = asset.content_url || resolveAssetMediaUrl(asset.id, 'original')

  const [imgSrc, setImgSrc] = useState(previewSrc)
  const [imgStatus, setImgStatus] = useState<'loading' | 'loaded' | 'error'>('loading')
  const [frameStatus, setFrameStatus] = useState<'loading' | 'loaded' | 'fallback'>('loading')
  const [playing, setPlaying] = useState(false)
  const audioRef = useRef<HTMLAudioElement | null>(null)

  useEffect(() => {
    if ((mode !== 'web' && mode !== 'interactive' && mode !== 'pdf') || frameStatus !== 'loading') return
    const id = setTimeout(() => setFrameStatus('fallback'), WEB_TIMEOUT_MS)
    return () => clearTimeout(id)
  }, [frameStatus, mode])

  const editorialFallback = (
    <div data-testid="hover-preview-editorial-fallback" className="flex h-full flex-col justify-between bg-[var(--bg-surface)] p-3 text-left">
      <div className="space-y-1.5">
        {hostLabel && (
          <div className="flex items-center gap-1.5 font-mono text-[10px] text-[var(--ink-3)]">
            <Globe className="h-3 w-3 shrink-0 text-[var(--signal)]" />
            <span className="truncate">{hostLabel}</span>
          </div>
        )}
        <p className="line-clamp-4 text-[11.5px] leading-relaxed text-[var(--ink-2)]">
          {excerpt || (zh ? '嵌入预览不可用，可直接打开原页或全屏查看。' : 'Embedded frame unavailable — open the page or full preview.')}
        </p>
      </div>
      <div className="flex items-center justify-between gap-2 pt-2 text-[10px] text-[var(--ink-3)]">
        <span className="rounded-full border border-[var(--line)] bg-[var(--bg-well)] px-2 py-0.5 font-medium">{asset.stage || 'spark'}</span>
        {asset.blob?.mime && <span className="truncate font-mono">{asset.blob.mime}</span>}
      </div>
    </div>
  )

  return (
    <div className="flex flex-col">
      <div className="relative h-[186px] w-full overflow-hidden rounded-[var(--radius-control)] bg-[var(--bg-well)]">
        {mode !== 'web' && mode !== 'interactive' && mode !== 'pdf' && needsFileCard(asset) ? <FileCover asset={asset} /> : mode === 'image' || mode === 'video' ? (
          <>
            {imgStatus === 'loading' && (
              <div className="absolute inset-0 z-10">
                <PreviewLoadingOrbit label={zh ? '加载预览…' : 'Loading preview…'} />
              </div>
            )}
            {imgStatus !== 'error' ? (
              <img
                src={mode === 'video' ? thumbSrc : imgSrc}
                alt={asset.title || asset.id}
                onLoad={() => setImgStatus('loaded')}
                onError={() => {
                  if (mode === 'image' && imgSrc !== thumbSrc) setImgSrc(thumbSrc)
                  else setImgStatus('error')
                }}
                className={`h-full w-full object-cover transition-opacity duration-[var(--dur-popover)] ${imgStatus === 'loaded' ? 'opacity-100' : 'opacity-0'}`}
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center text-[var(--ink-3)]">
                {mode === 'video' ? <Film className="h-6 w-6" /> : <ImageIcon className="h-6 w-6" />}
              </div>
            )}
            {mode === 'video' && (
              <span className="absolute bottom-2 left-2 inline-flex items-center gap-1 rounded-full bg-[var(--ink)]/80 px-2 py-0.5 text-[10px] font-medium text-[var(--bg-surface)]">
                <Film className="h-3 w-3" />
                <span>{formatDurationMs(asset.blob?.duration_ms)}</span>
              </span>
            )}
          </>
        ) : mode === 'web' || mode === 'interactive' || mode === 'pdf' ? (
          frameStatus === 'fallback' ? (
            editorialFallback
          ) : (
            <>
              {frameStatus === 'loading' && (
                <div className="absolute inset-0 z-10">
                  <PreviewLoadingOrbit label={zh ? '加载页面预览…' : 'Loading page preview…'} />
                </div>
              )}
              <iframe
                data-testid={mode === 'web' ? 'hover-preview-web-iframe' : 'hover-preview-sandbox-iframe'}
                title={asset.title || hostLabel || asset.id}
                src={mode === 'web' ? sourceUrl : originalSrc}
                sandbox={mode === 'web' || mode === 'interactive' ? 'allow-scripts' : undefined}
                referrerPolicy="no-referrer"
                loading="lazy"
                onLoad={() => setFrameStatus('loaded')}
                onError={() => setFrameStatus('fallback')}
                style={mode === 'pdf' ? undefined : { width: '200%', height: '200%', transform: 'scale(0.5)', transformOrigin: 'top left' }}
                className={`h-full w-full border-0 bg-white transition-opacity duration-[var(--dur-popover)] ${frameStatus === 'loaded' ? 'opacity-100' : 'opacity-0'}`}
              />
            </>
          )
        ) : mode === 'audio' ? (
          <div className="flex h-full w-full flex-col items-center justify-center gap-3 bg-[var(--bg-surface)] px-4">
            <div className="flex items-center gap-3">
              <button
                type="button"
                data-testid={`hover-preview-audio-play-${asset.id}`}
                aria-label={playing ? (zh ? '暂停试听' : 'Pause preview') : (zh ? '试听音频' : 'Play preview')}
                onClick={(e) => {
                  e.stopPropagation()
                  const el = audioRef.current
                  if (!el) return
                  if (playing) void el.pause()
                  else void el.play().catch(() => setPlaying(false))
                }}
                className="inline-flex h-10 w-10 cursor-pointer items-center justify-center rounded-full bg-[var(--signal)] text-[var(--signal-fg)] shadow-sm transition-transform active:scale-95"
              >
                {playing ? <Square className="h-4 w-4 fill-current" /> : <Play className="h-4 w-4 translate-x-px fill-current" />}
              </button>
              <div className="text-left">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--ink)]">
                  <Music className="h-3.5 w-3.5 text-[var(--ok)]" />
                  <span>{formatDurationMs(asset.blob?.duration_ms)}</span>
                </div>
                <div className="font-mono text-[10px] text-[var(--ink-3)]">{asset.blob?.mime || 'audio'}</div>
              </div>
            </div>
            <audio ref={audioRef} src={asset.display_url || originalSrc} preload="none" onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)} className="hidden" />
          </div>
        ) : (
          <div className="flex h-full flex-col justify-between bg-[var(--bg-surface)] p-3 text-left">
            <div className="flex items-center justify-between gap-2 border-b border-[var(--line)] pb-1.5 text-[10px] text-[var(--ink-3)]">
              <span className="inline-flex items-center gap-1 font-mono">
                {asset.language ? <FileCode2 className="h-3 w-3 text-[var(--signal)]" /> : <FileText className="h-3 w-3" />}
                {asset.language || asset.blob?.mime || 'note'}
              </span>
              <span className="font-mono tabular-nums">{zh ? `${excerpt.length} 字` : `${excerpt.length} chars`}</span>
            </div>
            <p className={`mt-1.5 line-clamp-6 flex-1 text-[11px] leading-relaxed text-[var(--ink-2)] ${asset.language ? 'font-mono text-[10.5px]' : ''}`}>
              {excerpt || asset.title || asset.id}
            </p>
          </div>
        )}
      </div>

      <div className="space-y-1.5 px-1 pt-2 pb-0.5">
        <div className="flex items-center justify-between gap-2">
          <div className="truncate text-xs font-semibold text-[var(--ink)]">{asset.title || asset.id}</div>
          <span className="shrink-0 rounded-full border border-[var(--line)] bg-[var(--bg-well)] px-1.5 py-0.5 text-[9.5px] font-medium text-[var(--ink-2)]">
            {asset.stage || 'spark'}
          </span>
        </div>
        {excerpt && mode !== 'document' && frameStatus !== 'fallback' && (
          <p className="line-clamp-2 text-[10.5px] leading-snug text-[var(--ink-2)]">{excerpt}</p>
        )}
        <div className="flex flex-wrap items-center justify-between gap-1.5 pt-0.5">
          <div className="flex min-w-0 flex-1 items-center gap-1 overflow-hidden">
            {tags.map((tg) => (
              <span key={tg} className="truncate rounded-full bg-[var(--bg-well)] px-1.5 py-0.5 text-[9.5px] text-[var(--ink-2)]">
                #{tg}
              </span>
            ))}
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {sourceUrl && (
              <button
                type="button"
                data-testid={`hover-preview-open-url-${asset.id}`}
                onClick={(e) => {
                  e.stopPropagation()
                  void host.openExternal(sourceUrl)
                }}
                className="inline-flex cursor-pointer items-center gap-1 rounded-[7px] border border-[var(--line)] bg-[var(--bg-surface)] px-2 py-0.5 text-[10px] font-medium text-[var(--ink-2)] hover:border-[var(--line-strong)] hover:text-[var(--ink)]"
              >
                <ExternalLink className="h-2.5 w-2.5" />
                <span>{zh ? '打开原网页' : 'Open page'}</span>
              </button>
            )}
            {onOpenAsset && (
              <button
                type="button"
                data-testid={`hover-preview-open-asset-${asset.id}`}
                onClick={(e) => {
                  e.stopPropagation()
                  onOpenAsset(asset)
                }}
                className="inline-flex cursor-pointer items-center gap-1 rounded-[7px] bg-[var(--accent)] px-2 py-0.5 text-[10px] font-medium text-[var(--accent-fg)] hover:opacity-90"
              >
                <Maximize2 className="h-2.5 w-2.5" />
                <span>{zh ? '打开全屏预览' : 'Preview'}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
