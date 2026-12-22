import { useQuery } from '@tanstack/react-query'
import type { AcpAgentDTO } from '../../api/endpoints/acp'
import { listProviders } from '../../api/endpoints/ai'
import { getTask, type TaskAgentRun } from '../../api/endpoints/tasks'
import { queryKeys } from '../../state/queryClient'
import { useI18n } from '../../i18n'
import { useUIStore } from '../../state/ui'

const runLabels: Record<string, string> = {
  idle: '空闲', running: '执行中', completed: '已完成', failed: '失败', cancelled: '已取消',
}

export function TaskDetailHistory({ id, agents, onRetry }: {
  id: string
  agents: readonly AcpAgentDTO[]
  onRetry?: (run: TaskAgentRun) => void
}) {
  const { locale } = useI18n()
  const zh = locale === 'zh-CN'
  const history = useQuery({
    queryKey: ['tasks', 'detail', id],
    queryFn: ({ signal }) => getTask(id, signal),
    retry: false,
    refetchInterval: query => query.state.data?.agent_runs?.some(run => run.status === 'running') ? 5000 : false,
  })
  const runs = history.data?.agent_runs ?? []
  const providers = useQuery({
    queryKey: queryKeys.providers,
    queryFn: ({ signal }) => listProviders(signal),
    enabled: runs.some(run => Boolean(run.provider_id)),
    staleTime: 30_000,
    retry: false,
  })
  const runLabel = (run: TaskAgentRun) => {
    const agent = agents.find(a => a.id === run.agent_id) ?? agents.find(a => a.slug === run.agent_id)
    const name = run.agent_name?.trim() || agent?.name || agent?.slug ||
      (run.agent_id.startsWith('agt_') ? (zh ? '未知 Agent' : 'Unknown agent') : run.agent_id)
    const provider = providers.data?.items?.find(item => item.id === run.provider_id)
    return [name, provider?.name, run.model, zh ? runLabels[run.status] ?? run.status : run.status].filter(Boolean).join(' · ')
  }
  return (
    <details data-testid="task-agent-history" className="space-y-2 text-xs text-[var(--ink-2)]">
      <summary className="cursor-pointer">{zh ? 'Agent 执行记录' : 'Agent runs'}{history.isSuccess && ` · ${runs.length}`}</summary>
      {history.isPending && <span aria-busy="true">{zh ? '加载中…' : 'Loading…'}</span>}
      {history.isError && <button type="button" onClick={() => void history.refetch()}>{zh ? '加载失败，重试' : 'Failed to load. Retry'}</button>}
      {history.isSuccess && !runs.length && <p>{zh ? '暂无执行记录' : 'No runs yet'}</p>}
      {runs.map(run => (
        <div key={run.run_id || run.session_id} className="flex items-center gap-2">
          <button type="button" className="flex min-w-0 flex-1 flex-wrap justify-between gap-1 text-left hover:text-[var(--signal)]"
            onClick={() => {
              const state = useUIStore.getState()
              state.setActiveSessionId(run.session_id)
              state.revealAiDrawer('thread')
            }}>
            <span className="break-all">{runLabel(run)}</span>
            <time dateTime={run.created_at}>{new Date(run.created_at).toLocaleString(locale)}</time>
          </button>
          {onRetry && (run.status === 'failed' || run.status === 'cancelled') && (
            <button type="button" className="shrink-0 text-[var(--signal)]" onClick={() => onRetry(run)}>
              {zh ? '重新派发' : 'Run again'}
            </button>
          )}
        </div>
      ))}
    </details>
  )
}
