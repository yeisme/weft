import { useMemo, useState } from 'react'
import {
  FileCode2,
  FileText,
  Film,
  Filter,
  GitMerge,
  Globe,
  Hash,
  Music,
  Pencil,
  Pin,
  Trash2,
} from 'lucide-react'
import type { TagPreviewAssetDTO, TagWithPreviewDTO } from '../../api/endpoints/tags'
import { resolveAssetMediaUrl } from '../../api/endpoints/vault'
import { Button } from '../../components/ui/Button'
import { useI18n } from '../../i18n'
import { useCraftT } from '../../i18n/craftCopy'

interface TagGalleryCardProps {
  tag: TagWithPreviewDTO
  groupName?: string
  groupColor?: string
  readOnly: boolean
  onFilter: () => void
  onTogglePin: () => Promise<void>
  onRename: (nextName: string) => Promise<void>
  onMerge: (targetName: string) => Promise<void>
  onDelete: () => Promise<void>
}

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
}: {
  asset: TagPreviewAssetDTO
  spanClass?: string
}) {
  const [imgFailed, setImgFailed] = useState(false)
  const isImage = asset.media_kind === 'image' && !imgFailed
  const thumbSrc = asset.thumb_url || resolveAssetMediaUrl(asset.id, 'thumb256')
  const code = isCodeLike(asset)

  if (isImage) {
    return (
      <div className={`relative overflow-hidden bg-[var(--bg-rail)] ${spanClass}`}>
        <img
          src={thumbSrc}
          alt={asset.title || asset.id}
          loading="lazy"
          onError={() => setImgFailed(true)}
          className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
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
      className={`flex flex-col justify-between overflow-hidden bg-[var(--bg-canvas)] p-2.5 ${spanClass}`}
    >
      <div className="flex items-center justify-between gap-1 text-[var(--ink-3)]">
        <Icon className="h-3.5 w-3.5 shrink-0 stroke-[1.5]" />
        <span className="truncate font-mono text-[9px] uppercase tracking-wider">
          {code ? 'code' : asset.media_kind || 'doc'}
        </span>
      </div>
      <div className="line-clamp-2 text-[11px] font-medium leading-snug text-[var(--ink-2)]">
        {asset.title || asset.id}
      </div>
    </div>
  )
}

export function TagGalleryCard({
  tag,
  groupName,
  groupColor,
  readOnly,
  onFilter,
  onTogglePin,
  onRename,
  onMerge,
  onDelete,
}: TagGalleryCardProps) {
  const { t } = useI18n()
  const { ct } = useCraftT()
  const [mode, setMode] = useState<'idle' | 'rename' | 'merge'>('idle')
  const [draft, setDraft] = useState('')

  const previews = useMemo(() => (tag.preview_assets ?? []).slice(0, 4), [tag.preview_assets])

  const palette = useMemo(() => {
    const colors: string[] = []
    const pushHex = (hex: string) => {
      if (hex && !colors.includes(hex) && colors.length < 5) colors.push(hex)
    }
    for (const hex of tag.palette ?? []) pushHex(hex)
    for (const asset of tag.preview_assets ?? []) {
      for (const hex of asset.palette ?? []) pushHex(hex)
    }
    return colors
  }, [tag.palette, tag.preview_assets])

  const hoverTitles = useMemo(() => {
    const titles = (tag.preview_assets ?? [])
      .map((a) => a.title?.trim())
      .filter((v): v is string => Boolean(v))
    const shown = titles.slice(0, 3)
    const extra = Math.max(0, tag.count - shown.length)
    return { shown, extra }
  }, [tag.count, tag.preview_assets])

  const submitRename = async () => {
    const clean = draft.trim().replace(/^#/, '')
    setMode('idle')
    if (clean && clean !== tag.key) await onRename(clean)
  }

  const submitMerge = async () => {
    const clean = draft.trim().replace(/^#/, '')
    setMode('idle')
    if (clean && clean !== tag.key) await onMerge(clean)
  }

  const collageClass =
    previews.length <= 1
      ? 'grid-cols-1 grid-rows-1'
      : previews.length === 2
        ? 'grid-cols-2 grid-rows-1'
        : 'grid-cols-2 grid-rows-2'

  return (
    <article
      data-testid={`tag-gallery-card-${tag.key}`}
      className="weft-card group flex flex-col overflow-hidden rounded-[8px] border border-[var(--line)] bg-[var(--bg-surface)] transition-colors hover:border-[var(--line-strong)]"
    >
      {/* Adaptive 1/2/3/4-Tile Visual Collage */}
      <div
        role="button"
        tabIndex={0}
        onClick={onFilter}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            onFilter()
          }
        }}
        aria-label={`${ct('tags.filterTag')}: #${tag.key}`}
        className="relative aspect-[16/10] w-full overflow-hidden bg-[var(--bg-rail)] cursor-pointer focus:outline-none"
      >
        {previews.length === 0 ? (
          <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 bg-[var(--bg-canvas)] px-4 text-center">
            <Hash className="h-5 w-5 stroke-[1.5] text-[var(--ink-3)]" />
            <span className="max-w-full truncate font-mono text-xs font-medium text-[var(--ink-2)]">
              #{tag.key}
            </span>
            <span className="text-[10px] text-[var(--ink-3)]">
              {ct('tags.assetsCount', { count: tag.count })}
            </span>
          </div>
        ) : (
          <div className={`grid h-full w-full gap-px bg-[var(--line)] ${collageClass}`}>
            {previews.map((asset, idx) => (
              <PreviewTile
                key={asset.id}
                asset={asset}
                spanClass={previews.length === 3 && idx === 0 ? 'row-span-2' : ''}
              />
            ))}
          </div>
        )}

        {/* Hover Preview Strip (extra asset titles) */}
        {hoverTitles.shown.length > 0 && (
          <div className="pointer-events-none absolute inset-x-0 bottom-0 translate-y-1 bg-black/72 px-2.5 py-1.5 text-[10px] text-white opacity-0 transition-all duration-150 group-hover:translate-y-0 group-hover:opacity-100">
            <div className="flex items-center justify-between gap-2">
              <span className="truncate">{hoverTitles.shown.join(' · ')}</span>
              {hoverTitles.extra > 0 && (
                <span className="shrink-0 font-mono tabular-nums text-white/75">
                  {ct('tags.moreAssets', { count: hoverTitles.extra })}
                </span>
              )}
            </div>
          </div>
        )}
      </div>

      {/* 3px Dominant Palette Strip */}
      {palette.length > 0 ? (
        <div
          aria-label={ct('tags.paletteLabel')}
          className="flex h-[3px] w-full overflow-hidden border-t border-[var(--line)]"
        >
          {palette.map((hex) => (
            <span key={hex} className="h-full flex-1" style={{ backgroundColor: hex }} />
          ))}
        </div>
      ) : (
        <div className="h-px w-full bg-[var(--line)]" />
      )}

      {/* Compact 2-Row Footer */}
      <div className="flex flex-col gap-1.5 px-3 py-2.5">
        {mode === 'rename' ? (
          <div className="flex items-center gap-1">
            <input
              autoFocus
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void submitRename()
                if (e.key === 'Escape') setMode('idle')
              }}
              className="h-6 min-w-0 flex-1 rounded-[4px] border border-[var(--line-strong)] bg-[var(--bg-canvas)] px-1.5 text-xs focus:outline-none"
            />
            <Button size="xs" variant="primary" onClick={() => void submitRename()}>
              {t('common.save')}
            </Button>
          </div>
        ) : mode === 'merge' ? (
          <div className="flex items-center gap-1">
            <input
              autoFocus
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void submitMerge()
                if (e.key === 'Escape') setMode('idle')
              }}
              placeholder={t('tags.mergeInto')}
              className="h-6 min-w-0 flex-1 rounded-[4px] border border-[var(--line-strong)] bg-[var(--bg-canvas)] px-1.5 text-xs focus:outline-none"
            />
            <Button size="xs" variant="primary" onClick={() => void submitMerge()}>
              {t('tags.merge')}
            </Button>
          </div>
        ) : (
          <>
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={onFilter}
                className="inline-flex min-w-0 items-center gap-1.5 text-left text-xs font-semibold text-[var(--ink)] hover:text-[var(--signal)] cursor-pointer"
              >
                {tag.pinned && <Pin className="h-3 w-3 shrink-0 text-[var(--star)]" />}
                <span className="truncate">#{tag.key}</span>
              </button>
              <span className="shrink-0 font-mono text-[11px] font-medium tabular-nums text-[var(--ink-2)]">
                {tag.count.toLocaleString()}
              </span>
            </div>

            <div className="flex items-center justify-between gap-2 text-[10px]">
              <span className="inline-flex min-w-0 items-center gap-1.5 text-[var(--ink-3)]">
                {groupColor && (
                  <span
                    className="h-1.5 w-1.5 shrink-0 rounded-full"
                    style={{ backgroundColor: groupColor }}
                  />
                )}
                <span className="truncate">
                  {groupName || ct('tags.assetsCount', { count: tag.count })}
                </span>
              </span>

              <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-within:opacity-100">
                <button
                  type="button"
                  title={ct('tags.filterTag')}
                  aria-label={ct('tags.filterTag')}
                  onClick={onFilter}
                  className="rounded-[4px] p-1 text-[var(--ink-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
                >
                  <Filter className="h-3 w-3" />
                </button>
                {!readOnly && (
                  <>
                    <button
                      type="button"
                      title={tag.pinned ? t('tags.unpin') : t('tags.pin')}
                      aria-label={tag.pinned ? t('tags.unpin') : t('tags.pin')}
                      onClick={() => void onTogglePin()}
                      className={`rounded-[4px] p-1 cursor-pointer ${
                        tag.pinned
                          ? 'text-[var(--star)] hover:bg-[var(--bg-hover)]'
                          : 'text-[var(--ink-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]'
                      }`}
                    >
                      <Pin className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      title={t('tags.rename')}
                      aria-label={t('tags.rename')}
                      onClick={() => {
                        setMode('rename')
                        setDraft(tag.key)
                      }}
                      className="rounded-[4px] p-1 text-[var(--ink-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
                    >
                      <Pencil className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      title={t('tags.merge')}
                      aria-label={t('tags.merge')}
                      onClick={() => {
                        setMode('merge')
                        setDraft('')
                      }}
                      className="rounded-[4px] p-1 text-[var(--ink-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
                    >
                      <GitMerge className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      title={t('common.delete')}
                      aria-label={t('common.delete')}
                      onClick={() => void onDelete()}
                      className="rounded-[4px] p-1 text-[var(--ink-3)] hover:bg-[var(--danger-bg)] hover:text-[var(--danger)] cursor-pointer"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </>
                )}
              </div>
            </div>
          </>
        )}
      </div>
    </article>
  )
}
