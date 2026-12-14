import { useContext, useState } from 'react'
import { QueryClient, QueryClientContext, useQuery } from '@tanstack/react-query'
import { ExternalLink, Globe } from 'lucide-react'
import { getAsset, resolveAssetMediaUrl } from '../../api/endpoints/vault'
import { host as hostAdapter } from '../../host'
import { useI18n } from '../../i18n'
import { useDocsT } from '../../i18n/m18DocsCopy'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import type { AssetPreviewMeta } from './AssetRefChip'

const FALLBACK_QUERY_CLIENT = new QueryClient()

/** Deterministic warm hue per hostname so every domain keeps its own colour band. */
export function domainHue(host: string): number {
  let h = 0
  for (let i = 0; i < host.length; i += 1) h = (h * 31 + host.charCodeAt(i)) % 360
  return h
}

export function hostOf(url: string | undefined): string {
  if (!url) return ''
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url.replace(/^https?:\/\//, '').split('/')[0]
  }
}

interface BookmarkBlockProps {
  assetId: string
  title?: string
  meta?: AssetPreviewMeta
  onInspect?: (assetId: string) => void
}

/**
 * #30 magazine bookmark card for a clipped web page. Left: domain colour band + title + excerpt
 * + host. Right: lead image (or a domain monogram when none). Falls back to a gentle hint when
 * the referenced asset is not a web clip (M18 adds no link-unfurl endpoint).
 */
export function BookmarkBlock({ assetId, title, meta, onInspect }: BookmarkBlockProps) {
  const { t } = useI18n()
  const dt = useDocsT()
  const pushToast = useUIStore((s) => s.pushToast)
  const ctxQueryClient = useContext(QueryClientContext)
  const [failed, setFailed] = useState<string | null>(null)

  const assetQuery = useQuery(
    {
      queryKey: queryKeys.vaultAsset(assetId),
      queryFn: ({ signal }) => getAsset(assetId, signal),
      enabled: Boolean(ctxQueryClient) && !(meta?.title && meta.source_url),
      staleTime: 60_000,
      retry: false,
    },
    ctxQueryClient ?? FALLBACK_QUERY_CLIENT,
  )
  const asset = assetQuery.data
  const sourceUrl = meta?.source_url || asset?.source_url
  const sourceType = meta?.source_type || asset?.source_type
  const resolvedTitle = meta?.title?.trim() || title?.trim() || asset?.title?.trim() || assetId
  const excerpt = (meta?.excerpt || meta?.summary || asset?.excerpt || asset?.summary || '').trim()
  const host = hostOf(sourceUrl)
  const image = meta?.preview_url || asset?.preview_url || resolveAssetMediaUrl(assetId, 'preview1024')
  const imageFailed = failed === image
  const isWebClip = sourceType === 'web' || (sourceType === undefined && Boolean(sourceUrl))

  if (!isWebClip) {
    return (
      <p data-testid={`weft-bookmark-hint-${assetId}`} className="my-2 rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--bg-well)] px-3 py-2 text-[11px] leading-relaxed text-[var(--ink-2)]">
        <span className="font-medium text-[var(--ink)]">{dt('bookmarkLabel')} · </span>
        {dt('bookmarkClipHintShort')}
      </p>
    )
  }

  const hue = domainHue(host || resolvedTitle)
  const open = (e: React.MouseEvent) => {
    e.stopPropagation()
    if (sourceUrl) {
      void hostAdapter.openExternal(sourceUrl).catch(() => {
        pushToast({ tone: 'error', title: t('common.actionFailed') })
      })
    } else onInspect?.(assetId)
  }

  return (
    <div
      data-testid={`weft-bookmark-${assetId}`}
      className="weft-card-interactive group my-3 flex w-full overflow-hidden rounded-[var(--radius-card)] border border-[var(--line)] bg-[var(--bg-surface)] text-left"
    >
      <span aria-hidden="true" className="w-1 shrink-0" style={{ background: `hsl(${hue} 45% 52%)` }} />
      <div className="min-w-0 flex-1 px-4 py-3">
        <div className="flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-wide text-[var(--ink-3)]">
          <Globe className="h-3 w-3" />
          <span className="truncate">{host || t('media.interactive')}</span>
        </div>
        <div className="mt-1 line-clamp-2 text-[13px] font-semibold leading-snug text-[var(--ink)] group-hover:underline underline-offset-2">
          {resolvedTitle}
        </div>
        {excerpt ? (
          <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-[var(--ink-2)]">{excerpt}</p>
        ) : null}
        <div className="mt-2 flex items-center gap-2 text-[10px] text-[var(--ink-3)]">
          <span className="truncate font-mono">{sourceUrl?.replace(/^https?:\/\//, '')}</span>
          <button
            type="button"
            data-testid={`weft-bookmark-open-${assetId}`}
            aria-label={dt('bookmarkOpen')}
            onClick={open}
            className="inline-flex shrink-0 items-center gap-1 rounded-[var(--radius-chip)] border border-[var(--line)] bg-[var(--bg-canvas)] px-1.5 py-0.5 font-medium text-[var(--ink-2)] hover:border-[var(--line-strong)] hover:text-[var(--ink)] cursor-pointer"
          >
            <ExternalLink className="h-2.5 w-2.5" />
            <span>{dt('bookmarkOpen')}</span>
          </button>
        </div>
      </div>
      <div className="hidden w-40 shrink-0 sm:block">
        {!imageFailed ? (
          <img
            src={image}
            alt=""
            loading="lazy"
            onError={() => setFailed(image)}
            className="h-full w-full object-cover transition-transform duration-[var(--dur-popover)] group-hover:scale-[1.03] motion-reduce:transition-none"
          />
        ) : (
          <div className="flex h-full items-center justify-center text-xl font-semibold text-white/90" style={{ background: `hsl(${hue} 40% 48%)` }}>
            {resolvedTitle.slice(0, 1).toUpperCase()}
          </div>
        )}
      </div>
    </div>
  )
}
