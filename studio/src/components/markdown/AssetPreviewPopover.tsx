import { useContext, useEffect, useRef, useState } from 'react'
import { QueryClient, QueryClientContext, useQuery } from '@tanstack/react-query'
import { ExternalLink, FileCode2, FileText, Film, Globe, Image as ImageIcon, Music, Play, Square } from 'lucide-react'
import { formatTagLabel, getAsset, resolveAssetMediaUrl } from '../../api/endpoints/vault'
import { FileCover } from '../../features/vault/FileCard'
import { needsFileCard, pictureUrl, isSandboxedHtmlOrSvg } from '../../features/vault/media/mediaKind'
import { host } from '../../host'
import { useI18n } from '../../i18n'
import { useDocsT } from '../../i18n/m18DocsCopy'
import { queryKeys } from '../../state/queryClient'
import { PreviewLoadingOrbit, extractHostname, isHttpUrl } from '../ui/HoverDwellPreview'
import type { AssetPreviewMeta } from './AssetRefChip'
import type { HoverPreviewPlacement } from './useHoverPreview'

const FALLBACK_QUERY_CLIENT = new QueryClient()
const FRAME_TIMEOUT_MS = 4000
export const ASSET_PREVIEW_WIDTH = 264
export const ASSET_PREVIEW_HEIGHT = 236

interface AssetPreviewPopoverProps {
  assetId: string
  title?: string
  meta?: AssetPreviewMeta
  placement: HoverPreviewPlacement
  previewProps: { onMouseEnter: () => void; onMouseLeave: () => void }
  onInspect?: (assetId: string) => void
}

/**
 * #29 rich hover preview: image, live URL/HTML/PDF sandbox with orbital loader & editorial
 * fallback, formatted document excerpt, or inline audio player — keyboard-dismissable via Esc.
 */
export function AssetPreviewPopover({
  assetId,
  title,
  meta,
  placement,
  previewProps,
  onInspect,
}: AssetPreviewPopoverProps) {
  const { t, locale } = useI18n()
  const dt = useDocsT()
  const zh = locale === 'zh-CN'
  const ctxQueryClient = useContext(QueryClientContext)
  const [playing, setPlaying] = useState(false)
  const [imgState, setImgState] = useState<{ url: string; status: 'loading' | 'loaded' | 'error' }>({ url: '', status: 'loading' })
  const [frameStatus, setFrameStatus] = useState<'loading' | 'loaded' | 'fallback'>('loading')

  const explicitTitle = meta?.title?.trim() || title?.trim()
  const assetQuery = useQuery(
    {
      queryKey: queryKeys.vaultAsset(assetId),
      queryFn: ({ signal }) => getAsset(assetId, signal),
      enabled: Boolean(ctxQueryClient) && Boolean(assetId),
      staleTime: 60_000,
      retry: false,
    },
    ctxQueryClient ?? FALLBACK_QUERY_CLIENT,
  )
  const asset = assetQuery.data
  const resolvedTitle = explicitTitle || asset?.title?.trim() || (assetId.length > 16 ? `${assetId.slice(0, 12)}…` : assetId)
  const mime = (asset?.blob?.mime ?? '').toLowerCase()
  const kind = meta?.media_kind || asset?.blob?.media_kind || 'image'
  const sourceUrlRaw = meta?.source_url || asset?.source_url || ''
  const sourceUrl = isHttpUrl(sourceUrlRaw) ? sourceUrlRaw.trim() : ''
  const isWeb = Boolean(sourceUrl && (meta?.source_type === 'web' || asset?.source_type === 'web'))
  const isInteractive = isSandboxedHtmlOrSvg(mime, kind)
  const isPdf = mime === 'application/pdf'
  const isDoc = kind === 'document' && !isPdf && !isWeb
  const isAudio = kind === 'audio'

  const previewUrl = meta?.preview_url || pictureUrl(asset, 'preview1024') || asset?.preview_url || resolveAssetMediaUrl(assetId, 'preview1024')
  const thumbUrl = meta?.thumb_url || asset?.thumb_url || resolveAssetMediaUrl(assetId, 'thumb256')
  const originalUrl = asset?.content_url || resolveAssetMediaUrl(assetId, 'original')
  const audioRef = useRef<HTMLAudioElement | null>(null)

  const activeImgUrl = imgState.url === thumbUrl ? thumbUrl : previewUrl
  const imgLoading = imgState.url !== activeImgUrl || imgState.status === 'loading'
  const noCover = asset?.blob?.format && isAudio && !pictureUrl(asset)
  const imgFailed = noCover || (imgState.url === thumbUrl && imgState.status === 'error')
  const excerpt = (meta?.summary || meta?.excerpt || asset?.summary || asset?.excerpt || asset?.note || '').trim()
  const tags = (meta?.tags ?? (asset?.tags ? asset.tags.map(formatTagLabel) : [])).slice(0, 4)
  const hostLabel = extractHostname(sourceUrl)
  const KindIcon = kind === 'video' ? Film : kind === 'interactive' ? Globe : kind === 'audio' ? Music : ImageIcon

  useEffect(() => {
    if ((!isWeb && !isInteractive && !isPdf) || frameStatus !== 'loading') return
    const id = setTimeout(() => setFrameStatus('fallback'), FRAME_TIMEOUT_MS)
    return () => clearTimeout(id)
  }, [frameStatus, isInteractive, isPdf, isWeb])

  return (
    <div
      role="dialog"
      aria-label={resolvedTitle}
      data-testid={`weft-asset-preview-${assetId}`}
      {...previewProps}
      tabIndex={-1}
      style={{ top: placement.top, left: placement.left, width: placement.width }}
      className="weft-glass-float weft-popover-enter fixed z-[65] overflow-hidden rounded-[12px] border border-[var(--line-strong)] p-1.5 shadow-[var(--shadow-float)]"
    >
      <div className="relative aspect-[4/3] w-full overflow-hidden rounded-[8px] bg-[var(--bg-canvas)]">
        {assetQuery.isLoading ? (
          <PreviewLoadingOrbit label={zh ? '加载预览…' : 'Loading preview…'} />
        ) : isWeb || isInteractive || isPdf ? (
          frameStatus === 'fallback' ? (
            <div data-testid={`weft-asset-preview-fallback-${assetId}`} className="flex h-full flex-col justify-between bg-[var(--bg-surface)] p-2.5 text-left">
              <div className="space-y-1">
                {hostLabel && (
                  <div className="flex items-center gap-1 font-mono text-[9.5px] text-[var(--ink-3)]">
                    <Globe className="h-3 w-3 shrink-0 text-[var(--signal)]" />
                    <span className="truncate">{hostLabel}</span>
                  </div>
                )}
                <p className="line-clamp-4 text-[10.5px] leading-relaxed text-[var(--ink-2)]">
                  {excerpt || (zh ? '嵌入预览不可用，可直接打开查看。' : 'Embedded preview unavailable.')}
                </p>
              </div>
              {sourceUrl && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation()
                    void host.openExternal(sourceUrl)
                  }}
                  className="inline-flex w-fit cursor-pointer items-center gap-1 rounded-[6px] border border-[var(--line)] bg-[var(--bg-well)] px-2 py-0.5 text-[10px] font-medium text-[var(--ink)] hover:border-[var(--line-strong)]"
                >
                  <ExternalLink className="h-2.5 w-2.5" />
                  <span>{zh ? '打开原网页' : 'Open page'}</span>
                </button>
              )}
            </div>
          ) : (
            <>
              {frameStatus === 'loading' && (
                <div className="absolute inset-0 z-10">
                  <PreviewLoadingOrbit label={zh ? '加载页面预览…' : 'Loading page…'} />
                </div>
              )}
              <iframe
                title={resolvedTitle}
                src={isWeb ? sourceUrl : originalUrl}
                sandbox={isWeb || isInteractive ? 'allow-scripts' : undefined}
                referrerPolicy="no-referrer"
                loading="lazy"
                onLoad={() => setFrameStatus('loaded')}
                onError={() => setFrameStatus('fallback')}
                style={isPdf ? undefined : { width: '200%', height: '200%', transform: 'scale(0.5)', transformOrigin: 'top left' }}
                className={`h-full w-full border-0 bg-white transition-opacity duration-[var(--dur-popover)] ${frameStatus === 'loaded' ? 'opacity-100' : 'opacity-0'}`}
              />
            </>
          )
        ) : asset && needsFileCard(asset) ? <FileCover asset={asset} /> : isDoc ? (
          <div data-testid={`weft-asset-preview-doc-${assetId}`} className="flex h-full flex-col justify-between bg-[var(--bg-surface)] p-2.5 text-left">
            <div className="flex items-center gap-1 border-b border-[var(--line)] pb-1 font-mono text-[9.5px] text-[var(--ink-3)]">
              {asset?.language ? <FileCode2 className="h-3 w-3 text-[var(--signal)]" /> : <FileText className="h-3 w-3" />}
              <span className="truncate">{asset?.language || mime || 'document'}</span>
            </div>
            <p className={`mt-1.5 line-clamp-5 flex-1 text-[10.5px] leading-relaxed text-[var(--ink-2)] ${asset?.language ? 'font-mono text-[10px]' : ''}`}>
              {excerpt || resolvedTitle}
            </p>
          </div>
        ) : (
          <>
            {imgLoading && !imgFailed && (
              <div className="absolute inset-0 z-10">
                <PreviewLoadingOrbit />
              </div>
            )}
            {!imgFailed ? (
              <img
                src={activeImgUrl}
                alt={resolvedTitle}
                loading="lazy"
                onLoad={() => setImgState({ url: activeImgUrl, status: 'loaded' })}
                onError={() => {
                  if (activeImgUrl !== thumbUrl) setImgState({ url: thumbUrl, status: 'loading' })
                  else setImgState({ url: thumbUrl, status: 'error' })
                }}
                className={`h-full w-full object-cover transition-opacity duration-[var(--dur-popover)] ${imgLoading ? 'opacity-0' : 'opacity-100'}`}
              />
            ) : (
              <span className="flex h-full w-full items-center justify-center text-[var(--ink-3)]">
                <KindIcon className="h-5 w-5 stroke-[1.5]" />
              </span>
            )}
          </>
        )}
        {isAudio && (
          <button
            type="button"
            data-testid={`weft-asset-preview-play-${assetId}`}
            aria-label={playing ? dt('chipPreviewPause') : dt('chipPreviewPlay')}
            aria-pressed={playing}
            onClick={(e) => {
              e.stopPropagation()
              const el = audioRef.current
              if (!el) return
              if (playing) void el.pause()
              else void el.play().catch(() => setPlaying(false))
            }}
            className="absolute bottom-2 left-2 z-20 inline-flex h-8 w-8 items-center justify-center rounded-full bg-[var(--ink)]/85 text-[var(--bg-surface)] shadow-sm transition-transform active:scale-95 cursor-pointer"
          >
            {playing ? <Square className="h-3.5 w-3.5 fill-current" /> : <Play className="h-3.5 w-3.5 translate-x-px fill-current" />}
          </button>
        )}
        {isAudio && (
          <audio
            ref={audioRef}
            src={asset?.display_url || originalUrl}
            preload="none"
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            onEnded={() => setPlaying(false)}
            className="hidden"
          />
        )}
      </div>
      <div className="px-1 pt-1.5 pb-0.5">
        <div className="truncate text-[11px] font-semibold text-[var(--ink)]">{resolvedTitle}</div>
        {excerpt && !isDoc ? (
          <p data-testid={`weft-asset-preview-excerpt-${assetId}`} className="mt-0.5 line-clamp-2 text-[10px] leading-snug text-[var(--ink-2)]">
            {excerpt}
          </p>
        ) : null}
        <div className="mt-1 flex items-center gap-1.5 text-[10px] text-[var(--ink-3)]">
          <span>{t(`media.${kind}` as 'media.image')}</span>
          {tags.length > 0 && (
            <span className="truncate">
              · <span className="sr-only">{dt('chipPreviewTags')} </span>
              {tags.map((tg) => `#${tg}`).join(' ')}
            </span>
          )}
          {onInspect && (
            <button
              type="button"
              data-testid={`weft-asset-preview-open-${assetId}`}
              onClick={(e) => {
                e.stopPropagation()
                onInspect(assetId)
              }}
              className="ml-auto shrink-0 rounded-[6px] px-1.5 py-0.5 font-medium text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
            >
              {dt('chipPreviewOpen')}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
