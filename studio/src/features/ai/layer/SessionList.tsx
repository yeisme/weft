import { useState, type RefObject } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Pencil, Search, Trash2, X } from 'lucide-react'
import { acpQueryKeys, listAgentSessions, type AcpAgentDTO, type AgentSessionDTO } from '../../../api/endpoints/acp'
import { agentActivityKeys, deleteAgentSession, renameAgentSession } from '../../../api/endpoints/agentActivity'
import { formatActionError } from '../../../api/errorMessage'
import { Popover } from '../../../components/ui/Popover'
import { useI18n } from '../../../i18n'
import { useUIStore } from '../../../state/ui'
import { agentPromptLabel } from '../agentPromptLabel'
import { AgentFigure, yarnOf } from './AgentFigure'
import { ago } from './agentNow'
import { readHiddenSessions } from './hiddenSessions'

export const sessionTitle = (session: Pick<AgentSessionDTO, 'title'> | undefined, zh: boolean) =>
  agentPromptLabel(session?.title?.trim()) || (zh ? '没有标题的对话' : 'Untitled conversation')

export function useSessions(limit = 40) {
  const [hidden] = useState(readHiddenSessions)
  const query = useQuery({ queryKey: [...acpQueryKeys.sessions, limit], queryFn: ({ signal }) => listAgentSessions({ limit }, signal), staleTime: 10_000, retry: false })
  return { ...query, sessions: (query.data?.items ?? []).filter((session) => !hidden.includes(session.id)) }
}

function Row({ session, agent, active, onPick, onGone }: { session: AgentSessionDTO; agent?: AcpAgentDTO; active: boolean; onPick: () => void; onGone: () => void }) {
  const { locale, t } = useI18n()
  const zh = locale === 'zh-CN'
  const qc = useQueryClient()
  const readonly = useUIStore((s) => s.daemonReadonly)
  const [mode, setMode] = useState<'row' | 'name' | 'delete'>('row')
  const [name, setName] = useState('')
  const [back, setBack] = useState(false) // the row gets the focus back after its question
  const refresh = () => { void qc.invalidateQueries({ queryKey: acpQueryKeys.sessions }); void qc.invalidateQueries({ queryKey: agentActivityKeys.list }) }
  const onError = (err: unknown) => useUIStore.getState().pushToast({ tone: 'error', ...formatActionError(err, t('common.actionFailed')) })
  const rename = useMutation({ mutationFn: (title: string) => renameAgentSession(session.id, title), onSuccess: () => { setMode('row'); refresh(); void qc.invalidateQueries({ queryKey: acpQueryKeys.session(session.id) }) }, onError })
  const remove = useMutation({ mutationFn: () => deleteAgentSession(session.id), onSuccess: () => { refresh(); onGone() }, onError })
  const title = sessionTitle(session, zh)

  if (mode === 'name') {
    return (
      <form className="agent-session" onSubmit={(e) => { e.preventDefault(); if (name.trim()) rename.mutate(name.trim()) }}>
        <input autoFocus value={name} maxLength={120} aria-label={zh ? '对话的名字' : 'Name of the conversation'} className="weft-bare-input"
          onFocus={(e) => e.currentTarget.select()} onChange={(e) => setName(e.currentTarget.value)}
          onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setMode('row') } }} />
        <button type="submit" className="weft-icon-btn" data-size="sm" disabled={!name.trim() || rename.isPending} aria-label={zh ? '保存名字' : 'Save name'}><Check size={14} /></button>
        <button type="button" className="weft-icon-btn" data-size="sm" aria-label={zh ? '不改了' : 'Cancel'} onClick={() => setMode('row')}><X size={14} /></button>
      </form>
    )
  }
  if (mode === 'delete') {
    return (
      <div className="agent-session" role="alertdialog" aria-label={zh ? `删除「${title}」？` : `Delete “${title}”?`}>
        <span>{zh ? '删掉这段对话？找不回来。' : 'Delete this conversation? It cannot be brought back.'}</span>
        <button type="button" autoFocus className="weft-chip" onClick={() => setMode('row')}>{zh ? '留着' : 'Keep'}</button>
        <button type="button" className="weft-chip" data-danger disabled={remove.isPending} onClick={() => remove.mutate()}>{zh ? '删除' : 'Delete'}</button>
      </div>
    )
  }
  return (
    <div className="agent-session" data-active={active || undefined}>
      <button type="button" autoFocus={back} className="agent-session-pick" data-testid={`agent-session-item-${session.id}`} aria-current={active || undefined} onClick={onPick}>
        <AgentFigure size={20} yarn={yarnOf(agent)} state={session.status === 'running' ? 'reading' : session.status === 'failed' ? 'error' : 'idle'} />
        <span>{title}</span>
        <time>{ago(session.updated_at ?? session.created_at, zh)}</time>
      </button>
      {!readonly && (
        <span className="agent-session-tools">
          <button type="button" className="weft-icon-btn" data-size="sm" aria-label={zh ? `改名：${title}` : `Rename: ${title}`} title={zh ? '改名' : 'Rename'} onClick={() => { setName(title); setBack(true); setMode('name') }}><Pencil size={14} /></button>
          <button type="button" className="weft-icon-btn" data-size="sm" data-testid={`agent-session-delete-${session.id}`} aria-label={zh ? `删除：${title}` : `Delete: ${title}`} title={zh ? '删除' : 'Delete'} onClick={() => { setBack(true); setMode('delete') }}><Trash2 size={14} /></button>
        </span>
      )}
    </div>
  )
}

/** Earlier conversations: find one, name it, or throw it away for good. */
export function SessionList({ anchorRef, agents, activeId, onPick, onClose }: {
  anchorRef: RefObject<HTMLElement | null>; agents: readonly AcpAgentDTO[]; activeId: string | null; onPick: (id: string | null) => void; onClose: () => void
}) {
  const { locale, t } = useI18n()
  const zh = locale === 'zh-CN'
  const [q, setQ] = useState('')
  const { sessions, isPending, isError, refetch } = useSessions()
  const words = q.trim().toLowerCase()
  const found = words ? sessions.filter((session) => sessionTitle(session, zh).toLowerCase().includes(words)) : sessions
  return (
    <Popover open anchorRef={anchorRef} onClose={onClose} name="agent-sessions" label={zh ? '以前的对话' : 'Earlier conversations'} align="start" side="bottom" width={380} testId="agent-session-popover" className="agent-sessions">
      {sessions.length > 6 && (
        <label className="weft-search">
          <Search size={14} />
          <input autoFocus type="search" value={q} placeholder={zh ? '找一段对话' : 'Find a conversation'} aria-label={zh ? '找一段对话' : 'Find a conversation'} onChange={(e) => setQ(e.currentTarget.value)} />
        </label>
      )}
      {isPending ? <div className="agent-sessions-wait" aria-busy="true"><i /><i /><i /></div>
        : isError ? <p role="status">{t('ai.dataUnavailable')} <button type="button" onClick={() => void refetch()}>{t('ai.retryData')}</button></p>
          : found.length === 0 ? <p>{words ? (zh ? '没有叫这个名字的' : 'None by that name') : zh ? '还没有聊过' : 'Nothing yet'}</p>
            : (
              <div className="agent-sessions-list">
                {found.map((session) => (
                  <Row key={session.id} session={session} agent={agents.find((a) => a.id === session.agent_id || a.slug === session.agent_slug)} active={session.id === activeId}
                    onPick={() => { onPick(session.id); onClose() }} onGone={() => { if (session.id === activeId) onPick(null) }} />
                ))}
              </div>
            )}
    </Popover>
  )
}
