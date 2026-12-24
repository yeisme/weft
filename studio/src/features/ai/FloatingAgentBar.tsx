import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { acpQueryKeys, getAgentSession, listAcpAgents } from '../../api/endpoints/acp'
import { formatActionError } from '../../api/errorMessage'
import { useComposerClearance } from '../../components/ui/useComposerClearance'
import { useI18n } from '../../i18n'
import { isAgentRunRunning, useAgentRunStore } from '../../state/agentRunStore'
import { useUIStore } from '../../state/ui'
import { assetIds, comparisonAssets, entityPrompt, isBareComposerTrigger, isEntityMentionedInline, removeEntityToken, workspaceReferences } from './agentEntities'
import { makeDefaultByokAgent, sessionAgent } from './agentLabels'
import { AgentMarkdownComposer } from './AgentMarkdownComposer'
import type { AgentSlashItem } from './agentMentionData'
import { useSessionStream } from './agentStream'
import { runAgentSlashCommand, saveMarkdownNoteToCanvas } from './canvasNoteHelper'
import { COMPOSER_CARD_CLASS } from './ComposerControls'
import { DispatchConfirmBar } from './DispatchConfirmBar'
import { collectLiveWorkspaceContext, sendAgentPrompt, stopAgentTurn, useSelectedAssetPreview } from './FloatingAgentIslandParts'
import {
  FloatingActionButtons, FloatingAgentQueryError, FloatingContextChip, FloatingDropOverlay,
  FloatingQuickIntents, useFloatingAgentSSESync, useFloatingContextSpec, useHydrateActiveRun,
} from './FloatingContextChip'
import { FloatingEntityIsland, LiveAgentRunStrip, shouldShowRunStripFor } from './FloatingEntityIsland'
import { HistoryShareStrip } from './HistoryShareStrip'
import { ModelPicker, useAgentTarget } from './ModelPicker'
import { appendOutputFormatInstruction, OutputFormatPicker } from './OutputFormatChips'
import { insertComposerTrigger } from './RichMentionComposer'
import { useComposerDropZone } from './useComposerDropZone'
import { useFloatingDraft } from './useFloatingDraft'

export function FloatingAgentBar({ activeQuery }: { activeQuery?: string }) {
  const { locale, t } = useI18n()
  const qc = useQueryClient()
  const inspectorOpen = useUIStore((s) => s.inspectorOpen)
  const rightDrawerMode = useUIStore((s) => s.rightDrawerMode)
  const rightDrawerPeeking = useUIStore((s) => s.rightDrawerPeeking)
  const rightDrawerWidth = useUIStore((s) => (s as unknown as { rightDrawerWidth?: number }).rightDrawerWidth ?? 360)
  const inspectorTab = useUIStore((s) => s.inspectorTab)
  const activeAgentId = useUIStore((s) => s.activeAgentId)
  const activeSessionId = useUIStore((s) => s.activeSessionId)
  const setActiveSessionId = useUIStore((s) => s.setActiveSessionId)
  const setActiveAgentId = useUIStore((s) => s.setActiveAgentId)
  const revealAiDrawer = useUIStore((s) => s.revealAiDrawer)
  const openQuickCreate = useUIStore((s) => s.openQuickCreate)
  const agentStreaming = useUIStore((s) => s.agentStreaming)
  const stream = useSessionStream(activeSessionId)
  const staged = useUIStore((s) => s.stagedDispatch)
  const daemonReadonly = useUIStore((s) => s.daemonReadonly)
  const pushToast = useUIStore((s) => s.pushToast)
  const activeRun = useAgentRunStore((s) => s.activeRun)
  const dismissedRunIds = useAgentRunStore((s) => s.dismissedRunIds)
  const dismissRunStrip = useAgentRunStore((s) => s.dismissRunStrip)

  const rightAgentDrawerVisible =
    inspectorTab === 'ai' && ((rightDrawerMode === 'pinned' && inspectorOpen) || rightDrawerPeeking)
  const hasRightPeekOffset = rightDrawerPeeking && inspectorTab !== 'ai'
  const rightPeekOffsetClass = hasRightPeekOffset ? 'md:pr-[var(--floating-right-offset)]' : ''
  const rightPeekOffsetStyle = hasRightPeekOffset
    ? ({ '--floating-right-offset': `${rightDrawerWidth + 20}px` } as CSSProperties)
    : undefined

  const visibleRun = activeRun && !dismissedRunIds[activeRun.runId] ? activeRun : null
  const runIsActive = Boolean(visibleRun && isAgentRunRunning(visibleRun.phase))
  const draft = useFloatingDraft(stream.running || runIsActive, !rightAgentDrawerVisible)
  const [reopenKey, setReopenKey] = useState(0)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const { title: selectedAssetTitle, thumbUrl: selectedAssetThumbUrl, eligible } = useSelectedAssetPreview(draft.selectedAssetId, qc)

  const agentsQuery = useQuery({
    queryKey: acpQueryKeys.agents,
    queryFn: ({ signal }) => listAcpAgents(signal),
    enabled: !rightAgentDrawerVisible, staleTime: 20_000, retry: false,
  })
  useFloatingAgentSSESync(!rightAgentDrawerVisible)
  useHydrateActiveRun(activeSessionId ?? activeRun?.sessionId ?? null, !rightAgentDrawerVisible && (!activeRun || isAgentRunRunning(activeRun.phase)))

  const enabledAgents = useMemo(() => {
    const raw = (agentsQuery.data?.items ?? []).filter((a) => a.enabled)
    return agentsQuery.isError ? [] : raw.length > 0 ? raw : [makeDefaultByokAgent(t)]
  }, [agentsQuery.data?.items, agentsQuery.isError, t])
  const { data: session } = useQuery({
    queryKey: acpQueryKeys.session(activeSessionId ?? 'none'),
    enabled: !!activeSessionId && !rightAgentDrawerVisible,
    queryFn: ({ signal }) => getAgentSession(activeSessionId!, signal), staleTime: 5_000, retry: false,
  })
  const picker = useAgentTarget(activeSessionId, session, sessionAgent(enabledAgents, activeAgentId, session), enabledAgents)
  const currentAgent = picker.current

  const dropZone = useComposerDropZone({
    enabled: !daemonReadonly && !agentsQuery.isError, qc, textareaRef: inputRef,
    value: draft.input, onChangeValue: draft.setInput, entities: draft.entities, onChangeEntities: draft.setEntities,
    onExpandCollapsed: () => { draft.setFloatingComposerOpen(true); draft.setFocused(true) },
    pushToast, t,
  })

  useEffect(() => {
    if (!rightAgentDrawerVisible && (draft.floatingComposerOpen || draft.agentFocusNonce > 0)) inputRef.current?.focus()
  }, [draft.agentFocusNonce, draft.floatingComposerOpen, rightAgentDrawerVisible])

  const implicitId = eligible && !draft.contextDismissed ? draft.selectedAssetId : null
  const selectedAlreadyAttached = Boolean(draft.selectedAssetId && draft.entities.some((e) => e.kind === 'asset' && !e.entityType && e.id === draft.selectedAssetId))
  const projectAlreadyAttached = Boolean(draft.routeProjectId && draft.entities.some((e) => e.kind === 'project' && !e.entityType && e.id === draft.routeProjectId))
  const contextSpecProps = {
    selectedAssetTitle: !implicitId || selectedAlreadyAttached ? undefined : selectedAssetTitle,
    selectedAssetThumbUrl: !implicitId || selectedAlreadyAttached ? undefined : selectedAssetThumbUrl,
    routeProjectId: draft.routeProjectId, projectAlreadyAttached,
    currentTrack: draft.currentTrack, dismissed: draft.contextDismissed,
  }
  const hasActiveContext = Boolean(useFloatingContextSpec(contextSpecProps))

  const hasVisibleIslandEntity = draft.entities.some((e) => !isEntityMentionedInline(draft.input, e))
  const hasIslandAbove = hasActiveContext || Boolean(draft.selectedSkillSlug) || hasVisibleIslandEntity
  useComposerClearance(containerRef, hasIslandAbove, !rightAgentDrawerVisible && !staged)

  if (rightAgentDrawerVisible) return null

  const runStripNode = (
    <LiveAgentRunStrip
      run={visibleRun} fallbackSessionId={activeSessionId} fallbackRunning={agentStreaming || stream.running}
      queuedCount={stream.queued} daemonReadonly={daemonReadonly}
      onOpenDetails={(sid) => { if (sid && sid !== activeSessionId) setActiveSessionId(sid); revealAiDrawer('thread') }}
      onStop={(sid) => stopAgentTurn(qc, sid)} onDismiss={dismissRunStrip}
    />
  )

  if (staged) {
    return (
      <div
        style={rightPeekOffsetStyle}
        data-right-offset={hasRightPeekOffset ? rightDrawerWidth + 20 : undefined}
        className={`pointer-events-none absolute inset-x-0 bottom-3.5 z-[60] flex flex-col items-center gap-1.5 px-4 ${rightPeekOffsetClass}`}
      >
        {runStripNode}
        <div role="region" aria-label={t('shortcuts.aiDock')} data-testid="floating-agent-bar" className="pointer-events-auto relative w-full max-w-[680px] opacity-100">
          <DispatchConfirmBar draft={staged} agents={enabledAgents} agentsUnavailable={agentsQuery.isError} onRetryAgents={() => void agentsQuery.refetch()} />
        </div>
      </div>
    )
  }

  const dropNoteToCanvas = async (rawText: string) => {
    const clean = rawText.trim()
    if (!clean || daemonReadonly || !draft.beginSend()) return
    try {
      await saveMarkdownNoteToCanvas({ qc, markdown: clean, fallbackTitle: t('dock.saveToCanvas'), undoLabel: (title) => t('agentBar.canvasUndoLabel', { title }) })
      draft.setInput(''); draft.setSelectedSkillSlug(null); draft.setFloatingComposerOpen(false); draft.setFocused(false)
      pushToast({ tone: 'success', title: t('agentBar.canvasAddedToast') })
    } catch (err) {
      pushToast({ tone: 'error', ...formatActionError(err, t('common.actionFailed')) })
    } finally { draft.endSend() }
  }

  const compare = () => useUIStore.getState().openAssetComparison(comparisonAssets(draft.entities, implicitId, selectedAssetTitle))
  const handleSelectSlash = (item: AgentSlashItem, remainingText?: string) => {
    if (item.action === 'compare') { compare(); return }
    runAgentSlashCommand({
      item, remainingText, currentInput: draft.input, t, openQuickCreate, pushToast,
      setInput: draft.setInput, setSelectedSkillSlug: draft.setSelectedSkillSlug,
      setOutputFormat: draft.setOutputFormat, onDropCanvasNote: dropNoteToCanvas,
    })
  }

  const dispatchPrompt = async () => {
    if (draft.input.trim().toLowerCase() === '/compare') { draft.setInput(''); compare(); return }
    const cleanPrompt = draft.input.trim()
    if (picker.unavailable || isBareComposerTrigger(cleanPrompt) || (!cleanPrompt && !draft.selectedSkillSlug && !draft.entities.length && !draft.outputFormat) || daemonReadonly || agentsQuery.isError || draft.submitting) return
    const canvasMatch = /^\/canvas(?:\s+([\s\S]*))?$/i.exec(cleanPrompt)
    if (canvasMatch) { const noteText = (canvasMatch[1] ?? '').trim(); if (noteText) await dropNoteToCanvas(noteText); return }
    const researchMatch = /^\/research(?:\s+([\s\S]*))?$/i.exec(cleanPrompt)
    if (researchMatch && !(researchMatch[1] ?? '').trim()) { draft.setInput(''); openQuickCreate('url'); return }
    if (!draft.beginSend()) return
    try {
      const attachedAssets = assetIds(draft.entities, implicitId)
      const prompt = appendOutputFormatInstruction(entityPrompt(cleanPrompt, draft.entities), draft.outputFormat, locale)
      const sessionId = await sendAgentPrompt({
        qc, queue: agentStreaming || stream.running || runIsActive,
        prompt, target: picker.target, confirmHistory: picker.confirmHistory,
        skillSlug: draft.selectedSkillSlug, assetIds: attachedAssets,
        references: workspaceReferences(draft.entities, prompt),
        projectId: draft.contextDismissed ? undefined : draft.routeProjectId,
        workspaceContext: draft.contextDismissed ? null : collectLiveWorkspaceContext({ pathname: draft.pathname, projectId: draft.routeProjectId, assetIds: attachedAssets }),
        activeQuery: draft.contextDismissed ? undefined : activeQuery,
        activeSessionId, currentAgent, locale, onSessionCreated: draft.onSessionCreated,
      })
      if (!sessionId) return
      draft.acknowledgeSend(sessionId)
      if (useUIStore.getState().activeSessionId !== sessionId) return
      draft.setFloatingComposerOpen(false); draft.setFocused(false); revealAiDrawer('thread')
    } catch (err) {
      pushToast({ tone: 'error', ...formatActionError(err, t('common.actionFailed')) })
    } finally { draft.endSend() }
  }

  const controlsDisabled = daemonReadonly || agentsQuery.isError
  const canSend =
    !controlsDisabled && !picker.unavailable && !isBareComposerTrigger(draft.input) &&
    !draft.submitting && !draft.mentionOpen &&
    Boolean(draft.input.trim() || draft.selectedSkillSlug || draft.entities.length || draft.outputFormat)
  const showQuickIntents = draft.isEngaged && !draft.mentionOpen && !draft.input.trim()
  const showRunStrip = shouldShowRunStripFor(visibleRun) || Boolean((agentStreaming || stream.running) && activeSessionId)

  return (
    <div
      style={rightPeekOffsetStyle}
      data-right-offset={hasRightPeekOffset ? rightDrawerWidth + 20 : undefined}
      className={`pointer-events-none absolute inset-x-0 bottom-3.5 z-[60] flex flex-col items-center px-4 ${rightPeekOffsetClass}`}
    >
      {(showRunStrip || showQuickIntents) && (
        <div className={`flex w-full max-w-[640px] flex-col items-center gap-1.5 ${hasIslandAbove ? 'mb-[42px]' : 'mb-2'}`}>
          {runStripNode}
          <FloatingQuickIntents
            pathname={draft.pathname} visible={showQuickIntents} disabled={daemonReadonly} className="mb-0"
            onPrefill={(intent) => { draft.setInput(intent.prompt); if (intent.skillSlug) draft.setSelectedSkillSlug(intent.skillSlug); inputRef.current?.focus() }}
          />
        </div>
      )}

      {/* One fixed shape: a two-row box (text, then controls). It never morphs with focus or content. */}
      <div
        role="region" aria-label={t('shortcuts.aiDock')} ref={containerRef} {...dropZone.dropHandlers}
        data-testid="floating-agent-bar" data-engaged={draft.isEngaged ? 'true' : 'false'}
        data-surface="solid" data-layout="two-row"
        data-drag-over={dropZone.isDragOver ? 'true' : 'false'}
        onMouseDown={(event) => {
          const target = event.target as HTMLElement
          if (target.closest('button, [role="button"], [role="option"], [role="menuitemradio"], input, select')) {
            event.preventDefault(); return
          }
          if (!target.closest('textarea, [contenteditable="true"], [data-testid="agent-composer-blocks"]')) inputRef.current?.focus()
        }}
        className={`${COMPOSER_CARD_CLASS} pointer-events-auto flex w-full max-w-[640px] flex-col`}
      >
        <HistoryShareStrip picker={picker} />
        <FloatingEntityIsland
          entities={draft.entities} inlineText={draft.input}
          onRemoveEntity={(idx) => {
            const target = draft.entities[idx]
            if (!target) return
            draft.setInput((cur) => removeEntityToken(cur, target))
            draft.setEntities(draft.entities.filter((_, i) => i !== idx))
          }}
          selectedSkillSlug={draft.selectedSkillSlug} onClearSkill={() => draft.setSelectedSkillSlug(null)}
          hasContextChip={hasActiveContext} contextChip={<FloatingContextChip {...contextSpecProps} onDismiss={draft.dismissContext} />}
          testIdPrefix="floating"
        />
        {dropZone.isDragOver && <FloatingDropOverlay dropKind={dropZone.dropKind} locale={locale} />}
        {agentsQuery.isError && <FloatingAgentQueryError onRetry={() => void agentsQuery.refetch()} />}

        <div data-testid="floating-input-row" className="flex items-end gap-1.5">
          <AgentMarkdownComposer
            key={activeSessionId ?? 'new'} variant="floating" textareaRef={inputRef} anchorRef={containerRef}
            reopenKey={reopenKey} entities={draft.entities} onEntities={draft.setEntities} hideInlineEntities
            onRemoveContext={hasActiveContext ? draft.dismissContext : undefined} onOpenChange={draft.setMentionOpen}
            onSelectSlash={handleSelectSlash} onSubmit={() => void dispatchPrompt()}
            outputFormat={draft.outputFormat} onClearOutputFormat={() => draft.setOutputFormat(null)}
            rows={1} disabled={controlsDisabled} testId="floating-agent-input" value={draft.input}
            onFocus={() => { draft.setFocused(true); draft.setFloatingComposerOpen(true) }}
            onBlur={(event) => {
              if (event.relatedTarget && containerRef.current?.contains(event.relatedTarget)) return
              draft.setFocused(false); draft.setFloatingComposerOpen(false)
            }}
            onChange={draft.setInput}
            onKeyDown={(e) => {
              if (e.key === 'Escape') { e.preventDefault(); draft.setFloatingComposerOpen(false); e.currentTarget.blur() }
            }}
            placeholder={draft.selectedSkillSlug ? (locale === 'zh-CN' ? '输入技能要求或参数' : 'Enter instructions or parameters') : t('agentBar.directPlaceholder')}
            className="w-full min-h-[26px] max-h-[180px] min-w-0 flex-1 resize-none bg-transparent py-1 text-xs leading-snug text-[var(--ink)] placeholder:text-[var(--ink-3)]"
          />
          <ModelPicker key={`model-${activeSessionId}`} picker={picker} disabled={controlsDisabled || draft.submitting || agentStreaming || stream.running || runIsActive || stream.queued > 0 || Boolean(activeSessionId && !session)}
            onAgentChosen={(id) => { if (!activeSessionId) setActiveAgentId(id) }} />
          <OutputFormatPicker value={draft.outputFormat} onChange={fmt => { draft.setOutputFormat(fmt); inputRef.current?.focus() }} disabled={controlsDisabled} testIdPrefix="floating" />
          <FloatingActionButtons
            disabled={controlsDisabled} canSend={canSend} submitting={draft.submitting}
            onTriggerAt={() => { setReopenKey((n) => n + 1); insertComposerTrigger(inputRef, draft.input, draft.setInput, '@') }}
            onTriggerSlash={() => { setReopenKey((n) => n + 1); insertComposerTrigger(inputRef, draft.input, draft.setInput, '/') }}
            onOpenDrawer={() => revealAiDrawer('thread')} onSend={() => void dispatchPrompt()}
          />
        </div>
      </div>
    </div>
  )
}
