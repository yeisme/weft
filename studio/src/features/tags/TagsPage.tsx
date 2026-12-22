import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { listTags } from '../../api/endpoints/tags'
import { InspectorContent, useInspectorHost } from '../../app/InspectorSelection'
import { buildLibraryUrl } from '../../app/router'
import { EmptyState } from '../../components/ui/EmptyState'
import { AsyncState } from '../../components/ui/AsyncState'
import { PageFrame } from '../../components/ui/PageFrame'
import { useI18n } from '../../i18n'
import { useCraftT } from '../../i18n/craftCopy'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { TagAutoClassifyDrawer } from './TagAutoClassifyDrawer'
import { TagCloud } from './TagCloud'
import { TagGalleryCard } from './TagGalleryCard'
import { TagMergeConfirmDialog } from './TagMergeConfirmDialog'
import { TagPreviewDrawer } from './TagPreviewDrawer'
import { TagRow } from './TagRow'
import { TagsPageActions, type TagsViewMode } from './TagsPageActions'
import { TagsToolbar, type TagsSortMode } from './TagsToolbar'
import { useTagActions } from './useTagActions'
import './atelierTags.css'

export function TagsPage() {
  const { t } = useI18n()
  const { ct } = useCraftT()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const daemonReadonly = useUIStore((s) => s.daemonReadonly)
  const setSelectedAssetId = useUIStore((s) => s.setSelectedAssetId)

  const [viewMode, setViewMode] = useState<TagsViewMode>('gallery')
  const [sortBy, setSortBy] = useState<TagsSortMode>('usage')
  const [filter, setFilter] = useState('')
  const [activeGroup, setActiveGroup] = useState<string>('all')
  const host = useInspectorHost()
  const previewTagKey = searchParams.get('tag')?.trim() || null
  const setPreviewTagKey = (key: string | null) => {
    const next = new URLSearchParams(searchParams)
    if (key) next.set('tag', key)
    else next.delete('tag')
    setSearchParams(next, { replace: !key })
    if (key && host) {
      const state = useUIStore.getState()
      state.setInspectorTab(state.agentLocked ? 'ai' : 'details')
    }
  }
  const [draggingTagKey, setDraggingTagKey] = useState<string | null>(null)
  const [cloudOpen, setCloudOpen] = useState(true)
  const [autoClassifyOpen, setAutoClassifyOpen] = useState(false)
  const [pendingMerge, setPendingMerge] = useState<{ sources: string[]; target: string } | null>(
    null,
  )
  const [mergeBusy, setMergeBusy] = useState(false)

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

  const cloudItems = useMemo(
    () => [...items].sort((a, b) => b.count - a.count || a.key.localeCompare(b.key)),
    [items],
  )


  const previewTag = useMemo(() => {
    const target = previewTagKey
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
  }, [items, previewTagKey])

  const activePreviewKey = previewTag?.key ?? previewTagKey

  const { handleCreateGroup, handleDeleteGroup, handleMerge, makeTagHandlers } = useTagActions({
    previewTagKey: activePreviewKey,
    onPreviewTagChange: setPreviewTagKey,
  })

  // Every merge path (drag-drop, inline target, drawer) opens an explicit confirmation first.
  const requestMerge = async (sources: string[], target: string): Promise<void> => {
    if (daemonReadonly) return
    const clean = Array.from(new Set(sources.filter((s) => s && s !== target)))
    if (!target || clean.length === 0) return
    setPendingMerge({ sources: clean, target })
  }

  const confirmMerge = async () => {
    if (!pendingMerge || mergeBusy) return
    setMergeBusy(true)
    try {
      await handleMerge(pendingMerge.sources, pendingMerge.target)
      setPendingMerge(null)
    } finally {
      setMergeBusy(false)
    }
  }

  const closePreviewDrawer = () => setPreviewTagKey(null)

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

  const resetFilters = () => {
    setFilter('')
    setActiveGroup('all')
  }

  return (
    <div className="relative h-full min-h-0">
      <PageFrame
        testId="tags-page"
        kicker={t('nav.workspace')}
        title={t('tags.title')}
        subtitle={t('tags.subtitle')}
        bottomClearance
        actions={
          <TagsPageActions
            viewMode={viewMode}
            onChangeView={setViewMode}
            untaggedCount={untaggedCount}
            readOnly={daemonReadonly}
            onOpenUntagged={() => navigate(buildLibraryUrl({ q: '-has:tag' }))}
            onAutoOrganize={() => setAutoClassifyOpen(true)}
          />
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
            onDeleteGroup={async (groupId) => {
              await handleDeleteGroup(groupId)
              setActiveGroup('all')
            }}
            onChangeSort={setSortBy}
            onChangeFilter={setFilter}
          />
        }
      >
        <TagCloud
          items={cloudItems}
          open={cloudOpen}
          onToggle={() => setCloudOpen((prev) => !prev)}
          onSelectTag={setPreviewTagKey}
        />

          <AsyncState
            isLoading={tagsQuery.isPending}
            error={tagsQuery.error}
            onRetry={() => void tagsQuery.refetch()}
          >
          {filtered.length === 0 ? (
          <EmptyState
            variant="filtered"
            testId="tags-empty"
            title={t('tags.empty')}
            action={{ label: t('common.clear'), onClick: resetFilters }}
          />
        ) : viewMode === 'gallery' ? (
          <div className="@container">
            <div
              data-testid="tags-gallery-grid"
              className="grid grid-cols-1 gap-4 @min-[400px]:grid-cols-2 @min-[610px]:grid-cols-3 @min-[810px]:grid-cols-4"
            >
              {filtered.map((tag) => {
                const grp = tag.group_id ? groupMap.get(tag.group_id) : undefined
                const handlers = makeTagHandlers(tag)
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
                    onChangeColor={handlers.onChangeColor}
                    onRename={handlers.onRename}
                    onMerge={(target) => requestMerge([tag.key], target)}
                    onDelete={handlers.onDelete}
                    onDragStartTag={setDraggingTagKey}
                    onDragEndTag={() => setDraggingTagKey(null)}
                    onDropMerge={(source, target) => requestMerge([source], target)}
                  />
                )
              })}
            </div>
          </div>
        ) : (
          <div className="@container">
          <div className="at-tag-ledger weft-card overflow-hidden rounded-[14px] border border-[var(--line)] bg-[var(--bg-surface)]">
            {/* Four columns need ~640px (fixed 160 + 80 + 196 beside a readable name); narrower, each row stacks and the header goes. */}
            <div className="hidden grid-cols-[minmax(0,1.5fr)_160px_80px_196px] items-center gap-3 border-b border-[var(--line)] bg-[var(--bg-rail)]/80 px-3.5 py-2 text-[10.5px] font-medium text-[var(--ink-3)] @min-[640px]:grid">
              <span>{t('tags.colTag')}</span>
              <span>{t('tags.colGroup')}</span>
              <span className="text-right">{t('tags.colCount')}</span>
              <span className="text-right">{t('tags.colActions')}</span>
            </div>
            <div className="divide-y divide-[var(--line)]">
              {filtered.map((tag) => {
                const handlers = makeTagHandlers(tag)
                return (
                  <TagRow
                    key={tag.key}
                    tag={tag}
                    groupOptions={groupOptions}
                    readOnly={daemonReadonly}
                    onOpenPreview={handlers.onOpenPreview}
                    onFilter={handlers.onFilter}
                    onChangeGroup={handlers.onChangeGroup}
                    onChangeColor={handlers.onChangeColor}
                    onTogglePin={handlers.onTogglePin}
                    onRename={handlers.onRename}
                    onMerge={(target) => requestMerge([tag.key], target)}
                    onDelete={handlers.onDelete}
                  />
                )
              })}
            </div>
          </div>
          </div>
          )}
          </AsyncState>
      </PageFrame>

      <TagAutoClassifyDrawer open={autoClassifyOpen} onClose={() => setAutoClassifyOpen(false)} />

      <TagMergeConfirmDialog
        open={Boolean(pendingMerge)}
        sources={pendingMerge?.sources ?? []}
        target={pendingMerge?.target ?? ''}
        busy={mergeBusy}
        onCancel={() => {
          if (!mergeBusy) setPendingMerge(null)
        }}
        onConfirm={() => void confirmMerge()}
      />

      {previewTag && (() => {
        const grp = previewTag.group_id ? groupMap.get(previewTag.group_id) : undefined
        const handlers = makeTagHandlers(previewTag)
        return (
          <InspectorContent title={`#${previewTag.key}`} entity={{ kind: 'tag', id: previewTag.key.replace(/^#/, ''), title: previewTag.key }}>
            <TagPreviewDrawer
              embedded={Boolean(host)}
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
              onChangeColor={handlers.onChangeColor}
              onRename={handlers.onRename}
              onMerge={(target) => requestMerge([previewTag.key], target)}
              onDelete={handlers.onDelete}
            />
          </InspectorContent>
        )
      })()}
    </div>
  )
}
