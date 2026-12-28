import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Columns3, LayoutGrid, SlidersHorizontal } from 'lucide-react'
import type { TopicDTO, TopicModuleDTO, TopicStatus } from '../../api/endpoints/topics'
import { buildBuildUrl, buildLibraryUrl } from '../../app/router'
import { TopicsIcon } from '../../components/icons/places'
import { Choice, Kinds } from '../../components/page/PageBar'
import { SheetRow, ToolSheet, ViewMenu } from '../../components/page/PageTools'
import { Question } from '../../components/page/Question'
import { useArrowFocus } from '../../components/page/useArrowFocus'
import { AsyncState } from '../../components/ui/AsyncState'
import { ContextMenu, useContextMenu } from '../../components/ui/ContextMenu'
import { EmptyState } from '../../components/ui/EmptyState'
import { PageFrame } from '../../components/ui/PageFrame'
import { PartialDataNotice } from '../../components/ui/PartialDataNotice'
import { useI18n } from '../../i18n'
import { useM18SpacesT } from '../../i18n/m18SpacesCopy'
import { useUIStore } from '../../state/ui'
import { ResearchWatchModal } from './ResearchWatchModal'
import { TopicCard } from './TopicCard'
import type { CoverShape } from './TopicCover'
import { TOPIC_STATUSES, topicStatusLabelKey } from './topicHelpers'
import { ModuleEditModal, TopicEditModal } from './TopicModals'
import { TopicModuleWorkspace } from './TopicModuleWorkspace'
import { useTopicLook } from './topicLook'
import { TopicsKanbanView } from './TopicsKanbanView'
import { closeTopicSheets, useTopicSheets } from './topicStore'
import { useTopicMenu } from './useTopicMenu'
import { useTopicsPageActions } from './useTopicsPageActions'
import { useTopicsPageData } from './useTopicsPageData'
import './topics.css'

export function TopicsPage() {
  const { locale, t } = useI18n()
  const zh = locale === 'zh-CN'
  const spt = useM18SpacesT()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const readOnly = useUIStore((s) => s.daemonReadonly)
  const { look, change } = useTopicLook()
  const [state, setState] = useState<TopicStatus | 'all'>('all')
  const [search, setSearch] = useState('')
  const [moduleSheet, setModuleSheet] = useState<TopicModuleDTO | 'new' | null>(null)
  const { editing, watching, deleting } = useTopicSheets()
  useEffect(() => closeTopicSheets, [])
  const menu = useContextMenu<TopicDTO>()
  const itemsOf = useTopicMenu()
  const wall = useRef<HTMLDivElement>(null)
  useArrowFocus(wall)
  const data = useTopicsPageData(params)
  const { topics, activeTopic, taskStatsByTopic, thumbnailsByTopic, newsByTopic } = data

  const go = useCallback((set: Record<string, string | null>) => {
    const next = new URLSearchParams(params)
    for (const [key, value] of Object.entries(set)) { if (value) next.set(key, value); else next.delete(key) }
    setParams(next)
  }, [params, setParams])
  const openTopic = (topic: TopicDTO) => go({ topic: topic.id, module: null, new: null })
  const closeTopic = useCallback(() => go({ topic: null, module: null, digest: null }), [go])
  const actions = useTopicsPageActions(activeTopic, closeTopic)
  const openMenu = (topic: TopicDTO, at: { x: number; y: number }) => menu.openAt(at.x, at.y, topic)

  const words = search.trim().toLowerCase()
  const shown = topics.filter((topic) => (state === 'all' ? topic.status !== 'archived' || Boolean(words) : topic.status === state)
    && (!words || [topic.name, topic.description, ...(topic.tags ?? [])].join(' ').toLowerCase().includes(words)))
  const states = TOPIC_STATUSES.filter((status) => topics.some((topic) => topic.status === status))
  const make = { label: t('topics.newTopic'), onClick: () => useTopicSheets.setState({ editing: 'new' }), testId: 'topics-new-btn' }
  const sheet = editing ?? (!readOnly && params.get('new') === '1' ? 'new' : null)
  const notice = data.isPartialError && <PartialDataNotice testId="topics-partial-warning" body={t('topics.partialData')} retryLabel={t('topics.retryPartialData')} onRetry={data.refetch} />

  return (
    <>
      {activeTopic ? (
        <TopicModuleWorkspace topic={activeTopic} tasks={data.topicTasks} assetsById={data.assetsById} projectsById={data.projectsById} highlightedModuleId={params.get('module')} highlightedDigestId={params.get('digest')} readOnly={readOnly} notice={notice}
          menu={itemsOf(activeTopic, true)} onBack={closeTopic} onNewModule={() => setModuleSheet('new')} onEditModule={setModuleSheet} onModuleStatus={(module, status) => void actions.handleUpdateModule(module.id, { status })}
          onQuickAddTask={actions.handleQuickAddTask} onOpenAsset={(id) => navigate(buildLibraryUrl({ asset: id }))} onOpenProject={(id) => navigate(buildBuildUrl(id))} />
      ) : (
        <PageFrame testId="topics-page" title={t('nav.topics')} count={shown.length} main={readOnly ? undefined : make}
          search={topics.length ? { value: search, onChange: setSearch, label: zh ? '搜话题' : 'Search topics', testId: 'topics-search-input' } : undefined}
          toolbar={states.length > 1 && (
            <Kinds label={t('topics.fieldStatus')} value={state} onChange={setState} options={[{ value: 'all', label: zh ? '全部' : 'All', testId: 'topics-state-all' }, ...states.map((status) => ({ value: status, label: t(topicStatusLabelKey(status)), testId: `topics-state-${status}` }))]} />
          )}
          actions={topics.length > 0 && (
            <>
              <ViewMenu value={look.view} onChange={(view) => change({ view })} label={zh ? '视图' : 'View'} testId="topics-view-btn" menuTestId="topics-view-menu"
                options={[{ id: 'wall' as const, label: zh ? '画廊' : 'Wall', Icon: LayoutGrid }, { id: 'stages' as const, label: zh ? '进度' : 'Progress', Icon: Columns3 }]} />
              {look.view === 'wall' && (
                <ToolSheet name="display" label={zh ? '显示' : 'Display'} icon={<SlidersHorizontal className="h-4 w-4" />} testId="topics-display-btn" sheetTestId="topics-display-sheet">
                  <SheetRow label={zh ? '一行几个' : 'In a row'}><Choice label={zh ? '一行几个' : 'In a row'} value={look.columns} onChange={(columns) => change({ columns })} options={(['2', '3', '4'] as const).map((value) => ({ value, label: value, testId: `topics-cols-${value}` }))} /></SheetRow>
                  <SheetRow label={zh ? '封面' : 'Covers'}><Choice<CoverShape> label={zh ? '封面' : 'Covers'} value={look.shape} onChange={(shape) => change({ shape })} options={[
                    { value: 'auto', label: '4:3', testId: 'topics-aspect-auto' }, { value: 'wide', label: '16:9', testId: 'topics-aspect-wide' }, { value: 'square', label: '1:1', testId: 'topics-aspect-square' },
                  ]} /></SheetRow>
                </ToolSheet>
              )}
            </>
          )}>
          <AsyncState isLoading={data.isLoadingTopics} error={data.isError ? data.error : undefined} onRetry={data.refetch}>
            {notice}
            {!topics.length ? (
              <EmptyState variant="region" testId="topics-empty-state" icon={<TopicsIcon size={30} />} title={t('topics.emptyTopics')} body={spt('topicsEmptyBody')} action={readOnly ? undefined : { label: spt('topicsNewFirst'), onClick: make.onClick, variant: 'secondary' }} />
            ) : !shown.length ? (
              <EmptyState testId="topics-no-match" icon={<TopicsIcon size={30} />} title={words ? (zh ? `没有找到「${search.trim()}」` : `Nothing found for “${search.trim()}”`) : zh ? '这里还没有话题' : 'No topics here'} action={{ label: zh ? '看全部话题' : 'Show all topics', onClick: () => { setSearch(''); setState('all') } }} />
            ) : (
              <div ref={wall}>
                {look.view === 'stages' ? <TopicsKanbanView topics={shown} tasks={taskStatsByTopic} thumbnails={thumbnailsByTopic} news={newsByTopic} onOpen={openTopic} onMenu={openMenu} /> : (
                  <div className="weft-wall" data-testid="topics-wall" data-cols={look.columns}>
                    {shown.map((topic) => (
                      <TopicCard key={topic.id} topic={topic} open={taskStatsByTopic.get(topic.id)?.open ?? topic.open_task_count ?? 0} thumbnails={thumbnailsByTopic.get(topic.id)} news={newsByTopic.get(topic.id)} shape={look.shape} onOpen={() => openTopic(topic)} onMenu={(at) => openMenu(topic, at)} />
                    ))}
                  </div>
                )}
              </div>
            )}
          </AsyncState>
        </PageFrame>
      )}

      <ContextMenu open={menu.menu.open} x={menu.menu.x} y={menu.menu.y} items={menu.menu.data ? itemsOf(menu.menu.data) : []} onClose={menu.closeMenu} ariaLabel={menu.menu.data?.name} testId="topic-context-menu" />
      {watching && <ResearchWatchModal key={watching.id} targetKind="topic" targetId={watching.id} defaultName={watching.name} readOnly={readOnly} onClose={() => useTopicSheets.setState({ watching: null })} />}
      {sheet && (
        <TopicEditModal key={sheet === 'new' ? 'new' : sheet.id} topic={sheet === 'new' ? null : sheet} readOnly={readOnly} onCreate={actions.handleCreateTopic} onUpdate={actions.handleUpdateTopic} onDelete={actions.handleDeleteTopic}
          onClose={() => { useTopicSheets.setState({ editing: null }); if (params.has('new')) go({ new: null }) }} />
      )}
      {moduleSheet && activeTopic && (
        <ModuleEditModal key={moduleSheet === 'new' ? 'new' : moduleSheet.id} module={moduleSheet === 'new' ? null : moduleSheet} projects={data.projects} assets={data.assets} readOnly={readOnly} onClose={() => setModuleSheet(null)}
          onCreate={actions.handleCreateModule} onUpdate={actions.handleUpdateModule} onDelete={actions.handleDeleteModule} />
      )}
      {deleting && (
        <Question testId="topic-delete" title={zh ? `删除「${deleting.name}」？` : `Delete “${deleting.name}”?`} yes={zh ? '删除' : 'Delete'} onNo={() => useTopicSheets.setState({ deleting: null })}
          body={zh ? `它的 ${deleting.modules?.length ?? 0} 个模块会一起删掉，不能撤销。素材和任务都会留下。` : `Its ${deleting.modules?.length ?? 0} modules are deleted with it. This cannot be undone. Assets and tasks stay.`}
          onYes={() => { const { id } = deleting; useTopicSheets.setState({ deleting: null }); void actions.handleDeleteTopic(id) }} />
      )}
    </>
  )
}
