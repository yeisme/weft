import { Sparkles } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import type { TaskDTO } from '../../api/endpoints/tasks'
import type { CreatorProjectDTO } from '../../api/types.gen'
import { buildBuildUrl } from '../../app/router'
import { DocsIcon, TasksIcon } from '../../components/icons/places'
import { Part } from '../../components/page/Part'
import { Tooltip } from '../../components/ui/Tooltip'
import { useI18n } from '../../i18n'
import { ago } from '../../i18n/ago'
import { useUIStore } from '../../state/ui'
import { taskStatusLabelKey } from '../tasks/taskHelpers'

const SHOWN = 5

/** The documents and tasks that are under way, the last touched first, each with a word to the Agent about what holds it up. */
export function InsightsWork({ docs, tasks }: { docs: readonly CreatorProjectDTO[]; tasks: readonly TaskDTO[] }) {
  const { locale, t } = useI18n()
  const zh = locale === 'zh-CN'
  const navigate = useNavigate()
  const byChange = <T extends { updated_at?: string }>(items: readonly T[]) => [...items].sort((a, b) => (b.updated_at ?? '').localeCompare(a.updated_at ?? '')).slice(0, SHOWN)
  const open = docs.filter((doc) => doc.stage !== 'monetized')
  const undone = tasks.filter((task) => task.status !== 'done')
  const ask = (title: string, kind: 'project' | 'task', id: string) => {
    const ui = useUIStore.getState()
    const about = `@[${title}](weft://${kind}/${id})`
    ui.setAgentContextPrompt(zh ? `看看 ${about} 现在卡在哪里，下一步做什么最好` : `Look at ${about}: what holds it up, and what is the best next step?`)
    ui.revealAiDrawer('thread')
  }
  const line = (kind: 'project' | 'task', id: string, title: string, fact: string, changed: string | undefined, go: () => void) => (
    <div key={id} className="weft-line">
      <span className="weft-line-sign">{kind === 'project' ? <DocsIcon size={17} /> : <TasksIcon size={17} />}</span>
      <button type="button" className="weft-line-name weft-line-reach" data-testid={`insights-${kind}-${id}`} onClick={go}>{title}</button>
      <span className="weft-line-facts"><span>{fact}</span><span>{ago(changed, zh)}</span></span>
      <span className="weft-line-acts">
        <Tooltip label={zh ? '让 Agent 看看' : 'Ask the Agent'}>
          <button type="button" className="weft-icon-btn" data-size="sm" aria-label={zh ? `让 Agent 看看「${title}」` : `Ask the Agent about “${title}”`} onClick={() => ask(title, kind, id)}><Sparkles size={14} strokeWidth={1.8} /></button>
        </Tooltip>
      </span>
    </div>
  )
  return (
    <>
      <Part name={zh ? '文档' : 'Documents'} count={open.length} id="insights-docs" testId="insights-docs">
        {byChange(open).map((doc) => line('project', doc.id, doc.title, t(`stage.${doc.stage}` as const), doc.updated_at, () => navigate(buildBuildUrl(doc.id))))}
        {!open.length && <p className="weft-part-none">{zh ? '没有在写的文档。' : 'No document is under way.'}</p>}
      </Part>
      <Part name={zh ? '任务' : 'Tasks'} count={undone.length} id="insights-tasks" testId="insights-tasks">
        {byChange(undone).map((task) => line('task', task.id, task.title, t(taskStatusLabelKey(task.status)), task.updated_at, () => navigate(`/tasks?task=${encodeURIComponent(task.id)}`)))}
        {!undone.length && <p className="weft-part-none">{tasks.length ? (zh ? '任务都做完了。' : 'All tasks are done.') : zh ? '还没有任务。' : 'No tasks yet.'}</p>}
      </Part>
    </>
  )
}
