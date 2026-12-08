import { useEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useLocation } from 'react-router-dom'
import { acpQueryKeys, listAcpAgents } from '../../api/endpoints/acp'
import { listSkills } from '../../api/endpoints/ai'
import { listAssets } from '../../api/endpoints/vault'
import {
  AcpNodeIcon,
  HeadlessTermIcon,
  WeftMarkIcon,
} from '../../components/icons/WeftIcons'
import { localizeSkillMeta, useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import {
  detectTrailingTrigger,
  FALLBACK_BUILTIN_SKILLS,
  makeDefaultByokAgent,
  resolveRouteLabel,
} from './agentLabels'
import {
  buildContextualIntents,
  FloatingCollapsedIsland,
  runFloatingAgentPrompt,
  useSelectedAssetPreview,
  type ContextualIntentChip,
} from './FloatingAgentIslandParts'
import {
  FloatingComposerFooter,
  FloatingContextStrip,
  MentionAssetMenu,
  SlashSkillMenu,
  type AttachedAsset,
} from './FloatingAgentPickers'

interface FloatingAgentBarProps {
  activeQuery?: string
}

export function FloatingAgentBar({ activeQuery }: FloatingAgentBarProps) {
  const { locale, t } = useI18n()
  const qc = useQueryClient()
  const location = useLocation()

  const open = useUIStore((s) => s.floatingComposerOpen)
  const setOpen = useUIStore((s) => s.setFloatingComposerOpen)
  const selectedAssetId = useUIStore((s) => s.selectedAssetId)
  const agentFocusNonce = useUIStore((s) => s.agentFocusNonce)
  const agentContextPrompt = useUIStore((s) => s.agentContextPrompt)
  const setAgentContextPrompt = useUIStore((s) => s.setAgentContextPrompt)
  const activeAgentId = useUIStore((s) => s.activeAgentId)
  const setActiveAgentId = useUIStore((s) => s.setActiveAgentId)
  const activeSessionId = useUIStore((s) => s.activeSessionId)
  const setActiveSessionId = useUIStore((s) => s.setActiveSessionId)
  const revealAiDrawer = useUIStore((s) => s.revealAiDrawer)
  const agentStreaming = useUIStore((s) => s.agentStreaming)
  const setAgentStreaming = useUIStore((s) => s.setAgentStreaming)
  const daemonReadonly = useUIStore((s) => s.daemonReadonly)
  const pushToast = useUIStore((s) => s.pushToast)

  const [draft, setDraft] = useState<{ nonce: number; value: string }>({ nonce: 0, value: '' })
  const [selectedSkillSlug, setSelectedSkillSlug] = useState<string | null>(null)
  const [attachedAssets, setAttachedAssets] = useState<AttachedAsset[]>([])
  const [dismissedScopeKey, setDismissedScopeKey] = useState<string | null>(null)
  const [headlessMode, setHeadlessMode] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [pickerIndex, setPickerIndex] = useState(0)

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

  const trigger = useMemo(() => (open ? detectTrailingTrigger(input) : null), [input, open])
  const mentionQuery = trigger?.kind === '@' ? trigger.query : ''

  const { title: selectedAssetTitle, thumbUrl: selectedAssetThumbUrl } = useSelectedAssetPreview(
    selectedAssetId,
    qc,
  )

  const agentsQuery = useQuery({
    queryKey: acpQueryKeys.agents,
    queryFn: ({ signal }) => listAcpAgents(signal),
    enabled: open,
    staleTime: 20_000,
    retry: false,
  })
  const skillsQuery = useQuery({
    queryKey: queryKeys.skills,
    queryFn: ({ signal }) => listSkills(signal),
    enabled: open,
    staleTime: 30_000,
  })
  const mentionAssetsQuery = useQuery({
    queryKey: queryKeys.vaultAssets({ q: mentionQuery, limit: 6 }),
    queryFn: ({ signal }) => listAssets({ q: mentionQuery || undefined, limit: 6 }, signal),
    enabled: open && trigger?.kind === '@',
    staleTime: 10_000,
  })

  const enabledAgents = useMemo(() => {
    const raw = (agentsQuery.data?.items ?? []).filter((a) => a.enabled)
    return raw.length > 0 ? raw : [makeDefaultByokAgent(t)]
  }, [agentsQuery.data?.items, t])

  const currentAgent =
    enabledAgents.find((a) => a.id === activeAgentId || a.slug === activeAgentId) ?? enabledAgents[0]

  const skillOptions = useMemo(() => {
    const raw =
      (skillsQuery.data?.items ?? []).length > 0
        ? (skillsQuery.data?.items ?? [])
        : FALLBACK_BUILTIN_SKILLS
    const q = trigger?.kind === '/' ? trigger.query.toLowerCase() : ''
    return raw
      .map((s) => ({ slug: s.slug, ...localizeSkillMeta(s, t) }))
      .filter(
        (s) =>
          !q ||
          s.slug.toLowerCase().includes(q) ||
          s.name.toLowerCase().includes(q) ||
          s.description.toLowerCase().includes(q),
      )
      .slice(0, 6)
  }, [skillsQuery.data?.items, t, trigger])

  const assetOptions = useMemo(
    () => (trigger?.kind === '@' ? (mentionAssetsQuery.data?.items ?? []).slice(0, 6) : []),
    [mentionAssetsQuery.data?.items, trigger?.kind],
  )

  const contextualIntents = useMemo(
    () => buildContextualIntents(location.pathname, t),
    [location.pathname, t],
  )

  useEffect(() => {
    if (open) inputRef.current?.focus()
  }, [open, agentFocusNonce])

  useEffect(() => {
    if (!open) return
    const onMouseDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) setOpen(false)
    }
    window.addEventListener('mousedown', onMouseDown)
    return () => window.removeEventListener('mousedown', onMouseDown)
  }, [open, setOpen])

  const routeLabel = resolveRouteLabel(location.pathname, t)
  const contextLabel = selectedAssetTitle
    ? t('agentBar.contextAsset', { id: selectedAssetTitle })
    : activeQuery
      ? t('agentBar.contextQuery', { query: activeQuery })
      : t('agentBar.contextRoute', { route: routeLabel })

  const selectSkill = (slug: string) => {
    setSelectedSkillSlug(slug)
    if (trigger?.kind === '/') {
      setInput((prev) => `${prev.slice(0, trigger.start).trimEnd()} `.trimStart())
    }
    inputRef.current?.focus()
  }

  const selectMentionAsset = (asset: AttachedAsset) => {
    setAttachedAssets((prev) =>
      prev.some((item) => item.id === asset.id) ? prev : [...prev, asset],
    )
    if (trigger?.kind === '@') {
      setInput((prev) => `${prev.slice(0, trigger.start).trimEnd()} `.trimStart())
    }
    inputRef.current?.focus()
  }

  const dispatchPrompt = async (opts?: { promptText?: string; skillSlug?: string | null }) => {
    const cleanPrompt = (opts?.promptText ?? input).trim()
    const skillSlug = opts?.skillSlug !== undefined ? opts.skillSlug : selectedSkillSlug
    if ((!cleanPrompt && !skillSlug) || daemonReadonly || submitting) return
    setSubmitting(true)
    setAgentStreaming(true)
    const assetIds = Array.from(
      new Set([
        ...attachedAssets.map((a) => a.id),
        ...(!contextDismissed && selectedAssetId ? [selectedAssetId] : []),
      ]),
    )

    try {
      const { sessionId, stillRunning } = await runFloatingAgentPrompt({
        prompt: cleanPrompt,
        skillSlug,
        assetIds,
        activeQuery,
        contextDismissed,
        headlessMode,
        activeSessionId,
        currentAgent,
        locale,
      })
      setActiveSessionId(sessionId)
      if (!stillRunning) setAgentStreaming(false)
      void qc.invalidateQueries({ queryKey: acpQueryKeys.sessions })
      void qc.invalidateQueries({ queryKey: acpQueryKeys.session(sessionId) })

      setInput('')
      setSelectedSkillSlug(null)
      setOpen(false)
      revealAiDrawer(headlessMode ? 'jobs' : 'thread')
    } catch (err) {
      setAgentStreaming(false)
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
    } finally {
      setSubmitting(false)
    }
  }

  const handleIntentClick = (intent: ContextualIntentChip) => {
    void dispatchPrompt({ promptText: intent.prompt, skillSlug: intent.skillSlug ?? null })
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    const listLen =
      trigger?.kind === '/' ? skillOptions.length : trigger?.kind === '@' ? assetOptions.length : 0
    if (listLen > 0) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        setPickerIndex((i) => (i + (e.key === 'ArrowDown' ? 1 : listLen - 1)) % listLen)
        return
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault()
        const idx = Math.min(pickerIndex, listLen - 1)
        if (trigger?.kind === '/' && skillOptions[idx]) selectSkill(skillOptions[idx].slug)
        if (trigger?.kind === '@' && assetOptions[idx]) {
          selectMentionAsset({
            id: assetOptions[idx].id,
            title: assetOptions[idx].title || assetOptions[idx].id,
          })
        }
        return
      }
    }
    if (e.key === 'Escape') {
      e.preventDefault()
      setOpen(false)
    } else if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      void dispatchPrompt()
    }
  }

  const agentIcon =
    currentAgent?.kind === 'acp_stdio' ? (
      <AcpNodeIcon size={14} />
    ) : currentAgent?.kind === 'headless_cli' ? (
      <HeadlessTermIcon size={14} />
    ) : (
      <WeftMarkIcon size={14} />
    )

  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-3.5 z-30 flex justify-center px-4">
      <div
        ref={containerRef}
        className="pointer-events-auto relative flex w-full max-w-[660px] justify-center"
      >
        {!open ? (
          <FloatingCollapsedIsland
            agentIcon={agentIcon}
            agentStreaming={agentStreaming}
            disabled={daemonReadonly || submitting}
            selectedAssetTitle={selectedAssetTitle}
            selectedAssetThumbUrl={selectedAssetThumbUrl}
            onExpand={() => setOpen(true)}
            onQuickCurate={() =>
              void dispatchPrompt({
                promptText: t('agentBar.intentCuratePrompt'),
                skillSlug: selectedAssetId ? 'auto-tagger' : 'distill-sparks',
              })
            }
            onQuickTranslate={() =>
              void dispatchPrompt({
                promptText: t('agentBar.intentTranslatePrompt'),
                skillSlug: null,
              })
            }
          />
        ) : (
          <div
            data-testid="floating-agent-expanded"
            className="weft-glass-float relative w-full rounded-[18px] p-3"
          >
            {trigger?.kind === '/' && (
              <SlashSkillMenu
                options={skillOptions}
                activeIndex={pickerIndex}
                onHover={setPickerIndex}
                onSelect={selectSkill}
              />
            )}
            {trigger?.kind === '@' && (
              <MentionAssetMenu
                options={assetOptions}
                activeIndex={pickerIndex}
                onHover={setPickerIndex}
                onSelect={selectMentionAsset}
              />
            )}
            <FloatingContextStrip
              contextDismissed={contextDismissed}
              contextLabel={contextLabel}
              contextThumbUrl={selectedAssetThumbUrl}
              selectedSkillSlug={selectedSkillSlug}
              attachedAssets={attachedAssets}
              intents={contextualIntents}
              disabled={daemonReadonly || submitting}
              onDismissContext={() => setDismissedScopeKey(contextScopeKey)}
              onClearSkill={() => setSelectedSkillSlug(null)}
              onRemoveAsset={(id) =>
                setAttachedAssets((prev) => prev.filter((item) => item.id !== id))
              }
              onTriggerIntent={handleIntentClick}
              onClose={() => {
                if (agentContextPrompt !== null) setAgentContextPrompt(null)
                setOpen(false)
              }}
            />
            <textarea
              ref={inputRef}
              rows={2}
              disabled={daemonReadonly}
              data-testid="floating-agent-input"
              value={input}
              onChange={(e) => {
                setInput(e.target.value)
                setPickerIndex(0)
              }}
              onKeyDown={handleKeyDown}
              placeholder={t('agentBar.expandedPlaceholder')}
              className="w-full resize-none bg-transparent px-0.5 py-1 text-xs leading-relaxed text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:outline-none"
            />
            <FloatingComposerFooter
              currentAgent={currentAgent}
              enabledAgents={enabledAgents}
              agentIcon={agentIcon}
              headlessMode={headlessMode}
              submitting={submitting}
              canSend={!daemonReadonly && !submitting && Boolean(input.trim() || selectedSkillSlug)}
              onSelectAgent={setActiveAgentId}
              onToggleHeadless={() => setHeadlessMode((v) => !v)}
              onOpenDrawer={() => revealAiDrawer('thread')}
              onSend={() => void dispatchPrompt()}
            />
          </div>
        )}
      </div>
    </div>
  )
}
