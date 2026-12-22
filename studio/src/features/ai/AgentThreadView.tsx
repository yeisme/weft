import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { UNSAFE_LocationContext, UNSAFE_NavigationContext } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowDown, AtSign, Slash } from 'lucide-react'
import { acpQueryKeys, listAcpAgents, type AgentMessageDTO } from '../../api/endpoints/acp'
import { agentRunQueryKeys, getAgentSessionStatus, mapSessionStatusToHydrateInput, type AgentStreamEventDTO } from '../../api/endpoints/agents'
import { applySkillProposal, listSkillRuns } from '../../api/endpoints/ai'
import { redoChange, undoChange } from '../../api/endpoints/changes'
import { formatActionError } from '../../api/errorMessage'
import { subscribeAgentSSE } from '../../api/sse'
import { host } from '../../host'
import { useI18n } from '../../i18n'
import { agentCopy } from '../../i18n/m15AgentCopy'
import { useAgentT } from '../../i18n/m18AgentCopy'
import { isAgentRunRunning, normalizeAgentRunPhase, selectRunBySession, useAgentRunStore } from '../../state/agentRunStore'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { useUndoStore } from '../../state/undoStore'
import { ComposerDropOverlay } from './AgentComposerTopRail'
import { assetIds, comparisonAssets, entityPrompt, isBareComposerTrigger, mergeEntities, removeEntityToken, splitEntityText, workspaceReferences, type AttachedEntity } from './agentEntities'
import { makeDefaultByokAgent, sessionAgent } from './agentLabels'
import { AgentMarkdownComposer } from './AgentMarkdownComposer'
import type { AgentSlashItem } from './agentMentionData'
import { AgentRunTimeline } from './AgentRunTimeline'
import { AgentSessionBar } from './AgentSessionBar'
import { AgentStarterPrompts } from './AgentStarterPrompts'
import { markProposalApplied, refreshAgentSession, threadMessages, useSessionStream } from './agentStream'
import { applyAgentStreamEventToStore } from './agentStreamEvents'
import { threadPages } from './threadLayout'
import { useThreadScroll } from './useThreadScroll'
import { AgentThreadBubble } from './AgentThreadBubble'
import { runAgentSlashCommand, saveMarkdownNoteToCanvas } from './canvasNoteHelper'
import { COMPOSER_CARD_CLASS, COMPOSER_TRIGGER_CLASS, ComposerSendButton } from './ComposerControls'
import { useConsumeAgentContextPrompt } from './DecisionLensControls'
import { buildDecisionAgentInstruction, useDecisionModelSync } from './decisionModels'
import { DispatchConfirmBar } from './DispatchConfirmBar'
import { lastDispatchKey, sendAgentPrompt, stopAgentTurn, useSelectedAssetPreview, type SavedDispatch } from './FloatingAgentIslandParts'
import { FloatingEntityIsland } from './FloatingEntityIsland'
import { HistoryShareStrip } from './HistoryShareStrip'
import { ModelPicker, useAgentTarget } from './ModelPicker'
import { appendOutputFormatInstruction, OutputFormatPicker } from './OutputFormatChips'
import { insertComposerTrigger } from './RichMentionComposer'
import { useAgentThreadDraft } from './useAgentThreadDraft'
import { useComposerDropZone } from './useComposerDropZone'
import { useInsertToDoc } from './useInsertToDoc'

interface AgentThreadViewProps { activeQuery?: string; selectedAssetId: string | null }

const PROPOSAL_INVALIDATIONS = [
  queryKeys.vaultAssetsAll, queryKeys.vaultFacets, queryKeys.tags, queryKeys.projectsAll, queryKeys.changes,
  ['prototypes'], ['prototype'], ['prototype-observation'], ['prototype-revisions'], ['canvasBoard'], ['canvasBoards'], ['tasks'],
] as const

export { applyAgentStreamEventToStore }

export function AgentThreadView({ activeQuery, selectedAssetId }: AgentThreadViewProps) {
  const { locale, t } = useI18n()
  const agentT = useAgentT()
  const qc = useQueryClient()
  const navCtx = useContext(UNSAFE_NavigationContext)
  const locCtx = useContext(UNSAFE_LocationContext)
  const activeAgentId = useUIStore((s) => s.activeAgentId)
  const activeSessionId = useUIStore((s) => s.activeSessionId)
  const staged = useUIStore((s) => s.stagedDispatch)
  const daemonReadonly = useUIStore((s) => s.daemonReadonly)
  const rightDrawerWidth = useUIStore((s) => (s as unknown as { rightDrawerWidth?: number }).rightDrawerWidth ?? 360)
  const { setActiveAgentId, setActiveSessionId, setUndoBanner, openQuickCreate, pushToast } = useUIStore.getState()
  const isWideDrawer = rightDrawerWidth >= 480
  const insertToDoc = useInsertToDoc()
  const { lens: activeDecisionLens } = useDecisionModelSync()
  const { reply, setReply, dismissedAssetId, setDismissedAssetId, entities, setEntities, selectedSkillSlug, setSelectedSkillSlug, outputFormat, setOutputFormat, onSessionCreated, acknowledgeSend, sending, beginSend, endSend } = useAgentThreadDraft(activeSessionId)
  const locked = useUIStore((s) => s.agentLocked)
  const selected = useSelectedAssetPreview(selectedAssetId, qc)
  const attached = entities.some((e) => e.kind === 'asset' && !e.entityType && e.id === selectedAssetId)
  const implicitId = locked || dismissedAssetId === selectedAssetId || !selected.eligible ? null : selectedAssetId
  const [composerMultiline, setComposerMultiline] = useState(false)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [reopenKey, setReopenKey] = useState(0)
  const [cancelling, setCancelling] = useState(false)
  const [applyingId, setApplyingId] = useState<string | null>(null)
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null)
  const [savedCanvasMsgId, setSavedCanvasMsgId] = useState<string | null>(null)
  const [appliedIds, setAppliedIds] = useState<Set<string>>(() => new Set())
  const composerRef = useRef<HTMLTextAreaElement>(null), composerCardRef = useRef<HTMLDivElement>(null)
  const streamAbortRef = useRef<AbortController | null>(null)

  const agentsQuery = useQuery({ queryKey: acpQueryKeys.agents, queryFn: ({ signal }) => listAcpAgents(signal), staleTime: 20_000, retry: false })
  const dropZone = useComposerDropZone({
    enabled: !daemonReadonly && !agentsQuery.isError, qc, textareaRef: composerRef,
    value: reply, onChangeValue: setReply, entities, onChangeEntities: setEntities, pushToast, t,
  })
  const sessionQuery = useQuery({
    queryKey: activeSessionId ? acpQueryKeys.session(activeSessionId) : ['agentSession', 'none'],
    queryFn: ({ signal }) => refreshAgentSession(qc, activeSessionId!, signal), enabled: Boolean(activeSessionId), staleTime: 5_000, retry: false,
  })
  const statusQuery = useQuery({
    queryKey: activeSessionId ? agentRunQueryKeys.status(activeSessionId) : ['agentSessionStatus', 'none'],
    queryFn: ({ signal }) => getAgentSessionStatus(activeSessionId!, signal), enabled: Boolean(activeSessionId), staleTime: 2_000, retry: false,
  })
  useEffect(() => {
    const data = statusQuery.data
    if (!data || typeof data.session_id !== 'string' || !data.session_id) return
    const incoming = normalizeAgentRunPhase(data.phase)
    if (!data.active && incoming === 'idle' && !(data.steps?.length || data.artifacts?.length)) return
    const existing = useAgentRunStore.getState().runsBySession[data.session_id]
    if (existing && data.run_id && existing.runId === data.run_id && !isAgentRunRunning(existing.phase) && existing.phase !== 'idle' && isAgentRunRunning(incoming)) return
    useAgentRunStore.getState().hydrateRun(mapSessionStatusToHydrateInput(data))
  }, [statusQuery.data])
  useEffect(() => subscribeAgentSSE((evt) => {
    if (evt.type === 'agent.chunk') applyAgentStreamEventToStore(evt.payload as AgentStreamEventDTO, false)
    else if (evt.type === 'agent.status') applyAgentStreamEventToStore(evt.payload as unknown as AgentStreamEventDTO, true)
  }), [])
  useEffect(() => () => { streamAbortRef.current?.abort() }, [])

  const enabledAgents = useMemo(() => {
    const raw = (agentsQuery.data?.items ?? []).filter((a) => a.enabled)
    return agentsQuery.isError ? [] : (raw.length > 0 ? raw : [makeDefaultByokAgent(t)])
  }, [agentsQuery.data?.items, agentsQuery.isError, t])
  const picker = useAgentTarget(activeSessionId, sessionQuery.data, sessionAgent(enabledAgents, activeAgentId, sessionQuery.data), enabledAgents)
  const currentAgent = picker.current

  const messages = sessionQuery.data?.messages ?? []
  const { turns, queued, running: streamRunning } = useSessionStream(activeSessionId, sessionQuery.data?.status)
  const sessionRun = useAgentRunStore(selectRunBySession(activeSessionId))
  const latestTurn = turns.at(-1)
  const isRunning = sessionRun && (latestTurn?.runId === sessionRun.runId || !latestTurn)
    ? isAgentRunRunning(sessionRun.phase) : streamRunning || isAgentRunRunning(sessionRun?.phase)
  const visible = threadMessages(messages, turns, activeSessionId ?? '', isRunning)
  const pages = threadPages(visible, activeSessionId ?? '')
  const current = [...visible].reverse().find(row => row.msg.role === 'assistant' && sessionRun && row.msg.run_id === sessionRun.runId)
    ?? (visible.at(-1)?.msg.role === 'assistant' && !visible.at(-1)?.msg.run_id ? visible.at(-1) : undefined)

  useEffect(() => {
    const ui = useUIStore.getState()
    if (ui.activeSessionId === activeSessionId && sessionRun) ui.setAgentStreaming(isRunning)
  }, [activeSessionId, isRunning, sessionRun])
  const comparisonId = !isRunning && messages.length === 2 &&
    messages[1]?.tool_calls?.some((call) => call.tool === 'weft_asset_compare') ? messages[1].id : null
  const { viewport, onScroll, away, jump } = useThreadScroll(activeSessionId, comparisonId, [
    visible.length, visible.at(-1)?.msg.content_markdown?.length, sessionRun?.steps.length, sessionRun?.phase,
  ].join(':'))

  const handleContextPrompt = useCallback((readable: string, refs: AttachedEntity[]) => {
    if (refs.length) setEntities((cur) => mergeEntities(cur, refs))
    setReply((cur) => (cur.trim() ? cur.trimEnd() + '\n' + readable : readable))
  }, [setEntities, setReply])
  useConsumeAgentContextPrompt(composerRef, handleContextPrompt)

  const handleCopyReply = async (msg: AgentMessageDTO) => {
    if (!msg.content_markdown) return
    try {
      await host.copyText(msg.content_markdown)
      setCopiedMsgId(msg.id); pushToast({ tone: 'success', title: t('common.copied') })
      setTimeout(() => setCopiedMsgId((curr) => (curr === msg.id ? null : curr)), 1600)
    } catch (err) { pushToast({ tone: 'error', ...formatActionError(err, t('common.actionFailed')) }) }
  }
  const handleSaveToCanvas = async (msg: AgentMessageDTO) => {
    if (!msg.content_markdown || daemonReadonly) return
    try {
      await saveMarkdownNoteToCanvas({ qc, markdown: msg.content_markdown, fallbackTitle: t('dock.saveToCanvas'), undoLabel: () => t('dock.undoSaveCanvasLabel') })
      setSavedCanvasMsgId(msg.id); pushToast({ tone: 'success', title: t('dock.savedToCanvasToast') })
      setTimeout(() => setSavedCanvasMsgId((curr) => (curr === msg.id ? null : curr)), 1600)
    } catch (err) { pushToast({ tone: 'error', ...formatActionError(err, t('common.actionFailed')) }) }
  }
  const compare = () => useUIStore.getState().openAssetComparison(comparisonAssets(entities, implicitId, selected.title))
  const handleSelectSlash = (item: AgentSlashItem, remainingText?: string) => {
    if (item.action === 'compare') { compare(); return }
    runAgentSlashCommand({
      item, remainingText, currentInput: reply, t, openQuickCreate, pushToast,
      setInput: setReply, setSelectedSkillSlug, setOutputFormat,
      onDropCanvasNote: async (text) => {
        setReply('')
        try {
          await saveMarkdownNoteToCanvas({ qc, markdown: text, fallbackTitle: t('dock.saveToCanvas'), undoLabel: (title) => t('agentBar.canvasUndoLabel', { title }) })
          pushToast({ tone: 'success', title: t('agentBar.canvasAddedToast') })
        } catch (err) { pushToast({ tone: 'error', ...formatActionError(err, t('common.actionFailed')) }) }
      },
    })
  }

  const dispatchSaved = (payload: SavedDispatch, queue: boolean, onCreated?: (id: string) => boolean) =>
    sendAgentPrompt({ qc, ...payload, activeSessionId, confirmHistory: picker.confirmHistory, currentAgent: payload.target ? enabledAgents.find((a) => a.id === payload.target?.agent_id) : currentAgent, locale, queue, onSessionCreated: onCreated })

  const handleSend = async () => {
    if (reply.trim().toLowerCase() === '/compare') { setReply(''); compare(); return }
    const basePrompt = entityPrompt(reply, entities)
    if (isBareComposerTrigger(reply) || picker.unavailable || (!basePrompt && !selectedSkillSlug && !outputFormat) || daemonReadonly || agentsQuery.isError || sending) return
    const decisionHint = activeDecisionLens !== 'none' ? buildDecisionAgentInstruction(activeDecisionLens, locale) : ''
    const withDecision = decisionHint && basePrompt ? `${basePrompt}\n\n${decisionHint}` : basePrompt
    const prompt = appendOutputFormatInstruction(withDecision, outputFormat, locale)
    const payload: SavedDispatch = { target: picker.target, prompt, skillSlug: selectedSkillSlug, assetIds: assetIds(entities, implicitId), references: workspaceReferences(entities, prompt), activeQuery }
    if (!beginSend()) return
    try { const sid = await dispatchSaved(payload, isRunning, onSessionCreated); if (sid) acknowledgeSend(sid) }
    catch (err) { pushToast({ tone: 'error', ...formatActionError(err, t('common.actionFailed')) }) }
    finally { endSend() }
  }
  const handleCancelRun = async () => {
    if (!activeSessionId || daemonReadonly || cancelling) return
    setCancelling(true); streamAbortRef.current?.abort(); streamAbortRef.current = null
    try { await stopAgentTurn(qc, activeSessionId) } finally { setCancelling(false) }
  }
  const handleRetryRun = async () => {
    if (!activeSessionId || daemonReadonly || agentsQuery.isError || sending) return
    const fallbackPrompt = sessionRun?.lastPrompt || sessionRun?.goal || [...messages].reverse().find((m) => m.role === 'user')?.content_markdown || ''
    const refs = splitEntityText(fallbackPrompt).filter((part): part is AttachedEntity => typeof part !== 'string')
    const last = [...messages].reverse().find((m) => m.role === 'user')
    const saved = qc.getQueryData<SavedDispatch>(lastDispatchKey(activeSessionId))
    const target = last?.agent_id ? { agent_id: last.agent_id, provider_id: last.provider_id, model: last.model } : undefined
    const payload = saved && (saved.prompt || '/' + saved.skillSlug) === fallbackPrompt
      ? saved : { target, prompt: fallbackPrompt, skillSlug: null, assetIds: assetIds(refs), references: workspaceReferences(refs, fallbackPrompt), activeQuery }
    if ((!payload.prompt && !payload.skillSlug) || !beginSend()) return
    try { await dispatchSaved(payload, false) }
    catch (err) { pushToast({ tone: 'error', ...formatActionError(err, t('common.actionFailed')) }) }
    finally { endSend() }
  }

  const handleApplyProposals = async (runId: string, proposalIds: string[]) => {
    if (daemonReadonly || applyingId || proposalIds.length === 0) return
    setApplyingId(proposalIds[0])
    try {
      const runs = runId ? null : (await listSkillRuns({ limit: 100 })).items
      const changeIds: string[] = []; let lastMessage = ''
      for (const proposalId of proposalIds) {
        const owner = runId || runs?.find((run) => run.proposals?.some((p) => p.id === proposalId))?.id
        if (!owner) throw new Error(agentCopy(locale, 'proposalPending'))
        const res = await applySkillProposal(owner, proposalId)
        if (activeSessionId) markProposalApplied(qc, activeSessionId, proposalId)
        setAppliedIds((prev) => new Set(prev).add(proposalId))
        if (res.change_id) changeIds.push(res.change_id); if (res.message) lastMessage = res.message
      }
      const invalidateProposalQueries = () => { for (const k of PROPOSAL_INVALIDATIONS) void qc.invalidateQueries({ queryKey: k }) }
      invalidateProposalQueries()
      if (activeSessionId) void qc.invalidateQueries({ queryKey: acpQueryKeys.session(activeSessionId) })
      const summary = proposalIds.length > 1 ? agentT('batchAppliedSummary', { count: proposalIds.length }) : lastMessage || t('common.applied')
      pushToast({ tone: 'success', title: summary })
      const protoMatch = /Synthesized Prototype[\s\S]*?id=(prt_[a-zA-Z0-9_-]+)/.exec(lastMessage)
      if (protoMatch?.[1] && navCtx?.navigator) navCtx.navigator.push(`/prototypes/${encodeURIComponent(protoMatch[1])}`)
      if (changeIds.length > 0) {
        const latestChangeId = changeIds[changeIds.length - 1]
        setUndoBanner({ changeId: latestChangeId, summary })
        useUndoStore.getState().push({
          label: summary, scope: 'vault', serverChangeId: latestChangeId,
          undo: async () => { for (const cid of [...changeIds].reverse()) await undoChange(cid); invalidateProposalQueries() },
          redo: async () => { for (const cid of changeIds) await redoChange(cid); invalidateProposalQueries() },
        })
      }
    } catch (err) { pushToast({ tone: 'error', ...formatActionError(err, t('common.actionFailed')) }) }
    finally { setApplyingId(null) }
  }

  const runTimelineNode = sessionRun ? (
    <AgentRunTimeline inThread run={sessionRun} daemonReadonly={daemonReadonly} cancelling={cancelling} retrying={sending} onCancel={() => void handleCancelRun()} onRetry={() => void handleRetryRun()} />
  ) : null
  const expanded = composerMultiline || entities.length > 0 || Boolean(outputFormat) || reply.includes('\n') || reply.length > 34

  return (
    <div data-testid="agent-thread-view" data-wide={isWideDrawer ? 'true' : 'false'} className="at-agent-thread flex h-full flex-col overflow-hidden text-xs">
      <AgentSessionBar
        enabledAgents={enabledAgents} currentAgent={activeSessionId && !sessionQuery.data ? undefined : currentAgent} activeSessionId={activeSessionId}
        isRunning={isRunning} cancelling={cancelling} runPhase={sessionRun?.phase} daemonReadonly={daemonReadonly}
        onSelectSession={setActiveSessionId}
        onNewSession={() => setActiveSessionId(null)} onCancel={() => void handleCancelRun()}
      />
      {agentsQuery.isError && (
        <div data-testid="agent-agents-query-error" role="status" className="mx-3.5 mt-2 flex items-center gap-1.5 text-[10px] text-[var(--danger)]">
          <span className="min-w-0 flex-1">{t('ai.dataUnavailable')}</span>
          <button type="button" className="font-medium underline underline-offset-2 cursor-pointer" onClick={() => void agentsQuery.refetch()}>{t('ai.retryData')}</button>
        </div>
      )}
      <div ref={viewport} onScroll={onScroll} data-testid="thread-scroll" className="weft-thread-scroll min-h-0 flex-1 overflow-y-auto">
        <div key={activeSessionId ?? 'new'} role="log" aria-live="polite" aria-relevant="additions" className="weft-thread-pages">
        {visible.length === 0 && !isRunning && !sessionRun ? (
          <AgentStarterPrompts
            disabled={daemonReadonly || agentsQuery.isError} pathname={locCtx?.location?.pathname}
            hasSelection={Boolean(implicitId || attached)}
            onCompare={compare}
            onPick={(prompt) => { setReply((cur) => (cur.trim() ? cur.trimEnd() + '\n' + prompt : prompt)); composerRef.current?.focus() }}
          />
        ) : (
          <>
            {pages.map((page, index) => (
              <section key={page.key} data-testid="agent-turn-card" className="at-card at-bound weft-turn">
                {page.rows.map(({ msg, key, turn }) => (
                  <AgentThreadBubble key={key}
                    msg={{ ...msg, proposals: msg.proposals?.map((p) => (appliedIds.has(p.id) ? { ...p, applied: true } : p)) }}
                    turn={turn} wide={isWideDrawer} hideStepTimeline={Boolean(sessionRun && current?.msg.id === msg.id)}
                    runDetails={current?.msg.id === msg.id ? runTimelineNode : null}
                    daemonReadonly={daemonReadonly} applyingId={applyingId} copied={copiedMsgId === msg.id}
                    savedToCanvas={savedCanvasMsgId === msg.id} onCopy={(item) => void handleCopyReply(item)}
                    onSaveToCanvas={(item) => void handleSaveToCanvas(item)} onInsertToDoc={insertToDoc.available ? insertToDoc.insert : undefined}
                    insertedToDoc={insertToDoc.insertedId === msg.id} insertDocTitle={insertToDoc.title}
                    onApplyProposal={(rId, pId) => void handleApplyProposals(rId, [pId])}
                    onApplyProposals={(rId, pIds) => void handleApplyProposals(rId, pIds)}
                  />
                ))}
                {!current && index === pages.length - 1 && runTimelineNode}
              </section>
            ))}
            {!pages.length && runTimelineNode && <section className="at-card at-bound weft-turn">{runTimelineNode}</section>}
          </>
        )}
        </div>
      </div>
      {away && (
        <button type="button" className="weft-thread-jump" onClick={jump} data-testid="thread-jump-latest">
          <ArrowDown size={13} />{locale === 'zh-CN' ? '回到最新' : 'Jump to latest'}
        </button>
      )}
      {staged ? (
        <DispatchConfirmBar draft={staged} agents={enabledAgents} agentsUnavailable={agentsQuery.isError} onRetryAgents={() => void agentsQuery.refetch()} />
      ) : (
        <form onSubmit={(e) => { e.preventDefault(); void handleSend() }} className="relative px-3 pb-3 pt-2">
          {selectedAssetId && !attached && selected.eligible && (
            <div data-testid="drawer-asset-context" className="mb-1.5 flex min-w-0 items-center gap-1.5 px-1 text-[11px] text-[var(--ink-2)]">
              <AtSign size={12} className="shrink-0" />
              <span className="flex-1 truncate" title={selected.title}>{selected.title}</span>
              <button type="button" aria-pressed={Boolean(implicitId)} disabled={sending || daemonReadonly}
                className="shrink-0 rounded-md px-1.5 py-1 font-medium text-[var(--signal)] hover:bg-[var(--bg-hover)]"
                onClick={() => {
                  setDismissedAssetId(selectedAssetId)
                  if (!implicitId) setEntities((prev) => mergeEntities(prev, [{ id: selectedAssetId, kind: 'asset', title: selected.title || selectedAssetId, thumbUrl: selected.thumbUrl }]))
                }}>
                {implicitId ? (locale === 'zh-CN' ? '移除引用' : 'Detach') : (locale === 'zh-CN' ? '引用' : 'Attach')}
              </button>
            </div>
          )}
          {queued > 0 && (
            <div role="status" className="mb-1.5 inline-block rounded-full bg-[var(--bg-well)] px-2 py-0.5 text-[11px]">{agentCopy(locale, 'queued', { count: queued })}</div>
          )}
          <HistoryShareStrip picker={picker} />
          <div
            ref={composerCardRef} {...dropZone.dropHandlers} data-expanded={pickerOpen || expanded}
            data-testid="drawer-composer-card" data-drag-over={dropZone.isDragOver ? 'true' : 'false'}
            className={`${COMPOSER_CARD_CLASS} weft-thread-composer flex items-end gap-1`}
          >
            <FloatingEntityIsland
              entities={entities} inlineText={reply} selectedSkillSlug={selectedSkillSlug}
              onClearSkill={() => setSelectedSkillSlug(null)} testIdPrefix="drawer"
              onRemoveEntity={(idx) => { const target = entities[idx]; if (!target) return; setReply((cur) => removeEntityToken(cur, target)); setEntities((cur) => cur.filter((_, i) => i !== idx)) }}
            />
            <ComposerDropOverlay visible={dropZone.isDragOver} testId="drawer-drop-overlay" />
            <AgentMarkdownComposer
              key={activeSessionId ?? 'new'} variant="drawer" textareaRef={composerRef} anchorRef={composerCardRef} reopenKey={reopenKey} rows={1}
              disabled={daemonReadonly} testId="drawer-thread-input" value={reply} onChange={setReply}
              entities={entities} onEntities={setEntities} hideInlineEntities onOpenChange={setPickerOpen} onMultilineChange={setComposerMultiline}
              outputFormat={outputFormat} onClearOutputFormat={() => setOutputFormat(null)}
              onSelectSlash={handleSelectSlash} onSubmit={() => void handleSend()}
              placeholder={selectedSkillSlug ? (locale === 'zh-CN' ? '输入技能要求或参数' : 'Enter instructions or parameters') : visible.length ? t('dock.replyPlaceholder') : locale === 'zh-CN' ? '输入要求，@ 引用内容，/ 插入块' : 'Write a message, @ mention, or / block'}
              className="w-full min-h-[26px] max-h-[240px] min-w-0 flex-1 resize-none bg-transparent py-1 text-[13px] leading-[19px] text-[var(--ink)] placeholder:text-[var(--ink-3)]"
            />
            <button type="button" data-agent-trigger-btn="true" data-testid="drawer-mention-btn" aria-label={t('agentBar.mentionTitle')} title={t('agentBar.mentionTitle')} disabled={daemonReadonly}
              onClick={() => { setReopenKey((n) => n + 1); insertComposerTrigger(composerRef, reply, setReply, '@') }}
              className={COMPOSER_TRIGGER_CLASS}><AtSign className="h-3.5 w-3.5" /><span>{locale === 'zh-CN' ? '引用' : 'Mention'}</span></button>
            <button type="button" data-agent-trigger-btn="true" data-testid="drawer-slash-btn" aria-label={t('agentBar.slashTitle')} title={t('agentBar.slashTitle')} disabled={daemonReadonly}
              onClick={() => { setReopenKey((n) => n + 1); insertComposerTrigger(composerRef, reply, setReply, '/') }}
              className={COMPOSER_TRIGGER_CLASS}><Slash className="h-3.5 w-3.5" /><span>{locale === 'zh-CN' ? '命令' : 'Commands'}</span></button>
            <OutputFormatPicker value={outputFormat} onChange={(fmt) => { setOutputFormat(fmt); composerRef.current?.focus() }} disabled={daemonReadonly} testIdPrefix="drawer" />
            <ModelPicker key={`model-${activeSessionId}`} picker={picker} disabled={daemonReadonly || sending || isRunning || queued > 0 || Boolean(activeSessionId && !sessionQuery.data)}
              onAgentChosen={(id) => { if (!activeSessionId) setActiveAgentId(id) }} />
            <ComposerSendButton type="submit" submitting={sending}
              disabled={pickerOpen || picker.unavailable || isBareComposerTrigger(reply) || daemonReadonly || agentsQuery.isError || sending || (!reply.trim() && !selectedSkillSlug && !entities.length && !outputFormat)} />
          </div>
        </form>
      )}
    </div>
  )
}
