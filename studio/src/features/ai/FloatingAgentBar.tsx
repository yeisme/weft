import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowUp, AtSign, Globe, Loader2, Paperclip, Square } from 'lucide-react'
import { acpQueryKeys, listAcpAgents } from '../../api/endpoints/acp'
import { AcpNodeIcon, EdgeDockIcon, HeadlessTermIcon, WeftMarkIcon } from '../../components/icons/WeftIcons'
import { useI18n } from '../../i18n'
import { agentCopy } from '../../i18n/m15AgentCopy'
import { useUIStore } from '../../state/ui'
import { assetIds, entityPrompt } from './agentEntities'
import { makeDefaultByokAgent } from './agentLabels'
import type { AgentSlashItem } from './agentMentionData'
import { AgentComposerTopRail } from './AgentComposerTopRail'
import { useSessionStream } from './agentStream'
import { runAgentSlashCommand, saveMarkdownNoteToCanvas } from './canvasNoteHelper'
import { DispatchConfirmBar } from './DispatchConfirmBar'
import { collectLiveWorkspaceContext, sendAgentPrompt, stopAgentTurn, useSelectedAssetPreview } from './FloatingAgentIslandParts'
import { FloatingContextChip, FloatingQuickIntents } from './FloatingContextChip'
import { EntityPill, RichMentionComposer } from './RichMentionComposer'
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
  const setActiveAgentId = useUIStore((s) => s.setActiveAgentId)
  const activeSessionId = useUIStore((s) => s.activeSessionId)
  const setActiveSessionId = useUIStore((s) => s.setActiveSessionId)
  const revealAiDrawer = useUIStore((s) => s.revealAiDrawer)
  const openQuickCreate = useUIStore((s) => s.openQuickCreate)
  const agentStreaming = useUIStore((s) => s.agentStreaming)
  const stream = useSessionStream(activeSessionId)
  const staged = useUIStore((s) => s.stagedDispatch)
  const daemonReadonly = useUIStore((s) => s.daemonReadonly)
  const pushToast = useUIStore((s) => s.pushToast)
  const rightAgentDrawerVisible =
    inspectorTab === 'ai' && ((rightDrawerMode === 'pinned' && inspectorOpen) || rightDrawerPeeking)
  const hasRightPeekOffset = rightDrawerPeeking && inspectorTab !== 'ai'
  const rightPeekOffsetClass = hasRightPeekOffset ? 'md:pr-[var(--floating-right-offset)]' : ''
  const rightPeekOffsetStyle = hasRightPeekOffset
    ? ({ '--floating-right-offset': `${rightDrawerWidth + 20}px` } as CSSProperties)
    : undefined
  const draft = useFloatingDraft(stream.running)
  const [reopenKey, setReopenKey] = useState(0)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const { title: selectedAssetTitle, thumbUrl: selectedAssetThumbUrl } = useSelectedAssetPreview(draft.selectedAssetId, qc)
  const agentsQuery = useQuery({
    queryKey: acpQueryKeys.agents,
    queryFn: ({ signal }) => listAcpAgents(signal),
    enabled: !rightAgentDrawerVisible,
    staleTime: 20_000,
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
  const dropZone = useComposerDropZone({
    enabled: !daemonReadonly && !agentsQuery.isError,
    qc,
    textareaRef: inputRef,
    value: draft.input,
    onChangeValue: draft.setInput,
    entities: draft.entities,
    onChangeEntities: draft.setEntities,
    onExpandCollapsed: () => {
      draft.setFloatingComposerOpen(true)
      draft.setFocused(true)
    },
    pushToast,
    t,
  })
  useEffect(() => {
    if (!rightAgentDrawerVisible && (draft.floatingComposerOpen || draft.agentFocusNonce > 0)) inputRef.current?.focus()
  }, [draft.agentFocusNonce, draft.floatingComposerOpen, rightAgentDrawerVisible])
  if (rightAgentDrawerVisible) return null
  const progress = (agentStreaming || stream.running) && activeSessionId && (
    <div className="absolute bottom-full right-0 mb-1.5 flex items-center gap-2 rounded-full border border-[var(--line-strong)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] shadow-[var(--shadow-float)]">
      {stream.queued > 0 && <span role="status">{agentCopy(locale, 'queued', { count: stream.queued })}</span>}
      <span className="h-1.5 w-1.5 rounded-full bg-[var(--ok)] motion-safe:animate-pulse" />
      <button type="button" onClick={() => revealAiDrawer('thread')}>{agentCopy(locale, 'live')}</button>
      <button
        type="button"
        disabled={daemonReadonly}
        aria-label={agentCopy(locale, 'stop')}
        className="rounded-full bg-[var(--danger-bg)] p-1 text-[var(--danger)]"
        onClick={() => void stopAgentTurn(qc, activeSessionId)}
      >
        <Square size={12} fill="currentColor" />
      </button>
    </div>
  )
  if (staged) {
    return (
      <div
        style={rightPeekOffsetStyle}
        data-right-offset={hasRightPeekOffset ? rightDrawerWidth + 20 : undefined}
        className={`pointer-events-none absolute inset-x-0 bottom-3.5 z-[60] flex justify-center px-4 ${rightPeekOffsetClass}`}
      >
        <div role="region" aria-label={t('shortcuts.aiDock')} data-testid="floating-agent-bar" className="pointer-events-auto relative w-full max-w-[680px] opacity-100">
          {progress}
          <DispatchConfirmBar draft={staged} agents={enabledAgents} agentsUnavailable={agentsQuery.isError} onRetryAgents={() => void agentsQuery.refetch()} />
        </div>
      </div>
    )
  }
  const dropNoteToCanvas = async (rawText: string) => {
    const clean = rawText.trim()
    if (!clean || daemonReadonly) return
    draft.setSubmitting(true)
    try {
      await saveMarkdownNoteToCanvas({
        qc,
        markdown: clean,
        fallbackTitle: t('dock.saveToCanvas'),
        undoLabel: (title) => t('agentBar.canvasUndoLabel', { title }),
      })
      draft.setInput('')
      draft.setSelectedSkillSlug(null)
      draft.setFloatingComposerOpen(false)
      draft.setFocused(false)
      pushToast({ tone: 'success', title: t('agentBar.canvasAddedToast') })
    } catch {
      pushToast({ tone: 'error', title: t('common.actionFailed') })
    } finally {
      draft.setSubmitting(false)
    }
  }
  const handleSelectSlash = (item: AgentSlashItem, remainingText?: string) => {
    runAgentSlashCommand({
      item,
      remainingText,
      currentInput: draft.input,
      t,
      openQuickCreate,
      pushToast,
      setInput: draft.setInput,
      setSelectedSkillSlug: draft.setSelectedSkillSlug,
      onDropCanvasNote: dropNoteToCanvas,
    })
  }
  const dispatchPrompt = async () => {
    const cleanPrompt = draft.input.trim()
    if ((!cleanPrompt && !draft.selectedSkillSlug && !draft.entities.length) || daemonReadonly || agentsQuery.isError || draft.submitting) return

    const canvasMatch = /^\/canvas(?:\s+([\s\S]*))?$/i.exec(cleanPrompt)
    if (canvasMatch) {
      const noteText = (canvasMatch[1] ?? '').trim()
      if (noteText) await dropNoteToCanvas(noteText)
      return
    }

    const researchMatch = /^\/research(?:\s+([\s\S]*))?$/i.exec(cleanPrompt)
    if (researchMatch && !(researchMatch[1] ?? '').trim()) {
      draft.setInput('')
      openQuickCreate('url')
      return
    }

    draft.setSubmitting(true)
    try {
      const attachedAssets = assetIds(draft.entities, draft.contextDismissed ? null : draft.selectedAssetId)
      const sessionId = await sendAgentPrompt({
        qc,
        queue: agentStreaming || stream.running,
        prompt: entityPrompt(cleanPrompt, draft.entities),
        skillSlug: draft.selectedSkillSlug,
        assetIds: attachedAssets,
        projectId: draft.contextDismissed ? undefined : draft.routeProjectId,
        workspaceContext: collectLiveWorkspaceContext({
          pathname: draft.pathname,
          projectId: draft.routeProjectId,
          assetIds: attachedAssets,
          dismissed: draft.contextDismissed,
        }),
        activeQuery: draft.contextDismissed ? undefined : activeQuery,
        activeSessionId,
        currentAgent,
        locale,
      })
      setActiveSessionId(sessionId)
      draft.setInput((current) => (current === draft.input ? '' : current))
      draft.setSelectedSkillSlug((current) => (current === draft.selectedSkillSlug ? null : current))
      draft.setEntities((current) => (current === draft.entities ? [] : current))
      draft.setFloatingComposerOpen(false)
      draft.setFocused(false)
      revealAiDrawer('thread')
    } catch {
      pushToast({ tone: 'error', title: t('common.actionFailed') })
    } finally {
      draft.setSubmitting(false)
    }
  }

  const agentIcon =
    currentAgent?.kind === 'acp_remote' ? <Globe className="h-3.5 w-3.5" />
      : currentAgent?.kind === 'acp_stdio' ? <AcpNodeIcon size={14} />
        : currentAgent?.kind === 'headless_cli' ? <HeadlessTermIcon size={14} />
          : <WeftMarkIcon size={14} />

  const canSend = !daemonReadonly && !agentsQuery.isError && !draft.submitting && Boolean(draft.input.trim() || draft.selectedSkillSlug || draft.entities.length)
  const multilineSurface = draft.input.includes('\n') || draft.entities.length > 0
  const twoTier = draft.isEngaged || multilineSurface || Boolean(draft.selectedSkillSlug)

  return (
    <div
      style={rightPeekOffsetStyle}
      data-right-offset={hasRightPeekOffset ? rightDrawerWidth + 20 : undefined}
      className={`pointer-events-none absolute inset-x-0 bottom-3.5 z-[60] flex flex-col items-center px-4 ${rightPeekOffsetClass}`}
    >
      <FloatingQuickIntents
        pathname={draft.pathname}
        visible={draft.isEngaged && !draft.mentionOpen && !draft.input.trim()}
        disabled={daemonReadonly}
        onPrefill={(intent) => {
          draft.setInput(intent.prompt)
          if (intent.skillSlug) draft.setSelectedSkillSlug(intent.skillSlug)
          inputRef.current?.focus()
        }}
      />
      <div
        role="region"
        aria-label={t('shortcuts.aiDock')}
        ref={containerRef}
        {...dropZone.dropHandlers}
        data-testid="floating-agent-bar"
        data-engaged={draft.isEngaged ? 'true' : 'false'}
        data-surface={twoTier ? 'solid' : 'glass'}
        data-layout={twoTier ? 'two-tier' : 'compact'}
        data-drag-over={dropZone.isDragOver ? 'true' : 'false'}
        onMouseDown={(event) => {
          const target = event.target as HTMLElement
          if (target.closest('button, [role="button"], [role="option"], input, select')) {
            event.preventDefault()
            return
          }
          if (!target.closest('textarea')) inputRef.current?.focus()
        }}
        className={`pointer-events-auto relative flex w-full max-w-[540px] flex-col border transition-[border-color,box-shadow,border-radius] duration-200 ${
          twoTier
            ? 'gap-1.5 rounded-2xl border-[var(--line-strong)] bg-[var(--bg-surface)] px-3 pt-2 pb-2 shadow-[var(--shadow-float)]'
            : 'rounded-full weft-glass-float border-[var(--line)] px-3 py-1.5 hover:border-[var(--line-strong)]'
        } ${dropZone.isDragOver ? 'ring-2 ring-[var(--signal)] border-[var(--signal)] shadow-[var(--shadow-float)]' : ''}`}
      >
        {draft.entities.length > 0 && (
          <div
            data-testid="floating-entity-island"
            className="pointer-events-auto absolute -top-9 left-2 right-2 flex max-w-full flex-wrap items-center gap-1.5 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          >
            {draft.entities.map((ent, idx) => (
              <EntityPill
                key={`island-${ent.kind}:${ent.id}`}
                entity={ent}
                onRemove={() => draft.setEntities(draft.entities.filter((_, i) => i !== idx))}
              />
            ))}
          </div>
        )}
        {dropZone.isDragOver && (
          <div
            data-testid="floating-drop-overlay"
            data-drop-kind={dropZone.dropKind ?? 'mention'}
            className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center gap-1.5 rounded-[inherit] border-2 border-[var(--signal)] bg-[var(--bg-surface)]/95 px-3 text-xs font-medium text-[var(--signal)] shadow-[var(--shadow-float)] backdrop-blur-xs"
          >
            {dropZone.dropKind === 'file' ? <Paperclip className="h-3.5 w-3.5 shrink-0" /> : <AtSign className="h-3.5 w-3.5 shrink-0" />}
            <span>
              {dropZone.dropKind === 'file'
                ? (locale === 'zh-CN' ? '松开上传并引用' : 'Drop to upload & reference')
                : (locale === 'zh-CN' ? '松开以引用' : 'Drop to reference')}
            </span>
          </div>
        )}
        {progress}
        {agentsQuery.isError && (
          <span data-testid="floating-agent-query-error" role="status" className="flex shrink-0 items-center gap-1 text-[10px] text-[var(--danger)]">
            {t('ai.dataUnavailable')}
            <button type="button" data-testid="floating-agent-query-retry" className="cursor-pointer font-medium underline underline-offset-2" onClick={() => void agentsQuery.refetch()}>
              {t('ai.retryData')}
            </button>
          </span>
        )}

        {twoTier && (
          <AgentComposerTopRail
            textareaRef={inputRef} value={draft.input} onChange={draft.setInput}
            entities={[]} onEntities={draft.setEntities}
            disabled={daemonReadonly || agentsQuery.isError} testIdPrefix="floating" leadingIcon={agentIcon}
            contextSlot={
              <FloatingContextChip
                selectedAssetTitle={selectedAssetTitle} selectedAssetThumbUrl={selectedAssetThumbUrl}
                routeProjectId={draft.routeProjectId} currentTrack={draft.currentTrack}
                dismissed={draft.contextDismissed} onDismiss={draft.dismissContext}
              />
            }
            selectedSkillSlug={draft.selectedSkillSlug} onClearSkill={() => draft.setSelectedSkillSlug(null)}
            enabledAgents={enabledAgents} currentAgentId={currentAgent?.id} onSelectAgent={setActiveAgentId}
            onOpenDrawer={() => revealAiDrawer('thread')} onTriggerReopen={() => setReopenKey((n) => n + 1)}
            onInsertPrompt={(text) => { draft.setInput(draft.input.trim() ? `${draft.input.trim()}\n${text}` : text); inputRef.current?.focus() }}
          />
        )}

        <div className="flex items-end gap-2">
          {!twoTier && (
            <>
              <span className="flex h-7 shrink-0 items-center text-[var(--ink)]">{agentIcon}</span>
              <FloatingContextChip
                selectedAssetTitle={selectedAssetTitle}
                selectedAssetThumbUrl={selectedAssetThumbUrl}
                routeProjectId={draft.routeProjectId}
                currentTrack={draft.currentTrack}
                dismissed={draft.contextDismissed}
                onDismiss={draft.dismissContext}
              />
            </>
          )}

          <RichMentionComposer
            textareaRef={inputRef} anchorRef={containerRef} reopenKey={reopenKey}
            entities={draft.entities} onEntities={draft.setEntities} hideInlineEntities
            onRemoveContext={!draft.contextDismissed && draft.selectedAssetId ? draft.dismissContext : undefined}
            onOpenChange={draft.setMentionOpen}
            onSelectSlash={handleSelectSlash}
            onSubmit={() => void dispatchPrompt()}
            rows={1}
            disabled={daemonReadonly || agentsQuery.isError}
            testId="floating-agent-input"
            value={draft.input}
            onFocus={() => {
              draft.setFocused(true)
              draft.setFloatingComposerOpen(true)
            }}
            onBlur={(event) => {
              if (event.relatedTarget && containerRef.current?.contains(event.relatedTarget)) return
              draft.setFocused(false)
              draft.setFloatingComposerOpen(false)
            }}
            onChange={draft.setInput}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault()
                draft.setFloatingComposerOpen(false)
                e.currentTarget.blur()
              }
            }}
            placeholder={t('agentBar.directPlaceholder')}
            className="w-full min-h-[26px] max-h-[132px] min-w-0 flex-1 resize-none bg-transparent py-1 text-xs leading-snug text-[var(--ink)] placeholder:text-[var(--ink-3)]"
          />

          {!twoTier && (
            <button
              type="button"
              title={t('agentBar.openDrawer')}
              aria-label={t('agentBar.openDrawer')}
              onClick={() => revealAiDrawer('thread')}
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[var(--ink-3)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
            >
              <EdgeDockIcon size={13} />
            </button>
          )}

          <button
            type="button"
            data-testid="floating-agent-send"
            disabled={!canSend}
            aria-label={t('agentBar.send')}
            onClick={() => void dispatchPrompt()}
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--accent)] text-[var(--accent-fg)] shadow-xs transition-all hover:opacity-90 active:scale-[0.96] disabled:pointer-events-none disabled:opacity-35 cursor-pointer"
          >
            {draft.submitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ArrowUp className="h-3.5 w-3.5" />}
          </button>
        </div>
      </div>
    </div>
  )
}
