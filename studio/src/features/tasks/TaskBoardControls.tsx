import { CustomSelect } from '../../components/ui/CustomSelect'
import { ArrowDown, ArrowUp, ChevronsLeftRight, ChevronsRightLeft, Undo2 } from 'lucide-react'
import type { AcpAgentDTO } from '../../api/endpoints/acp'
import type { TaskDTO, TaskPriority, TaskStatus } from '../../api/endpoints/tasks'
import { useI18n } from '../../i18n'
import { TASK_PRIORITIES, TASK_STATUSES, taskStatusLabelKey } from './taskHelpers'
import { toggleItem } from './taskBoardPreferences'
import type { TaskBoard } from './useTaskBoard'

const control = 'rounded-[var(--radius-control-sm)] border border-[var(--line)] bg-[var(--bg-surface)] px-2 py-1 text-xs text-[var(--ink-2)] hover:bg-[var(--bg-hover)] disabled:opacity-50'
const icon = 'rounded p-1 hover:bg-[var(--bg-hover)] disabled:opacity-30'

export function TaskBoardControls({ board, tasks, agents, readOnly }: {
  board: TaskBoard
  tasks: readonly TaskDTO[]
  agents: readonly AcpAgentDTO[]
  readOnly: boolean
}) {
  const enabledAgents = agents.filter(agent => agent.enabled && (agent.slug || agent.id))
  const { t, locale } = useI18n()
  const zh = locale === 'zh-CN'
  const { prefs, change, selected, setSelected, chosen, busy } = board
  return (
    <div className="task-board-controls relative flex flex-wrap items-center gap-1.5 text-xs text-[var(--ink-2)]">
      <button type="button" className={control} aria-pressed={prefs.compact} onClick={() => change({ compact: !prefs.compact })}>
        {prefs.compact ? zh ? '紧凑' : 'Compact' : zh ? '舒展' : 'Comfortable'}
      </button>
      <CustomSelect variant="compact" className="w-36" ariaLabel={zh ? '排序' : 'Sort'} value={prefs.manual ? 'manual' : 'auto'}
        onChange={value => change({ manual: value === 'manual' })}
        options={[
          { value: 'auto', label: zh ? '优先级与日期' : 'Priority and date' },
          { value: 'manual', label: zh ? '手动排序' : 'Manual order' },
        ]}/>
      <details className="relative" onKeyDown={event => {
        if (event.key !== 'Escape') return
        event.stopPropagation()
        event.currentTarget.open = false
        event.currentTarget.querySelector('summary')?.focus()
      }}>
        <summary className={control + ' cursor-pointer'}>{zh ? '在制限额' : 'WIP limits'}</summary>
        <div className="weft-popover absolute right-0 z-20 mt-1.5 grid gap-2 rounded-[var(--radius-card)] p-3">
          {TASK_STATUSES.map(status => (
            <label key={status} className="flex items-center justify-between gap-2 whitespace-nowrap">
              {t(taskStatusLabelKey(status))}
              <input className={control + ' w-20'} type="number" min="1" placeholder={zh ? '不限' : 'None'}
                value={prefs.limits[status] ?? ''} onChange={e => {
                  const n = e.target.valueAsNumber
                  change({ limits: { ...prefs.limits, [status]: Number.isSafeInteger(n) && n > 0 ? n : undefined } })
                }}/>
            </label>
          ))}
        </div>
      </details>
      {!readOnly && <>
        <button className={control} type="button" disabled={busy} aria-pressed={!!selected} onClick={() => setSelected(selected ? null : [])}>
          {selected ? zh ? '取消批量' : 'Cancel batch' : zh ? '批量编辑' : 'Batch edit'}
        </button>
        {selected && <>
          <button className={control} disabled={busy} type="button" onClick={() => setSelected(chosen.length === tasks.length ? [] : tasks.map(task => task.id))}>
            {zh ? '全选' : 'Select all'} · {chosen.length}/{tasks.length}
          </button>
          <CustomSelect variant="compact" disabled={busy || !chosen.length} className="w-32" value=""
            ariaLabel={zh ? '批量修改' : 'Apply to selected'} placeholder={zh ? '修改为…' : 'Change to…'}
            options={[
              ...TASK_STATUSES.map(value => ({ value, label: t(taskStatusLabelKey(value)) })),
              ...TASK_PRIORITIES.map(value => ({ value, label: value.toUpperCase() })),
            ]}
            onChange={value => board.apply(value.startsWith('p') ? { priority: value as TaskPriority } : { status: value as TaskStatus })}/>
          <CustomSelect variant="compact" disabled={busy || !chosen.length} className="w-36" value=""
            ariaLabel={zh ? '批量指派' : 'Assign selected tasks'} placeholder={zh ? '指派给…' : 'Assign to…'}
            options={[
              { value: 'user', label: t('tasks.assigneeUser') },
              ...enabledAgents.map(agent => ({ value: 'agent:' + agent.id, label: agent.name, group: t('tasks.assigneeAgent') })),
            ]}
            onChange={value => {
              if (value === 'user') {
                board.apply({ assignee_kind: 'user', assignee_agent_id: '' })
                return
              }
              const agent = enabledAgents.find(a => 'agent:' + a.id === value)
              if (agent) board.apply({ assignee_kind: 'agent', assignee_agent_id: agent.slug || agent.id })
            }}/>
        </>}
        {board.undo && <button type="button" className={control + ' inline-flex items-center gap-1'} disabled={busy} onClick={board.revert}>
          <Undo2 size={12}/>{zh ? '撤销移动' : 'Undo move'}
        </button>}
      </>}
    </div>
  )
}

export function ColumnTools({ board, status, empty }: { board: TaskBoard; status: TaskStatus; empty: boolean }) {
  const { locale, t } = useI18n()
  const { limits, expanded } = board.prefs
  const limit = limits[status]
  const count = board.totals.filter(item => item.status === status).length
  const open = expanded.includes(status)
  const action = locale === 'zh-CN' ? open ? '收窄' : '展开' : open ? 'Narrow' : 'Expand'
  return <>
    {limit && <span className={count > limit ? 'text-[var(--danger)]' : ''} role="status">WIP {count}/{limit}</span>}
    {empty && <button type="button" className={icon} aria-expanded={open} aria-label={action + ' ' + t(taskStatusLabelKey(status))}
      onClick={() => board.change({ expanded: toggleItem(expanded, status) })}>
      {open ? <ChevronsRightLeft size={13}/> : <ChevronsLeftRight size={13}/>}
    </button>}
  </>
}

export function CardTools({ task, items, board }: { task: TaskDTO; items: readonly TaskDTO[]; board: TaskBoard }) {
  const { locale } = useI18n()
  const i = items.indexOf(task)
  const zh = locale === 'zh-CN'
  if (!board.selected && !board.prefs.manual) return null
  return <div className="flex items-center gap-1 text-[var(--ink-2)]">
    {board.selected && <input type="checkbox" aria-label={(zh ? '选择 ' : 'Select ') + task.title} checked={board.selected.includes(task.id)}
      disabled={board.busy} onChange={() => board.toggle(task.id)}/>}
    {board.prefs.manual && <>
      <button type="button" className={icon} disabled={board.busy || i <= 0} aria-label={(zh ? '上移 ' : 'Move up ') + task.title}
        onClick={() => board.move(task, {}, items[i - 1]?.id)}><ArrowUp size={13}/></button>
      <button type="button" className={icon} disabled={board.busy || i === items.length - 1} aria-label={(zh ? '下移 ' : 'Move down ') + task.title}
        onClick={() => board.move(task, {}, items[i + 2]?.id)}><ArrowDown size={13}/></button>
    </>}
  </div>
}

export function dropAnchor(event: React.DragEvent) {
  return (event.target as HTMLElement).closest<HTMLElement>('[data-task-anchor]')?.dataset.taskAnchor
}

export function columnLayout(tasks: readonly TaskDTO[], expanded: TaskStatus[] = [], hover?: string | null) {
  const narrow = TASK_STATUSES.map(status =>
    tasks.length > 0 && status !== hover && !expanded.includes(status) && !tasks.some(t => t.status === status),
  )
  // Four occupied columns fit beside both default rails on a 1440px desktop.
  const widths = narrow.map(empty => empty ? 132 : 200)
  return {
    gridTemplateColumns: widths.map((width, i) => `minmax(${width}px, ${narrow[i] ? '.32' : '1'}fr)`).join(' '),
    minWidth: widths.reduce<number>((width, value) => width + value, 0),
  }
}

export function ProjectFilter({ projects, project, onChange }: {
  projects: readonly { id: string; title: string }[]
  project: string
  onChange: (value: string) => void
}) {
  const zh = useI18n().locale === 'zh-CN'
  return <CustomSelect variant="compact" className="w-36" ariaLabel={zh ? '项目筛选' : 'Filter projects'}
    value={project} onChange={onChange} options={[
      { value: 'all', label: zh ? '全部项目' : 'All projects' },
      ...projects.map(p => ({ value: p.id, label: p.title })),
    ]}/>
}

export function SwimlaneMove({ task, lanes, lane, columns, onMove }: {
  task: TaskDTO
  lanes: readonly { key: string; label: string }[]
  lane: string
  columns: readonly { status: TaskStatus; label: string }[]
  onMove: (lane: string, status: TaskStatus) => void
}) {
  const zh = useI18n().locale === 'zh-CN'
  return <CustomSelect variant="compact" className="w-20" value=""
    ariaLabel={(zh ? '移动 ' : 'Move ') + task.title} placeholder={zh ? '移动' : 'Move'}
    options={[
      ...columns.filter(c => c.status !== task.status).map(c => ({ value: 'status:' + c.status, label: c.label, group: zh ? '状态' : 'Status' })),
      ...lanes.filter(l => l.key !== lane).map(l => ({ value: 'lane:' + l.key, label: l.label, group: zh ? '泳道' : 'Lane' })),
    ]}
    onChange={value => {
      if (value.startsWith('lane:')) onMove(value.slice(5), task.status)
      if (value.startsWith('status:')) onMove(lane, value.slice(7) as TaskStatus)
    }}/>
}
