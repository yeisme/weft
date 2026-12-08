import {
  Bot,
  Calendar,
  Check,
  Circle,
  FileCode2,
  Loader2,
  Play,
  User,
} from 'lucide-react'
import type { TaskDTO } from '../../api/endpoints/tasks'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { useI18n } from '../../i18n'
import {
  classifyDueDate,
  formatShortDueDate,
  taskPriorityLabelKey,
  taskPriorityTone,
} from './taskHelpers'

export interface TaskCardProps {
  task: TaskDTO
  topicName?: string
  topicColor?: string
  moduleName?: string
  readOnly: boolean
  runningAgent: boolean
  onOpen: () => void
  onToggleDone: () => void
  onRunAgent: () => void
  onDragStart?: (e: React.DragEvent<HTMLElement>) => void
}

export function TaskCard({
  task,
  topicName,
  topicColor,
  moduleName,
  readOnly,
  runningAgent,
  onOpen,
  onToggleDone,
  onRunAgent,
  onDragStart,
}: TaskCardProps) {
  const { t } = useI18n()
  const isDone = task.status === 'done'
  const dueState = isDone ? 'none' : classifyDueDate(task.due_at)
  const dueLabel =
    dueState === 'overdue'
      ? t('tasks.overdue')
      : dueState === 'today'
        ? t('tasks.dueToday')
        : formatShortDueDate(task.due_at)
  const tags = task.tags ?? []
  const visibleTags = tags.slice(0, 2)
  const extraTagCount = Math.max(0, tags.length - visibleTags.length)

  return (
    <article
      draggable={!readOnly && Boolean(onDragStart)}
      onDragStart={onDragStart}
      data-testid={`task-card-${task.id}`}
      className="weft-card-interactive group flex flex-col gap-2.5 rounded-[14px] bg-[var(--bg-surface)] p-3"
    >
      {/* Row 1: Toggle Check + Title */}
      <div className="flex items-start gap-2">
        <button
          type="button"
          disabled={readOnly}
          data-testid={`task-toggle-${task.id}`}
          aria-label={isDone ? t('tasks.statusTodo') : t('tasks.statusDone')}
          onClick={(e) => {
            e.stopPropagation()
            onToggleDone()
          }}
          className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border transition-colors cursor-pointer disabled:opacity-45 ${
            isDone
              ? 'border-[var(--ok)] bg-[var(--ok)] text-white'
              : 'border-[var(--line-strong)] bg-[var(--bg-canvas)] text-transparent hover:border-[var(--ink)]'
          }`}
        >
          {isDone ? <Check className="h-2.5 w-2.5 stroke-[2.5]" /> : <Circle className="h-2.5 w-2.5" />}
        </button>

        <button
          type="button"
          onClick={onOpen}
          className="min-w-0 flex-1 text-left cursor-pointer focus-visible:outline-none"
        >
          <div
            className={`line-clamp-2 text-[13px] font-medium leading-snug ${
              isDone ? 'text-[var(--ink-3)] line-through' : 'text-[var(--ink)]'
            }`}
          >
            {task.title}
          </div>
          {task.description_md && (
            <p className="mt-0.5 line-clamp-1 text-[11px] leading-snug text-[var(--ink-3)]">
              {task.description_md
                .replace(/@\[([^\]]+)\]\(weft:\/\/[^)]+\)/g, '@$1')
                .replace(/[#*_`]/g, '')
                .trim()}
            </p>
          )}
        </button>
      </div>

      {/* Row 2: Priority + Topic/Module + Due Date */}
      <div className="flex flex-wrap items-center gap-1.5">
        <Badge tone={taskPriorityTone(task.priority)} className="text-[10px]">
          {t(taskPriorityLabelKey(task.priority))}
        </Badge>

        {topicName && (
          <span className="inline-flex max-w-[155px] items-center gap-1 rounded-full border border-[var(--line)] bg-[var(--bg-canvas)] px-2 py-0.5 text-[10px] text-[var(--ink-2)]">
            <span
              className="h-[6px] w-[6px] shrink-0 rounded-full"
              style={{ backgroundColor: topicColor || 'var(--signal)' }}
            />
            <span className="truncate">
              {moduleName ? `${topicName} · ${moduleName}` : topicName}
            </span>
          </span>
        )}

        {dueLabel && (
          <span
            className={`inline-flex items-center gap-1 font-mono text-[10px] tabular-nums ${
              dueState === 'overdue'
                ? 'font-medium text-[var(--danger)]'
                : dueState === 'today'
                  ? 'font-medium text-[var(--star)]'
                  : 'text-[var(--ink-3)]'
            }`}
          >
            <Calendar className="h-2.5 w-2.5 shrink-0" />
            <span>{dueLabel}</span>
          </span>
        )}
      </div>

      {/* Row 3: Tags + Assignee + Sync badge */}
      <div className="flex items-center justify-between gap-2 pt-0.5 text-[10px] text-[var(--ink-3)]">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          {visibleTags.map((tag) => (
            <span key={tag} className="truncate font-mono text-[10px] text-[var(--ink-2)]">
              #{tag}
            </span>
          ))}
          {extraTagCount > 0 && <span className="font-mono">+{extraTagCount}</span>}
          {task.project_id && (
            <span
              title={
                task.source_md_line
                  ? t('tasks.syncedFromLine', { line: task.source_md_line })
                  : t('tasks.openLinkedProject')
              }
              className="inline-flex items-center gap-0.5 text-[var(--ink-3)]"
            >
              <FileCode2 className="h-2.5 w-2.5" />
            </span>
          )}
        </div>

        <span
          className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-1.5 py-0.5 text-[10px] font-medium ${
            task.assignee_kind === 'agent'
              ? 'border-[var(--signal-border)] bg-[var(--signal-bg)] text-[var(--signal)]'
              : 'border-[var(--line)] bg-[var(--bg-well)] text-[var(--ink-2)]'
          }`}
        >
          {task.assignee_kind === 'agent' ? (
            <Bot className="h-2.5 w-2.5" />
          ) : (
            <User className="h-2.5 w-2.5" />
          )}
          <span>
            {task.assignee_kind === 'agent'
              ? t('tasks.assigneeAgentShort')
              : t('tasks.assigneeMeShort')}
          </span>
        </span>
      </div>

      {/* 1-Click Agent Dispatch on Agent-assigned tasks */}
      {task.assignee_kind === 'agent' && !readOnly && (
        <div className="border-t border-[var(--line)] pt-2">
          <Button
            size="xs"
            variant="secondary"
            disabled={runningAgent}
            data-testid={`task-run-agent-${task.id}`}
            onClick={(e) => {
              e.stopPropagation()
              onRunAgent()
            }}
            className="w-full justify-center"
          >
            {runningAgent ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : (
              <Play className="h-3 w-3" />
            )}
            <span>{runningAgent ? t('tasks.runningAgent') : t('tasks.runAgent')}</span>
          </Button>
        </div>
      )}
    </article>
  )
}
