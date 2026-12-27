import { useRef, useState } from 'react'
import { Check, CircleDot, Flag, SquareCheck, UserRound, X } from 'lucide-react'
import type { AcpAgentDTO } from '../../api/endpoints/acp'
import { Popover } from '../../components/ui/Popover'
import { Tooltip } from '../../components/ui/Tooltip'
import { useDockStack } from '../../components/ui/useDockStack'
import { useI18n } from '../../i18n'
import '../../components/page/page.css'
import { TASK_PRIORITIES, TASK_STATUSES, taskPriorityLabelKey, taskStatusLabelKey } from './taskHelpers'
import type { TaskBoard } from './useTaskBoard'

/** What can be done with every task that is chosen, at the same place and in the same form as for files. */
export function TaskPickBar({ board, agents, all }: { board: TaskBoard; agents: readonly AcpAgentDTO[]; all: number }) {
  const { locale, t } = useI18n()
  const zh = locale === 'zh-CN'
  const { batchDock } = useDockStack({ floatingAgentVisible: true })
  const [open, setOpen] = useState<'state' | 'priority' | 'who' | null>(null)
  const refs = { state: useRef<HTMLButtonElement>(null), priority: useRef<HTMLButtonElement>(null), who: useRef<HTMLButtonElement>(null) }
  const count = board.chosen.length
  if (!count) return null
  const said = zh ? `已选 ${count} 个` : `${count} selected`
  const tool = (what: keyof typeof refs, label: string, Icon: typeof Flag) => (
    <button ref={refs[what]} type="button" className="weft-tool" data-testid={`task-pick-${what}`} aria-haspopup="menu" aria-expanded={open === what} disabled={board.busy} onClick={() => setOpen((was) => (was === what ? null : what))}><Icon size={15} strokeWidth={1.8} aria-hidden="true" /><span>{label}</span></button>
  )
  const row = (id: string, label: string, run: () => void) => <button key={id} type="button" role="menuitem" className="weft-menu-row" data-testid={`task-pick-${id}`} onClick={() => { setOpen(null); run() }}>{label}</button>
  const lists = {
    state: () => TASK_STATUSES.map((status) => row(status, t(taskStatusLabelKey(status)), () => board.apply({ status }, t(taskStatusLabelKey(status))))),
    priority: () => TASK_PRIORITIES.map((priority) => row(priority, t(taskPriorityLabelKey(priority)), () => board.apply({ priority }, t(taskPriorityLabelKey(priority))))),
    who: () => [
      row('user', zh ? '我自己' : 'Me', () => board.apply({ assignee_kind: 'user', assignee_agent_id: '' }, zh ? '我自己做' : 'Me')),
      ...agents.filter((agent) => agent.enabled && (agent.slug || agent.id)).map((agent) => row(`agent-${agent.id}`, agent.name, () => board.apply({ assignee_kind: 'agent', assignee_agent_id: agent.slug || agent.id }, agent.name))),
    ],
  }
  return (
    <div className={`pointer-events-none absolute inset-x-0 flex justify-center px-4 ${batchDock.className}`} style={{ bottom: 'var(--composer-clear, 100px)' }}>
      <div role="toolbar" aria-label={said} className="weft-pick-bar" data-testid="task-pick-bar">
        <span className="weft-pick-count">{said}</span>
        <button type="button" className="weft-tool" data-testid="task-pick-done" disabled={board.busy} onClick={() => board.apply({ status: 'done' }, t('tasks.statusDone'))}><Check size={15} strokeWidth={2} aria-hidden="true" /><span>{zh ? '完成' : 'Done'}</span></button>
        {tool('state', zh ? '状态' : 'State', CircleDot)}
        {tool('priority', zh ? '紧急' : 'Priority', Flag)}
        {tool('who', zh ? '谁来做' : 'Who', UserRound)}
        <hr />
        {count < all && <Tooltip label={zh ? '全选' : 'Select all'} keys={['⌘', 'A']}><button type="button" className="weft-icon-btn" data-testid="task-pick-all" aria-label={zh ? '全选' : 'Select all'} onClick={board.chooseAll}><SquareCheck size={16} strokeWidth={1.8} /></button></Tooltip>}
        <Tooltip label={zh ? '取消选择' : 'Deselect'} keys={['Esc']}><button type="button" className="weft-icon-btn" data-testid="task-pick-clear" aria-label={zh ? '取消选择' : 'Deselect'} onClick={board.clear}><X size={16} strokeWidth={1.9} /></button></Tooltip>
      </div>
      {open && <Popover open anchorRef={refs[open]} onClose={() => setOpen(null)} name="task-pick" role="menu" label={said} align="start" side="top" width={184} className="p-1.5">{lists[open]()}</Popover>}
    </div>
  )
}
