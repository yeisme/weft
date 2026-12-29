import type { AcpAgentDTO } from '../../api/endpoints/acp'
import type { CreateTaskRequest, TaskDTO, UpdateTaskRequest } from '../../api/endpoints/tasks'
import type { TopicDTO } from '../../api/endpoints/topics'
import type { AssetDTO, CreatorProjectDTO } from '../../api/types.gen'
import { InspectorContent, useInspectorHost } from '../../app/InspectorSelection'
import { Modal } from '../../components/ui/Modal'
import { useI18n } from '../../i18n'
import { useUIStore } from '../../state/ui'
import { TaskPanel } from './TaskPanel'
import { TaskSheet } from './TaskSheet'

export interface TaskDetailModalProps {
  open: boolean
  task: TaskDTO | null
  /** What a new one is to begin with. */
  initial?: Partial<CreateTaskRequest>
  topics: readonly TopicDTO[]
  agents: readonly AcpAgentDTO[]
  projects?: readonly CreatorProjectDTO[]
  assets?: readonly AssetDTO[]
  readOnly: boolean
  runningAgent?: boolean
  onClose: () => void
  onCreate: (payload: CreateTaskRequest) => Promise<void>
  onUpdate: (task: TaskDTO, payload: UpdateTaskRequest) => Promise<boolean | void>
  onDelete: (id: string) => Promise<void>
  onStageDispatch?: (task: TaskDTO) => void
  onOpenProject?: (projectId: string) => void
}

/** A task that is there stands beside the page it was pressed on; a new one is asked for in a sheet. */
export function TaskDetailModal({ open, task, initial = {}, projects = [], assets = [], topics, agents, readOnly, runningAgent = false, onClose, onCreate, onUpdate, onDelete, onStageDispatch, onOpenProject }: TaskDetailModalProps) {
  const { locale } = useI18n()
  const beside = Boolean(useInspectorHost())
  if (!task) return open ? <TaskSheet initial={initial} topics={topics} agents={agents} projects={projects} assets={assets} onCreate={onCreate} onClose={onClose} /> : null
  const panel = (
    <TaskPanel key={task.id} task={task} topics={topics} agents={agents} projects={projects} assets={assets} readOnly={readOnly} runningAgent={runningAgent} onUpdate={onUpdate} onDelete={onDelete} onClose={onClose} onOpenProject={onOpenProject}
      onHand={onStageDispatch && ((given) => {
        if (beside) useUIStore.getState().revealAiDrawer('thread')
        else onClose()
        onStageDispatch(given)
      })} />
  )
  if (beside) return <InspectorContent title={task.title} entity={{ kind: 'task', id: task.id, title: task.title }}><section data-testid="task-detail-panel" className="weft-panel">{panel}</section></InspectorContent>
  return <Modal open={open} onClose={onClose} title={locale === 'zh-CN' ? '任务' : 'Task'} widthClass="max-w-xl"><div className="weft-panel-sheet"><section className="weft-panel">{panel}</section></div></Modal>
}
