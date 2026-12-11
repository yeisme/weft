import { useEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowUp, Loader2, Sparkles, X } from 'lucide-react'
import { acpQueryKeys, listAcpAgents, type AgentMessageDTO } from '../../api/endpoints/acp'
import { applySkillProposal, listSkillRuns } from '../../api/endpoints/ai'
import { redoChange, undoChange } from '../../api/endpoints/changes'
import { Button } from '../../components/ui/Button'
import { EmptyState } from '../../components/ui/EmptyState'
import { host } from '../../host'
import { useI18n } from '../../i18n'
import { agentCopy } from '../../i18n/m15AgentCopy'
import { useAgentT } from '../../i18n/m18AgentCopy'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { useUndoStore } from '../../state/undoStore'
import { assetIds, entityPrompt, type AttachedEntity } from './agentEntities'
import { makeDefaultByokAgent } from './agentLabels'
import type { AgentSlashItem } from './agentMentionData'
import { AgentSessionBar } from './AgentSessionBar'
import { AgentPromptLibrary } from './AgentPromptLibrary'
import { AgentVisualPresets } from './AgentVisualPresets'
import { markProposalApplied, refreshAgentSession, threadMessages, useSessionStream } from './agentStream'
import { AgentThreadBubble } from './AgentThreadBubble'
import { runAgentSlashCommand, saveMarkdownNoteToCanvas } from './canvasNoteHelper'
import { DispatchConfirmBar } from './DispatchConfirmBar'
import { sendAgentPrompt, stopAgentTurn } from './FloatingAgentIslandParts'
import { RichMentionComposer } from './RichMentionComposer'
import { useInsertToDoc } from './useInsertToDoc'

interface AgentThreadViewProps {
  activeQuery?: string
  selectedAssetId: string | null
}

const PROPOSAL_INVALIDATIONS = [
  queryKeys.vaultAssetsAll,
  queryKeys.vaultFacets,
  queryKeys.tags,
  queryKeys.projectsAll,
  queryKeys.changes,
] as const

const STARTER_PROMPTS = {
  'zh-CN': [
    '提炼当前选中素材的核心灵感',
    '按当前库生成本周创作任务清单',
    '检查双语文案与标签一致性',
  ],
  en: [
    'Distill key insights from selection',
    "Draft this week's task plan",
    'Audit bilingual copy & tags',
  ],
} as const

export function AgentThreadView({ activeQuery, selectedAssetId }: AgentThreadViewProps) {
  const { locale, t } = useI18n()
  const agentT = useAgentT()
  const qc = useQueryClient()

  const activeAgentId = useUIStore((s) => s.activeAgentId)
  const setActiveAgentId = useUIStore((s) => s.setActiveAgentId)
  const activeSessionId = useUIStore((s) => s.activeSessionId)
  const setActiveSessionId = useUIStore((s) => s.setActiveSessionId)
  const staged = useUIStore((s) => s.stagedDispatch)
  const daemonReadonly = useUIStore((s) => s.daemonReadonly)
  const setUndoBanner = useUIStore((s) => s.setUndoBanner)
  const openQuickCreate = useUIStore((s) => s.openQuickCreate)
  const pushToast = useUIStore((s) => s.pushToast)
  const insertToDoc = useInsertToDoc()

  const [reply, setReply] = useState('')
  const [selectedSkillSlug, setSelectedSkillSlug] = useState<string | null>(null)
  const [entities, setEntities] = useState<AttachedEntity[]>([])
  const [sending, setSending] = useState(false)
  const [applyingId, setApplyingId] = useState<string | null>(null)
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null)
  const [savedCanvasMsgId, setSavedCanvasMsgId] = useState<string | null>(null)
  const [appliedIds, setAppliedIds] = useState<Set<string>>(() => new Set())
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
    queryFn: ({ signal }) => refreshAgentSession(qc, activeSessionId!, signal),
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

  const messages = sessionQuery.data?.messages ?? []
  const { turns, queued, running: isRunning } = useSessionStream(activeSessionId, sessionQuery.data?.status)
  const visible = threadMessages(messages, turns, activeSessionId ?? '', isRunning)

  useEffect(() => {
    bottomRef.current?.scrollIntoView?.({ block: 'end' })
  }, [messages.length, turns])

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

  const handleSend = async () => {
    const prompt = entityPrompt(reply, entities)
    if ((!prompt && !selectedSkillSlug) || daemonReadonly || sending) return
    setSending(true)
    try {
      const sid = await sendAgentPrompt({
        qc,
        prompt,
        skillSlug: selectedSkillSlug,
        assetIds: assetIds(entities, selectedAssetId),
        activeQuery,
        activeSessionId,
        currentAgent,
        locale,
        queue: isRunning,
      })
      if (useUIStore.getState().activeSessionId === activeSessionId) setActiveSessionId(sid)
      setReply((current) => (current === reply ? '' : current))
      setSelectedSkillSlug((current) => (current === selectedSkillSlug ? null : current))
      setEntities((current) => (current === entities ? [] : current))
    } catch (err) {
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
    } finally {
      setSending(false)
    }
  }

  const handleApplyProposals = async (runId: string, proposalIds: string[]) => {
    if (daemonReadonly || applyingId || proposalIds.length === 0) return
    setApplyingId(proposalIds[0])
    try {
      const runs = runId ? null : (await listSkillRuns({ limit: 100 })).items
      const changeIds: string[] = []
      let lastMessage = ''

      for (const proposalId of proposalIds) {
        const owner =
          runId ||
          runs?.find((run) => run.proposals?.some((proposal) => proposal.id === proposalId))?.id
        if (!owner) throw new Error(agentCopy(locale, 'proposalPending'))
        const res = await applySkillProposal(owner, proposalId)
        if (activeSessionId) markProposalApplied(qc, activeSessionId, proposalId)
        setAppliedIds((prev) => new Set(prev).add(proposalId))
        if (res.change_id) changeIds.push(res.change_id)
        if (res.message) lastMessage = res.message
      }

      for (const k of PROPOSAL_INVALIDATIONS) void qc.invalidateQueries({ queryKey: k })
      if (activeSessionId) void qc.invalidateQueries({ queryKey: acpQueryKeys.session(activeSessionId) })

      const summary =
        proposalIds.length > 1
          ? agentT('batchAppliedSummary', { count: proposalIds.length })
          : lastMessage || t('common.applied')
      pushToast({ tone: 'success', title: summary })

      if (changeIds.length > 0) {
        setUndoBanner({ changeId: changeIds[changeIds.length - 1], summary })
        useUndoStore.getState().push({
          label: summary,
          scope: 'vault',
          serverChangeId: changeIds[changeIds.length - 1],
          undo: async () => {
            for (const cid of [...changeIds].reverse()) await undoChange(cid)
            for (const k of PROPOSAL_INVALIDATIONS) void qc.invalidateQueries({ queryKey: k })
          },
          redo: async () => {
            for (const cid of changeIds) await redoChange(cid)
            for (const k of PROPOSAL_INVALIDATIONS) void qc.invalidateQueries({ queryKey: k })
          },
        })
      }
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
        onSelectSession={setActiveSessionId}
        onNewSession={() => setActiveSessionId(null)}
        onCancel={() => activeSessionId && void stopAgentTurn(qc, activeSessionId)}
      />

      <div aria-live="polite" className="min-h-0 flex-1 space-y-3 overflow-y-auto px-3.5 py-3">
        {visible.length === 0 && !isRunning ? (
          <div className="flex flex-col items-center">
            <EmptyState
              icon={<Sparkles className="h-4 w-4" />}
              title={t('inspector.ai')}
              body={t('dock.emptyThread')}
            />
            <div
              data-testid="agent-starter-prompts"
              className="mt-1 flex max-w-full flex-wrap justify-center gap-1.5 px-2"
            >
              {(locale === 'zh-CN' ? STARTER_PROMPTS['zh-CN'] : STARTER_PROMPTS.en).map((prompt, idx) => (
                <button
                  key={prompt}
                  type="button"
                  disabled={daemonReadonly}
                  data-testid={`agent-starter-prompt-${idx}`}
                  onClick={() => {
                    setReply(prompt)
                    composerRef.current?.focus()
                  }}
                  className="cursor-pointer rounded-full border border-[var(--line)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] text-[var(--ink-2)] transition-colors hover:border-[var(--line-strong)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {prompt}
                </button>
              ))}
            </div>
            <AgentVisualPresets
              disabled={daemonReadonly}
              onPick={(prompt) => {
                setReply(prompt)
                composerRef.current?.focus()
              }}
            />
          </div>
        ) : (
          visible.map(({ msg, turn }) => (
            <AgentThreadBubble
              key={msg.id}
              msg={{
                ...msg,
                proposals: msg.proposals?.map((p) =>
                  appliedIds.has(p.id) ? { ...p, applied: true } : p,
                ),
              }}
              turn={turn}
              daemonReadonly={daemonReadonly}
              applyingId={applyingId}
              copied={copiedMsgId === msg.id}
              savedToCanvas={savedCanvasMsgId === msg.id}
              onCopy={(item) => void handleCopyReply(item)}
              onSaveToCanvas={(item) => void handleSaveToCanvas(item)}
              onInsertToDoc={insertToDoc.available ? insertToDoc.insert : undefined}
              insertedToDoc={insertToDoc.insertedId === msg.id}
              insertDocTitle={insertToDoc.title}
              onApplyProposal={(rId, pId) => void handleApplyProposals(rId, [pId])}
              onApplyProposals={(rId, pIds) => void handleApplyProposals(rId, pIds)}
            />
          ))
        )}
        <div ref={bottomRef} />
      </div>

      {staged ? (
        <DispatchConfirmBar draft={staged} agents={enabledAgents} />
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            void handleSend()
          }}
          className="relative border-t border-[var(--line)] p-2.5"
        >
          {queued > 0 && (
            <div role="status" className="mb-1.5 inline-block rounded-full bg-[var(--bg-well)] px-2 py-0.5 text-[11px]">
              {agentCopy(locale, 'queued', { count: queued })}
            </div>
          )}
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

          <div className="flex items-end gap-1.5 rounded-[var(--radius-card)] border border-[var(--line)] bg-[var(--bg-surface)] p-1.5 focus-within:border-[var(--line-strong)]">
            <AgentPromptLibrary
              currentInput={reply}
              disabled={daemonReadonly}
              onInsert={(text) => {
                setReply((prev) => (prev.trim() ? `${prev.trim()}\n${text}` : text))
                composerRef.current?.focus()
              }}
            />
            <RichMentionComposer
              textareaRef={composerRef}
              rows={2}
              disabled={daemonReadonly}
              testId="drawer-thread-input"
              value={reply}
              onChange={setReply}
              entities={entities}
              onEntities={setEntities}
              onSelectSlash={handleSelectSlash}
              onSubmit={() => void handleSend()}
              placeholder={t('dock.replyPlaceholder')}
              className="w-full min-w-0 resize-none bg-transparent px-1.5 text-xs text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:outline-none"
            />
            <Button
              type="submit"
              size="xs"
              pill
              variant="primary"
              disabled={daemonReadonly || sending || (!reply.trim() && !selectedSkillSlug && !entities.length)}
              aria-label={t('agentBar.send')}
            >
              {sending ? <Loader2 className="h-3 w-3 animate-spin" /> : <ArrowUp className="h-3 w-3" />}
            </Button>
          </div>
        </form>
      )}
    </div>
  )
}
