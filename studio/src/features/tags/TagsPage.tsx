import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { Plus, Search, Sparkles, Trash2 } from 'lucide-react'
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
import { useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { TagRow } from './TagRow'

const GROUP_DOTS = ['#5a5a56', '#2563eb', '#059669', '#d97706'] as const

export function TagsPage() {
  const { t } = useI18n()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const daemonReadonly = useUIStore((s) => s.daemonReadonly)
  const setUndoBanner = useUIStore((s) => s.setUndoBanner)
  const setInspectorTab = useUIStore((s) => s.setInspectorTab)
  const pushToast = useUIStore((s) => s.pushToast)

  const [filter, setFilter] = useState('')
  const [activeGroup, setActiveGroup] = useState<string>('all')
  const [newGroupName, setNewGroupName] = useState('')
  const [newGroupColor, setNewGroupColor] = useState<string>(GROUP_DOTS[0])
  const [addingGroup, setAddingGroup] = useState(false)

  const tagsQuery = useQuery({
    queryKey: queryKeys.tags,
    queryFn: ({ signal }) => listTags(signal),
  })

  const items = useMemo(() => tagsQuery.data?.items ?? [], [tagsQuery.data?.items])
  const groups = useMemo(() => tagsQuery.data?.groups ?? [], [tagsQuery.data?.groups])
  const untaggedCount = tagsQuery.data?.untagged_count ?? 0

  const filtered = useMemo(() => {
    const q = filter.trim().toLowerCase()
    return items.filter((item) => {
      if (activeGroup === 'pinned' && !item.pinned) return false
      if (activeGroup !== 'all' && activeGroup !== 'pinned' && item.group_id !== activeGroup) {
        return false
      }
      return !q || item.key.toLowerCase().includes(q) || item.value.toLowerCase().includes(q)
    })
  }, [activeGroup, filter, items])

  const groupOptions = useMemo(
    () => [
      { value: '', label: t('common.none') },
      ...groups.map((g) => ({ value: g.id, label: g.name })),
    ],
    [groups, t],
  )

  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: queryKeys.tags })
    void qc.invalidateQueries({ queryKey: queryKeys.vaultFacets })
    void qc.invalidateQueries({ queryKey: queryKeys.vaultAssetsAll })
  }

  const handleCreateGroup = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!newGroupName.trim()) return
    try {
      await createTagGroup({ name: newGroupName.trim(), color: newGroupColor })
      setNewGroupName('')
      setAddingGroup(false)
      invalidate()
    } catch (err) {
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
    }
  }

  return (
    <div data-testid="tags-page" className="flex h-full min-h-0 flex-col bg-[var(--bg-canvas)]">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--line)] px-5 py-3">
        <div>
          <h1 className="text-sm font-semibold tracking-tight text-[var(--ink)]">{t('tags.title')}</h1>
          <p className="mt-0.5 text-xs text-[var(--ink-2)]">{t('tags.subtitle')}</p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => navigate(buildLibraryUrl({ q: '-has:tag' }))}
            className="inline-flex h-7 items-center gap-1.5 rounded-[6px] border border-[var(--line)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--ink-2)] hover:text-[var(--ink)] cursor-pointer"
          >
            <span>{t('tags.untagged')}</span>
            <span className="font-mono text-[11px] tabular-nums text-[var(--ink)]">{untaggedCount}</span>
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
        </div>
      </div>

      {/* Group Tabs + Search */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)] bg-[var(--bg-rail)]/60 px-5 py-2 text-xs">
        <div className="flex flex-wrap items-center gap-1">
          {(['all', 'pinned'] as const).map((g) => (
            <button
              key={g}
              type="button"
              onClick={() => setActiveGroup(g)}
              className={`rounded-[5px] px-2 py-1 transition-colors cursor-pointer ${
                activeGroup === g
                  ? 'bg-[var(--bg-active)] font-medium text-[var(--ink)]'
                  : 'text-[var(--ink-2)] hover:text-[var(--ink)]'
              }`}
            >
              {g === 'all' ? `${t('tags.allTags')} (${items.length})` : t('tags.pinned')}
            </button>
          ))}
          {groups.map((grp) => (
            <span key={grp.id} className="inline-flex items-center">
              <button
                type="button"
                onClick={() => setActiveGroup(grp.id)}
                className={`inline-flex items-center gap-1.5 rounded-[5px] px-2 py-1 transition-colors cursor-pointer ${
                  activeGroup === grp.id
                    ? 'bg-[var(--bg-active)] font-medium text-[var(--ink)]'
                    : 'text-[var(--ink-2)] hover:text-[var(--ink)]'
                }`}
              >
                <span className="h-2 w-2 rounded-full" style={{ backgroundColor: grp.color }} />
                <span>{grp.name}</span>
              </button>
              {!daemonReadonly && activeGroup === grp.id && (
                <button
                  type="button"
                  aria-label={`Delete group ${grp.name}`}
                  onClick={async () => {
                    await deleteTagGroup(grp.id)
                    setActiveGroup('all')
                    invalidate()
                  }}
                  className="ml-0.5 rounded-[4px] p-0.5 text-[var(--ink-3)] hover:text-[var(--danger)] cursor-pointer"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              )}
            </span>
          ))}
          {!daemonReadonly && !addingGroup && (
            <button
              type="button"
              onClick={() => setAddingGroup(true)}
              className="inline-flex items-center gap-1 rounded-[5px] px-2 py-1 text-[var(--ink-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
            >
              <Plus className="h-3 w-3" />
              <span>{t('tags.newGroup')}</span>
            </button>
          )}
          {addingGroup && (
            <form onSubmit={(e) => void handleCreateGroup(e)} className="inline-flex items-center gap-1">
              <input
                autoFocus
                value={newGroupName}
                onChange={(e) => setNewGroupName(e.target.value)}
                placeholder={t('tags.groupNamePlaceholder')}
                className="h-6 w-28 rounded-[5px] border border-[var(--line)] bg-[var(--bg-surface)] px-2 text-[11px] focus:border-[var(--line-strong)] focus:outline-none"
              />
              {GROUP_DOTS.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  onClick={() => setNewGroupColor(hex)}
                  style={{ backgroundColor: hex }}
                  className={`h-3.5 w-3.5 rounded-full cursor-pointer ${
                    newGroupColor === hex ? 'ring-1 ring-[var(--ink)] ring-offset-1' : ''
                  }`}
                />
              ))}
              <Button size="xs" type="submit" variant="primary">
                {t('common.add')}
              </Button>
              <Button size="xs" variant="ghost" onClick={() => setAddingGroup(false)}>
                {t('common.cancel')}
              </Button>
            </form>
          )}
        </div>

        <div className="flex h-7 w-52 items-center gap-1.5 rounded-[6px] border border-[var(--line)] bg-[var(--bg-surface)] px-2">
          <Search className="h-3 w-3 text-[var(--ink-3)]" />
          <input
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder={t('tags.searchPlaceholder')}
            className="min-w-0 flex-1 bg-transparent text-xs text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:outline-none"
          />
        </div>
      </div>

      {/* Table */}
      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-3">
        {filtered.length === 0 ? (
          <div className="py-12 text-center text-xs text-[var(--ink-3)]">{t('tags.empty')}</div>
        ) : (
          <div className="rounded-[6px] border border-[var(--line)] bg-[var(--bg-surface)]">
            <div className="grid grid-cols-[minmax(0,1.5fr)_160px_80px_180px] items-center gap-3 border-b border-[var(--line)] bg-[var(--bg-rail)] px-3 py-1.5 text-[10px] font-medium uppercase tracking-wider text-[var(--ink-3)]">
              <span>{t('tags.colTag')}</span>
              <span>{t('tags.colGroup')}</span>
              <span className="text-right">{t('tags.colCount')}</span>
              <span className="text-right">{t('tags.colActions')}</span>
            </div>
            <div className="divide-y divide-[var(--line)]">
              {filtered.map((tag) => (
                <TagRow
                  key={tag.key}
                  tag={tag}
                  groupOptions={groupOptions}
                  readOnly={daemonReadonly}
                  onFilter={() => navigate(buildLibraryUrl({ q: `tag:${tag.key}` }))}
                  onChangeGroup={async (groupId) => {
                    await updateTagMeta(tag.key, { group_id: groupId })
                    invalidate()
                  }}
                  onTogglePin={async () => {
                    await updateTagMeta(tag.key, { pinned: !tag.pinned })
                    invalidate()
                  }}
                  onRename={async (nextName) => {
                    const res = await renameTag(tag.key, nextName)
                    invalidate()
                    pushToast({ tone: 'success', title: t('tags.renamedToast', { count: res.affected }) })
                    if (res.change_id) setUndoBanner({ changeId: res.change_id, summary: `${tag.key} → ${nextName}` })
                  }}
                  onMerge={async (targetName) => {
                    const res = await mergeTags([tag.key], targetName)
                    invalidate()
                    pushToast({ tone: 'success', title: t('tags.mergedToast', { count: res.affected }) })
                    if (res.change_id) setUndoBanner({ changeId: res.change_id, summary: `${tag.key} ⇒ ${targetName}` })
                  }}
                  onDelete={async () => {
                    const res = await deleteTag(tag.key)
                    invalidate()
                    pushToast({ tone: 'success', title: t('tags.deletedToast', { count: res.affected }) })
                    if (res.change_id) setUndoBanner({ changeId: res.change_id, summary: `-#${tag.key}` })
                  }}
                />
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
