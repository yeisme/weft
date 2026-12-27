import { useI18nStore } from '../../i18n'
import type { TopicDTO } from '../../api/endpoints/topics'
import { TopicFacts, type TopicCardProps } from './TopicCard'
import { TopicCover } from './TopicCover'
import type { TopicNews } from './topicHelpers'

type Stage = 'idea' | 'doing' | 'done'

/** How far a topic is follows from its tasks, so nobody has to keep it up to date. */
function stageOf(topic: TopicDTO, tasks?: { open: number; total: number }): Stage {
  if (tasks?.total) return tasks.open === 0 ? 'done' : 'doing'
  return (topic.modules?.length ?? 0) > 1 ? 'doing' : 'idea'
}

/** The topics by how far they are. */
export function TopicsKanbanView({ topics, tasks, thumbnails, news, onOpen, onMenu }: {
  topics: readonly TopicDTO[]
  tasks: ReadonlyMap<string, { open: number; total: number }>
  thumbnails: ReadonlyMap<string, string[]>
  news: ReadonlyMap<string, TopicNews>
  onOpen: (topic: TopicDTO) => void
  onMenu: (topic: TopicDTO, at: Parameters<TopicCardProps['onMenu']>[0]) => void
}) {
  const zh = useI18nStore((s) => s.locale) === 'zh-CN'
  const stages: readonly { id: Stage; name: string; none: string }[] = [
    { id: 'idea', name: zh ? '还在想' : 'Ideas', none: zh ? '还没有任务的话题会在这里' : 'Topics without tasks show here' },
    { id: 'doing', name: zh ? '在做' : 'Under way', none: zh ? '有任务没做完的话题会在这里' : 'Topics with open tasks show here' },
    { id: 'done', name: zh ? '做完了' : 'Done', none: zh ? '任务都做完的话题会在这里' : 'Topics with every task done show here' },
  ]
  return (
    <div data-testid="topics-kanban-view" className="weft-board weft-stages">
      {stages.map((stage) => {
        const list = topics.filter((topic) => stageOf(topic, tasks.get(topic.id)) === stage.id)
        return (
          <section key={stage.id} className="weft-column" data-testid={`topics-stage-${stage.id}`}>
            <header className="weft-column-head"><h2>{stage.name}</h2><small>{list.length}</small></header>
            {list.map((topic) => {
              const mine = tasks.get(topic.id) ?? { open: 0, total: 0 }
              return (
                <article key={topic.id} className="weft-block weft-topic-row" data-link="" data-testid={`topics-stage-card-${topic.id}`} onContextMenu={(e) => { e.preventDefault(); onMenu(topic, { x: e.clientX, y: e.clientY }) }}>
                  <TopicCover topic={topic} thumbnails={thumbnails.get(topic.id)?.slice(0, 1)} shape="square" />
                  <button type="button" className="weft-block-name" data-stop="" onClick={() => onOpen(topic)}>{topic.name}</button>
                  <div className="weft-block-facts"><TopicFacts topic={topic} open={mine.open} news={news.get(topic.id)} /></div>
                  {mine.total > 0 && <div className="weft-meter" data-full={mine.open === 0 || undefined} title={zh ? `${mine.total - mine.open}/${mine.total} 完成` : `${mine.total - mine.open}/${mine.total} done`}><i style={{ transform: `scaleX(${(mine.total - mine.open) / mine.total})` }} /></div>}
                </article>
              )
            })}
            {!list.length && <p className="weft-part-none">{stage.none}</p>}
          </section>
        )
      })}
    </div>
  )
}
