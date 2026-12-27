import { Bot } from 'lucide-react'
import type { TaskDTO } from '../../api/endpoints/tasks'
import { DoingIcon, ReviewIcon } from '../../components/icons/places'
import { useI18n } from '../../i18n'
import { PRIORITY_COLOR, type TaskActs } from './taskActs'
import { taskPriorityLabelKey, taskStatusLabelKey } from './taskHelpers'
import { classifyTimelineBucket, dueWords } from './taskTimelineHelpers'

export type TaskFact = 'priority' | 'state' | 'topic' | 'who' | 'due'

/** What is worth knowing about a task beside its name. A fact that is as usual is left out. */
export function TaskFacts({ task, show, topicLookup }: { task: TaskDTO; show: readonly TaskFact[] } & Pick<TaskActs, 'topicLookup'>) {
  const { locale, t } = useI18n()
  const topic = task.topic_id ? topicLookup.get(task.topic_id) : undefined
  const late = task.status !== 'done' && classifyTimelineBucket(task.due_at) === 'overdue'
  const due = dueWords(task.due_at, locale)
  const facts = {
    priority: PRIORITY_COLOR[task.priority] && <b className="font-semibold" style={{ color: PRIORITY_COLOR[task.priority] }} title={t(taskPriorityLabelKey(task.priority))}>{task.priority.toUpperCase()}</b>,
    state: (task.status === 'in_progress' || task.status === 'review') && <>{task.status === 'review' ? <ReviewIcon size={14} /> : <DoingIcon size={14} />}{t(taskStatusLabelKey(task.status))}</>,
    topic: topic && <><i className="weft-dot" style={topic.color ? { background: topic.color } : undefined} /><span className="truncate">{topic.name}</span></>,
    who: task.assignee_kind === 'agent' && <><Bot size={13} aria-hidden="true" />{t('tasks.assigneeAgent')}</>,
    due: due && <span className={late ? 'text-[var(--danger)]' : undefined}>{due}</span>,
  }
  return <>{show.map((fact) => facts[fact] && <span key={fact} data-fact={fact}>{facts[fact]}</span>)}</>
}
