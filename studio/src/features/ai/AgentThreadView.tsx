import { useContext, useEffect, useMemo, useRef, useState } from 'react'
import { UNSAFE_LocationContext, UNSAFE_NavigationContext } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowUp, Loader2, X } from 'lucide-react'
import { acpQueryKeys, listAcpAgents, type AgentMessageDTO } from '../../api/endpoints/acp'
import { applySkillProposal, listSkillRuns } from '../../api/endpoints/ai'
import { redoChange, undoChange } from '../../api/endpoints/changes'
import { Button } from '../../components/ui/Button'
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
import { AgentComposerTopRail, ComposerDropOverlay } from './AgentComposerTopRail'
import { AgentStarterPrompts } from './AgentStarterPrompts'
import {
  markProposalApplied,
  refreshAgentSession,
  threadMessages,
  useSessionStream,
} from './agentStream'
import { AgentThreadBubble } from './AgentThreadBubble'
import { runAgentSlashCommand, saveMarkdownNoteToCanvas } from './canvasNoteHelper'
import { DispatchConfirmBar } from './DispatchConfirmBar'
import { sendAgentPrompt, stopAgentTurn } from './FloatingAgentIslandParts'
import { RichMentionComposer } from './RichMentionComposer'
import { useComposerDropZone } from './useComposerDropZone'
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
  ['prototypes'],
  ['prototype'],
  ['prototype-observation'],
  ['prototype-revisions'],
  ['canvasBoard'],
  ['canvasBoards'],
  ['tasks'],
] as const
export function AgentThreadView({ activeQuery, selectedAssetId }: AgentThreadViewProps) {
  const { locale, t } = useI18n()
  const agentT = useAgentT()
  const qc = useQueryClient()
  const navCtx = useContext(UNSAFE_NavigationContext)
  const locCtx = useContext(UNSAFE_LocationContext)
  const activeAgentId = useUIStore((s) => s.activeAgentId)
  const setActiveAgentId = useUIStore((s) => s.setActiveAgentId)
  const activeSessionId = useUIStore((s) => s.activeSessionId)
  const setActiveSessionId = useUIStore((s) => s.setActiveSessionId)
  const staged = useUIStore((s) => s.stagedDispatch)
  const daemonReadonly = useUIStore((s) => s.daemonReadonly)
  const setUndoBanner = useUIStore((s) => s.setUndoBanner)
  const openQuickCreate = useUIStore((s) => s.openQuickCreate)
  const pushToast = useUIStore((s) => s.pushToast)
  const rightDrawerWidth = useUIStore(
    (s) => (s as unknown as { rightDrawerWidth?: number }).rightDrawerWidth ?? 360,
  )
  const isWideDrawer = rightDrawerWidth >= 480
  const insertToDoc = useInsertToDoc()
  const [reply, setReply] = useState('')
  const [reopenKey, setReopenKey] = useState(0)
  const [selectedSkillSlug, setSelectedSkillSlug] = useState<string | null>(null)
  const [entities, setEntities] = useState<AttachedEntity[]>([])
  const [sending, setSending] = useState(false)
  const [applyingId, setApplyingId] = useState<string | null>(null)
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null)
  const [savedCanvasMsgId, setSavedCanvasMsgId] = useState<string | null>(null)
  const [appliedIds, setAppliedIds] = useState<Set<string>>(() => new Set())
  const bottomRef = useRef<HTMLDivElement>(null)
  const composerRef = useRef<HTMLTextAreaElement>(null)
  const composerCardRef = useRef<HTMLDivElement>(null)

  const agentsQuery = useQuery({
    queryKey: acpQueryKeys.agents,
    queryFn: ({ signal }) => listAcpAgents(signal),
    staleTime: 20_000,
    retry: false,
  })
  const dropZone = useComposerDropZone({
    enabled: !daemonReadonly && !agentsQuery.isError,
    qc,
    textareaRef: composerRef,
    value: reply,
    onChangeValue: setReply,
    entities,
    onChangeEntities: setEntities,
    pushToast,
    t,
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
    if (agentsQuery.isError) return []
    return raw.length > 0 ? raw : [makeDefaultByokAgent(t)]
  }, [agentsQuery.data?.items, agentsQuery.isError, t])

  const currentAgent =
    enabledAgents.find((a) => a.id === activeAgentId || a.slug === activeAgentId) ??
    enabledAgents[0]

  const messages = sessionQuery.data?.messages ?? []
  const {
    turns,
    queued,
    running: isRunning,
  } = useSessionStream(activeSessionId, sessionQuery.data?.status)
  const visible = threadMessages(messages, turns, activeSessionId ?? '', isRunning)

  useEffect(() => {
    bottomRef.current?.scrollIntoView?.({ block: 'end' })
  }, [messages.length, turns])

  const handleCopyReply = async (msg: AgentMessageDTO) => {
    if (!msg.content_markdown) return
    try {
      await host.copyText(msg.content_markdown)
      setCopiedMsgId(msg.id)
      pushToast({ tone: 'success', title: t('common.copied') })
      setTimeout(() => setCopiedMsgId((curr) => (curr === msg.id ? null : curr)), 1600)
    } catch {
      pushToast({ tone: 'error', title: t('common.actionFailed') })
    }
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
    } catch {
      pushToast({ tone: 'error', title: t('common.actionFailed') })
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
        } catch {
          pushToast({ tone: 'error', title: t('common.actionFailed') })
        }
      },
    })
  }

  const handleSend = async () => {
    const prompt = entityPrompt(reply, entities)
    if ((!prompt && !selectedSkillSlug) || daemonReadonly || agentsQuery.isError || sending) return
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
    } catch {
      pushToast({ tone: 'error', title: t('common.actionFailed') })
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
        const owner = runId || runs?.find((run) => run.proposals?.some((p) => p.id === proposalId))?.id
        if (!owner) throw new Error(agentCopy(locale, 'proposalPending'))
        const res = await applySkillProposal(owner, proposalId)
        if (activeSessionId) markProposalApplied(qc, activeSessionId, proposalId)
        setAppliedIds((prev) => new Set(prev).add(proposalId))
        if (res.change_id) changeIds.push(res.change_id)
        if (res.message) lastMessage = res.message
      }

      const invalidateProposalQueries = () => {
        for (const k of PROPOSAL_INVALIDATIONS) void qc.invalidateQueries({ queryKey: k })
      }
      invalidateProposalQueries()
      if (activeSessionId) void qc.invalidateQueries({ queryKey: acpQueryKeys.session(activeSessionId) })

      const summary = proposalIds.length > 1 ? agentT('batchAppliedSummary', { count: proposalIds.length }) : lastMessage || t('common.applied')
      pushToast({ tone: 'success', title: summary })
      const protoMatch = /Synthesized Prototype[\s\S]*?id=(prt_[a-zA-Z0-9_-]+)/.exec(lastMessage)
      if (protoMatch?.[1] && navCtx?.navigator) {
        navCtx.navigator.push(`/prototypes/${encodeURIComponent(protoMatch[1])}`)
      }

      if (changeIds.length > 0) {
        const latestChangeId = changeIds[changeIds.length - 1]
        setUndoBanner({ changeId: latestChangeId, summary })
        useUndoStore.getState().push({
          label: summary,
          scope: 'vault',
          serverChangeId: latestChangeId,
          undo: async () => {
            for (const cid of [...changeIds].reverse()) await undoChange(cid)
            invalidateProposalQueries()
          },
          redo: async () => {
            for (const cid of changeIds) await redoChange(cid)
            invalidateProposalQueries()
          },
        })
      }
    } catch {
      pushToast({ tone: 'error', title: t('common.actionFailed') })
    } finally {
      setApplyingId(null)
    }
  }

  return (
    <div data-testid="agent-thread-view" data-wide={isWideDrawer ? 'true' : 'false'} className="flex h-full flex-col overflow-hidden text-xs">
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

      {agentsQuery.isError && (
        <div data-testid="agent-agents-query-error" role="status" className="mx-3.5 mt-2 flex items-center gap-1.5 text-[10px] text-[var(--danger)]">
          <span className="min-w-0 flex-1">{t('ai.dataUnavailable')}</span>
          <button type="button" className="font-medium underline underline-offset-2 cursor-pointer" onClick={() => void agentsQuery.refetch()}>
            {t('ai.retryData')}
          </button>
        </div>
      )}

      <div aria-live="polite" className={`min-h-0 flex-1 overflow-y-auto ${isWideDrawer ? 'space-y-4 px-5 py-4' : 'space-y-3 px-3.5 py-3'}`}>
        {visible.length === 0 && !isRunning ? (
          <AgentStarterPrompts
            disabled={daemonReadonly || agentsQuery.isError}
            pathname={locCtx?.location?.pathname}
            hasSelection={Boolean(selectedAssetId)}
            onPick={(prompt) => {
              setReply(prompt)
              composerRef.current?.focus()
            }}
          />
        ) : (
          visible.map(({ msg, turn }) => (
            <AgentThreadBubble
              key={msg.id}
              msg={{ ...msg, proposals: msg.proposals?.map((p) => (appliedIds.has(p.id) ? { ...p, applied: true } : p)) }}
              turn={turn}
              wide={isWideDrawer}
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
        <DispatchConfirmBar draft={staged} agents={enabledAgents} agentsUnavailable={agentsQuery.isError} onRetryAgents={() => void agentsQuery.refetch()} />
      ) : (
        <form onSubmit={(e) => { e.preventDefault(); void handleSend() }} className="relative border-t border-[var(--line)] p-2.5">
          {queued > 0 && (
            <div role="status" className="mb-1.5 inline-block rounded-full bg-[var(--bg-well)] px-2 py-0.5 text-[11px]">
              {agentCopy(locale, 'queued', { count: queued })}
            </div>
          )}
          {selectedSkillSlug && (
            <div className="mb-1.5 flex items-center gap-1">
              <span data-testid="drawer-selected-skill" className="inline-flex items-center gap-1 rounded-full border border-[var(--signal-border)] bg-[var(--signal-bg)] px-2 py-0.5 font-mono text-[10px] text-[var(--signal)]">
                <span>/{selectedSkillSlug}</span>
                <button type="button" aria-label={t('common.remove')} onClick={() => setSelectedSkillSlug(null)} className="hover:opacity-70 cursor-pointer">
                  <X className="h-2.5 w-2.5" />
                </button>
              </span>
            </div>
          )}

          <div
            ref={composerCardRef}
            {...dropZone.dropHandlers}
            data-testid="drawer-composer-card"
            data-drag-over={dropZone.isDragOver ? 'true' : 'false'}
            className={`relative flex flex-col gap-1.5 rounded-[var(--radius-card)] border bg-[var(--bg-surface)] p-2 transition-[border-color,box-shadow] focus-within:border-[var(--line-strong)] ${
              dropZone.isDragOver ? 'border-[var(--signal)] ring-2 ring-[var(--signal)]' : 'border-[var(--line)]'
            }`}
          >
            <ComposerDropOverlay visible={dropZone.isDragOver} testId="drawer-drop-overlay" />
            <AgentComposerTopRail
              textareaRef={composerRef}
              value={reply}
              onChange={setReply}
              entities={entities}
              onEntities={setEntities}
              disabled={daemonReadonly}
              testIdPrefix="drawer"
              compactCmdLabel
              onTriggerReopen={() => setReopenKey((n) => n + 1)}
              onInsertPrompt={(text) => {
                setReply((prev) => (prev.trim() ? `${prev.trim()}\n${text}` : text))
                composerRef.current?.focus()
              }}
            />

            <div className="flex items-end gap-1.5">
              <RichMentionComposer
                textareaRef={composerRef}
                anchorRef={composerCardRef}
                reopenKey={reopenKey}
                rows={2}
                disabled={daemonReadonly}
                testId="drawer-thread-input"
                value={reply}
                onChange={setReply}
                entities={entities}
                onEntities={setEntities}
                hideInlineEntities
                onSelectSlash={handleSelectSlash}
                onSubmit={() => void handleSend()}
                placeholder={t('dock.replyPlaceholder')}
                className="w-full min-h-[34px] min-w-0 resize-none bg-transparent px-1 py-0.5 text-xs text-[var(--ink)] placeholder:text-[var(--ink-3)]"
              />
              <Button type="submit" size="xs" pill variant="primary" disabled={daemonReadonly || agentsQuery.isError || sending || (!reply.trim() && !selectedSkillSlug && !entities.length)} aria-label={t('agentBar.send')}>
                {sending ? <Loader2 className="h-3 w-3 animate-spin" /> : <ArrowUp className="h-3 w-3" />}
              </Button>
            </div>
          </div>
        </form>
      )}
    </div>
  )
}
