import { useMemo, useState } from 'react'
import { Eye, Filter, GitMerge, Pencil, Pin, Trash2 } from 'lucide-react'
import type { TagWithPreviewDTO } from '../../api/endpoints/tags'
import { Button } from '../../components/ui/Button'
import { ContextMenu, useContextMenu, type ContextMenuItem } from '../../components/ui/ContextMenu'
import { useI18n } from '../../i18n'
import { useCraftT } from '../../i18n/craftCopy'
import { useLibraryCraftT } from '../../i18n/libraryCraftCopy'
import { useM13SpatialT } from '../../i18n/m13SpatialCopy'
import { TagCollagePreview } from './TagCollagePreview'

export const TAG_DRAG_MIME = 'application/x-weft-tag-key'

interface TagGalleryCardProps {
  tag: TagWithPreviewDTO
  groupName?: string
  groupColor?: string
  selected?: boolean
  draggingTagKey?: string | null
  readOnly: boolean
  onOpenPreview: () => void
  onFilter: () => void
  onTogglePin: () => Promise<void>
  onRename: (nextName: string) => Promise<void>
  onMerge: (targetName: string) => Promise<void>
  onDelete: () => Promise<void>
  onDragStartTag?: (tagKey: string) => void
  onDragEndTag?: () => void
  onDropMerge?: (sourceTagKey: string, targetTagKey: string) => Promise<void>
}

export function TagGalleryCard({
  tag,
  groupName,
  groupColor,
  selected = false,
  draggingTagKey = null,
  readOnly,
  onOpenPreview,
  onFilter,
  onTogglePin,
  onRename,
  onMerge,
  onDelete,
  onDragStartTag,
  onDragEndTag,
  onDropMerge,
}: TagGalleryCardProps) {
  const { t } = useI18n()
  const { ct } = useCraftT()
  const { lct } = useLibraryCraftT()
  const { st } = useM13SpatialT()
  const [mode, setMode] = useState<'idle' | 'rename' | 'merge'>('idle')
  const [draft, setDraft] = useState('')
  const [isDropTarget, setIsDropTarget] = useState(false)
  const ctxMenu = useContextMenu()

  const contextItems = useMemo<ContextMenuItem[]>(() => {
    const items: ContextMenuItem[] = [
      {
        id: 'preview',
        label: st('ctx.previewTag'),
        icon: <Eye className="h-3.5 w-3.5" />,
        onSelect: onOpenPreview,
      },
      {
        id: 'filter',
        label: st('ctx.filterLibraryByTag'),
        icon: <Filter className="h-3.5 w-3.5" />,
        onSelect: onFilter,
      },
    ]
    if (!readOnly) {
      items.push(
        { id: 'div-1', divider: true },
        {
          id: 'pin',
          label: tag.pinned ? st('ctx.unpinTag') : st('ctx.pinTag'),
          icon: <Pin className="h-3.5 w-3.5" />,
          onSelect: () => void onTogglePin(),
        },
        {
          id: 'rename',
          label: st('ctx.renameTag'),
          icon: <Pencil className="h-3.5 w-3.5" />,
          onSelect: () => {
            setMode('rename')
            setDraft(tag.key)
          },
        },
        {
          id: 'merge',
          label: st('ctx.mergeTag'),
          icon: <GitMerge className="h-3.5 w-3.5" />,
          onSelect: () => {
            setMode('merge')
            setDraft('')
          },
        },
        { id: 'div-2', divider: true },
        {
          id: 'delete',
          label: st('ctx.deleteTag'),
          icon: <Trash2 className="h-3.5 w-3.5" />,
          danger: true,
          onSelect: () => void onDelete(),
        },
      )
    }
    return items
  }, [onDelete, onFilter, onOpenPreview, onTogglePin, readOnly, st, tag.key, tag.pinned])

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

  const canAcceptDrop = (e: React.DragEvent): boolean => {
    if (readOnly || !onDropMerge) return false
    if (draggingTagKey && draggingTagKey === tag.key) return false
    const types = Array.from(e.dataTransfer?.types ?? [])
    return Boolean(draggingTagKey) || types.includes(TAG_DRAG_MIME)
  }

  return (
    <article
      draggable={!readOnly && mode === 'idle'}
      onDragStart={(e) => {
        if (readOnly || mode !== 'idle') return
        e.dataTransfer.setData(TAG_DRAG_MIME, tag.key)
        e.dataTransfer.setData('text/plain', `#${tag.key}`)
        e.dataTransfer.effectAllowed = 'move'
        onDragStartTag?.(tag.key)
      }}
      onDragEnd={() => {
        setIsDropTarget(false)
        onDragEndTag?.()
      }}
      onDragOver={(e) => {
        if (!canAcceptDrop(e)) return
        e.preventDefault()
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'move'
        if (!isDropTarget) setIsDropTarget(true)
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setIsDropTarget(false)
        }
      }}
      onDrop={(e) => {
        setIsDropTarget(false)
        if (readOnly || !onDropMerge) return
        e.preventDefault()
        const sourceKey = e.dataTransfer?.getData(TAG_DRAG_MIME) || draggingTagKey || ''
        onDragEndTag?.()
        if (sourceKey && sourceKey !== tag.key) {
          void onDropMerge(sourceKey, tag.key)
        }
      }}
      data-testid={`tag-gallery-card-${tag.key}`}
      data-selected={selected ? 'true' : undefined}
      onContextMenu={(e) => ctxMenu.openMenu(e)}
      className={`weft-card-interactive group relative flex flex-col overflow-hidden rounded-[14px] bg-[var(--bg-surface)] ${
        selected ? 'ring-2 ring-[var(--signal)] ring-offset-1 ring-offset-[var(--bg-canvas)]' : ''
      }`}
    >
      <TagCollagePreview
        tagKey={tag.key}
        count={tag.count}
        previews={previews}
        palette={palette}
        hoverTitles={hoverTitles}
        onOpenPreview={onOpenPreview}
      />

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
              className="h-6 min-w-0 flex-1 rounded-[6px] border border-[var(--line-strong)] bg-[var(--bg-canvas)] px-2 text-xs focus:outline-none"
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
              className="h-6 min-w-0 flex-1 rounded-[6px] border border-[var(--line-strong)] bg-[var(--bg-canvas)] px-2 text-xs focus:outline-none"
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
                onClick={onOpenPreview}
                className="inline-flex min-w-0 items-center gap-1.5 text-left text-xs font-semibold text-[var(--ink)] hover:text-[var(--signal)] cursor-pointer"
              >
                {tag.pinned && <Pin className="h-3 w-3 shrink-0 text-[var(--star)]" />}
                <span className="truncate">#{tag.key}</span>
              </button>
              <span className="flex shrink-0 items-center gap-1.5">
                {tag.count <= 1 && (
                  <span className="rounded-full border border-[var(--line)] bg-[var(--bg-well)] px-1.5 py-px text-[9.5px] text-[var(--ink-3)]">
                    {lct('tags.orphanBadge')}
                  </span>
                )}
                <span className="font-mono text-[11px] font-medium tabular-nums text-[var(--ink-2)]">
                  {tag.count.toLocaleString()}
                </span>
              </span>
            </div>

            <div className="relative flex min-h-[20px] items-center text-[10px]">
              <span className="inline-flex min-w-0 flex-1 items-center gap-1.5 text-[var(--ink-3)]">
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

              <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center gap-0.5 rounded-[7px] bg-[var(--bg-surface)]/95 pl-2 opacity-0 backdrop-blur-xs transition-opacity duration-150 group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100">
                <button
                  type="button"
                  title={ct('tags.filterTag')}
                  aria-label={ct('tags.filterTag')}
                  onClick={(e) => {
                    e.stopPropagation()
                    onFilter()
                  }}
                  className="rounded-[6px] p-1 text-[var(--ink-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
                >
                  <Filter className="h-3 w-3" />
                </button>
                {!readOnly && (
                  <>
                    <button
                      type="button"
                      title={tag.pinned ? t('tags.unpin') : t('tags.pin')}
                      aria-label={tag.pinned ? t('tags.unpin') : t('tags.pin')}
                      onClick={(e) => {
                        e.stopPropagation()
                        void onTogglePin()
                      }}
                      className={`rounded-[6px] p-1 cursor-pointer ${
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
                      onClick={(e) => {
                        e.stopPropagation()
                        setMode('rename')
                        setDraft(tag.key)
                      }}
                      className="rounded-[6px] p-1 text-[var(--ink-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
                    >
                      <Pencil className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      title={t('tags.merge')}
                      aria-label={t('tags.merge')}
                      onClick={(e) => {
                        e.stopPropagation()
                        setMode('merge')
                        setDraft('')
                      }}
                      className="rounded-[6px] p-1 text-[var(--ink-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
                    >
                      <GitMerge className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      title={t('common.delete')}
                      aria-label={t('common.delete')}
                      onClick={(e) => {
                        e.stopPropagation()
                        void onDelete()
                      }}
                      className="rounded-[6px] p-1 text-[var(--ink-3)] hover:bg-[var(--danger-bg)] hover:text-[var(--danger)] cursor-pointer"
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

      {/* Drag-to-Merge Dashed Highlight Overlay */}
      {isDropTarget && (
        <div
          data-testid={`tag-drop-overlay-${tag.key}`}
          className="pointer-events-none absolute inset-0 z-20 flex flex-col items-center justify-center gap-1.5 rounded-[14px] border-2 border-dashed border-[var(--signal)] bg-[var(--signal-bg)]/92 px-3 text-center backdrop-blur-xs"
        >
          <GitMerge className="h-5 w-5 text-[var(--signal)]" />
          <span className="rounded-full bg-[var(--bg-surface)]/95 px-2.5 py-1 text-xs font-semibold text-[var(--signal)] shadow-xs">
            {lct('tags.dragMergeOverlay', { target: tag.key })}
          </span>
        </div>
      )}

      <ContextMenu
        open={ctxMenu.menu.open}
        x={ctxMenu.menu.x}
        y={ctxMenu.menu.y}
        items={contextItems}
        onClose={ctxMenu.closeMenu}
        ariaLabel={st('ctx.menuAria')}
        testId={`tag-context-menu-${tag.key}`}
      />
    </article>
  )
}
