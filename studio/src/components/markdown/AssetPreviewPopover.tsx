import { useContext, useRef, useState } from 'react'
import { QueryClient, QueryClientContext, useQuery } from '@tanstack/react-query'
import { Film, Globe, Image as ImageIcon, Music, Play, Square } from 'lucide-react'
import { formatTagLabel, getAsset, resolveAssetMediaUrl } from '../../api/endpoints/vault'
import { useI18n } from '../../i18n'
import { useDocsT } from '../../i18n/m18DocsCopy'
import { queryKeys } from '../../state/queryClient'
import type { AssetPreviewMeta } from './AssetRefChip'
import type { HoverPreviewPlacement } from './useHoverPreview'

const FALLBACK_QUERY_CLIENT = new QueryClient()
export const ASSET_PREVIEW_WIDTH = 248
export const ASSET_PREVIEW_HEIGHT = 220

interface AssetPreviewPopoverProps {
  assetId: string
  title?: string
  meta?: AssetPreviewMeta
  placement: HoverPreviewPlacement
  previewProps: { onMouseEnter: () => void; onMouseLeave: () => void }
  onInspect?: (assetId: string) => void
}

/**
 * #29 rich hover preview: large image or audio player, excerpt, tags — all without leaving the
 * page. `role="dialog"` and keyboard-dismissable via the shared `useHoverPreview` driver.
 */
export function AssetPreviewPopover({
  assetId,
  title,
  meta,
  placement,
  previewProps,
  onInspect,
}: AssetPreviewPopoverProps) {
  const { t } = useI18n()
  const dt = useDocsT()
  const ctxQueryClient = useContext(QueryClientContext)
  const [playing, setPlaying] = useState(false)
  const [failedThumbUrl, setFailedThumbUrl] = useState<string | null>(null)

  const explicitTitle = meta?.title?.trim() || title?.trim()
  const assetQuery = useQuery(
    {
      queryKey: queryKeys.vaultAsset(assetId),
      queryFn: ({ signal }) => getAsset(assetId, signal),
      enabled: Boolean(ctxQueryClient) && !explicitTitle && Boolean(assetId),
      staleTime: 60_000,
      retry: false,
    },
    ctxQueryClient ?? FALLBACK_QUERY_CLIENT,
  )
  const asset = assetQuery.data
  const resolvedTitle = explicitTitle || asset?.title?.trim() || (assetId.length > 16 ? `${assetId.slice(0, 12)}…` : assetId)
  const kind = meta?.media_kind || asset?.blob?.media_kind || 'image'
  const previewUrl = asset?.preview_url || resolveAssetMediaUrl(assetId, 'preview1024')
  const audioUrl = asset?.content_url || resolveAssetMediaUrl(assetId, 'original')
  const thumbUrl = meta?.thumb_url || asset?.thumb_url || resolveAssetMediaUrl(assetId, 'thumb256')
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const thumbFailed = failedThumbUrl === previewUrl && failedThumbUrl === thumbUrl
  const excerpt = (meta?.summary || asset?.summary || asset?.excerpt || '').trim()
  const tags = (meta?.tags ?? (asset?.tags ? asset.tags.map(formatTagLabel) : [])).slice(0, 4)
  const isAudio = kind === 'audio'

  const KindIcon = kind === 'video' ? Film : kind === 'interactive' ? Globe : kind === 'audio' ? Music : ImageIcon

  return (
    <div
      role="dialog"
      aria-label={resolvedTitle}
      data-testid={`weft-asset-preview-${assetId}`}
      {...previewProps}
      tabIndex={-1}
      style={{ top: placement.top, left: placement.left, width: placement.width }}
      className="weft-glass-float fixed z-[65] overflow-hidden rounded-[12px] border border-[var(--line-strong)] p-1.5 shadow-[var(--shadow-float)]"
    >
      <div className="relative aspect-[4/3] w-full overflow-hidden rounded-[8px] bg-[var(--bg-canvas)]">
        {!thumbFailed ? (
          <img
            src={previewUrl}
            alt={resolvedTitle}
            loading="lazy"
            onError={() => setFailedThumbUrl(previewUrl)}
            className="h-full w-full object-cover"
          />
        ) : (
          <span className="flex h-full w-full items-center justify-center text-[var(--ink-3)]">
            <KindIcon className="h-5 w-5 stroke-[1.5]" />
          </span>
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
            className="absolute bottom-2 left-2 inline-flex h-8 w-8 items-center justify-center rounded-full bg-[var(--ink)]/85 text-[var(--bg-surface)] shadow-sm transition-transform active:scale-95 cursor-pointer"
          >
            {playing ? <Square className="h-3.5 w-3.5 fill-current" /> : <Play className="h-3.5 w-3.5 translate-x-px fill-current" />}
          </button>
        )}
        {isAudio && (
          <audio
            ref={audioRef}
            src={audioUrl}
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
        {excerpt ? (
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
