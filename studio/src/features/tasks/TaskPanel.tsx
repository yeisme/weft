import { useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { ArrowUpRight, Check, Copy, Ellipsis, Loader2, Play, Trash2 } from 'lucide-react'
import type { AcpAgentDTO } from '../../api/endpoints/acp'
import type { TaskAgentRun, TaskDTO, UpdateTaskRequest } from '../../api/endpoints/tasks'
import type { TopicDTO } from '../../api/endpoints/topics'
import type { AssetDTO, CreatorProjectDTO } from '../../api/types.gen'
import { ToolMenu } from '../../components/page/PageTools'
import { Say } from '../../components/page/Part'
import { Question } from '../../components/page/Question'
import type { ContextMenuItem } from '../../components/ui/ContextMenu'
import { GrowingLine } from '../../components/ui/GrowingLine'
import { host } from '../../host'
import { useI18n } from '../../i18n'
import { useUIStore } from '../../state/ui'
import { TaskFields } from './TaskFields'
import { TaskRuns } from './TaskRuns'
import { TaskText } from './TaskText'
import { taskValues, type TaskValues } from './taskValues'
import '../vault/place/place.css'
import './atelierTasks.css'

export interface TaskPanelProps {
  task: TaskDTO
  topics: readonly TopicDTO[]
  agents: readonly AcpAgentDTO[]
  projects: readonly CreatorProjectDTO[]
  assets: readonly AssetDTO[]
  readOnly: boolean
  runningAgent: boolean
  /** Says `false` or throws where it could not be written down. */
  onUpdate: (task: TaskDTO, patch: UpdateTaskRequest) => Promise<boolean | void>
  onDelete: (id: string) => Promise<void>
  /** Shows the Agent, where the words for it wait to be sent. */
  onHand?: (task: TaskDTO) => void
  onOpenProject?: (id: string) => void
  onClose: () => void
}

type Words = Pick<TaskDTO, 'title' | 'description_md'>

/** One task beside the list it is in. Whatever is changed is written down at once, and can be taken back like everything else. */
export function TaskPanel({ task, topics, agents, projects, assets, readOnly, runningAgent, onUpdate, onDelete, onHand, onOpenProject, onClose }: TaskPanelProps) {
  const { locale } = useI18n()
  const zh = locale === 'zh-CN'
  const qc = useQueryClient()
  // What somebody is writing, what was changed and is not in the list yet, and what could not be written down.
  const [draft, setDraft] = useState<Partial<Words>>({})
  const [ahead, setAhead] = useState<{ at: string; is: UpdateTaskRequest }>({ at: task.updated_at, is: {} })
  const [failed, setFailed] = useState<UpdateTaskRequest | null>(null)
  const [asking, setAsking] = useState(false)
  const gone = useRef(false)

  const coming = ahead.at === task.updated_at ? ahead.is : {}
  const now: TaskDTO = { ...task, ...coming }
  const title = draft.title ?? now.title
  const text = draft.description_md ?? now.description_md ?? ''
  const done = now.status === 'done'

  const save = async (patch: UpdateTaskRequest) => {
    setFailed(null)
    setAhead({ at: task.updated_at, is: { ...coming, ...patch } })
    if (await onUpdate(task, patch).then((ok) => ok !== false, () => false)) return
    // What was written stays where it was written.
    const { title: name, description_md: words } = patch
    setAhead({ at: task.updated_at, is: coming })
    setDraft((was) => ({ ...(name !== undefined && { title: name }), ...(words !== undefined && { description_md: words }), ...was }))
    setFailed(patch)
  }
  const writeDown = (words: Partial<Words> = draft) => {
    const patch: UpdateTaskRequest = {}
    const name = words.title?.trim()
    if (name && name !== now.title) patch.title = name
    if (words.description_md !== undefined && words.description_md.trim() !== (now.description_md ?? '').trim()) patch.description_md = words.description_md.trim()
    setDraft({})
    if (!readOnly && !gone.current && Object.keys(patch).length) void save(patch)
  }
  // Going to another task, or away from the page, does not lose the last words.
  const last = useRef(writeDown)
  useEffect(() => { last.current = writeDown })
  useEffect(() => () => last.current(), [])

  const set = (patch: Partial<TaskValues>) => { if (!readOnly) void save(patch) }
  const hand = (run?: TaskAgentRun) => {
    if (!onHand || readOnly || runningAgent || useUIStore.getState().dispatchingTaskId) return
    writeDown()
    // An older run may name its agent by a short name. What is chosen beside the words goes by the id.
    const agent = run && (agents.find((item) => item.id === run.agent_id) ?? agents.find((item) => item.slug === run.agent_id))
    const id = agent?.id ?? run?.agent_id
    qc.setQueryData(['taskAgentTarget', task.id], run && id ? { agent_id: id, provider_id: run.provider_id, model: run.model } : null)
    onHand(id ? { ...now, assignee_agent_id: id } : now)
  }
  const drop = async () => {
    setAsking(false)
    gone.current = true
    try { await onDelete(task.id); onClose() } catch { gone.current = false }
  }

  const written = task.created_at ? new Date(task.created_at) : null
  const icon = 'h-4 w-4'
  const more: ContextMenuItem[] = [
    { id: 'copy', label: zh ? '拷贝引用' : 'Copy reference', icon: <Copy className={icon} />, onSelect: () => void host.copyText(`@[${now.title}](weft://task/${task.id})`).then(() => useUIStore.getState().pushToast({ tone: 'success', title: zh ? '已拷贝，粘到文档或对话里就是这个任务' : 'Copied. Paste it into a document or a chat.' }), () => undefined) },
    ...(now.project_id && onOpenProject ? [{ id: 'project', label: zh ? '打开文档' : 'Open the document', icon: <ArrowUpRight className={icon} />, onSelect: () => onOpenProject(now.project_id!) }] : []),
    ...(readOnly ? [] : [{ id: 'line', divider: true }, { id: 'delete', label: zh ? '删除' : 'Delete', icon: <Trash2 className={icon} />, danger: true, onSelect: () => setAsking(true) }]),
  ]

  return (
    <div data-testid="task-detail-form">
      <div className="weft-task-head">
        <button type="button" className="weft-tick" data-testid="task-detail-tick" disabled={readOnly} aria-pressed={done} aria-label={done ? (zh ? '改回待办' : 'Not done') : zh ? '标记完成' : 'Mark as done'} onClick={() => set({ status: done ? 'todo' : 'done' })}><Check size={11} strokeWidth={3} /></button>
        <GrowingLine value={title} disabled={readOnly} data-testid="task-title-input" data-done={done || undefined} aria-label={zh ? '任务名' : 'Name of the task'} className="weft-panel-name weft-panel-title" onChange={(next) => setDraft((was) => ({ ...was, title: next }))} onBlur={() => writeDown()} />
      </div>
      <p className="weft-panel-sub">
        {written && !Number.isNaN(written.getTime()) && (zh ? `${written.toLocaleDateString(locale, { month: 'long', day: 'numeric' })}记下` : `Added ${written.toLocaleDateString(locale, { month: 'short', day: 'numeric' })}`)}
        {task.source_md_line ? <> · {zh ? `和文档第 ${task.source_md_line} 行同步` : `synced with line ${task.source_md_line} of the document`}</> : null}
      </p>
      <div className="weft-panel-acts">
        {!readOnly && onHand ? (
          <button type="button" className="weft-tool -ml-2.5" data-testid="task-modal-run-agent-btn" disabled={runningAgent} aria-busy={runningAgent} onClick={() => hand()}>{runningAgent ? <Loader2 className={`${icon} animate-spin`} /> : <Play className={icon} strokeWidth={1.8} />}<span>{runningAgent ? (zh ? '交过去了…' : 'Handing over…') : zh ? '交给 Agent 做' : 'Hand to an agent'}</span></button>
        ) : <i />}
        <span><ToolMenu name="task-more" label={zh ? '更多' : 'More'} icon={<Ellipsis size={17} strokeWidth={1.9} />} items={more} testId="task-more-btn" menuTestId="task-more-menu" /></span>
      </div>
      {failed && <Say tone="bad" role="alert" testId="task-not-saved">{zh ? '没存上，写的还在这里。' : 'Not saved. What you wrote is still here.'}<button type="button" className="weft-tool" data-size="sm" onClick={() => { setDraft({}); void save(failed) }}>{zh ? '再试一次' : 'Try again'}</button></Say>}

      <TaskText value={text} readOnly={readOnly} onChange={(next) => setDraft((was) => ({ ...was, description_md: next }))} onCommit={(next) => writeDown({ ...draft, description_md: next })} />
      <TaskFields values={taskValues(now)} onChange={set} topics={topics} agents={agents} projects={projects} assets={assets} readOnly={readOnly} onOpenProject={onOpenProject} />
      <TaskRuns id={task.id} agents={agents} onRetry={!readOnly && onHand && !runningAgent ? hand : undefined} />

      {asking && <Question testId="task-detail-delete" title={zh ? `删除「${now.title}」？` : `Delete “${now.title}”?`} body={zh ? '任务和它的说明会一起删掉，不能撤销。' : 'The task and its notes are deleted. This cannot be undone.'} yes={zh ? '删除' : 'Delete'} onNo={() => setAsking(false)} onYes={() => void drop()} />}
    </div>
  )
}
