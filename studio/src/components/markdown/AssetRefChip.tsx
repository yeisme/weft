import { useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useInRouterContext, useNavigate } from 'react-router-dom'
import { FileText, Film, Globe, Image as ImageIcon, Music, type LucideIcon } from 'lucide-react'
import { formatTagLabel, resolveAssetMediaUrl } from '../../api/endpoints/vault'
import { buildLibraryUrl } from '../../app/router'
import { useI18n } from '../../i18n'
import { useEmbedsT } from '../../i18n/m19EmbedsCopy'
import { HoverDwellRing } from '../ui/DwellRing'
import './embeds.css'
import './peek.css'
import { AssetPreviewPopover, ASSET_PREVIEW_HEIGHT, ASSET_PREVIEW_WIDTH } from './AssetPreviewPopover'
import { HOVER_PREVIEW_DELAY_MS, useHoverPreview } from './useHoverPreview'
import { useHandedOut, useNamedAsset } from './useNamedAsset'
import { pictureUrl } from '../../features/vault/media/mediaKind'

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
  width?: number
  height?: number
  duration_ms?: number
}

const SIGNS: Record<string, LucideIcon> = { image: ImageIcon, audio: Music, video: Film, interactive: Globe, document: FileText }
const shortId = (id: string) => (id.length > 16 ? `${id.slice(0, 12)}…` : id)

interface AssetRefChipProps {
  assetId: string
  title?: string
  meta?: AssetPreviewMeta
  onInspect?: (assetId: string) => void
}

/** An asset named in a sentence: a word of it, with a look at the thing when the pointer rests there. */
function AssetRefChipInner({
  assetId,
  title,
  meta,
  onInspect,
}: AssetRefChipProps) {
  const { t } = useI18n()
  const chipRef = useRef<HTMLSpanElement>(null)
  const [failedThumbUrl, setFailedThumbUrl] = useState<string | null>(null)

  const explicitTitle = title?.trim() || meta?.title?.trim()
  const { data: asset } = useNamedAsset(assetId, !explicitTitle)
  const cleanTitle = explicitTitle || asset?.title?.trim()
  const thumbUrl = meta?.thumb_url || pictureUrl(asset)
  const showImageThumb = thumbUrl && failedThumbUrl !== thumbUrl
  const displayLabel = cleanTitle || shortId(assetId)
  const KindIcon = SIGNS[meta?.media_kind || asset?.blob?.media_kind || 'image'] ?? FileText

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
        className="weft-mention"
      >
        {showImageThumb ? <img src={thumbUrl} alt="" loading="lazy" onError={() => setFailedThumbUrl(thumbUrl)} /> : <KindIcon strokeWidth={1.9} aria-hidden="true" />}
        <span>{displayLabel}</span>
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
  // Whoever was handed this page sees what the thing looks like, but the library it lies in is not theirs to go to.
  const handedOut = useHandedOut()
  return inRouter && !handedOut ? <RouterAssetRefChip {...props} /> : <AssetRefChipInner {...props} />
}

interface AssetPreviewCardProps {
  assetId: string
  title?: string
  meta?: AssetPreviewMeta
  onInspect?: (assetId: string) => void
}

/** An asset on a line of its own. A picture is the picture; anything that has no looks here is one line with its name. */
export function AssetPreviewCard({ assetId, title, meta, onInspect }: AssetPreviewCardProps) {
  const { t } = useI18n()
  const et = useEmbedsT()
  const handedOut = useHandedOut()
  const [failed, setFailed] = useState<string | null>(null)

  const explicitTitle = meta?.title?.trim() || title?.trim()
  const { data: asset } = useNamedAsset(assetId, !explicitTitle || !meta?.media_kind)
  const name = explicitTitle || asset?.title?.trim() || shortId(assetId)
  const kind = meta?.media_kind || asset?.blob?.media_kind
  const tags = (meta?.tags ?? asset?.tags?.map(formatTagLabel) ?? []).slice(0, 3).map((tag) => `#${tag}`).join('  ')
  const testId = `weft-asset-card-${assetId}`

  if (kind === 'image') {
    const url = meta?.preview_url || pictureUrl(asset, 'preview1024') || resolveAssetMediaUrl(assetId, 'preview1024')
    if (failed !== url) {
      return (
        <Lying testId={testId} className="weft-picture" onOpen={onInspect && (() => onInspect(assetId))}>
          <span className="weft-picture-face">
            <img src={url} alt="" width={meta?.width ?? asset?.blob?.width} height={meta?.height ?? asset?.blob?.height} loading="lazy" decoding="async" onError={() => setFailed(url)} />
          </span>
          <span className="weft-embed-line"><span className="weft-embed-name">{name}</span>{tags && <span className="weft-embed-aside">{tags}</span>}</span>
        </Lying>
      )
    }
  }

  const Sign = SIGNS[kind ?? ''] ?? FileText
  const thumb = kind === 'image' ? undefined : meta?.thumb_url || pictureUrl(asset)
  const kindLabel = kind && kind in SIGNS ? t(`media.${kind}` as 'media.image') : ''
  const silent = handedOut && (kind === 'audio' || kind === 'video') ? et('handed.noPlay') : ''
  return (
    <Lying testId={testId} className="weft-embed-row weft-file" onOpen={onInspect && (() => onInspect(assetId))}>
      <span className="weft-file-sign">
        {thumb && failed !== thumb ? <img src={thumb} alt="" loading="lazy" onError={() => setFailed(thumb)} /> : <Sign size={18} strokeWidth={1.7} aria-hidden="true" />}
      </span>
      <span className="weft-file-words">
        <span className="weft-embed-name">{name}</span>
        {(kindLabel || tags) && <span>{[kindLabel, silent, tags].filter(Boolean).join(' · ')}</span>}
      </span>
    </Lying>
  )
}

/** The whole of it opens the asset, where there is somewhere to open it. */
function Lying({ testId, className, onOpen, children }: { testId: string; className: string; onOpen?: () => void; children: ReactNode }) {
  if (!onOpen) return <div data-testid={testId} className={`weft-embed ${className}`}>{children}</div>
  return <button type="button" data-testid={testId} className={`weft-embed ${className}`} onClick={(e) => { e.stopPropagation(); onOpen() }}>{children}</button>
}
