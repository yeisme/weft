import { useState } from 'react'
import type { AcpAgentDTO } from '../../api/endpoints/acp'
import type { CreateTaskRequest } from '../../api/endpoints/tasks'
import type { TopicDTO } from '../../api/endpoints/topics'
import type { AssetDTO, CreatorProjectDTO } from '../../api/types.gen'
import { FormSheet } from '../../components/ui/FormSheet'
import { Input } from '../../components/ui/Input'
import { useI18n } from '../../i18n'
import { TaskFields } from './TaskFields'
import { TaskText } from './TaskText'
import { taskValues } from './taskValues'
import './atelierTasks.css'

/** A new task: what has to be done, and as much about it as somebody wants to say now. */
export function TaskSheet({ initial, topics, agents, projects, assets, onCreate, onClose }: {
  initial: Partial<CreateTaskRequest>
  topics: readonly TopicDTO[]
  agents: readonly AcpAgentDTO[]
  projects: readonly CreatorProjectDTO[]
  assets: readonly AssetDTO[]
  onCreate: (payload: CreateTaskRequest) => Promise<void>
  onClose: () => void
}) {
  const { locale, t } = useI18n()
  const zh = locale === 'zh-CN'
  const [title, setTitle] = useState(initial.title ?? '')
  const [text, setText] = useState(initial.description_md ?? '')
  const [values, setValues] = useState(() => taskValues(initial))
  return (
    <FormSheet testId="task-detail" title={t('tasks.newTask')} yes={t('common.create')} ready={Boolean(title.trim())} widthClass="max-w-lg" onClose={onClose} onSubmit={() => onCreate({ title: title.trim(), description_md: text.trim(), ...values })}>
      <div className="grid gap-2">
        <Input size="lg" autoFocus data-testid="task-title-input" aria-label={zh ? '任务名' : 'Name of the task'} placeholder={zh ? '要做什么' : 'What has to be done'} value={title} onChange={(e) => setTitle(e.target.value)} />
        <TaskText value={text} onChange={setText} />
      </div>
      <TaskFields brief values={values} onChange={(patch) => setValues((was) => ({ ...was, ...patch }))} topics={topics} agents={agents} projects={projects} assets={assets} readOnly={false} />
    </FormSheet>
  )
}
