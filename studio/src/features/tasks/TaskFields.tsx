import { useMemo, useRef, useState, type ReactNode } from 'react'
import { ArrowUpRight, CalendarDays, Circle, Flag, Layers, Plus, UserRound, X } from 'lucide-react'
import type { AcpAgentDTO } from '../../api/endpoints/acp'
import type { TaskPriority, TaskStatus } from '../../api/endpoints/tasks'
import type { TopicDTO } from '../../api/endpoints/topics'
import type { AssetDTO, CreatorProjectDTO } from '../../api/types.gen'
import { DocsIcon, DoingIcon, DoneIcon, ReviewIcon } from '../../components/icons/places'
import { AssetField } from '../../components/page/AssetChooser'
import { CustomSelect, type CustomSelectOption } from '../../components/ui/CustomSelect'
import { Tooltip } from '../../components/ui/Tooltip'
import { useI18n } from '../../i18n'
import { agentName } from '../ai/agentLabels'
import { AgentFigure, yarnOf } from '../ai/layer/AgentFigure'
import { TagPicker } from '../vault/place/TagPicker'
import '../vault/place/place.css'
import { PRIORITY_COLOR } from './taskActs'
import { TaskDay } from './TaskDay'
import { TASK_PRIORITIES, TASK_STATUSES, taskPriorityLabelKey, taskStatusLabelKey } from './taskHelpers'
import { dueWords } from './taskTimelineHelpers'
import type { TaskValues } from './taskValues'

/** The sign in front of a value. All of them are equally wide, so that the words stand under each other. */
const sign = (what: ReactNode) => <span className="weft-task-sign">{what}</span>
const dot = (color?: string) => sign(<i className="weft-dot" style={color ? { background: color } : undefined} />)
const STATE_SIGN: Readonly<Record<TaskStatus, ReactNode>> = { todo: sign(<Circle size={13} strokeWidth={1.8} />), in_progress: sign(<DoingIcon size={15} />), review: sign(<ReviewIcon size={15} />), done: sign(<DoneIcon size={15} />) }

/** The words a task goes by. One is taken off with its cross, others are found by typing. */
function TaskTags({ tags, readOnly, onChange }: { tags: readonly string[]; readOnly: boolean; onChange: (tags: string[]) => void }) {
  const zh = useI18n().locale === 'zh-CN'
  const add = useRef<HTMLButtonElement>(null)
  const [picking, setPicking] = useState(false)
  // The list of tags knows from a thing which of them it has already.
  const like = useMemo(() => [{ id: '', tags: tags.map((value) => ({ ns: 'tag', value })) }] as unknown as AssetDTO[], [tags])
  return (
    <div className="weft-panel-chips">
      {tags.map((tag) => (
        <span key={tag} className="weft-tagchip"><span>{tag}</span>{!readOnly && <button type="button" className="weft-tagchip-off" aria-label={zh ? `去掉 ${tag}` : `Remove ${tag}`} onClick={() => onChange(tags.filter((other) => other !== tag))}><X size={10} strokeWidth={3} /></button>}</span>
      ))}
      {!readOnly && <button ref={add} type="button" className="weft-tagchip-add" data-testid="task-add-tag" aria-label={zh ? '加标签' : 'Add a tag'} aria-expanded={picking} onClick={() => setPicking((on) => !on)}><Plus size={14} strokeWidth={2} /></button>}
      <TagPicker open={picking} assets={like} anchorRef={add} onClose={() => setPicking(false)} testId="task-tag-picker"
        tagging={{ add: (more) => onChange([...new Set([...tags, ...more.map((tag) => tag.trim().replace(/^#/, '')).filter(Boolean)])]), drop: (tag) => onChange(tags.filter((other) => other !== tag)) }} />
    </div>
  )
}

export interface TaskFieldsProps {
  values: TaskValues
  onChange: (patch: Partial<TaskValues>) => void
  topics: readonly TopicDTO[]
  agents: readonly AcpAgentDTO[]
  projects: readonly CreatorProjectDTO[]
  assets: readonly AssetDTO[]
  readOnly: boolean
  /** Tags and assets are lines like the others, for a new task that seldom has any yet. */
  brief?: boolean
  onOpenProject?: (id: string) => void
}

/** Everything about a task that is chosen and not written. What a thing is stands on the left, how it is on the right, and a press changes it. */
export function TaskFields({ values, onChange, topics, agents, projects, assets, readOnly, brief = false, onOpenProject }: TaskFieldsProps) {
  const { t, locale } = useI18n()
  const zh = locale === 'zh-CN'
  const none = zh ? '没有' : 'None'
  const row = (label: string, control: ReactNode, beside?: ReactNode) => <div className="weft-task-row"><span>{label}</span>{control}{beside}</div>
  /** A value that can be left out is taken away in the same list, as soon as there is one. */
  const choose = (label: string, testId: string, value: string, options: CustomSelectOption[], take: (value: string) => void, { beside, without }: { beside?: ReactNode; without?: string } = {}) => {
    const now = options.find((option) => option.value === value)
    if (readOnly) return value && now ? row(label, <span className="weft-task-value">{now.icon}{now.label}</span>, beside) : null
    return row(label, <CustomSelect value={value} options={value && without ? [{ value: '', label: without, icon: sign(null) }, ...options] : options} placeholder={without} onChange={(next) => { if (next !== value) take(next) }} ariaLabel={label} dataTestId={testId} variant="bare" className="weft-task-choice" />, beside)
  }

  const tags = <TaskTags tags={values.tags} readOnly={readOnly} onChange={(next) => onChange({ tags: next })} />
  const things = <AssetField label={zh ? '素材' : 'Assets'} chosen={values.asset_ids} known={assets} onChange={(asset_ids) => onChange({ asset_ids })} readOnly={readOnly} />
  const topic = topics.find((item) => item.id === values.topic_id)
  const modules = topic?.modules ?? []
  const enabled = agents.filter((agent) => agent.enabled)
  const hands = enabled.map((agent) => ({ value: `agent:${agent.slug || agent.id}`, label: agentName(agent), icon: sign(<AgentFigure state="idle" yarn={yarnOf(agent)} size={16} />) }))
  const doing = values.assignee_kind === 'agent' ? `agent:${values.assignee_agent_id}` : 'user'
  const known = hands.some((hand) => hand.value === doing) || doing === 'user' ? hands : [{ value: doing, label: values.assignee_agent_id === 'weft-byok' ? 'Weft' : 'Agent', icon: sign(<AgentFigure state="idle" size={16} />) }, ...hands]

  return (
    <>
      <div className="weft-task-rows">
        {choose(zh ? '状态' : 'State', 'task-status-select', values.status, TASK_STATUSES.map((value) => ({ value, label: t(taskStatusLabelKey(value)), icon: STATE_SIGN[value] })), (value) => onChange({ status: value as TaskStatus }))}
        {choose(zh ? '紧急' : 'Priority', 'task-priority-select', values.priority, TASK_PRIORITIES.map((value) => ({ value, label: t(taskPriorityLabelKey(value)), icon: sign(<Flag size={13} strokeWidth={1.9} style={{ color: PRIORITY_COLOR[value] }} />) })), (value) => onChange({ priority: value as TaskPriority }))}
        {readOnly ? values.due_at && row(zh ? '日期' : 'Due', <span className="weft-task-value">{sign(<CalendarDays size={14} strokeWidth={1.8} />)}{dueWords(values.due_at, locale)}</span>) : row(zh ? '日期' : 'Due', <TaskDay label={zh ? '日期' : 'Due'} value={values.due_at} onChange={(due_at) => onChange({ due_at })} />)}
        {choose(zh ? '谁来做' : 'Who', 'task-assignee-select', doing, [{ value: 'user', label: zh ? '我自己' : 'Me', icon: sign(<UserRound size={14} strokeWidth={1.8} />) }, ...known],
          (value) => onChange(value === 'user' ? { assignee_kind: 'user', assignee_agent_id: '' } : { assignee_kind: 'agent', assignee_agent_id: value.slice(6) }))}
        {choose(zh ? '话题' : 'Topic', 'task-topic-select', values.topic_id, topics.map((item) => ({ value: item.id, label: item.name, icon: dot(item.color) })), (topic_id) => onChange({ topic_id, module_id: '' }), { without: none })}
        {modules.length > 0 && choose(zh ? '模块' : 'Part', 'task-module-select', values.module_id, modules.map((item) => ({ value: item.id, label: item.name, icon: sign(<Layers size={13} strokeWidth={1.8} />) })), (module_id) => onChange({ module_id }), { without: none })}
        {choose(zh ? '文档' : 'Document', 'task-project-select', values.project_id, [
          ...(values.project_id && !projects.some((item) => item.id === values.project_id) ? [{ value: values.project_id, label: zh ? '另一份文档' : 'Another document', icon: sign(<DocsIcon size={15} />) }] : []),
          ...projects.map((item) => ({ value: item.id, label: item.title || (zh ? '没有名字' : 'Untitled'), icon: sign(<DocsIcon size={15} />) })),
        ], (project_id) => onChange({ project_id }), { without: none, beside: values.project_id && onOpenProject
          ? <Tooltip label={zh ? '打开文档' : 'Open the document'}>
            <button type="button" className="weft-icon-btn" data-size="sm" data-testid="task-open-project-btn" aria-label={zh ? '打开文档' : 'Open the document'} onClick={() => onOpenProject(values.project_id)}><ArrowUpRight size={15} strokeWidth={1.9} /></button>
          </Tooltip> : undefined })}
        {brief && row(zh ? '标签' : 'Tags', tags)}
        {brief && row(zh ? '素材' : 'Assets', things)}
      </div>
      {!brief && (!readOnly || values.tags.length > 0) && <section className="weft-panel-part"><h3>{zh ? '标签' : 'Tags'}</h3>{tags}</section>}
      {!brief && (!readOnly || values.asset_ids.length > 0) && <section className="weft-panel-part"><h3>{zh ? '素材' : 'Assets'}</h3>{things}</section>}
    </>
  )
}
