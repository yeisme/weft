import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { LayoutGrid, List, Sparkles } from 'lucide-react'
import {
  createTagGroup,
  deleteTag,
  deleteTagGroup,
  listTags,
  mergeTags,
  renameTag,
  updateTagMeta,
} from '../../api/endpoints/tags'
import { buildLibraryUrl } from '../../app/router'
import { Button } from '../../components/ui/Button'
import { PageFrame } from '../../components/ui/PageFrame'
import { SegmentedPill } from '../../components/ui/SegmentedPill'
import { useI18n } from '../../i18n'
import { useCraftT } from '../../i18n/craftCopy'
import { useLibraryCraftT } from '../../i18n/libraryCraftCopy'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { emitWeftUndo } from '../vault/undoEvent'
import { TagGalleryCard } from './TagGalleryCard'
import { TagPreviewDrawer } from './TagPreviewDrawer'
import { TagRow } from './TagRow'
import { TagsToolbar, type TagsSortMode } from './TagsToolbar'

type TagsViewMode = 'gallery' | 'table'

export function TagsPage() {
  const { t } = useI18n()
  const { ct } = useCraftT()
  const { lct } = useLibraryCraftT()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const daemonReadonly = useUIStore((s) => s.daemonReadonly)
  const setUndoBanner = useUIStore((s) => s.setUndoBanner)
  const setInspectorTab = useUIStore((s) => s.setInspectorTab)
  const setSelectedAssetId = useUIStore((s) => s.setSelectedAssetId)
  const pushToast = useUIStore((s) => s.pushToast)

  const [viewMode, setViewMode] = useState<TagsViewMode>('gallery')
  const [sortBy, setSortBy] = useState<TagsSortMode>('usage')
  const [filter, setFilter] = useState('')
  const [activeGroup, setActiveGroup] = useState<string>('all')
  const [previewTagKey, setPreviewTagKey] = useState<string | null>(null)
  const [draggingTagKey, setDraggingTagKey] = useState<string | null>(null)

  const tagsQuery = useQuery({
    queryKey: queryKeys.tags,
    queryFn: ({ signal }) => listTags(signal),
  })

  const items = useMemo(() => tagsQuery.data?.items ?? [], [tagsQuery.data?.items])
  const groups = useMemo(() => tagsQuery.data?.groups ?? [], [tagsQuery.data?.groups])
  const untaggedCount = tagsQuery.data?.untagged_count ?? 0

  const pinnedCount = useMemo(() => items.filter((item) => item.pinned).length, [items])
  const orphanCount = useMemo(() => items.filter((item) => item.count <= 1).length, [items])

  const groupMap = useMemo(() => {
    const map = new Map<string, { name: string; color: string }>()
    for (const g of groups) map.set(g.id, { name: g.name, color: g.color })
    return map
  }, [groups])

  const filtered = useMemo(() => {
    const q = filter.trim().toLowerCase()
    const list = items.filter((item) => {
      if (activeGroup === 'pinned' && !item.pinned) return false
      if (activeGroup === 'orphans' && item.count > 1) return false
      if (
        activeGroup !== 'all' &&
        activeGroup !== 'pinned' &&
        activeGroup !== 'orphans' &&
        item.group_id !== activeGroup
      ) {
        return false
      }
      return !q || item.key.toLowerCase().includes(q) || item.value.toLowerCase().includes(q)
    })
    return [...list].sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1
      if (sortBy === 'name') return a.key.localeCompare(b.key)
      if (b.count !== a.count) return b.count - a.count
      return a.key.localeCompare(b.key)
    })
  }, [activeGroup, filter, items, sortBy])

  const urlTagParam = searchParams.get('tag')?.trim() || null

  const previewTag = useMemo(() => {
    const target = previewTagKey ?? urlTagParam
    if (!target) return null
    const lower = target.toLowerCase()
    const stripped = lower.startsWith('tag:') ? lower.slice(4) : lower
    return (
      items.find(
        (item) =>
          item.key === target ||
          item.key.toLowerCase() === lower ||
          item.value.toLowerCase() === stripped,
      ) ?? null
    )
  }, [items, previewTagKey, urlTagParam])

  const activePreviewKey = previewTag?.key ?? previewTagKey

  const closePreviewDrawer = () => {
    setPreviewTagKey(null)
    if (searchParams.has('tag')) {
      const next = new URLSearchParams(searchParams)
      next.delete('tag')
      setSearchParams(next, { replace: true })
    }
  }

  const groupOptions = useMemo(
    () => [
      { value: '', label: t('common.none') },
      ...groups.map((g) => ({ value: g.id, label: g.name })),
    ],
    [groups, t],
  )

  const sortOptions = useMemo(
    () => [
      { value: 'usage', label: ct('tags.sortUsage') },
      { value: 'name', label: ct('tags.sortName') },
    ],
    [ct],
  )

  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: queryKeys.tags })
    void qc.invalidateQueries({ queryKey: queryKeys.vaultFacets })
    void qc.invalidateQueries({ queryKey: queryKeys.vaultAssetsAll })
  }

  const handleCreateGroup = async (name: string, color: string) => {
    try {
      await createTagGroup({ name, color })
      invalidate()
    } catch (err) {
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
    }
  }

  const handleDeleteGroup = async (groupId: string) => {
    await deleteTagGroup(groupId)
    setActiveGroup('all')
    invalidate()
  }

  const handleDragMerge = async (sourceKey: string, targetKey: string) => {
    if (daemonReadonly || !sourceKey || !targetKey || sourceKey === targetKey) return
    try {
      const res = await mergeTags([sourceKey], targetKey)
      invalidate()
      if (previewTagKey === sourceKey) setPreviewTagKey(targetKey)
      pushToast({ tone: 'success', title: t('tags.mergedToast', { count: res.affected }) })
      if (res.change_id) {
        setUndoBanner({ changeId: res.change_id, summary: `#${sourceKey} ⇒ #${targetKey}` })
      }
    } catch (err) {
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
    }
  }

  const makeTagHandlers = (tagKey: string, pinned?: boolean) => ({
    onOpenPreview: () => setPreviewTagKey(tagKey),
    onFilter: () => navigate(buildLibraryUrl({ q: `tag:${tagKey}` })),
    onChangeGroup: async (groupId: string) => {
      await updateTagMeta(tagKey, { group_id: groupId })
      invalidate()
    },
    onTogglePin: async () => {
      const nextPinned = !pinned
      await updateTagMeta(tagKey, { pinned: nextPinned })
      invalidate()
      emitWeftUndo({
        label: `#${tagKey}`,
        undo: async () => {
          await updateTagMeta(tagKey, { pinned: Boolean(pinned) })
          invalidate()
        },
        redo: async () => {
          await updateTagMeta(tagKey, { pinned: nextPinned })
          invalidate()
        },
      })
    },
    onRename: async (nextName: string) => {
      const res = await renameTag(tagKey, nextName)
      invalidate()
      if (previewTagKey === tagKey) setPreviewTagKey(nextName)
      pushToast({ tone: 'success', title: t('tags.renamedToast', { count: res.affected }) })
      if (res.change_id) setUndoBanner({ changeId: res.change_id, summary: `${tagKey} → ${nextName}` })
    },
    onMerge: async (targetName: string) => {
      const res = await mergeTags([tagKey], targetName)
      invalidate()
      if (previewTagKey === tagKey) setPreviewTagKey(targetName)
      pushToast({ tone: 'success', title: t('tags.mergedToast', { count: res.affected }) })
      if (res.change_id) setUndoBanner({ changeId: res.change_id, summary: `${tagKey} ⇒ ${targetName}` })
    },
    onDelete: async () => {
      const res = await deleteTag(tagKey)
      invalidate()
      if (previewTagKey === tagKey) setPreviewTagKey(null)
      pushToast({ tone: 'success', title: t('tags.deletedToast', { count: res.affected }) })
      if (res.change_id) setUndoBanner({ changeId: res.change_id, summary: `-#${tagKey}` })
    },
  })

  return (
    <div className="relative h-full min-h-0">
      <PageFrame
        testId="tags-page"
        title={t('tags.title')}
        subtitle={t('tags.subtitle')}
        bottomClearance
        actions={
          <>
            <SegmentedPill<TagsViewMode>
              value={viewMode}
              onChange={setViewMode}
              size="xs"
              ariaLabel={lct('tags.viewToggleAria')}
              options={[
                {
                  value: 'gallery',
                  label: ct('tags.viewGallery'),
                  icon: <LayoutGrid className="h-3 w-3" />,
                  testId: 'tags-view-gallery',
                },
                {
                  value: 'table',
                  label: ct('tags.viewTable'),
                  icon: <List className="h-3 w-3" />,
                  testId: 'tags-view-table',
                },
              ]}
            />

            <button
              type="button"
              onClick={() => navigate(buildLibraryUrl({ q: '-has:tag' }))}
              className="inline-flex h-7 items-center gap-1.5 rounded-[9px] border border-[var(--line)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--ink-2)] transition-colors hover:border-[var(--line-strong)] hover:text-[var(--ink)] cursor-pointer"
            >
              <span>{t('tags.untagged')}</span>
              <span className="font-mono text-[11px] tabular-nums text-[var(--ink)]">
                {untaggedCount}
              </span>
            </button>

            {!daemonReadonly && (
              <Button
                size="sm"
                variant="primary"
                onClick={() => {
                  setInspectorTab('ai')
                  navigate(buildLibraryUrl({ q: '-has:tag' }))
                }}
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>{t('tags.autoTagUntagged')}</span>
              </Button>
            )}
          </>
        }
        toolbar={
          <TagsToolbar
            totalCount={items.length}
            pinnedCount={pinnedCount}
            orphanCount={orphanCount}
            groups={groups}
            activeGroup={activeGroup}
            sortBy={sortBy}
            sortOptions={sortOptions}
            filter={filter}
            readOnly={daemonReadonly}
            onSelectGroup={setActiveGroup}
            onCreateGroup={handleCreateGroup}
            onDeleteGroup={handleDeleteGroup}
            onChangeSort={setSortBy}
            onChangeFilter={setFilter}
          />
        }
      >
        {filtered.length === 0 ? (
          <div className="py-12 text-center text-xs text-[var(--ink-3)]">{t('tags.empty')}</div>
        ) : viewMode === 'gallery' ? (
          <div
            data-testid="tags-gallery-grid"
            className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
          >
            {filtered.map((tag) => {
              const grp = tag.group_id ? groupMap.get(tag.group_id) : undefined
              const handlers = makeTagHandlers(tag.key, tag.pinned)
              return (
                <TagGalleryCard
                  key={tag.key}
                  tag={tag}
                  groupName={grp?.name}
                  groupColor={grp?.color}
                  selected={activePreviewKey === tag.key}
                  draggingTagKey={draggingTagKey}
                  readOnly={daemonReadonly}
                  onOpenPreview={handlers.onOpenPreview}
                  onFilter={handlers.onFilter}
                  onTogglePin={handlers.onTogglePin}
                  onRename={handlers.onRename}
                  onMerge={handlers.onMerge}
                  onDelete={handlers.onDelete}
                  onDragStartTag={setDraggingTagKey}
                  onDragEndTag={() => setDraggingTagKey(null)}
                  onDropMerge={handleDragMerge}
                />
              )
            })}
          </div>
        ) : (
          <div className="weft-card overflow-hidden rounded-[14px] border border-[var(--line)] bg-[var(--bg-surface)]">
            <div className="grid grid-cols-[minmax(0,1.5fr)_160px_80px_196px] items-center gap-3 border-b border-[var(--line)] bg-[var(--bg-rail)]/80 px-3.5 py-2 text-[10.5px] font-medium text-[var(--ink-3)]">
              <span>{t('tags.colTag')}</span>
              <span>{t('tags.colGroup')}</span>
              <span className="text-right">{t('tags.colCount')}</span>
              <span className="text-right">{t('tags.colActions')}</span>
            </div>
            <div className="divide-y divide-[var(--line)]">
              {filtered.map((tag) => {
                const handlers = makeTagHandlers(tag.key, tag.pinned)
                return (
                  <TagRow
                    key={tag.key}
                    tag={tag}
                    groupOptions={groupOptions}
                    readOnly={daemonReadonly}
                    onOpenPreview={handlers.onOpenPreview}
                    onFilter={handlers.onFilter}
                    onChangeGroup={handlers.onChangeGroup}
                    onTogglePin={handlers.onTogglePin}
                    onRename={handlers.onRename}
                    onMerge={handlers.onMerge}
                    onDelete={handlers.onDelete}
                  />
                )
              })}
            </div>
          </div>
        )}
      </PageFrame>

      {previewTag && (() => {
        const grp = previewTag.group_id ? groupMap.get(previewTag.group_id) : undefined
        const handlers = makeTagHandlers(previewTag.key, previewTag.pinned)
        return (
          <TagPreviewDrawer
            key={previewTag.key}
            tag={previewTag}
            groupName={grp?.name}
            groupColor={grp?.color}
            readOnly={daemonReadonly}
            onClose={closePreviewDrawer}
            onOpenLibrary={handlers.onFilter}
            onOpenAssetLightbox={(asset) => {
              setSelectedAssetId(asset.id)
              navigate(buildLibraryUrl({ q: `tag:${previewTag.key}`, asset: asset.id }))
            }}
            onTogglePin={handlers.onTogglePin}
            onRename={handlers.onRename}
            onMerge={handlers.onMerge}
            onDelete={handlers.onDelete}
          />
        )
      })()}
    </div>
  )
}
