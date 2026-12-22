import { useContext, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { QueryClient, QueryClientContext, useQuery } from '@tanstack/react-query'
import { useInRouterContext, useNavigate } from 'react-router-dom'
import { ArrowUpRight, FileCode2, FileText, Film, Globe, Image as ImageIcon, Music } from 'lucide-react'
import { formatTagLabel, getAsset, resolveAssetMediaUrl } from '../../api/endpoints/vault'
import { buildLibraryUrl } from '../../app/router'
import { useI18n } from '../../i18n'
import { useCraftT } from '../../i18n/craftCopy'
import { queryKeys } from '../../state/queryClient'
import { HoverDwellRing } from '../ui/HoverDwellPreview'
import { AssetPreviewPopover, ASSET_PREVIEW_HEIGHT, ASSET_PREVIEW_WIDTH } from './AssetPreviewPopover'
import { HOVER_PREVIEW_DELAY_MS, useHoverPreview } from './useHoverPreview'

const FALLBACK_QUERY_CLIENT = new QueryClient()

export interface AssetPreviewMeta {
  title?: string
  media_kind?: string
  tags?: string[]
  thumb_url?: string
  summary?: string
  /** `web` marks a clipped page so a standalone reference renders as a `BookmarkBlock`. */
  source_type?: string
  source_url?: string
  excerpt?: string
  preview_url?: string
}

interface AssetRefChipProps {
  assetId: string
  title?: string
  meta?: AssetPreviewMeta
  onInspect?: (assetId: string) => void
}

/** Warm neutral editorial chip (#29): `--bg-well` fill, 1px `--line` hairline, `--ink` text, 16×16 rounded thumb. */
export const WARM_CHIP_CLASS =
  'mx-0.5 inline-flex items-center gap-1.5 rounded-[var(--radius-chip)] border border-[var(--line)] bg-[var(--bg-well)] py-[2px] pl-1 pr-1.5 text-[11px] font-medium leading-[1.2] text-[var(--ink)] transition-[border-color,background-color] duration-[var(--dur-micro)] hover:border-[var(--line-strong)] hover:bg-[var(--bg-surface)] hover:text-[var(--ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] active:scale-[0.98] cursor-pointer'

function AssetRefChipInner({
  assetId,
  title,
  meta,
  onInspect,
}: AssetRefChipProps) {
  const { t } = useI18n()
  const ctxQueryClient = useContext(QueryClientContext)
  const chipRef = useRef<HTMLSpanElement>(null)
  const [failedThumbUrl, setFailedThumbUrl] = useState<string | null>(null)

  const explicitTitle = title?.trim() || meta?.title?.trim()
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

  const cleanTitle = explicitTitle || assetQuery.data?.title?.trim()
  const kind = meta?.media_kind || assetQuery.data?.blob?.media_kind || 'image'
  const thumbUrl = meta?.thumb_url || assetQuery.data?.thumb_url || resolveAssetMediaUrl(assetId, 'thumb256')
  const showImageThumb =
    (kind !== 'document' || Boolean(meta?.thumb_url || assetQuery.data?.thumb_url)) &&
    failedThumbUrl !== thumbUrl
  const displayLabel = cleanTitle || (assetId.length > 16 ? `${assetId.slice(0, 12)}…` : assetId)
  const KindIcon =
    kind === 'audio'
      ? Music
      : kind === 'video'
        ? Film
        : kind === 'interactive'
          ? Globe
          : kind === 'document'
            ? FileText
            : ImageIcon

  const preview = useHoverPreview({
    anchorRef: chipRef,
    width: ASSET_PREVIEW_WIDTH,
    estimatedHeight: ASSET_PREVIEW_HEIGHT,
  })

  const popover = preview.open && preview.placement ? (
    <AssetPreviewPopover
      assetId={assetId}
      title={cleanTitle}
      meta={meta}
      placement={preview.placement}
      previewProps={preview.previewProps}
      onInspect={(id) => {
        preview.close()
        onInspect?.(id)
      }}
    />
  ) : null

  return (
    <span ref={chipRef} className="relative inline-flex align-baseline" {...preview.anchorProps}>
      <button
        type="button"
        tabIndex={0}
        data-testid={`weft-asset-chip-${assetId}`}
        title={cleanTitle || t('markdown.assetPreview')}
        onClick={(e) => {
          e.stopPropagation()
          preview.close()
          onInspect?.(assetId)
        }}
        aria-label={cleanTitle || t('markdown.assetPreview')}
        className={`${WARM_CHIP_CLASS} ${cleanTitle ? 'font-sans' : 'font-mono'}`}
      >
        <span className="flex h-4 w-4 shrink-0 items-center justify-center overflow-hidden rounded-[3px] bg-[var(--bg-canvas)]">
          {showImageThumb ? (
            <img
              src={thumbUrl}
              alt=""
              loading="lazy"
              onError={() => setFailedThumbUrl(thumbUrl)}
              className="h-full w-full object-cover"
            />
          ) : (
            <KindIcon className="h-2.5 w-2.5 text-[var(--ink-3)]" />
          )}
        </span>
        <span className="max-w-[180px] truncate">{displayLabel}</span>
      </button>
      {(preview.dwelling || preview.open) && (
        <span className="pointer-events-none absolute -top-1 -right-0.5 z-10">
          <HoverDwellRing
            active={preview.dwelling}
            open={preview.open}
            dwellMs={HOVER_PREVIEW_DELAY_MS}
            size={12}
            testId={`weft-asset-dwell-${assetId}`}
          />
        </span>
      )}
      {popover && typeof document !== 'undefined' ? createPortal(popover, document.body) : popover}
    </span>
  )
}

function RouterAssetRefChip(props: AssetRefChipProps) {
  const navigate = useNavigate()
  return (
    <AssetRefChipInner
      {...props}
      onInspect={(id) => {
        if (props.onInspect) {
          props.onInspect(id)
          return
        }
        navigate(buildLibraryUrl({ asset: id }))
      }}
    />
  )
}

export function AssetRefChip(props: AssetRefChipProps) {
  const inRouter = useInRouterContext()
  return inRouter ? <RouterAssetRefChip {...props} /> : <AssetRefChipInner {...props} />
}

interface AssetPreviewCardProps {
  assetId: string
  title?: string
  meta?: AssetPreviewMeta
  onInspect?: (assetId: string) => void
}

export function AssetPreviewCard({ assetId, title, meta, onInspect }: AssetPreviewCardProps) {
  const { t } = useI18n()
  const { ct } = useCraftT()
  const ctxQueryClient = useContext(QueryClientContext)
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

  const resolvedTitle =
    explicitTitle ||
    assetQuery.data?.title?.trim() ||
    (assetId.length > 16 ? `${assetId.slice(0, 12)}…` : assetId)
  const thumbUrl =
    meta?.thumb_url || assetQuery.data?.thumb_url || resolveAssetMediaUrl(assetId, 'thumb256')
  const thumbFailed = failedThumbUrl === thumbUrl
  const kind = meta?.media_kind || assetQuery.data?.blob?.media_kind || 'image'
  const tags = (
    meta?.tags ??
    (assetQuery.data?.tags ? assetQuery.data.tags.map(formatTagLabel) : [])
  ).slice(0, 3)

  const KindIcon =
    kind === 'audio'
      ? Music
      : kind === 'video'
        ? Film
        : kind === 'interactive'
          ? Globe
          : kind === 'document'
            ? FileCode2
            : ImageIcon

  const kindLabel =
    kind === 'image' || kind === 'document' || kind === 'video' || kind === 'audio' || kind === 'interactive'
      ? t(`media.${kind}` as 'media.image')
      : kind

  return (
    <button
      type="button"
      data-testid={`weft-asset-card-${assetId}`}
      onClick={(e) => {
        e.stopPropagation()
        onInspect?.(assetId)
      }}
      className="weft-card-interactive group my-2 flex w-full items-center gap-3 rounded-[10px] border border-[var(--line)] bg-[var(--bg-surface)] p-2 text-left cursor-pointer"
    >
      <span className="flex h-12 w-16 shrink-0 items-center justify-center overflow-hidden rounded-[7px] border border-[var(--line)] bg-[var(--bg-canvas)]">
        {!thumbFailed ? (
          <img
            src={thumbUrl}
            alt={resolvedTitle}
            loading="lazy"
            onError={() => setFailedThumbUrl(thumbUrl)}
            className="h-full w-full object-cover"
          />
        ) : (
          <KindIcon className="h-4 w-4 stroke-[1.5] text-[var(--ink-3)]" />
        )}
      </span>

      <span className="min-w-0 flex-1">
        <span className="block truncate text-xs font-semibold text-[var(--ink)] group-hover:text-[var(--ink)]">
          {resolvedTitle}
        </span>
        <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px] text-[var(--ink-3)]">
          <span>{kindLabel}</span>
          {tags.length > 0 && <span>· {tags.map((tg) => `#${tg}`).join(' ')}</span>}
        </span>
      </span>

      <span className="inline-flex shrink-0 items-center gap-1 rounded-[7px] border border-[var(--line)] bg-[var(--bg-canvas)] px-2 py-1 text-[10px] font-medium text-[var(--ink-2)] group-hover:text-[var(--ink)]">
        <span>{ct('md.openAsset')}</span>
        <ArrowUpRight className="h-3 w-3" />
      </span>
    </button>
  )
}
