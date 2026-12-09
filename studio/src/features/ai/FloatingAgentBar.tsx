import { useEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowUp, Globe, Loader2, Square, X } from 'lucide-react'
import { acpQueryKeys, listAcpAgents } from '../../api/endpoints/acp'
import {
  AcpNodeIcon,
  EdgeDockIcon,
  HeadlessTermIcon,
  WeftMarkIcon,
} from '../../components/icons/WeftIcons'
import { CustomSelect } from '../../components/ui/CustomSelect'
import { useI18n } from '../../i18n'
import { useUIStore } from '../../state/ui'
import { formatAgentKind, makeDefaultByokAgent } from './agentLabels'
import { RichMentionComposer } from './RichMentionComposer'
import { assetIds, entityPrompt, type AttachedEntity } from './agentEntities'
import { useSessionStream } from './agentStream'
import { DispatchConfirmBar } from './DispatchConfirmBar'
import { agentCopy } from '../../i18n/m15AgentCopy'
import type { AgentSlashItem } from './agentMentionData'
import { runAgentSlashCommand, saveMarkdownNoteToCanvas } from './canvasNoteHelper'
import {
  MiniAssetThumb,
  sendAgentPrompt,
  stopAgentTurn,
  useSelectedAssetPreview,
} from './FloatingAgentIslandParts'

interface FloatingAgentBarProps {
  activeQuery?: string
}

export function FloatingAgentBar({ activeQuery }: FloatingAgentBarProps) {
  const { locale, t } = useI18n()
  const qc = useQueryClient()

  const inspectorOpen = useUIStore((s) => s.inspectorOpen)
  const rightDrawerMode = useUIStore((s) => s.rightDrawerMode)
  const rightDrawerPeeking = useUIStore((s) => s.rightDrawerPeeking)
  const inspectorTab = useUIStore((s) => s.inspectorTab)
  const floatingComposerOpen = useUIStore((s) => s.floatingComposerOpen)
  const setFloatingComposerOpen = useUIStore((s) => s.setFloatingComposerOpen)
  const selectedAssetId = useUIStore((s) => s.selectedAssetId)
  const agentFocusNonce = useUIStore((s) => s.agentFocusNonce)
  const agentContextPrompt = useUIStore((s) => s.agentContextPrompt)
  const setAgentContextPrompt = useUIStore((s) => s.setAgentContextPrompt)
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
    inspectorTab === 'ai' &&
    ((rightDrawerMode === 'pinned' && inspectorOpen) || rightDrawerPeeking)

  const [draft, setDraft] = useState<{ nonce: number; value: string }>({ nonce: 0, value: '' })
  const [focused, setFocused] = useState(false)
  const [mentionOpen, setMentionOpen] = useState(false)
  const [selectedSkillSlug, setSelectedSkillSlug] = useState<string | null>(null)
  const [entities, setEntities] = useState<AttachedEntity[]>([])
  const [dismissedScopeKey, setDismissedScopeKey] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  const inputRef = useRef<HTMLTextAreaElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)

  const contextScopeKey = `${selectedAssetId ?? ''}|${agentFocusNonce}`
  const contextDismissed = dismissedScopeKey === contextScopeKey
  const input =
    draft.nonce === agentFocusNonce ? draft.value : (agentContextPrompt ?? draft.value)

  const setInput = (next: string | ((prev: string) => string)) => {
    setDraft((prev) => {
      const current =
        prev.nonce === agentFocusNonce ? prev.value : (agentContextPrompt ?? prev.value)
      const resolved = typeof next === 'function' ? next(current) : next
      return { nonce: agentFocusNonce, value: resolved }
    })
    if (agentContextPrompt !== null) setAgentContextPrompt(null)
  }

  const { title: selectedAssetTitle, thumbUrl: selectedAssetThumbUrl } = useSelectedAssetPreview(
    selectedAssetId,
    qc,
  )

  const agentsQuery = useQuery({
    queryKey: acpQueryKeys.agents,
    queryFn: ({ signal }) => listAcpAgents(signal),
    enabled: !rightAgentDrawerVisible,
    staleTime: 20_000,
    retry: false,
  })

  const enabledAgents = useMemo(() => {
    const raw = (agentsQuery.data?.items ?? []).filter((a) => a.enabled)
    return raw.length > 0 ? raw : [makeDefaultByokAgent(t)]
  }, [agentsQuery.data?.items, t])

  const currentAgent =
    enabledAgents.find((a) => a.id === activeAgentId || a.slug === activeAgentId) ?? enabledAgents[0]

  useEffect(() => {
    if (rightAgentDrawerVisible) return
    if (floatingComposerOpen || agentFocusNonce > 0) {
      inputRef.current?.focus()
    }
  }, [agentFocusNonce, floatingComposerOpen, rightAgentDrawerVisible])

  if (rightAgentDrawerVisible) {
    return null
  }

  const isEngaged =
    focused ||
    floatingComposerOpen ||
    mentionOpen ||
    Boolean(input.trim()) ||
    Boolean(selectedSkillSlug) ||
    entities.length > 0 ||
    agentStreaming || stream.running

  const progress = (agentStreaming || stream.running) && activeSessionId && (
    <div className="absolute bottom-full right-0 mb-1.5 flex items-center gap-2 rounded-full border border-[var(--line-strong)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] shadow-[var(--shadow-float)]">
      {stream.queued > 0 && <span role="status">{agentCopy(locale, 'queued', { count: stream.queued })}</span>}
      <span className="h-1.5 w-1.5 rounded-full bg-[var(--ok)] animate-pulse" />
      <button type="button" onClick={() => revealAiDrawer('thread')}>{agentCopy(locale, 'live')}</button>
      <button type="button" disabled={daemonReadonly} aria-label={agentCopy(locale, 'stop')}
        className="rounded-full bg-[var(--danger-bg)] p-1 text-[var(--danger)]" onClick={() => void stopAgentTurn(qc, activeSessionId)}>
        <Square size={12} fill="currentColor" />
      </button>
    </div>
  )

  if (staged) return (
    <div data-testid="floating-agent-bar" className="absolute inset-x-0 bottom-3.5 z-[60] mx-auto w-full max-w-[680px] px-4 opacity-100">
      {progress}
      <DispatchConfirmBar draft={staged} agents={enabledAgents} />
    </div>
  )

  const dropNoteToCanvas = async (rawText: string) => {
    const clean = rawText.trim()
    if (!clean || daemonReadonly) return
    setSubmitting(true)
    try {
      await saveMarkdownNoteToCanvas({
        qc,
        markdown: clean,
        fallbackTitle: t('dock.saveToCanvas'),
        undoLabel: (title) => t('agentBar.canvasUndoLabel', { title }),
      })
      setInput('')
      setSelectedSkillSlug(null)
      setFloatingComposerOpen(false)
      setFocused(false)
      pushToast({ tone: 'success', title: t('agentBar.canvasAddedToast') })
    } catch (err) {
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
    } finally {
      setSubmitting(false)
    }
  }

  const handleSelectSlash = (item: AgentSlashItem, remainingText?: string) => {
    runAgentSlashCommand({
      item,
      remainingText,
      currentInput: input,
      t,
      openQuickCreate,
      pushToast,
      setInput,
      setSelectedSkillSlug,
      onDropCanvasNote: dropNoteToCanvas,
    })
  }

  const dispatchPrompt = async () => {
    const cleanPrompt = input.trim()
    if ((!cleanPrompt && !selectedSkillSlug && !entities.length) || daemonReadonly || submitting) return

    const canvasMatch = /^\/canvas(?:\s+([\s\S]*))?$/i.exec(cleanPrompt)
    if (canvasMatch) {
      const noteText = (canvasMatch[1] ?? '').trim()
      if (noteText) {
        await dropNoteToCanvas(noteText)
      }
      return
    }

    const researchMatch = /^\/research(?:\s+([\s\S]*))?$/i.exec(cleanPrompt)
    if (researchMatch && !(researchMatch[1] ?? '').trim()) {
      setInput('')
      openQuickCreate('url')
      return
    }

    setSubmitting(true)
    try {
      const sessionId = await sendAgentPrompt({
        qc, queue: agentStreaming || stream.running,
        prompt: entityPrompt(cleanPrompt, entities),
        skillSlug: selectedSkillSlug,
        assetIds: assetIds(entities, contextDismissed ? null : selectedAssetId),
        activeQuery: contextDismissed ? undefined : activeQuery,
        activeSessionId,
        currentAgent,
        locale,
      })
      setActiveSessionId(sessionId)
      setInput((current) => current === input ? '' : current)
      setSelectedSkillSlug((current) => current === selectedSkillSlug ? null : current)
      setEntities((current) => current === entities ? [] : current)
      setFloatingComposerOpen(false)
      setFocused(false)
      revealAiDrawer('thread')
    } catch (err) {
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
    } finally {
      setSubmitting(false)
    }
  }

  const agentIcon =
    currentAgent?.kind === 'acp_remote' ? (
      <Globe className="h-3.5 w-3.5" />
    ) : currentAgent?.kind === 'acp_stdio' ? (
      <AcpNodeIcon size={14} />
    ) : currentAgent?.kind === 'headless_cli' ? (
      <HeadlessTermIcon size={14} />
    ) : (
      <WeftMarkIcon size={14} />
    )

  const canSend = !daemonReadonly && !submitting && Boolean(input.trim() || selectedSkillSlug || entities.length)

  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-3.5 z-[60] flex justify-center px-4">
      <div
        ref={containerRef}
        data-testid="floating-agent-bar"
        data-engaged={isEngaged ? 'true' : 'false'}
        className={`pointer-events-auto relative flex w-full max-w-[640px] items-center gap-2 rounded-full border px-3 py-1.5 transition-all duration-200 ${
          isEngaged
            ? 'opacity-100 border-[var(--line-strong)] bg-[var(--bg-surface)] shadow-[var(--shadow-float)]'
            : 'weft-glass-float opacity-65 hover:opacity-90 border-[var(--line)]'
        }`}
      >
        {progress}
        <span className="flex shrink-0 items-center text-[var(--ink)]">{agentIcon}</span>

        {!contextDismissed && selectedAssetTitle && (
          <span
            data-testid="floating-context-pill"
            className="inline-flex max-w-[140px] shrink-0 items-center gap-1 rounded-full border border-[var(--line)] bg-[var(--bg-canvas)] px-2 py-0.5 text-[10px] font-medium text-[var(--ink)]"
          >
            <MiniAssetThumb src={selectedAssetThumbUrl} alt={selectedAssetTitle} />
            <span className="truncate">{selectedAssetTitle}</span>
            <button
              type="button"
              aria-label={t('agentBar.clearContext')}
              onClick={() => setDismissedScopeKey(contextScopeKey)}
              className="text-[var(--ink-3)] hover:text-[var(--ink)] cursor-pointer"
            >
              <X className="h-2.5 w-2.5" />
            </button>
          </span>
        )}

        {selectedSkillSlug && (
          <span
            data-testid="floating-selected-skill"
            className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[var(--signal-border)] bg-[var(--signal-bg)] px-2 py-0.5 font-mono text-[10px] text-[var(--signal)]"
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
        )}

        <RichMentionComposer
          textareaRef={inputRef} entities={entities} onEntities={setEntities}
          onRemoveContext={!contextDismissed && selectedAssetId ? () => setDismissedScopeKey(contextScopeKey) : undefined}
          onOpenChange={setMentionOpen} onSelectSlash={handleSelectSlash}
          onSubmit={() => void dispatchPrompt()}
          rows={1}
          disabled={daemonReadonly}
          testId="floating-agent-input"
          value={input}
          onFocus={() => setFocused(true)}
          onBlur={() => {
            setFocused(false)
            setFloatingComposerOpen(false)
          }}
          onChange={setInput}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault()
              setFloatingComposerOpen(false)
              e.currentTarget.blur()
            }
          }}
          placeholder={t('agentBar.directPlaceholder')}
          className="w-full min-h-[24px] max-h-20 min-w-0 flex-1 resize-none bg-transparent py-1 text-xs leading-snug text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:outline-none"
        />

        {isEngaged && enabledAgents.length > 1 && (
          <CustomSelect
            value={currentAgent?.id ?? 'weft-byok'}
            onChange={setActiveAgentId}
            placement="top"
            menuClassName="!z-[80]"
            variant="compact"
            ariaLabel={t('agentBar.pickAgent')}
            dataTestId="floating-agent-selector"
            className="hidden w-32 sm:block"
            options={enabledAgents.map((a) => ({
              value: a.id,
              label: a.name,
              badge: formatAgentKind(a.kind, t),
            }))}
          />
        )}

        <button
          type="button"
          title={t('agentBar.openDrawer')}
          aria-label={t('agentBar.openDrawer')}
          onClick={() => revealAiDrawer('thread')}
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[var(--ink-3)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
        >
          <EdgeDockIcon size={13} />
        </button>

        <button
          type="button"
          data-testid="floating-agent-send"
          disabled={!canSend}
          aria-label={t('agentBar.send')}
          onClick={() => void dispatchPrompt()}
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--accent)] text-[var(--accent-fg)] shadow-xs transition-all hover:opacity-90 active:scale-[0.96] disabled:pointer-events-none disabled:opacity-35 cursor-pointer"
        >
          {submitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ArrowUp className="h-3.5 w-3.5" />}
        </button>
      </div>
    </div>
  )
}
