import { useState } from 'react'
import { FileCode2, FileText, Film, Globe, Hash, Music } from 'lucide-react'
import type { TagPreviewAssetDTO } from '../../api/endpoints/tags'
import { resolveAssetMediaUrl } from '../../api/endpoints/vault'
import { useCraftT } from '../../i18n/craftCopy'
import { localizeMediaBadge, useLibraryCraftT } from '../../i18n/libraryCraftCopy'

function isCodeLike(asset: TagPreviewAssetDTO): boolean {
  const mime = (asset.mime_type ?? '').toLowerCase()
  const title = asset.title.toLowerCase()
  return (
    mime.includes('json') ||
    mime.includes('javascript') ||
    mime.includes('typescript') ||
    mime.includes('x-go') ||
    /\.(ts|tsx|js|go|py|rs|css|json|yaml|yml|sh|sql)$/.test(title)
  )
}

function PreviewTile({
  asset,
  spanClass = '',
  compact = false,
}: {
  asset: TagPreviewAssetDTO
  spanClass?: string
  compact?: boolean
}) {
  const { locale } = useLibraryCraftT()
  const [imgFailed, setImgFailed] = useState(false)
  const isImage = asset.media_kind === 'image' && !imgFailed
  const thumbSrc = asset.thumb_url || resolveAssetMediaUrl(asset.id, 'thumb256')
  const code = isCodeLike(asset)

  if (isImage) {
    return (
      <div className={`relative overflow-hidden bg-[var(--bg-rail)] ${spanClass}`}>
        <img
          src={thumbSrc}
          alt=""
          loading="lazy"
          onError={() => setImgFailed(true)}
          className="h-full w-full object-cover transition-transform duration-[var(--dur-drawer)] ease-[var(--ease-spring)] group-hover:scale-[1.03] motion-reduce:transition-none"
        />
      </div>
    )
  }

  const Icon =
    asset.media_kind === 'audio'
      ? Music
      : asset.media_kind === 'video'
        ? Film
        : asset.media_kind === 'interactive'
          ? Globe
          : code
            ? FileCode2
            : FileText

  return (
    <div
      className={`flex flex-col justify-between overflow-hidden bg-[var(--bg-canvas)] ${
        compact ? 'gap-1 p-2' : 'gap-1.5 p-3'
      } ${spanClass}`}
    >
      <div className="flex items-center justify-between gap-1 text-[var(--ink-3)]">
        <Icon className={`${compact ? 'h-3 w-3' : 'h-3.5 w-3.5'} shrink-0 stroke-[1.5]`} />
        <span
          data-testid={`tag-preview-kind-${asset.id}`}
          className={`truncate rounded-full border border-[var(--line)] bg-[var(--bg-surface)]/85 px-1.5 font-medium text-[var(--ink-2)] backdrop-blur-sm ${
            compact ? 'py-0 text-[9px] leading-tight' : 'py-px text-[9.5px]'
          }`}
        >
          {localizeMediaBadge(locale, asset.media_kind, code)}
        </span>
      </div>
      <div
        className={`font-medium text-[var(--ink-2)] ${
          compact ? 'line-clamp-1 text-[10px] leading-tight' : 'line-clamp-2 text-[11px] leading-snug'
        }`}
      >
        {asset.title || asset.id}
      </div>
    </div>
  )
}

export interface TagCollagePreviewProps {
  tagKey: string
  count: number
  previews: TagPreviewAssetDTO[]
  palette: string[]
  hoverTitles: { shown: string[]; extra: number }
  onOpenPreview: () => void
}

/**
 * 2x2 cover collage. Tiles are borderless and gapless so the four previews read
 * as one composition; the only divider is the 3px palette strip underneath,
 * which doubles as the tag's colour signature.
 */
export function TagCollagePreview({
  tagKey,
  count,
  previews,
  palette,
  hoverTitles,
  onOpenPreview,
}: TagCollagePreviewProps) {
  const { ct } = useCraftT()
  const { lct } = useLibraryCraftT()

  const collageClass =
    previews.length <= 1
      ? 'grid-cols-1 grid-rows-1'
      : previews.length === 2
        ? 'grid-cols-2 grid-rows-1'
        : 'grid-cols-2 grid-rows-2'

  return (
    <>
      <div
        role="button"
        tabIndex={0}
        onClick={onOpenPreview}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            onOpenPreview()
          }
        }}
        aria-label={`${lct('tags.openPreview')}: #${tagKey}`}
        className="relative aspect-[16/10] w-full overflow-hidden bg-[var(--bg-rail)] cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--focus-ring)]"
      >
        {previews.length === 0 ? (
          <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 bg-[var(--bg-canvas)] px-4 text-center">
            <Hash className="h-5 w-5 stroke-[1.5] text-[var(--ink-3)]" />
            <span className="max-w-full truncate font-mono text-xs font-medium text-[var(--ink-2)]">
              #{tagKey}
            </span>
            <span className="text-[10px] text-[var(--ink-3)]">
              {ct('tags.assetsCount', { count })}
            </span>
          </div>
        ) : (
          <div data-testid={`tag-collage-${tagKey}`} className={`grid h-full w-full ${collageClass}`}>
            {previews.map((asset, idx) => (
              <PreviewTile
                key={asset.id}
                asset={asset}
                spanClass={previews.length === 3 && idx === 0 ? 'row-span-2' : ''}
                compact={previews.length >= 4 || (previews.length === 3 && idx > 0)}
              />
            ))}
          </div>
        )}

        {hoverTitles.shown.length > 0 && (
          <div className="pointer-events-none absolute inset-x-0 bottom-0 translate-y-1 bg-gradient-to-t from-black/75 via-black/60 to-transparent px-3 pt-5 pb-2 text-[10.5px] text-white opacity-0 backdrop-blur-sm transition-[opacity,transform] duration-[var(--dur-popover)] ease-out group-hover:translate-y-0 group-hover:opacity-100 motion-reduce:transition-none">
            <div className="flex items-center justify-between gap-2">
              <span className="truncate">{hoverTitles.shown.join(' · ')}</span>
              {hoverTitles.extra > 0 && (
                <span className="shrink-0 font-mono tabular-nums text-white/80">
                  {ct('tags.moreAssets', { count: hoverTitles.extra })}
                </span>
              )}
            </div>
          </div>
        )}
      </div>

      {palette.length > 0 ? (
        <div
          role="img"
          aria-label={ct('tags.paletteLabel')}
          className="flex h-[3px] w-full overflow-hidden"
        >
          {palette.map((hex) => (
            <span key={hex} className="h-full flex-1" style={{ backgroundColor: hex }} />
          ))}
        </div>
      ) : (
        <div className="h-[3px] w-full bg-[var(--line)]" />
      )}
    </>
  )
}
