import { useEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowUp, Check, Loader2, Plus, Square, Wrench } from 'lucide-react'
import {
  acpQueryKeys,
  cancelAgentSession,
  createAgentSession,
  getAgentSession,
  listAcpAgents,
  promptAgentSession,
  type AgentMessageDTO,
} from '../../api/endpoints/acp'
import { applySkillProposal } from '../../api/endpoints/ai'
import { subscribeAgentSSE } from '../../api/sse'
import type { SkillProposalDTO } from '../../api/types.gen'
import { WeftMarkdown } from '../../components/markdown/WeftMarkdown'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { CustomSelect } from '../../components/ui/CustomSelect'
import { useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { formatAgentKind, formatProviderMode, makeDefaultByokAgent } from './agentLabels'

interface AgentThreadViewProps {
  activeQuery?: string
  selectedAssetId: string | null
}

interface StreamBuffer {
  sessionId: string
  text: string
  tools: string[]
  proposals: SkillProposalDTO[]
}

export function AgentThreadView({ activeQuery, selectedAssetId }: AgentThreadViewProps) {
  const { locale, t } = useI18n()
  const qc = useQueryClient()

  const activeAgentId = useUIStore((s) => s.activeAgentId)
  const setActiveAgentId = useUIStore((s) => s.setActiveAgentId)
  const activeSessionId = useUIStore((s) => s.activeSessionId)
  const setActiveSessionId = useUIStore((s) => s.setActiveSessionId)
  const agentStreaming = useUIStore((s) => s.agentStreaming)
  const setAgentStreaming = useUIStore((s) => s.setAgentStreaming)
  const daemonReadonly = useUIStore((s) => s.daemonReadonly)
  const setUndoBanner = useUIStore((s) => s.setUndoBanner)
  const pushToast = useUIStore((s) => s.pushToast)

  const [reply, setReply] = useState('')
  const [sending, setSending] = useState(false)
  const [applyingId, setApplyingId] = useState<string | null>(null)
  const [streamBuf, setStreamBuf] = useState<StreamBuffer | null>(null)
  const bottomRef = useRef<HTMLDivElement>(null)

  const agentsQuery = useQuery({
    queryKey: acpQueryKeys.agents,
    queryFn: ({ signal }) => listAcpAgents(signal),
    staleTime: 20_000,
    retry: false,
  })

  const sessionQuery = useQuery({
    queryKey: activeSessionId ? acpQueryKeys.session(activeSessionId) : ['agentSession', 'none'],
    queryFn: ({ signal }) => getAgentSession(activeSessionId!, signal),
    enabled: Boolean(activeSessionId),
    staleTime: 5_000,
    retry: false,
  })

  const enabledAgents = useMemo(() => {
    const raw = (agentsQuery.data?.items ?? []).filter((a) => a.enabled)
    return raw.length > 0 ? raw : [makeDefaultByokAgent(t)]
  }, [agentsQuery.data?.items, t])

  const currentAgent =
    enabledAgents.find((a) => a.id === activeAgentId || a.slug === activeAgentId) ?? enabledAgents[0]

  useEffect(() => {
    return subscribeAgentSSE((evt) => {
      if (evt.type === 'agent.chunk') {
        const { session_id, kind, delta, content, tool_name, proposals } = evt.payload
        if (!activeSessionId || session_id !== activeSessionId) return
        setStreamBuf((prev) => {
          const base: StreamBuffer =
            prev && prev.sessionId === session_id
              ? prev
              : { sessionId: session_id, text: '', tools: [], proposals: [] }
          const nextChunk = delta ?? content ?? ''
          const nextTools =
            kind === 'tool' && tool_name && !base.tools.includes(tool_name)
              ? [...base.tools, tool_name]
              : base.tools
          const nextProposals =
            proposals && proposals.length > 0 ? [...base.proposals, ...proposals] : base.proposals
          return {
            sessionId: session_id,
            text: kind === 'tool' ? base.text : base.text + nextChunk,
            tools: nextTools,
            proposals: nextProposals,
          }
        })
      } else if (evt.type === 'agent.status') {
        const { session_id, status } = evt.payload
        if (session_id && session_id === activeSessionId && status !== 'running') {
          setStreamBuf(null)
          void qc.invalidateQueries({ queryKey: acpQueryKeys.session(session_id) })
        }
      }
    })
  }, [activeSessionId, qc])

  const messages: AgentMessageDTO[] = sessionQuery.data?.messages ?? []
  const isRunning = agentStreaming || sessionQuery.data?.status === 'running'
  const activeStreamText =
    streamBuf && streamBuf.sessionId === activeSessionId ? streamBuf.text : ''
  const activeStreamTools =
    streamBuf && streamBuf.sessionId === activeSessionId ? streamBuf.tools : []

  useEffect(() => {
    bottomRef.current?.scrollIntoView?.({ block: 'end' })
  }, [messages.length, activeStreamText])

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault()
    const clean = reply.trim()
    if (!clean || daemonReadonly || sending) return
    setSending(true)
    setAgentStreaming(true)
    try {
      let sid = activeSessionId
      if (!sid) {
        const created = await createAgentSession({
          agent_id: currentAgent?.id,
          agent_slug: currentAgent?.slug,
          title: clean.slice(0, 60),
          asset_ids: selectedAssetId ? [selectedAssetId] : undefined,
          query: activeQuery || undefined,
          locale,
        })
        sid = created.id
        setActiveSessionId(created.id)
      }
      setReply('')
      const res = await promptAgentSession(sid, {
        prompt: clean,
        locale,
        asset_ids: selectedAssetId ? [selectedAssetId] : undefined,
        query: activeQuery || undefined,
      })
      const finalStatus = res.session?.status ?? res.status
      if (finalStatus && finalStatus !== 'running') {
        setAgentStreaming(false)
        setStreamBuf(null)
      }
      void qc.invalidateQueries({ queryKey: acpQueryKeys.sessions })
      void qc.invalidateQueries({ queryKey: acpQueryKeys.session(sid) })
    } catch (err) {
      setAgentStreaming(false)
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
    } finally {
      setSending(false)
    }
  }

  const handleCancel = async () => {
    if (!activeSessionId) return
    try {
      await cancelAgentSession(activeSessionId)
      setAgentStreaming(false)
      setStreamBuf(null)
      void qc.invalidateQueries({ queryKey: acpQueryKeys.session(activeSessionId) })
      pushToast({ tone: 'info', title: t('dock.sessionCancelled') })
    } catch (err) {
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
    }
  }

  const handleApplyProposal = async (runId: string, proposalId: string) => {
    if (daemonReadonly || applyingId) return
    setApplyingId(proposalId)
    try {
      const res = await applySkillProposal(runId, proposalId)
      void qc.invalidateQueries({ queryKey: queryKeys.vaultAssetsAll })
      void qc.invalidateQueries({ queryKey: queryKeys.vaultFacets })
      void qc.invalidateQueries({ queryKey: queryKeys.tags })
      void qc.invalidateQueries({ queryKey: queryKeys.projectsAll })
      void qc.invalidateQueries({ queryKey: queryKeys.changes })
      if (activeSessionId) {
        void qc.invalidateQueries({ queryKey: acpQueryKeys.session(activeSessionId) })
      }
      pushToast({ tone: 'success', title: res.message || t('common.applied') })
      if (res.change_id) {
        setUndoBanner({ changeId: res.change_id, summary: res.message || t('common.applied') })
      }
    } catch (err) {
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
    } finally {
      setApplyingId(null)
    }
  }

  return (
    <div data-testid="agent-thread-view" className="flex h-full flex-col overflow-hidden text-xs">
      {/* Compact Session Controls */}
      <div className="flex items-center justify-between gap-1.5 border-b border-[var(--line)] px-3 py-2">
        <CustomSelect
          value={currentAgent?.id ?? 'weft-byok'}
          onChange={setActiveAgentId}
          variant="compact"
          ariaLabel={t('agentBar.pickAgent')}
          className="min-w-0 flex-1"
          options={enabledAgents.map((a) => ({
            value: a.id,
            label: a.name,
            badge: formatAgentKind(a.kind, t),
          }))}
        />
        <Button
          size="xs"
          variant="ghost"
          onClick={() => {
            setActiveSessionId(null)
            setStreamBuf(null)
          }}
        >
          <Plus className="h-3 w-3" />
          <span>{t('dock.newThread')}</span>
        </Button>
        {isRunning && activeSessionId && (
          <Button size="xs" variant="danger" onClick={() => void handleCancel()}>
            <Square className="h-2.5 w-2.5" />
            <span>{t('dock.cancelRun')}</span>
          </Button>
        )}
      </div>

      {/* Scrollable Thread */}
      <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto p-3">
        {messages.length === 0 && !activeStreamText && !isRunning ? (
          <div className="py-10 text-center text-[11px] leading-relaxed text-[var(--ink-3)]">
            {t('dock.emptyThread')}
          </div>
        ) : (
          <>
            {messages.map((msg) => (
              <div key={msg.id} className="space-y-1.5">
                {msg.role === 'user' ? (
                  <div className="ml-6 rounded-[8px] border border-[var(--line)] bg-[var(--bg-well)] px-2.5 py-2 text-xs text-[var(--ink)]">
                    <div className="whitespace-pre-wrap break-words">{msg.content_markdown}</div>
                  </div>
                ) : msg.role === 'tool' ? (
                  <details className="rounded-[6px] border border-[var(--line)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-[11px]">
                    <summary className="flex items-center gap-1.5 font-mono text-[10px] text-[var(--ink-2)] cursor-pointer">
                      <Wrench className="h-3 w-3 shrink-0 text-[var(--ink-3)]" />
                      <span>{msg.tool_name || t('dock.toolCall')}</span>
                    </summary>
                    <pre className="mt-1.5 max-h-36 overflow-auto font-mono text-[10px] text-[var(--ink-3)]">
                      {msg.content_markdown}
                    </pre>
                  </details>
                ) : (
                  <div className="rounded-[8px] border border-[var(--line)] bg-[var(--bg-surface)] p-2.5 space-y-2">
                    <div className="flex items-center justify-between text-[10px] text-[var(--ink-3)]">
                      <Badge tone={msg.provider_mode === 'live_llm' ? 'signal' : 'neutral'}>
                        {formatProviderMode(msg.provider_mode, t)}
                      </Badge>
                      {msg.duration_ms !== undefined && msg.duration_ms > 0 && (
                        <span className="font-mono tabular-nums">{msg.duration_ms}ms</span>
                      )}
                    </div>
                    {msg.content_markdown && (
                      <WeftMarkdown content={msg.content_markdown} compact showToolbar={false} />
                    )}
                    {(msg.proposals ?? []).map((prop) => (
                      <div
                        key={prop.id}
                        className="space-y-1.5 rounded-[6px] border border-[var(--line)] bg-[var(--bg-canvas)] p-2"
                      >
                        <div className="font-medium text-[var(--ink)]">{prop.title}</div>
                        {prop.summary && <p className="text-[11px] text-[var(--ink-2)]">{prop.summary}</p>}
                        {(prop.before_text || prop.after_text) && (
                          <div className="space-y-1 font-mono text-[10px]">
                            {prop.before_text && (
                              <div className="rounded-[4px] bg-[var(--danger-bg)] px-2 py-0.5 text-[var(--danger)]">
                                - {prop.before_text}
                              </div>
                            )}
                            {prop.after_text && (
                              <div className="rounded-[4px] bg-[var(--ok-bg)] px-2 py-0.5 text-[var(--ok)]">
                                + {prop.after_text}
                              </div>
                            )}
                          </div>
                        )}
                        <div className="flex justify-end">
                          {prop.applied ? (
                            <Badge tone="ok">
                              <Check className="h-3 w-3" />
                              {t('common.applied')}
                            </Badge>
                          ) : (
                            <Button
                              size="xs"
                              variant="primary"
                              disabled={daemonReadonly || applyingId === prop.id || !msg.run_id}
                              onClick={() =>
                                msg.run_id && void handleApplyProposal(msg.run_id, prop.id)
                              }
                            >
                              {t('ai.approveAndApply')}
                            </Button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}

            {(activeStreamText || isRunning) && (
              <div
                data-testid="agent-streaming-bubble"
                className="rounded-[8px] border border-[var(--line)] bg-[var(--bg-surface)] p-2.5 space-y-1.5"
              >
                <div className="flex items-center gap-1.5 text-[10px] text-[var(--ink-3)]">
                  <Loader2 className="h-3 w-3 animate-spin text-[var(--signal)]" />
                  <span>{t('dock.streaming')}</span>
                  {activeStreamTools.length > 0 && (
                    <span className="truncate font-mono">· {activeStreamTools.join(', ')}</span>
                  )}
                </div>
                {activeStreamText && (
                  <WeftMarkdown content={activeStreamText} compact showToolbar={false} />
                )}
              </div>
            )}
          </>
        )}
        <div ref={bottomRef} />
      </div>

      {/* Inline Follow-Up Composer */}
      <form onSubmit={(e) => void handleSend(e)} className="border-t border-[var(--line)] p-2.5">
        <div className="flex items-end gap-1.5 rounded-[6px] border border-[var(--line)] bg-[var(--bg-surface)] p-1.5 focus-within:border-[var(--line-strong)]">
          <textarea
            rows={2}
            disabled={daemonReadonly}
            data-testid="drawer-thread-input"
            value={reply}
            onChange={(e) => setReply(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                void handleSend(e)
              }
            }}
            placeholder={t('dock.replyPlaceholder')}
            className="min-w-0 flex-1 resize-none bg-transparent px-1 text-xs text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:outline-none"
          />
          <Button
            type="submit"
            size="xs"
            variant="primary"
            disabled={daemonReadonly || sending || !reply.trim()}
            aria-label={t('agentBar.send')}
          >
            {sending ? <Loader2 className="h-3 w-3 animate-spin" /> : <ArrowUp className="h-3 w-3" />}
          </Button>
        </div>
      </form>
    </div>
  )
}
