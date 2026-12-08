import { useContext, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { QueryClient, QueryClientContext, useQuery } from '@tanstack/react-query'
import {
  ArrowUpRight,
  ExternalLink,
  FileCode2,
  Film,
  Globe,
  Image as ImageIcon,
  Music,
} from 'lucide-react'
import { formatTagLabel, getAsset, resolveAssetMediaUrl } from '../../api/endpoints/vault'
import { useI18n } from '../../i18n'
import { useCraftT } from '../../i18n/craftCopy'
import { useMdBuildT } from '../../i18n/mdBuildCopy'
import { queryKeys } from '../../state/queryClient'

const FALLBACK_QUERY_CLIENT = new QueryClient()

export interface AssetPreviewMeta {
  title?: string
  media_kind?: string
  tags?: string[]
  thumb_url?: string
  summary?: string
}

interface AssetRefChipProps {
  assetId: string
  title?: string
  onInspect?: (assetId: string) => void
}

interface PopoverCoords {
  top: number
  left: number
}

function computeQuickLookCoords(el: HTMLElement | null): PopoverCoords | null {
  if (!el || typeof window === 'undefined') return null
  const rect = el.getBoundingClientRect()
  const width = 188
  const estHeight = 166
  const centeredLeft = rect.left + rect.width / 2 - width / 2
  const left = Math.max(12, Math.min(centeredLeft, window.innerWidth - width - 12))
  const aboveTop = rect.top - estHeight - 8
  const top =
    aboveTop >= 12 ? aboveTop : Math.min(rect.bottom + 8, window.innerHeight - estHeight - 12)
  return { top: Math.max(12, top), left }
}

export function AssetRefChip({ assetId, title, onInspect }: AssetRefChipProps) {
  const { t } = useI18n()
  const { mbt } = useMdBuildT()
  const ctxQueryClient = useContext(QueryClientContext)
  const chipRef = useRef<HTMLSpanElement>(null)
  const [hovered, setHovered] = useState(false)
  const [popoverCoords, setPopoverCoords] = useState<PopoverCoords | null>(null)
  const [failedThumbUrl, setFailedThumbUrl] = useState<string | null>(null)

  const explicitTitle = title?.trim()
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
  const thumbUrl = assetQuery.data?.thumb_url || resolveAssetMediaUrl(assetId, 'thumb256')
  const previewUrl = assetQuery.data?.preview_url || resolveAssetMediaUrl(assetId, 'preview1024')
  const thumbFailed = failedThumbUrl === thumbUrl
  const displayLabel =
    cleanTitle || (assetId.length > 16 ? `${assetId.slice(0, 12)}…` : assetId)

  const quickLookPopover =
    hovered && !thumbFailed && popoverCoords ? (
      <span
        role="tooltip"
        style={{ top: popoverCoords.top, left: popoverCoords.left }}
        className="weft-glass-float pointer-events-none fixed z-50 w-[188px] overflow-hidden rounded-[12px] border border-[var(--line-strong)] p-1.5"
      >
        <img
          src={previewUrl}
          alt={cleanTitle || assetId}
          className="aspect-[4/3] w-full rounded-[8px] bg-[var(--bg-canvas)] object-cover"
        />
        <span className="mt-1 block truncate px-1 text-center text-[11px] font-medium text-[var(--ink)]">
          {cleanTitle || displayLabel}
        </span>
        <span className="block truncate px-1 pb-0.5 text-center text-[10px] text-[var(--ink-3)]">
          {mbt('chip.quickLookHint')}
        </span>
      </span>
    ) : null

  return (
    <span
      ref={chipRef}
      className="relative inline-flex align-middle"
      onMouseEnter={() => {
        setPopoverCoords(computeQuickLookCoords(chipRef.current))
        setHovered(true)
      }}
      onMouseLeave={() => setHovered(false)}
    >
      <button
        type="button"
        data-testid={`weft-asset-chip-${assetId}`}
        title={cleanTitle || t('markdown.assetPreview')}
        onClick={(e) => {
          e.stopPropagation()
          onInspect?.(assetId)
        }}
        className={`mx-0.5 inline-flex items-center gap-1.5 rounded-[6px] border border-[var(--signal-border)] bg-[var(--signal-bg)] py-0.5 pl-1 pr-1.5 text-[11px] font-medium text-[var(--signal)] transition-all duration-150 hover:brightness-95 active:scale-[0.98] cursor-pointer ${
          cleanTitle ? 'font-sans' : 'font-mono'
        }`}
      >
        <span className="flex h-3.5 w-3.5 shrink-0 items-center justify-center overflow-hidden rounded-[3px] bg-[var(--bg-canvas)]">
          {!thumbFailed ? (
            <img
              src={thumbUrl}
              alt={cleanTitle || assetId}
              loading="lazy"
              onError={() => setFailedThumbUrl(thumbUrl)}
              className="h-full w-full object-cover"
            />
          ) : (
            <ImageIcon className="h-2.5 w-2.5 text-[var(--signal)]" />
          )}
        </span>
        <span className="max-w-[180px] truncate">{displayLabel}</span>
        <ExternalLink className="h-2.5 w-2.5 opacity-70" />
      </button>

      {quickLookPopover && typeof document !== 'undefined'
        ? createPortal(quickLookPopover, document.body)
        : quickLookPopover}
    </span>
  )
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
      className="weft-card-interactive group my-2.5 flex w-full items-center gap-3 rounded-[10px] bg-[var(--bg-surface)] p-2 text-left cursor-pointer"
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
        <span className="block truncate text-xs font-semibold text-[var(--ink)] group-hover:text-[var(--signal)]">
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
