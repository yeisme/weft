import { useMemo, useState } from 'react'
import { Plus } from 'lucide-react'
import { useQuery } from '@tanstack/react-query'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { listTasks, tasksQueryKeys } from '../../api/endpoints/tasks'
import { listTopics, topicsQueryKeys, type TopicDTO, type TopicStatus } from '../../api/endpoints/topics'
import { TopicsIcon } from '../../components/icons/places'
import { ContextMenu, useContextMenu } from '../../components/ui/ContextMenu'
import { topicStatusLabelKey, TOPIC_STATUSES } from '../../features/topics/topicHelpers'
import { useTopicSheets } from '../../features/topics/topicStore'
import { useTopicMenu } from '../../features/topics/useTopicMenu'
import { useI18n } from '../../i18n'
import { useUIStore } from '../../state/ui'
import { RailHeading, RailRow } from './RailRow'

/** The topics by name, those that are under way first. The number is how many tasks are still open. */
export function TopicsRail() {
  const { locale, t } = useI18n()
  const zh = locale === 'zh-CN'
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const readOnly = useUIStore((s) => s.daemonReadonly)
  const topicsQuery = useQuery({ queryKey: topicsQueryKeys.all, queryFn: ({ signal }) => listTopics(signal) })
  const tasksQuery = useQuery({ queryKey: tasksQueryKeys.all, queryFn: ({ signal }) => listTasks(undefined, signal), staleTime: 15_000, retry: false })
  const topics = useMemo(() => topicsQuery.data?.items ?? [], [topicsQuery.data])
  const [archive, setArchive] = useState(false)
  const menu = useContextMenu<TopicDTO>()
  const itemsOf = useTopicMenu()

  const module = params.get('module')
  const here = params.get('topic') ?? (module ? topics.find((topic) => topic.modules?.some((item) => item.id === module))?.id : undefined)
  const openOf = (topic: TopicDTO) => tasksQuery.data?.items.filter((task) => task.topic_id === topic.id && task.status !== 'done').length ?? topic.open_task_count
  const of = (status: TopicStatus) => topics.filter((topic) => topic.status === status)
  const rows = (list: readonly TopicDTO[]) => list.map((topic) => (
    <RailRow key={topic.id} testId={`topics-rail-${topic.id}`} label={topic.name} count={openOf(topic)} active={topic.id === here}
      icon={<span className="weft-rail-dot" style={topic.color ? { color: topic.color } : undefined} />}
      onClick={() => navigate(`/topics?topic=${encodeURIComponent(topic.id)}`)} onContextMenu={(e) => menu.openMenu(e, topic)} />
  ))

  return (
    <>
      <div className="weft-rail-group">
        <RailRow testId="topics-rail-all" label={zh ? '全部话题' : 'All topics'} count={topics.length} active={!here} icon={<TopicsIcon />} onClick={() => navigate('/topics')} />
      </div>
      {TOPIC_STATUSES.map((status) => {
        const list = of(status)
        if (!list.length) return null
        const label = t(topicStatusLabelKey(status))
        const shut = status === 'archived' && !archive && !list.some((topic) => topic.id === here)
        return (
          <div key={status} className="weft-rail-group">
            {status === 'archived' ? <RailHeading label={`${label} ${list.length}`} open={!shut} onToggle={() => setArchive((was) => !was)} /> : (
              <div className="weft-rail-heading">
                <span>{label}</span>
                {status === 'active' && !readOnly && (
                  <span className="weft-rail-tools">
                    <button type="button" className="weft-icon-btn" data-size="sm" data-testid="topics-rail-new" aria-label={t('topics.newTopic')} title={t('topics.newTopic')} onClick={() => useTopicSheets.setState({ editing: 'new' })}><Plus size={15} /></button>
                  </span>
                )}
              </div>
            )}
            {!shut && rows(list)}
          </div>
        )
      })}
      <ContextMenu open={menu.menu.open} x={menu.menu.x} y={menu.menu.y} items={menu.menu.data ? itemsOf(menu.menu.data) : []} onClose={menu.closeMenu} ariaLabel={zh ? '话题操作' : 'Topic actions'} testId="topics-rail-menu" />
    </>
  )
}
