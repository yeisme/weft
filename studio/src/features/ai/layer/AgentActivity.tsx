import { useContext } from 'react'
import { UNSAFE_NavigationContext } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Square } from 'lucide-react'
import { buildLibraryUrl } from '../../../app/router'
import { agentActivityKeys, getAgentActivity, markActivityRead, type AgentActivityItem } from '../../../api/endpoints/agentActivity'
import { cancelResearchRun } from '../../../api/endpoints/researchRuns'
import type { AcpAgentDTO } from '../../../api/endpoints/acp'
import { formatActionError } from '../../../api/errorMessage'
import { useI18n } from '../../../i18n'
import { useUIStore } from '../../../state/ui'
import { agentPromptLabel } from '../agentPromptLabel'
import { stopAgentTurn } from '../FloatingAgentIslandParts'
import { AgentFigure, yarnOf } from './AgentFigure'
import { ago, type FigureState } from './agentNow'

export function useAgentActivity() {
  return useQuery({ queryKey: agentActivityKeys.list, queryFn: ({ signal }) => getAgentActivity(40, signal), staleTime: 10_000, retry: false }).data
}

const live = (item: AgentActivityItem) => item.status === 'running' || item.status === 'queued'

/** Waits for the person to decide. What a report suggests can be taken or left, so a report waits for nobody. */
export const asks = (item: AgentActivityItem) => item.needs_you && item.kind !== 'research'

/** What a person has not seen yet: something ended while they were elsewhere, or stands still until they answer. */
export const isNews = (item: AgentActivityItem) => (live(item) ? item.needs_you : !item.read)

function stateOf(item: AgentActivityItem): FigureState {
  if (asks(item) || item.status === 'interrupted') return 'waiting'
  if (item.status === 'failed') return 'error'
  if (item.status === 'running') return item.phase === 'searching' || item.phase === 'matching' ? 'searching' : item.phase === 'writing' || item.phase === 'synthesizing' ? 'writing' : 'reading'
  return item.status === 'ok' || item.status === 'partial' ? 'done' : 'idle'
}

function wordsOf(item: AgentActivityItem, zh: boolean): string {
  if (asks(item)) return live(item) ? (zh ? '在等你' : 'Waiting for you') : zh ? '有改动等你确认' : 'Changes wait for your OK'
  switch (item.status) {
    case 'queued': return zh ? '在排队' : 'Waiting its turn'
    case 'running': return item.note || (zh ? '在做' : 'Working')
    case 'failed': return item.error || item.note || (zh ? '没做成' : 'Failed')
    case 'cancelled': return zh ? '停下了' : 'Stopped'
    case 'interrupted': return zh ? '被打断了，可以接着做' : 'Interrupted'
    case 'partial': return [zh ? '只做完一部分' : 'Partly done', item.note].filter(Boolean).join(' · ')
    // How the result begins says more than that there is one.
    default: return [item.needs_you && (zh ? '有整理建议' : 'Has suggestions'), item.note || (item.kind === 'research' ? (zh ? '报告好了' : 'The report is ready') : zh ? '做完了' : 'Done')].filter(Boolean).join(' · ')
  }
}

/** Some of the things Agents did, each opening the place where it happened: the conversation, or the card a report belongs to. */
export function ActivityList({ items, agents, onOpened }: { items: readonly AgentActivityItem[]; agents: readonly AcpAgentDTO[]; onOpened: (item: AgentActivityItem) => void }) {
  const { locale, t } = useI18n()
  const zh = locale === 'zh-CN'
  const qc = useQueryClient()
  const readonly = useUIStore((s) => s.daemonReadonly)
  const read = useMarkRead()
  const router = useContext(UNSAFE_NavigationContext)
  const open = (item: AgentActivityItem) => {
    if (!item.read) read.mutate({ ids: [item.id] })
    if (item.session_id) useUIStore.getState().setActiveSessionId(item.session_id)
    else router?.navigator?.push(buildLibraryUrl({ asset: item.asset_ids[0] }))
    onOpened(item)
  }
  const stop = (item: AgentActivityItem) => {
    const work = item.kind === 'research' ? cancelResearchRun(item.id) : item.session_id ? stopAgentTurn(qc, item.session_id) : Promise.resolve()
    void work.then(() => qc.invalidateQueries({ queryKey: agentActivityKeys.list }), (err) => useUIStore.getState().pushToast({ tone: 'error', ...formatActionError(err, t('common.actionFailed')) }))
  }
  return (
    <ul className="agent-activity-list">
      {items.map((item) => (
        <li key={item.id} data-unread={isNews(item) || undefined}>
          <button type="button" disabled={!item.session_id && !item.asset_ids.length} onClick={() => open(item)}>
            <AgentFigure size={26} state={stateOf(item)} yarn={yarnOf(agents.find((a) => a.id === item.agent_id))} />
            <span><b>{agentPromptLabel(item.title) || (zh ? '没有标题' : 'Untitled')}</b><em>{wordsOf(item, zh)}</em></span>
            <time>{ago(item.finished_at ?? item.created_at, zh)}</time>
          </button>
          {live(item) && <button type="button" className="weft-icon-btn" data-size="sm" disabled={readonly} aria-label={zh ? `停止：${item.title}` : `Stop: ${item.title}`} title={zh ? '停止' : 'Stop'} onClick={() => stop(item)}><Square size={11} fill="currentColor" /></button>}
        </li>
      ))}
    </ul>
  )
}

export function useMarkRead() {
  const qc = useQueryClient()
  return useMutation({ mutationFn: markActivityRead, onSuccess: (next) => { qc.setQueryData(agentActivityKeys.list, next) } })
}

/** What every Agent is doing, what waits for the person, and what is finished. */
export function AgentActivity({ agents, onOpen }: { agents: readonly AcpAgentDTO[]; onOpen: () => void }) {
  const { locale, t } = useI18n()
  const zh = locale === 'zh-CN'
  const query = useQuery({ queryKey: agentActivityKeys.list, queryFn: ({ signal }) => getAgentActivity(40, signal), staleTime: 10_000, retry: false })
  const read = useMarkRead()
  const items = query.data?.items ?? []
  const groups = [
    { name: zh ? '等你' : 'Waiting for you', items: items.filter(asks) },
    { name: zh ? '在做' : 'Going on', items: items.filter((item) => !asks(item) && live(item)) },
    { name: zh ? '做过' : 'Before', items: items.filter((item) => !asks(item) && !live(item)) },
  ].filter((group) => group.items.length > 0)
  return (
    <div className="agent-activity" data-testid="agent-activity">
      {query.isPending ? <div className="agent-sessions-wait" aria-busy="true"><i /><i /><i /></div>
        : query.isError ? <p role="status">{t('ai.dataUnavailable')} <button type="button" onClick={() => void query.refetch()}>{t('ai.retryData')}</button></p>
          : groups.length === 0 ? <p>{zh ? '还没有交代过它做什么。' : 'Nothing has been asked of it yet.'}</p> : groups.map((group) => (
            <section key={group.name}>
              <h5>{group.name}</h5>
              <ActivityList items={group.items} agents={agents} onOpened={(item) => { if (item.session_id) onOpen() }} />
            </section>
          ))}
      {(query.data?.unread ?? 0) > 0 && (
        <button type="button" className="agent-activity-read" disabled={read.isPending} onClick={() => read.mutate({ all: true })}>{zh ? '都看过了' : 'Mark all as read'}</button>
      )}
    </div>
  )
}
