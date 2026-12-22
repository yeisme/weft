import { useState, type ReactNode } from 'react'
import './taskToolbar.css'
import { Bot, Search, SlidersHorizontal, User } from 'lucide-react'
import type { TaskPriority } from '../../api/endpoints/tasks'
import type { TopicDTO } from '../../api/endpoints/topics'
import { CustomSelect } from '../../components/ui/CustomSelect'
import { SegmentedPill } from '../../components/ui/SegmentedPill'
import { useI18n } from '../../i18n'
import { TASK_PRIORITIES, taskPriorityLabelKey } from './taskHelpers'

export type TasksAssigneeFilter = 'all' | 'user' | 'agent'

export interface TasksChecklistToolbarProps {
  children?: ReactNode
  filtered?: boolean
  search: string
  priorityFilter: string
  topicFilter: string
  assigneeFilter: TasksAssigneeFilter
  topics: readonly TopicDTO[]
  onSearchChange: (value: string) => void
  onPriorityChange: (value: TaskPriority | 'all') => void
  onTopicChange: (value: string) => void
  onAssigneeChange: (value: TasksAssigneeFilter) => void
}

export function TasksChecklistToolbar({
  children, filtered, search,
  priorityFilter,
  topicFilter,
  assigneeFilter,
  topics,
  onSearchChange,
  onPriorityChange,
  onTopicChange,
  onAssigneeChange,
}: TasksChecklistToolbarProps) {
  const { t, locale } = useI18n()
  const [expanded, setExpanded] = useState(false)

  const priorityOptions = [
    { value: 'all', label: t('tasks.priorityAll') },
    ...TASK_PRIORITIES.map((p) => ({ value: p, label: t(taskPriorityLabelKey(p)) })),
  ]
  const topicOptions = [
    { value: 'all', label: t('tasks.topicAll') },
    ...topics.map((tp) => ({ value: tp.id, label: tp.name })),
  ]

  return (
    <div className="task-filter-bar at-well mb-3" data-testid="tasks-filter-strip">
      <div className="flex flex-wrap items-center gap-2">
        <div className="task-filter-search flex h-7 min-w-0 items-center gap-1.5 rounded-[8px] border border-[var(--line)] bg-[var(--bg-surface)] px-2.5 focus-within:border-[var(--line-strong)]">
          <Search className="h-3 w-3 text-[var(--ink-3)]" />
          <input
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            data-testid="tasks-search-input"
            placeholder={t('tasks.searchPlaceholder')}
            className="min-w-0 w-36 bg-transparent text-xs text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:outline-none sm:w-44"
          />
        </div>

        <button className="task-filter-toggle flex shrink-0 items-center gap-1 rounded-lg px-2 text-xs text-[var(--ink-2)] hover:bg-[var(--bg-hover)]"
          aria-expanded={expanded} type="button" onClick={() => setExpanded(open => !open)}>
          <SlidersHorizontal size={14} />
          {locale === 'zh-CN' ? '筛选与显示' : 'View options'}
          {filtered && <span aria-hidden="true" className="size-1.5 rounded-full bg-[var(--signal)]" />}
        </button>
        <div className="task-filter-options" data-expanded={expanded}>
          <CustomSelect
            value={priorityFilter}
            onChange={(v) => onPriorityChange(v as TaskPriority | 'all')}
            options={priorityOptions}
            variant="compact"
            ariaLabel={t('tasks.filterPriorityAria')}
            dataTestId="tasks-filter-priority"
            className="w-28"
          />
          <CustomSelect
            value={topicFilter}
            onChange={onTopicChange}
            options={topicOptions}
            variant="compact"
            ariaLabel={t('tasks.filterTopicAria')}
            dataTestId="tasks-filter-topic"
            className="w-32"
          />
          <SegmentedPill<TasksAssigneeFilter>
            value={assigneeFilter}
            onChange={onAssigneeChange}
            size="xs"
            ariaLabel={t('tasks.filterAssigneeAria')}
            options={[
              { value: 'all', label: t('tasks.assigneeAll'), testId: 'tasks-assignee-filter-all' },
              {
                value: 'user',
                label: t('tasks.assigneeUser'),
                icon: <User className="h-3 w-3" />,
                testId: 'tasks-assignee-filter-user',
              },
              {
                value: 'agent',
                label: t('tasks.assigneeAgent'),
                icon: <Bot className="h-3 w-3" />,
                testId: 'tasks-assignee-filter-agent',
              },
            ]}
          />
          {children}
        </div>
      </div>
    </div>
  )
}
