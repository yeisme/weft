import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { AcpAgentDTO } from '../../api/endpoints/acp'
import { listProviders } from '../../api/endpoints/ai'
import { getTask, type TaskAgentRun } from '../../api/endpoints/tasks'
import { useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { agentName } from '../ai/agentLabels'
import { AgentFigure, yarnOf } from '../ai/layer/AgentFigure'

const FEW = 4
const HOW: Readonly<Record<string, readonly [zh: string, en: string, tone?: 'bad']>> = { running: ['正在做', 'at work'], failed: ['没做完', 'did not finish', 'bad'], cancelled: ['停下了', 'stopped'] }

/** What agents did for this task, the last one first. A press opens what was said; one that did not finish can be asked again. */
export function TaskRuns({ id, agents, onRetry }: { id: string; agents: readonly AcpAgentDTO[]; onRetry?: (run: TaskAgentRun) => void }) {
  const { locale } = useI18n()
  const zh = locale === 'zh-CN'
  const [all, setAll] = useState(false)
  const history = useQuery({
    queryKey: ['tasks', 'detail', id], queryFn: ({ signal }) => getTask(id, signal), retry: false,
    refetchInterval: (query) => (query.state.data?.agent_runs?.some((run) => run.status === 'running') ? 5000 : false),
  })
  const runs = history.data?.agent_runs ?? []
  const providers = useQuery({ queryKey: queryKeys.providers, queryFn: ({ signal }) => listProviders(signal), enabled: runs.some((run) => Boolean(run.provider_id)), staleTime: 30_000, retry: false })
  if (!runs.length && !history.isError) return null

  const open = (run: TaskAgentRun) => {
    const state = useUIStore.getState()
    state.setActiveSessionId(run.session_id)
    state.revealAiDrawer('thread')
  }
  return (
    <section className="weft-panel-part" data-testid="task-agent-history">
      <h3>{zh ? `Agent 做过 ${runs.length} 次` : `Agents worked on it (${runs.length})`}</h3>
      {history.isError && <p className="weft-panel-none">{zh ? '没读到记录。' : 'Could not read what was done. '}<button type="button" onClick={() => void history.refetch()}>{zh ? '再试一次' : 'Try again'}</button></p>}
      <div className="weft-task-runs">
        {runs.slice(0, all ? undefined : FEW).map((run) => {
          const agent = agents.find((item) => item.id === run.agent_id) ?? agents.find((item) => item.slug === run.agent_id)
          const name = run.agent_name?.trim() || (agent ? agentName(agent) : run.agent_id.startsWith('agt_') ? (zh ? '一个 Agent' : 'An agent') : run.agent_id)
          const how = HOW[run.status]
          const when = new Date(run.created_at)
          return (
            <div key={run.run_id || run.session_id}>
              <button type="button" onClick={() => open(run)}>
                <AgentFigure state={run.status === 'running' ? 'writing' : run.status === 'completed' ? 'done' : run.status === 'failed' ? 'error' : 'idle'} yarn={yarnOf(agent)} size={20} />
                <span><b>{[name, providers.data?.items?.find((item) => item.id === run.provider_id)?.name, run.model].filter(Boolean).join(' · ')}</b>
                  <small>{how && <em data-tone={how[2]}>{zh ? how[0] : how[1]}</em>}<time dateTime={run.created_at}>{when.toLocaleString(locale, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</time></small></span>
              </button>
              {onRetry && (run.status === 'failed' || run.status === 'cancelled') && <button type="button" className="weft-tool" data-size="sm" onClick={() => onRetry(run)}>{zh ? '再来一次' : 'Run again'}</button>}
            </div>
          )
        })}
      </div>
      {runs.length > FEW && <p className="weft-panel-none"><button type="button" aria-expanded={all} onClick={() => setAll(!all)}>{all ? (zh ? '只看最近的' : 'Only the last ones') : zh ? '全部看看' : 'Show all of them'}</button></p>}
    </section>
  )
}
