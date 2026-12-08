import { useEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowUp, Loader2, X } from 'lucide-react'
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
import { Button } from '../../components/ui/Button'
import { host } from '../../host'
import { useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { makeDefaultByokAgent } from './agentLabels'
import { AgentMentionPopover } from './AgentMentionPopover'
import type { AgentMentionItem, AgentSlashItem } from './agentMentionData'
import { AgentSessionBar } from './AgentSessionBar'
import { AgentThreadBubble } from './AgentThreadBubble'
import { runAgentSlashCommand, saveMarkdownNoteToCanvas } from './canvasNoteHelper'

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
  const openQuickCreate = useUIStore((s) => s.openQuickCreate)
  const pushToast = useUIStore((s) => s.pushToast)

  const [reply, setReply] = useState('')
  const [selectedSkillSlug, setSelectedSkillSlug] = useState<string | null>(null)
  const [attachedAssetIds, setAttachedAssetIds] = useState<string[]>([])
  const [mentionOpen, setMentionOpen] = useState(false)
  const [sending, setSending] = useState(false)
  const [applyingId, setApplyingId] = useState<string | null>(null)
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null)
  const [savedCanvasMsgId, setSavedCanvasMsgId] = useState<string | null>(null)
  const [streamBuf, setStreamBuf] = useState<StreamBuffer | null>(null)
  const bottomRef = useRef<HTMLDivElement>(null)
  const composerRef = useRef<HTMLTextAreaElement>(null)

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

  const handleCopyReply = async (msg: AgentMessageDTO) => {
    if (!msg.content_markdown) return
    await host.copyText(msg.content_markdown)
    setCopiedMsgId(msg.id)
    pushToast({ tone: 'success', title: t('common.copied') })
    setTimeout(() => setCopiedMsgId((curr) => (curr === msg.id ? null : curr)), 1600)
  }

  const handleSaveToCanvas = async (msg: AgentMessageDTO) => {
    if (!msg.content_markdown || daemonReadonly) return
    try {
      await saveMarkdownNoteToCanvas({
        qc,
        markdown: msg.content_markdown,
        fallbackTitle: t('dock.saveToCanvas'),
        undoLabel: () => t('dock.undoSaveCanvasLabel'),
      })
      setSavedCanvasMsgId(msg.id)
      pushToast({ tone: 'success', title: t('dock.savedToCanvasToast') })
      setTimeout(() => setSavedCanvasMsgId((curr) => (curr === msg.id ? null : curr)), 1600)
    } catch (err) {
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
    }
  }

  const handleSelectMention = (item: AgentMentionItem) => {
    if (item.kind === 'asset') {
      setAttachedAssetIds((prev) => (prev.includes(item.id) ? prev : [...prev, item.id]))
    }
  }

  const handleSelectSlash = (item: AgentSlashItem, remainingText?: string) => {
    runAgentSlashCommand({
      item,
      remainingText,
      currentInput: reply,
      t,
      openQuickCreate,
      pushToast,
      setInput: setReply,
      setSelectedSkillSlug,
      onDropCanvasNote: async (text) => {
        setReply('')
        try {
          await saveMarkdownNoteToCanvas({
            qc,
            markdown: text,
            fallbackTitle: t('dock.saveToCanvas'),
            undoLabel: (title) => t('agentBar.canvasUndoLabel', { title }),
          })
          pushToast({ tone: 'success', title: t('agentBar.canvasAddedToast') })
        } catch (err) {
          pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
        }
      },
    })
  }

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault()
    const clean = reply.trim()
    if ((!clean && !selectedSkillSlug) || daemonReadonly || sending) return
    const effectivePrompt = selectedSkillSlug ? clean || `/${selectedSkillSlug}` : clean
    const allAssetIds = Array.from(new Set([...attachedAssetIds, ...(selectedAssetId ? [selectedAssetId] : [])]))
    setSending(true)
    setAgentStreaming(true)
    try {
      let sid = activeSessionId
      if (!sid) {
        const created = await createAgentSession({
          agent_id: currentAgent?.id,
          agent_slug: currentAgent?.slug,
          title: effectivePrompt.slice(0, 60),
          asset_ids: allAssetIds.length > 0 ? allAssetIds : undefined,
          query: activeQuery || undefined,
          locale,
        })
        sid = created.id
        setActiveSessionId(created.id)
      }
      setReply('')
      const skillToSend = selectedSkillSlug
      setSelectedSkillSlug(null)
      setAttachedAssetIds([])
      const res = await promptAgentSession(sid, {
        prompt: effectivePrompt,
        locale,
        asset_ids: allAssetIds.length > 0 ? allAssetIds : undefined,
        query: activeQuery || undefined,
        skill_slug: skillToSend || undefined,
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
      for (const k of [queryKeys.vaultAssetsAll, queryKeys.vaultFacets, queryKeys.tags, queryKeys.projectsAll, queryKeys.changes]) {
        void qc.invalidateQueries({ queryKey: k })
      }
      if (activeSessionId) void qc.invalidateQueries({ queryKey: acpQueryKeys.session(activeSessionId) })
      pushToast({ tone: 'success', title: res.message || t('common.applied') })
      if (res.change_id) setUndoBanner({ changeId: res.change_id, summary: res.message || t('common.applied') })
    } catch (err) {
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
    } finally {
      setApplyingId(null)
    }
  }

  return (
    <div data-testid="agent-thread-view" className="flex h-full flex-col overflow-hidden text-xs">
      <AgentSessionBar
        enabledAgents={enabledAgents}
        currentAgent={currentAgent}
        activeSessionId={activeSessionId}
        isRunning={isRunning}
        daemonReadonly={daemonReadonly}
        onSelectAgent={setActiveAgentId}
        onSelectSession={(id) => { setActiveSessionId(id); setStreamBuf(null) }}
        onNewSession={() => { setActiveSessionId(null); setStreamBuf(null) }}
        onCancel={() => void handleCancel()}
      />

      <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto p-3">
        {messages.length === 0 && !activeStreamText && !isRunning ? (
          <div className="py-10 text-center text-[11px] leading-relaxed text-[var(--ink-3)]">
            {t('dock.emptyThread')}
          </div>
        ) : (
          <>
            {messages.map((msg) => (
              <AgentThreadBubble
                key={msg.id}
                msg={msg}
                daemonReadonly={daemonReadonly}
                applyingId={applyingId}
                copied={copiedMsgId === msg.id}
                savedToCanvas={savedCanvasMsgId === msg.id}
                onCopy={(item) => void handleCopyReply(item)}
                onSaveToCanvas={(item) => void handleSaveToCanvas(item)}
                onApplyProposal={(runId, propId) => void handleApplyProposal(runId, propId)}
              />
            ))}

            {(activeStreamText || isRunning) && (
              <div
                data-testid="agent-streaming-bubble"
                className="space-y-1.5 rounded-[12px] border border-[var(--line)] bg-[var(--bg-surface)] p-3"
              >
                <div className="flex items-center gap-1.5 text-[10px] text-[var(--ink-3)]">
                  <Loader2 className="h-3 w-3 animate-spin text-[var(--signal)]" />
                  <span>{t('dock.streaming')}</span>
                  {activeStreamTools.length > 0 && (
                    <span className="truncate font-mono">· {activeStreamTools.join(', ')}</span>
                  )}
                </div>
                {activeStreamText && (
                  <WeftMarkdown content={activeStreamText} compact showToolbar={false} hideMeta />
                )}
              </div>
            )}
          </>
        )}
        <div ref={bottomRef} />
      </div>

      <form onSubmit={(e) => void handleSend(e)} className="relative border-t border-[var(--line)] p-2.5">
        <AgentMentionPopover
          textareaRef={composerRef}
          value={reply}
          onChange={setReply}
          placement="top"
          disabled={daemonReadonly}
          onSelectMention={handleSelectMention}
          onSelectSlash={handleSelectSlash}
          onOpenChange={setMentionOpen}
        />

        {selectedSkillSlug && (
          <div className="mb-1.5 flex items-center gap-1">
            <span
              data-testid="drawer-selected-skill"
              className="inline-flex items-center gap-1 rounded-full border border-[var(--signal-border)] bg-[var(--signal-bg)] px-2 py-0.5 font-mono text-[10px] text-[var(--signal)]"
            >
              <span>/{selectedSkillSlug}</span>
              <button
                type="button"
                aria-label={t('common.remove')}
                onClick={() => setSelectedSkillSlug(null)}
                className="hover:opacity-70 cursor-pointer"
              >
                <X className="h-2.5 w-2.5" />
              </button>
            </span>
          </div>
        )}

        <div className="flex items-end gap-1.5 rounded-[12px] border border-[var(--line)] bg-[var(--bg-surface)] p-1.5 focus-within:border-[var(--line-strong)]">
          <textarea
            ref={composerRef}
            rows={2}
            disabled={daemonReadonly}
            data-testid="drawer-thread-input"
            value={reply}
            onChange={(e) => setReply(e.target.value)}
            onKeyDown={(e) => {
              if (mentionOpen) return
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                void handleSend(e)
              }
            }}
            placeholder={t('dock.replyPlaceholder')}
            className="min-w-0 flex-1 resize-none bg-transparent px-1.5 text-xs text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:outline-none"
          />
          <Button
            type="submit"
            size="xs"
            pill
            variant="primary"
            disabled={daemonReadonly || sending || (!reply.trim() && !selectedSkillSlug)}
            aria-label={t('agentBar.send')}
          >
            {sending ? <Loader2 className="h-3 w-3 animate-spin" /> : <ArrowUp className="h-3 w-3" />}
          </Button>
        </div>
      </form>
    </div>
  )
}
