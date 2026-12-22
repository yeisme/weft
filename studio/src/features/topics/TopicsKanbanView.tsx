import { Calendar, CheckCircle2, Compass, Layers, Plus, Sparkles } from 'lucide-react'
import type { TopicDTO } from '../../api/endpoints/topics'
import { Badge } from '../../components/ui/Badge'
import { useI18nStore } from '../../i18n'

interface TopicTaskStat {
  total: number
  done: number
}

interface TopicsKanbanViewProps {
  topics: TopicDTO[]
  taskStatsByTopic: Map<string, TopicTaskStat>
  readOnly: boolean
  onOpenTopic: (topicId: string) => void
  onCreateTopic: () => void
}

type LaneKey = 'ideate' | 'active' | 'ready'

function laneForTopic(topic: TopicDTO, stat?: TopicTaskStat): LaneKey {
  const total = stat?.total ?? 0
  const done = stat?.done ?? 0
  if (total > 0 && done >= total) return 'ready'
  if (total > 0 || (topic.modules?.length ?? 0) > 1) return 'active'
  return 'ideate'
}

export function TopicsKanbanView({
  topics,
  taskStatsByTopic,
  readOnly,
  onOpenTopic,
  onCreateTopic,
}: TopicsKanbanViewProps) {
  const zh = useI18nStore((s) => s.locale) === 'zh-CN'

  const lanes: { key: LaneKey; title: string; icon: typeof Compass; tone: 'neutral' | 'star' | 'ok' }[] = [
    { key: 'ideate', title: zh ? '构思与调研' : 'Ideation & Research', icon: Compass, tone: 'neutral' },
    { key: 'active', title: zh ? '模块推进中' : 'In Production', icon: Sparkles, tone: 'star' },
    { key: 'ready', title: zh ? '成熟可交付' : 'Ready to Ship', icon: CheckCircle2, tone: 'ok' },
  ]

  return (
    <div className="@container">
      <div data-testid="topics-kanban-view" className="grid gap-4 @min-[690px]:grid-cols-3">
        {lanes.map(({ key, title, icon: Icon, tone }) => {
          const laneTopics = topics.filter((tp) => laneForTopic(tp, taskStatsByTopic.get(tp.id)) === key)
          return (
            <section
              key={key}
              data-testid={`topics-lane-${key}`}
              className="at-topic-tray flex min-h-[260px] flex-col rounded-[14px] border border-[var(--line)] bg-[var(--bg-well)]/60 p-3"
            >
              <div className="mb-3 flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--ink)]">
                  <Icon className="h-3.5 w-3.5 text-[var(--signal)]" />
                  <span>{title}</span>
                </div>
                <Badge tone={tone}>{laneTopics.length}</Badge>
              </div>

              <div className="flex-1 space-y-2.5">
                {laneTopics.map((topic) => {
                  const stat = taskStatsByTopic.get(topic.id) ?? { total: 0, done: 0 }
                  const pct = stat.total > 0 ? Math.round((stat.done / stat.total) * 100) : 0
                  return (
                    <button
                      key={topic.id}
                      type="button"
                      data-testid={`topics-kanban-card-${topic.id}`}
                      onClick={() => onOpenTopic(topic.id)}
                      className="at-topic-folder at-paper at-press group w-full rounded-[12px] border border-[var(--line)] bg-[var(--bg-surface)] p-3 text-left transition-transform duration-[var(--dur-micro)] ease-[var(--ease-spring)] hover:-translate-y-0.5 hover:border-[var(--line-strong)] hover:shadow-[var(--shadow-card-hover)] motion-reduce:hover:translate-y-0 cursor-pointer"
                    >
                      <div className="flex items-center gap-2">
                        <span
                          aria-hidden
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: topic.color || 'var(--signal)' }}
                        />
                        <span className="truncate text-xs font-semibold text-[var(--ink)]">{topic.name}</span>
                      </div>
                      {topic.description && (
                        <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-[var(--ink-2)]">
                          {topic.description}
                        </p>
                      )}
                      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-[10px] text-[var(--ink-3)]">
                        <span className="inline-flex items-center gap-1">
                          <Layers className="h-3 w-3" />
                          {topic.modules?.length ?? 0} {zh ? '模块' : 'modules'}
                        </span>
                        <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                          <Calendar className="h-3 w-3" />
                          {(topic.updated_at || topic.created_at || '').slice(0, 10)}
                        </span>
                      </div>
                      {stat.total > 0 && (
                        <div className="mt-2 space-y-1">
                          <div className="flex justify-between font-mono text-[10px] text-[var(--ink-3)]">
                            <span>{zh ? '排期进度' : 'Schedule'}</span>
                            <span>{stat.done}/{stat.total} ({pct}%)</span>
                          </div>
                          <div className="h-1.5 overflow-hidden rounded-full bg-[var(--bg-well)]">
                            <div
                              className="h-full rounded-full bg-[var(--signal)]"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      )}
                    </button>
                  )
                })}
                {laneTopics.length === 0 && (
                  <div className="rounded-[10px] border border-[var(--line)] bg-[var(--bg-surface)]/50 p-4 text-center text-[11px] text-[var(--ink-3)]">
                    {zh ? '当前泳道暂无话题' : 'No topics in this lane'}
                  </div>
                )}
              </div>

              {!readOnly && key === 'ideate' && (
                <button
                  type="button"
                  onClick={onCreateTopic}
                  className="mt-3 inline-flex w-full items-center justify-center gap-1 rounded-[9px] border border-[var(--line)] bg-[var(--bg-surface)] py-1.5 text-[11px] font-medium text-[var(--ink-2)] transition-colors hover:border-[var(--line-strong)] hover:text-[var(--ink)] cursor-pointer"
                >
                  <Plus className="h-3 w-3" />
                  <span>{zh ? '新建话题' : 'New Topic'}</span>
                </button>
              )}
            </section>
          )
        })}
      </div>
    </div>
  )
}
