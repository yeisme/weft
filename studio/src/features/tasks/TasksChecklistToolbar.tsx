import { Bot, Search, User } from 'lucide-react'
import type { TaskPriority } from '../../api/endpoints/tasks'
import type { TopicDTO } from '../../api/endpoints/topics'
import { CustomSelect } from '../../components/ui/CustomSelect'
import { SegmentedPill } from '../../components/ui/SegmentedPill'
import { useI18n } from '../../i18n'
import { TASK_PRIORITIES, taskPriorityLabelKey } from './taskHelpers'

export type TasksAssigneeFilter = 'all' | 'user' | 'agent'

export interface TasksChecklistToolbarProps {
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
  search,
  priorityFilter,
  topicFilter,
  assigneeFilter,
  topics,
  onSearchChange,
  onPriorityChange,
  onTopicChange,
  onAssigneeChange,
}: TasksChecklistToolbarProps) {
  const { t } = useI18n()

  const priorityOptions = [
    { value: 'all', label: t('tasks.priorityAll') },
    ...TASK_PRIORITIES.map((p) => ({ value: p, label: t(taskPriorityLabelKey(p)) })),
  ]
  const topicOptions = [
    { value: 'all', label: t('tasks.topicAll') },
    ...topics.map((tp) => ({ value: tp.id, label: tp.name })),
  ]

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex h-7 items-center gap-1.5 rounded-[8px] border border-[var(--line)] bg-[var(--bg-surface)] px-2.5 focus-within:border-[var(--line-strong)]">
          <Search className="h-3 w-3 text-[var(--ink-3)]" />
          <input
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            data-testid="tasks-search-input"
            placeholder={t('tasks.searchPlaceholder')}
            className="w-36 bg-transparent text-xs text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:outline-none sm:w-44"
          />
        </div>

        <CustomSelect
          value={priorityFilter}
          onChange={(v) => onPriorityChange(v as TaskPriority | 'all')}
          options={priorityOptions}
          variant="compact"
          ariaLabel={t('tasks.filterPriorityAria')}
          dataTestId="tasks-filter-priority"
          className="w-32"
        />
        <CustomSelect
          value={topicFilter}
          onChange={onTopicChange}
          options={topicOptions}
          variant="compact"
          ariaLabel={t('tasks.filterTopicAria')}
          dataTestId="tasks-filter-topic"
          className="w-36"
        />
      </div>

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
    </>
  )
}
