import { useRef, useState } from 'react'
import type { CreateTaskRequest, TaskDTO } from '../../api/endpoints/tasks'
import { useArrowFocus } from '../../components/page/useArrowFocus'
import type { TaskActs } from './taskActs'
import { TaskLine } from './TaskLine'
import { TaskWriter } from './TaskWriter'

/** All of them in one list, the most urgent first. */
export function TaskListView({ tasks, writes = true, onCreateTask, ...acts }: {
  tasks: readonly TaskDTO[]
  writes?: boolean
  onCreateTask: (payload: CreateTaskRequest) => Promise<void>
} & TaskActs) {
  const root = useRef<HTMLDivElement>(null)
  const [held, setHeld] = useState<string | null>(null)
  useArrowFocus(root)
  return (
    <div ref={root} data-testid="tasks-compact-checklist" className="weft-sheet weft-tasks pt-2">
      {writes && !acts.readOnly && <TaskWriter onCreate={onCreateTask} />}
      {tasks.map((task) => <TaskLine key={task.id} task={task} dragging={held === task.id} onHold={setHeld} {...acts} />)}
    </div>
  )
}
