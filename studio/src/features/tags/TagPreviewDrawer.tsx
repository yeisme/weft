import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  ArrowUpRight,
  Code2,
  FileText,
  Film,
  GitMerge,
  Globe,
  Loader2,
  Maximize2,
  Music,
  Pencil,
  Pin,
  Star,
  Trash2,
  X,
} from 'lucide-react'
import type { TagWithPreviewDTO } from '../../api/endpoints/tags'
import { listAssets, resolveAssetMediaUrl } from '../../api/endpoints/vault'
import type { AssetDTO } from '../../api/types.gen'
import { Button } from '../../components/ui/Button'
import { useI18n } from '../../i18n'
import { localizeMediaBadge, useLibraryCraftT } from '../../i18n/libraryCraftCopy'
import { queryKeys } from '../../state/queryClient'
import { resolveAssetMediaKind } from '../vault/media/mediaKind'

export interface TagPreviewDrawerProps {
  tag: TagWithPreviewDTO
  groupName?: string
  groupColor?: string
  readOnly: boolean
  onClose: () => void
  onOpenLibrary: () => void
  onOpenAssetLightbox: (asset: AssetDTO) => void
  onTogglePin: () => Promise<void>
  onRename: (nextName: string) => Promise<void>
  onMerge: (targetName: string) => Promise<void>
  onDelete: () => Promise<void>
}

function DrawerAssetThumb({ asset }: { asset: AssetDTO }) {
  const { locale } = useLibraryCraftT()
  const [imgFailed, setImgFailed] = useState(false)
  const kind = resolveAssetMediaKind(asset)
  const isCode =
    kind === 'document' &&
    Boolean(asset.language) &&
    asset.language !== 'markdown' &&
    asset.language !== 'md' &&
    asset.language !== 'text'

  if ((kind === 'image' || kind === 'video') && !imgFailed) {
    return (
      <img
        src={asset.thumb_url || resolveAssetMediaUrl(asset.id, 'thumb256')}
        alt={asset.title || asset.id}
        loading="lazy"
        onError={() => setImgFailed(true)}
        className="h-full w-full object-cover"
      />
    )
  }

  const Icon =
    kind === 'audio'
      ? Music
      : kind === 'video'
        ? Film
        : kind === 'interactive'
          ? Globe
          : isCode
            ? Code2
            : FileText

  return (
    <div className="flex h-full w-full flex-col items-center justify-center gap-1 bg-[var(--bg-canvas)] px-1 text-center text-[var(--ink-3)]">
      <Icon className="h-3.5 w-3.5 stroke-[1.6]" />
      <span className="truncate text-[9.5px] font-medium text-[var(--ink-2)]">
        {localizeMediaBadge(locale, kind, isCode)}
      </span>
    </div>
  )
}

export function TagPreviewDrawer({
  tag,
  groupName,
  groupColor,
  readOnly,
  onClose,
  onOpenLibrary,
  onOpenAssetLightbox,
  onTogglePin,
  onRename,
  onMerge,
  onDelete,
}: TagPreviewDrawerProps) {
  const { t } = useI18n()
  const { lct } = useLibraryCraftT()
  const [mode, setMode] = useState<'idle' | 'rename' | 'merge'>('idle')
  const [draft, setDraft] = useState('')

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (mode !== 'idle') {
          setMode('idle')
        } else {
          onClose()
        }
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [mode, onClose])

  const queryParams = { q: `tag:${tag.key}`, limit: 24 }
  const assetsQuery = useQuery({
    queryKey: queryKeys.vaultAssets(queryParams),
    queryFn: ({ signal }) => listAssets(queryParams, signal),
  })

  const assets = assetsQuery.data?.items ?? []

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

  return (
    <>
      <button
        type="button"
        aria-label={lct('tags.drawerClose')}
        onClick={onClose}
        className="absolute inset-0 z-20 bg-black/12 backdrop-blur-[1px] cursor-default"
      />

      <aside
        data-testid="tag-preview-drawer"
        aria-label={`#${tag.key}`}
        className="weft-glass-float absolute inset-y-3 right-3 z-30 flex w-[410px] max-w-[calc(100%-24px)] flex-col overflow-hidden rounded-[18px]"
      >
        {/* Header */}
        <div className="shrink-0 border-b border-[var(--line)] px-4 pt-4 pb-3">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                {tag.pinned && <Pin className="h-3.5 w-3.5 shrink-0 text-[var(--star)]" />}
                <h2 className="truncate text-[15px] font-semibold tracking-tight text-[var(--ink)]">
                  #{tag.key}
                </h2>
                {groupName && (
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[var(--line)] bg-[var(--bg-surface)] px-2 py-0.5 text-[10px] text-[var(--ink-2)]">
                    {groupColor && (
                      <span
                        className="h-1.5 w-1.5 rounded-full"
                        style={{ backgroundColor: groupColor }}
                      />
                    )}
                    {groupName}
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-xs text-[var(--ink-2)]">
                {lct('tags.drawerSubtitle', { count: tag.count })}
              </p>
              {tag.count <= 1 && (
                <p className="mt-1 text-[11px] text-[var(--star)]">
                  {lct('tags.drawerOrphanNote')}
                </p>
              )}
            </div>

            <button
              type="button"
              data-testid="tag-drawer-close"
              aria-label={lct('tags.drawerClose')}
              onClick={onClose}
              className="rounded-full p-1.5 text-[var(--ink-3)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Primary Jump + Inline Governance Actions */}
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            <Button
              size="xs"
              variant="primary"
              data-testid="tag-drawer-open-library"
              onClick={onOpenLibrary}
            >
              <span>{lct('tags.openFullLibrary')}</span>
              <ArrowUpRight className="h-3 w-3" />
            </Button>

            {!readOnly && (
              <>
                <Button
                  size="xs"
                  variant="secondary"
                  data-testid="tag-drawer-pin"
                  onClick={() => void onTogglePin()}
                >
                  <Pin className={`h-3 w-3 ${tag.pinned ? 'text-[var(--star)]' : ''}`} />
                  <span>{tag.pinned ? t('tags.unpin') : t('tags.pin')}</span>
                </Button>
                <Button
                  size="xs"
                  variant="secondary"
                  data-testid="tag-drawer-rename-btn"
                  onClick={() => {
                    setMode('rename')
                    setDraft(tag.key)
                  }}
                >
                  <Pencil className="h-3 w-3" />
                  <span>{t('tags.rename')}</span>
                </Button>
                <Button
                  size="xs"
                  variant="secondary"
                  data-testid="tag-drawer-merge-btn"
                  onClick={() => {
                    setMode('merge')
                    setDraft('')
                  }}
                >
                  <GitMerge className="h-3 w-3" />
                  <span>{t('tags.merge')}</span>
                </Button>
                <button
                  type="button"
                  data-testid="tag-drawer-delete-btn"
                  title={t('common.delete')}
                  aria-label={t('common.delete')}
                  onClick={() => void onDelete()}
                  className="ml-auto rounded-[8px] p-1.5 text-[var(--ink-3)] transition-colors hover:bg-[var(--danger-bg)] hover:text-[var(--danger)] cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </>
            )}
          </div>

          {mode !== 'idle' && !readOnly && (
            <div className="mt-2.5 flex items-center gap-1.5">
              <input
                autoFocus
                data-testid={`tag-drawer-${mode}-input`}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    void (mode === 'rename' ? submitRename() : submitMerge())
                  }
                  if (e.key === 'Escape') setMode('idle')
                }}
                placeholder={
                  mode === 'rename'
                    ? lct('tags.drawerRenamePlaceholder')
                    : lct('tags.drawerMergePlaceholder')
                }
                className="h-7 min-w-0 flex-1 rounded-[8px] border border-[var(--line-strong)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--ink)] focus:outline-none"
              />
              <Button
                size="xs"
                variant="primary"
                data-testid={`tag-drawer-${mode}-submit`}
                onClick={() => void (mode === 'rename' ? submitRename() : submitMerge())}
              >
                {mode === 'rename' ? t('common.save') : t('tags.merge')}
              </Button>
              <Button size="xs" variant="ghost" onClick={() => setMode('idle')}>
                {t('common.cancel')}
              </Button>
            </div>
          )}
        </div>

        {/* Tagged Assets Preview List */}
        <div className="min-h-0 flex-1 overflow-y-auto px-4 pt-3 pb-24">
          {assetsQuery.isLoading ? (
            <div className="flex items-center justify-center gap-2 py-12 text-xs text-[var(--ink-3)]">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              <span>{lct('tags.drawerLoading')}</span>
            </div>
          ) : assets.length === 0 ? (
            <div className="py-12 text-center text-xs text-[var(--ink-3)]">
              {lct('tags.drawerEmpty')}
            </div>
          ) : (
            <div className="flex flex-col gap-2.5">
              {assets.map((asset) => {
                const snippet = asset.summary || asset.excerpt || asset.note || ''
                return (
                  <div
                    key={asset.id}
                    role="button"
                    tabIndex={0}
                    data-testid={`tag-drawer-asset-${asset.id}`}
                    onClick={() => onOpenAssetLightbox(asset)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault()
                        onOpenAssetLightbox(asset)
                      }
                    }}
                    className="group flex items-center gap-3 rounded-[12px] border border-[var(--line)] bg-[var(--bg-surface)]/92 p-2.5 text-left transition-all hover:border-[var(--line-strong)] hover:shadow-xs cursor-pointer"
                  >
                    <div className="h-14 w-16 shrink-0 overflow-hidden rounded-[9px] border border-[var(--line)] bg-[var(--bg-rail)]">
                      <DrawerAssetThumb asset={asset} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-xs font-semibold text-[var(--ink)]">
                          {asset.title || asset.id}
                        </span>
                        {asset.rating > 0 && (
                          <span className="inline-flex shrink-0 items-center gap-0.5 font-mono text-[10px] tabular-nums text-[var(--star)]">
                            <Star className="h-2.5 w-2.5 fill-current" />
                            {asset.rating}
                          </span>
                        )}
                      </div>
                      {snippet && (
                        <p className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-[var(--ink-2)]">
                          {snippet}
                        </p>
                      )}
                      <div className="mt-1 flex items-center justify-between text-[10px] text-[var(--ink-3)]">
                        <span>{t(`stage.${asset.stage}` as const)}</span>
                        <span className="inline-flex items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100 text-[var(--signal)]">
                          <Maximize2 className="h-2.5 w-2.5" />
                          <span>{lct('tags.openInLightbox')}</span>
                        </span>
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </aside>
    </>
  )
}
