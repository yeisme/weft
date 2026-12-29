import { useCallback, useContext, useSyncExternalStore } from 'react'
import { QueryClientContext, useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query'
import { acpQueryKeys, listAcpAgents, type AgentSessionDTO } from '../../api/endpoints/acp'
import { listProviders } from '../../api/endpoints/ai'
import { useI18n } from '../../i18n'
import type { ActiveAgentRun } from '../../state/agentRunStore'
import { queryKeys } from '../../state/queryClient'
import { streamKey, type SessionStream, type TurnExecution } from './agentStream'

// Only names are resolved from the current directory. Defaults and pending
// composer choices can change after a turn and cannot identify its executor.
export function AgentExecutionCaption({ execution, agentName, timeline = false }: {
  execution: TurnExecution; agentName?: string; timeline?: boolean
}) {
  const { locale } = useI18n()
  const zh = locale === 'zh-CN'
  const agents = useQuery({
    queryKey: acpQueryKeys.agents, queryFn: ({ signal }) => listAcpAgents(signal),
    enabled: !!execution.agent_id && !agentName, staleTime: 30_000, retry: false,
  })
  const providers = useQuery({
    queryKey: queryKeys.providers, queryFn: ({ signal }) => listProviders(signal),
    enabled: !!execution.provider_id, staleTime: 30_000, retry: false,
  })
  const agent = agents.data?.items?.find(item => item.id === execution.agent_id)
  const provider = providers.data?.items?.find(item => item.id === execution.provider_id)
  const label = [
    agentName || agent?.name || (zh ? '未知 Agent' : 'Unknown agent'),
    execution.provider_id ? provider?.name || (zh ? '未知服务商' : 'Unknown provider') : undefined,
    execution.provider_mode === 'native_tools' ? (zh ? '本地工具' : 'Local tools')
      : execution.model || (zh ? '模型未记录' : 'Model not recorded'),
  ].filter(Boolean).join(' · ')
  return <span data-testid={timeline ? 'agent-run-executor' : 'agent-message-executor'} title={label}
    className="block max-w-full break-words text-[12px] leading-[18px] text-[var(--ink-3)]">{label}</span>
}

// Observe the existing queries without installing a second query function.
// A disabled observer with skipToken here can suppress the thread's SSE refetch.
function useRecordedValue<T>(key: QueryKey) {
  const cache = useQueryClient()
  const subscribe = useCallback((notify: () => void) =>
    cache.getQueryCache().subscribe(event => { if (event.type === 'updated' || event.type === 'removed') notify() }), [cache])
  return useSyncExternalStore(subscribe, () => cache.getQueryData<T>(key))
}

function RecordedRunCaption({ run }: { run: ActiveAgentRun }) {
  const session = useRecordedValue<AgentSessionDTO>(acpQueryKeys.session(run.sessionId))
  const stream = useRecordedValue<SessionStream>(streamKey(run.sessionId))
  const turn = stream?.turns.find(item => item.runId === run.runId)
  const saved = session?.messages?.find(item => item.role === 'assistant' &&
    (item.run_id === run.runId || (turn?.messageId && item.id === turn.messageId)))
  const execution = { ...turn?.execution, ...saved, agent_id: saved?.agent_id || turn?.execution?.agent_id || run.agentId }
  const name = run.agentName !== run.agentId && run.agentId === execution.agent_id ? run.agentName : undefined
  return <AgentExecutionCaption timeline execution={execution} agentName={name} />
}

export function AgentRunCaption({ run }: { run: ActiveAgentRun }) {
  const client = useContext(QueryClientContext)
  if (!client) return run.agentName && run.agentName !== run.agentId ? <span>{run.agentName}</span> : null
  return <RecordedRunCaption run={run} />
}
