import { useEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useLocation } from 'react-router-dom'
import { ArrowUp, Loader2 } from 'lucide-react'
import {
  acpQueryKeys,
  createAgentSession,
  listAcpAgents,
  promptAgentSession,
} from '../../api/endpoints/acp'
import { listSkills } from '../../api/endpoints/ai'
import { listAssets } from '../../api/endpoints/vault'
import {
  AcpNodeIcon,
  EdgeDockIcon,
  HeadlessTermIcon,
  WeftMarkIcon,
} from '../../components/icons/WeftIcons'
import { CustomSelect } from '../../components/ui/CustomSelect'
import { localizeSkillMeta, useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import {
  detectTrailingTrigger,
  FALLBACK_BUILTIN_SKILLS,
  formatAgentKind,
  makeDefaultByokAgent,
  resolveRouteLabel,
} from './agentLabels'
import {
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
  const activeAgentId = useUIStore((s) => s.activeAgentId)
  const setActiveAgentId = useUIStore((s) => s.setActiveAgentId)
  const activeSessionId = useUIStore((s) => s.activeSessionId)
  const setActiveSessionId = useUIStore((s) => s.setActiveSessionId)
  const revealAiDrawer = useUIStore((s) => s.revealAiDrawer)
  const agentStreaming = useUIStore((s) => s.agentStreaming)
  const setAgentStreaming = useUIStore((s) => s.setAgentStreaming)
  const daemonReadonly = useUIStore((s) => s.daemonReadonly)
  const pushToast = useUIStore((s) => s.pushToast)

  const [input, setInput] = useState('')
  const [selectedSkillSlug, setSelectedSkillSlug] = useState<string | null>(null)
  const [attachedAssets, setAttachedAssets] = useState<AttachedAsset[]>([])
  const [contextDismissed, setContextDismissed] = useState(false)
  const [headlessMode, setHeadlessMode] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [pickerIndex, setPickerIndex] = useState(0)

  const inputRef = useRef<HTMLTextAreaElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)

  const trigger = useMemo(() => (open ? detectTrailingTrigger(input) : null), [input, open])
  const mentionQuery = trigger?.kind === '@' ? trigger.query : ''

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

  useEffect(() => {
    if (open) inputRef.current?.focus()
  }, [open])

  useEffect(() => {
    if (!open) return
    const onMouseDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) setOpen(false)
    }
    window.addEventListener('mousedown', onMouseDown)
    return () => window.removeEventListener('mousedown', onMouseDown)
  }, [open, setOpen])

  const routeLabel = resolveRouteLabel(location.pathname, t)

  const contextLabel = selectedAssetId
    ? t('agentBar.contextAsset', { id: selectedAssetId })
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

  const handleSubmit = async () => {
    const cleanPrompt = input.trim()
    if ((!cleanPrompt && !selectedSkillSlug) || daemonReadonly || submitting) return
    setSubmitting(true)
    setAgentStreaming(true)
    const assetIds = Array.from(
      new Set([
        ...attachedAssets.map((a) => a.id),
        ...(!contextDismissed && selectedAssetId ? [selectedAssetId] : []),
      ]),
    )
    const effectivePrompt = selectedSkillSlug
      ? cleanPrompt || `/${selectedSkillSlug}`
      : cleanPrompt

    try {
      let sessionId = !headlessMode ? activeSessionId : null
      if (!sessionId) {
        const created = await createAgentSession({
          agent_id: currentAgent?.id,
          agent_slug: currentAgent?.slug,
          title: effectivePrompt.slice(0, 60),
          asset_ids: assetIds.length > 0 ? assetIds : undefined,
          query: !contextDismissed ? activeQuery || undefined : undefined,
          locale,
          headless: headlessMode,
        })
        sessionId = created.id
        setActiveSessionId(created.id)
      }

      const res = await promptAgentSession(sessionId, {
        prompt: effectivePrompt,
        locale,
        headless: headlessMode,
        asset_ids: assetIds.length > 0 ? assetIds : undefined,
        query: !contextDismissed ? activeQuery || undefined : undefined,
        skill_slug: selectedSkillSlug || undefined,
      })

      const finalStatus = res.session?.status ?? res.status
      if (finalStatus && finalStatus !== 'running') setAgentStreaming(false)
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
      void handleSubmit()
    }
  }

  const renderAgentIcon = () => {
    if (currentAgent?.kind === 'acp_stdio') return <AcpNodeIcon size={14} />
    if (currentAgent?.kind === 'headless_cli') return <HeadlessTermIcon size={14} />
    return <WeftMarkIcon size={14} />
  }

  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-4 z-30 flex justify-center px-4">
      <div
        ref={containerRef}
        className="pointer-events-auto relative flex w-full max-w-[620px] justify-center"
      >
        {!open ? (
          <button
            type="button"
            data-testid="floating-agent-pill"
            onClick={() => setOpen(true)}
            className="weft-glass flex h-[36px] items-center gap-2.5 rounded-full px-3.5 text-xs text-[var(--ink-2)] shadow-[var(--shadow-popover)] transition-colors hover:border-[var(--line-strong)] hover:text-[var(--ink)] cursor-pointer"
          >
            <span className="flex items-center text-[var(--ink)]">{renderAgentIcon()}</span>
            <span className="truncate">{t('agentBar.pillPlaceholder')}</span>
            {agentStreaming && (
              <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--ok)] animate-pulse" />
            )}
            <kbd className="rounded-[4px] border border-[var(--line)] bg-[var(--bg-canvas)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--ink-3)]">
              ⌘J
            </kbd>
          </button>
        ) : (
          <div
            data-testid="floating-agent-expanded"
            className="weft-glass relative w-full rounded-[12px] p-2.5 shadow-[var(--shadow-popover)]"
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
              selectedSkillSlug={selectedSkillSlug}
              attachedAssets={attachedAssets}
              onDismissContext={() => setContextDismissed(true)}
              onClearSkill={() => setSelectedSkillSlug(null)}
              onRemoveAsset={(id) =>
                setAttachedAssets((prev) => prev.filter((item) => item.id !== id))
              }
              onClose={() => setOpen(false)}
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
            <div className="mt-1 flex items-center justify-between gap-2 border-t border-[var(--line)] pt-2">
              <div className="flex min-w-0 items-center gap-1.5">
                <CustomSelect
                  value={currentAgent?.id ?? 'weft-byok'}
                  onChange={setActiveAgentId}
                  placement="top"
                  variant="compact"
                  ariaLabel={t('agentBar.pickAgent')}
                  dataTestId="floating-agent-selector"
                  className="w-40"
                  leadingIcon={renderAgentIcon()}
                  options={enabledAgents.map((a) => ({
                    value: a.id,
                    label: a.name,
                    badge: formatAgentKind(a.kind, t),
                  }))}
                />
                <button
                  type="button"
                  aria-pressed={headlessMode}
                  onClick={() => setHeadlessMode((v) => !v)}
                  className={`inline-flex h-7 items-center gap-1 rounded-[6px] border px-2 text-[11px] transition-colors cursor-pointer ${
                    headlessMode
                      ? 'border-[var(--signal-border)] bg-[var(--signal-bg)] font-medium text-[var(--signal)]'
                      : 'border-[var(--line)] bg-[var(--bg-surface)] text-[var(--ink-2)] hover:text-[var(--ink)]'
                  }`}
                >
                  <HeadlessTermIcon size={12} />
                  <span>{t('agentBar.backgroundRun')}</span>
                </button>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  title={t('agentBar.openDrawer')}
                  aria-label={t('agentBar.openDrawer')}
                  onClick={() => revealAiDrawer('thread')}
                  className="flex h-7 w-7 items-center justify-center rounded-[6px] border border-[var(--line)] bg-[var(--bg-surface)] text-[var(--ink-2)] hover:text-[var(--ink)] cursor-pointer"
                >
                  <EdgeDockIcon size={13} />
                </button>
                <button
                  type="button"
                  data-testid="floating-agent-send"
                  disabled={daemonReadonly || submitting || (!input.trim() && !selectedSkillSlug)}
                  onClick={() => void handleSubmit()}
                  className="inline-flex h-7 items-center gap-1 rounded-[6px] bg-[var(--accent)] px-2.5 text-xs font-medium text-[var(--accent-fg)] hover:opacity-90 disabled:pointer-events-none disabled:opacity-40 cursor-pointer"
                >
                  {submitting ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <ArrowUp className="h-3 w-3" />
                  )}
                  <span>{submitting ? t('agentBar.sending') : t('agentBar.send')}</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
