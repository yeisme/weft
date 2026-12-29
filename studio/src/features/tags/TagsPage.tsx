import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ArrowUpDown, Ellipsis, LayoutGrid, List, Plus, Sparkles, Tag, Trash2 } from 'lucide-react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { listTags, type TagWithPreviewDTO } from '../../api/endpoints/tags'
import type { TagGroupDTO } from '../../api/types.gen'
import { InspectorContent, useInspectorHost } from '../../app/InspectorSelection'
import { buildLibraryUrl } from '../../app/router'
import { TagsIcon } from '../../components/icons/places'
import { Kinds } from '../../components/page/PageBar'
import { ToolMenu, ViewMenu } from '../../components/page/PageTools'
import { Question } from '../../components/page/Question'
import { AsyncState } from '../../components/ui/AsyncState'
import { ContextMenu, useContextMenu } from '../../components/ui/ContextMenu'
import { EmptyState } from '../../components/ui/EmptyState'
import { PageFrame } from '../../components/ui/PageFrame'
import { useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { TagAutoClassifyDrawer } from './TagAutoClassifyDrawer'
import { GroupForm, TagForm } from './TagForm'
import { TagIndex } from './TagIndex'
import { isRare, keepView, keptView, shownTags, tagParts, tagWord, type TagSort, type TagView } from './tagLook'
import { tagMenu } from './tagMenu'
import { TagMerge } from './TagMerge'
import { TagPanel } from './TagPanel'
import { TagWall } from './TagWall'
import './tags.css'
import { useTagsAiT } from './tagsAiCopy'
import { useTagActions } from './useTagActions'

const NO_TAGS: TagWithPreviewDTO[] = []
const NO_GROUPS: TagGroupDTO[] = []

/** Every tag, as pictures of what has it or as an index under the names of the groups. The one that is open is in the address (`?tag=`). */
export function TagsPage() {
  const { locale, t } = useI18n()
  const zh = locale === 'zh-CN'
  const ai = useTagsAiT()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const readOnly = useUIStore((s) => s.daemonReadonly)
  const host = useInspectorHost()
  const [view, setView] = useState(keptView)
  const [sort, setSort] = useState<TagSort>('usage')
  const [kind, setKind] = useState('all')
  const [words, setWords] = useState('')
  const [editing, setEditing] = useState<TagWithPreviewDTO | null>(null)
  const [merging, setMerging] = useState<{ source: string; target?: string } | null>(null)
  const [grouping, setGrouping] = useState(false)
  const [ungrouping, setUngrouping] = useState<TagGroupDTO | null>(null)
  const [tidying, setTidying] = useState(false)
  const menu = useContextMenu<TagWithPreviewDTO>()

  const query = useQuery({ queryKey: queryKeys.tags, queryFn: ({ signal }) => listTags(signal) })
  const tags = query.data?.items ?? NO_TAGS
  const groups = query.data?.groups ?? NO_GROUPS
  const untagged = query.data?.untagged_count ?? 0
  const groupNames = useMemo(() => new Map(groups.map((item) => [item.id, item.name])), [groups])
  const group = groups.find((item) => item.id === kind)
  const shown = useMemo(() => shownTags(tags, kind, words, sort), [kind, sort, tags, words])
  const wanted = tagWord(params.get('tag') ?? '').toLowerCase()
  const open = wanted ? tags.find((tag) => tagWord(tag.key).toLowerCase() === wanted) : undefined

  const show = (key: string | null) => {
    const next = new URLSearchParams(params)
    if (key) next.set('tag', key)
    else next.delete('tag')
    setParams(next, { replace: !key })
    // Its details may have been put away since it was opened.
    if (key && host) { const ui = useUIStore.getState(); ui.setInspectorTab(ui.agentLocked ? 'ai' : 'details') }
  }
  const act = useTagActions((key, now) => { if (tagWord(key).toLowerCase() === wanted) show(now) })
  const find = (tag: TagWithPreviewDTO) => navigate(buildLibraryUrl({ q: `tag:${tag.key}` }))
  const itemsOf = (tag: TagWithPreviewDTO) => tagMenu(tag, {
    find: () => find(tag),
    pin: () => void act.change(tag, { pinned: !tag.pinned }),
    edit: () => setEditing(tag),
    merge: () => setMerging({ source: tag.key }),
    remove: () => void act.remove(tag),
  }, zh, readOnly)
  const shelf = { current: open?.key, readOnly, onOpen: (tag: TagWithPreviewDTO) => show(tag.key), onMenu: (tag: TagWithPreviewDTO, at: { x: number; y: number }) => menu.openAt(at.x, at.y, tag) }
  const pinned = tags.filter((tag) => tag.pinned).length
  const rare = tags.filter(isRare).length
  const groupMenu = zh ? `分组「${group?.name}」` : `Group “${group?.name}”`

  return (
    <>
      <PageFrame testId="tags-page" title={t('tags.title')} count={shown.length}
        main={readOnly || !tags.length ? undefined : { label: ai('tagsAi.button'), icon: <Sparkles className="h-4 w-4" strokeWidth={1.8} />, onClick: () => setTidying(true), testId: 'tags-auto-organize' }}
        search={tags.length ? { value: words, onChange: setWords, label: zh ? '搜标签' : 'Search tags', testId: 'tags-search' } : undefined}
        toolbar={tags.length > 0 && (
          <>
            <Kinds label={zh ? '哪些标签' : 'Which tags'} value={kind} onChange={setKind} options={[
              { value: 'all', label: zh ? '全部' : 'All', testId: 'tags-tab-all' },
              ...(pinned ? [{ value: 'pinned', label: zh ? '置顶' : 'Pinned', count: pinned, testId: 'tags-tab-pinned' }] : []),
              ...(rare ? [{ value: 'orphans', label: zh ? '只用过一次' : 'Used once', count: rare, testId: 'tags-tab-orphans' }] : []),
              ...groups.map((item) => ({ value: item.id, label: item.name, count: tags.filter((tag) => tag.group_id === item.id).length, testId: `tags-tab-${item.id}` })),
            ]} />
            {!readOnly && <button type="button" className="weft-icon-btn" data-size="sm" data-testid="tags-new-group" aria-label={t('tags.newGroup')} title={t('tags.newGroup')} onClick={() => setGrouping(true)}><Plus size={15} strokeWidth={2} /></button>}
            {!readOnly && group && <ToolMenu name="tag-group" label={groupMenu} testId="tags-group-menu" icon={<Ellipsis size={16} />} items={[{ id: 'delete-group', label: zh ? '删除这个分组…' : 'Delete this group…', icon: <Trash2 size={15} />, danger: true, onSelect: () => setUngrouping(group) }]} />}
          </>
        )}
        actions={tags.length > 0 && (
          <>
            {untagged > 0 && (
              <button type="button" className="weft-tool" data-testid="tags-untagged" aria-label={zh ? `没有标签的素材 ${untagged}` : `Assets without tags ${untagged}`} onClick={() => navigate(buildLibraryUrl({ q: '-has:tag' }))}>
                <Tag size={15} strokeWidth={1.8} /><span>{zh ? '没有标签的素材' : 'Assets without tags'}</span>
                <span className="weft-narrow">{zh ? '无标签' : 'Untagged'}</span><small>{untagged}</small>
              </button>
            )}
            <ToolMenu name="tags-sort" chevron testId="tags-sort" label={zh ? '排序' : 'Sort'} text={sort === 'usage' ? (zh ? '按用量' : 'Most used') : zh ? '按名称' : 'By name'} icon={<ArrowUpDown size={15} strokeWidth={1.8} />}
              items={([['usage', zh ? '按用量' : 'Most used'], ['name', zh ? '按名称' : 'By name']] as const).map(([id, label]) => ({ id, label, checked: sort === id, onSelect: () => setSort(id) }))} />
            <ViewMenu<TagView> value={view} onChange={(next) => { setView(next); keepView(next) }} label={zh ? '怎么看' : 'View'} testId="tags-view"
              options={[{ id: 'gallery', label: zh ? '画廊' : 'Gallery', Icon: LayoutGrid }, { id: 'table', label: zh ? '列表' : 'List', Icon: List }]} />
          </>
        )}>
        <AsyncState isLoading={query.isPending} error={query.error} onRetry={() => void query.refetch()}>
          {!tags.length ? (
            <EmptyState variant="region" testId="tags-none" icon={<TagsIcon size={30} />} title={zh ? '还没有标签' : 'No tags yet'} body={zh ? '给素材加上标签，它们就会出现在这里。' : 'Put tags on assets and they appear here.'} action={{ label: zh ? '去素材库' : 'Go to the library', onClick: () => navigate(buildLibraryUrl({})) }} />
          ) : !shown.length && !(group && view === 'table') ? (
            <EmptyState variant="filtered" testId="tags-empty" icon={<TagsIcon size={30} />} title={group && !words ? (zh ? '这个分组里还没有标签' : 'No tags in this group yet') : zh ? '没有找到标签' : 'No tags found'} action={{ label: zh ? '看全部标签' : 'Show all tags', onClick: () => { setWords(''); setKind('all') } }} />
          ) : view === 'gallery' ? (
            <TagWall {...shelf} tags={shown} groupNames={groupNames} onMerge={(source, target) => setMerging({ source, target })} />
          ) : (
            <TagIndex {...shelf} parts={tagParts(shown, group ? [group] : groups, { none: zh ? '没有分组' : 'No group', own: zh ? '自动加的' : 'Set by Weft' }, kind === 'all' && !words)}
              onFile={(key, id) => { const tag = tags.find((item) => item.key === key); if (tag) void act.change(tag, { group_id: id }) }} />
          )}
        </AsyncState>
      </PageFrame>

      <ContextMenu open={menu.menu.open} x={menu.menu.x} y={menu.menu.y} onClose={menu.closeMenu} ariaLabel={menu.menu.data?.key} testId="tag-menu" items={menu.menu.data ? itemsOf(menu.menu.data) : []} />
      {editing && <TagForm tag={editing} taken={tags.map((tag) => tag.key)} groups={groups} onSave={(draft) => act.save(editing, draft)} onMerge={(target) => { setMerging({ source: editing.key, target }); setEditing(null) }} onClose={() => setEditing(null)} />}
      {grouping && <GroupForm onCreate={act.createGroup} onClose={() => setGrouping(false)} />}
      {merging && <TagMerge {...merging} tags={tags} onMerge={act.merge} onClose={() => setMerging(null)} />}
      {ungrouping && (
        <Question testId="tag-group-delete" title={zh ? `删除分组「${ungrouping.name}」？` : `Delete the group “${ungrouping.name}”?`} yes={zh ? '删除' : 'Delete'} onNo={() => setUngrouping(null)}
          body={zh ? '里面的标签都会留下，只是不再属于它。这一步不能撤销。' : 'Its tags stay and no longer belong to a group. This cannot be undone.'} onYes={() => { void act.deleteGroup(ungrouping.id); setUngrouping(null); setKind('all') }} />
      )}
      <TagAutoClassifyDrawer open={tidying} onClose={() => setTidying(false)} />

      {open && (
        <InspectorContent title={open.key} entity={{ kind: 'tag', id: open.key, title: open.key }}>
          <TagPanel key={open.key} tag={open} group={groups.find((item) => item.id === open.group_id)} onFind={() => find(open)} onClose={() => show(null)} onMenu={(at) => menu.openAt(at.x, at.y, open)}
            onAsset={(asset) => { useUIStore.getState().setSelectedAssetId(asset.id); navigate(buildLibraryUrl({ q: `tag:${open.key}`, asset: asset.id })) }} />
        </InspectorContent>
      )}
    </>
  )
}
