import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2, PanelRightOpen, Send, Sparkles, X } from 'lucide-react'
import { useLocation } from 'react-router-dom'
import { createAgentRun, listAgentProfiles } from '../../api/endpoints/agents'
import { CreativeIconBadge } from '../../components/icons/CreativeIcon'
import { WeftMarkdown } from '../../components/markdown/WeftMarkdown'
import { Button } from '../../components/ui/Button'
import { useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { BUILTIN_FALLBACK_AGENTS, deriveLiveAgentContext } from './agentContext'

interface FloatingAgentOrbProps {
  activeRepoId?: string
}

export function FloatingAgentOrb({ activeRepoId }: FloatingAgentOrbProps) {
  const { locale, t } = useI18n()
  const isZh = locale === 'zh-CN'
  const location = useLocation()
  const qc = useQueryClient()

  const agentMode = useUIStore((s) => s.agentMode)
  const setAgentMode = useUIStore((s) => s.setAgentMode)
  const setAgentActiveTab = useUIStore((s) => s.setAgentActiveTab)
  const activeAgentId = useUIStore((s) => s.activeAgentId)
  const setActiveAgentId = useUIStore((s) => s.setActiveAgentId)
  const promptDraft = useUIStore((s) => s.agentPromptDraft)
  const setPromptDraft = useUIStore((s) => s.setAgentPromptDraft)
  const agentRunningCount = useUIStore((s) => s.agentRunningCount)
  const incrementAgentRunning = useUIStore((s) => s.incrementAgentRunning)
  const daemonReadonly = useUIStore((s) => s.daemonReadonly)
  const authLocked = useUIStore((s) => s.authLocked)
  const writeDisabled = daemonReadonly || authLocked

  const [sending, setSending] = useState(false)
  const [miniReply, setMiniReply] = useState('')
  const [error, setError] = useState('')

  const agentsQuery = useQuery({
    queryKey: queryKeys.agentProfiles,
    queryFn: ({ signal }) => listAgentProfiles(signal),
    staleTime: 60_000,
  })

  const agents = useMemo(
    () => (agentsQuery.data?.items?.length ? agentsQuery.data.items : BUILTIN_FALLBACK_AGENTS),
    [agentsQuery.data?.items],
  )
  const activeAgent = agents.find((a) => a.id === activeAgentId) ?? agents[0]

  const liveContext = useMemo(
    () => deriveLiveAgentContext(location.pathname, location.search, activeRepoId),
    [activeRepoId, location.pathname, location.search],
  )

  // Hidden while docked to symmetrical right rail
  if (agentMode === 'docked') return null

  const runMiniPrompt = async (text: string, agentOverride?: string) => {
    const trimmed = text.trim()
    if (!trimmed || sending || writeDisabled) return
    const targetId = agentOverride || activeAgent.id
    if (agentOverride) setActiveAgentId(agentOverride)
    setSending(true)
    setError('')
    incrementAgentRunning(1)
    try {
      const run = await createAgentRun({
        agent_id: targetId,
        prompt: trimmed,
        context_kind: liveContext.contextKind,
        context_ref: liveContext.contextRef,
      })
      setPromptDraft('')
      setMiniReply(run.response_markdown)
      void qc.invalidateQueries({ queryKey: queryKeys.agentRunsAll })
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      incrementAgentRunning(-1)
      setSending(false)
    }
  }

  return (
    <div
      data-testid="floating-agent-orb-root"
      className="fixed bottom-5 right-5 z-40 flex flex-col items-end gap-2.5"
    >
      {/* Compact Floating Mini-Window */}
      {agentMode === 'mini' && (
        <section
          data-testid="floating-agent-mini-window"
          role="dialog"
          aria-label={t('agent.orbTitle')}
          className="weft-glass weft-float flex w-[360px] max-w-[calc(100vw-32px)] flex-col overflow-hidden rounded-3xl text-xs"
        >
          <header className="flex items-center justify-between gap-2 border-b border-[var(--border-hairline)] px-4 py-3">
            <div className="flex min-w-0 items-center gap-2">
              <CreativeIconBadge
                icon={activeAgent.icon}
                accent={activeAgent.accent_color}
                size="xs"
              />
              <span className="truncate font-semibold text-[var(--text-primary)]">
                {activeAgent.name}
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                data-testid="agent-dock-sidebar-btn"
                title={t('agent.dockSidebar')}
                onClick={() => {
                  setAgentActiveTab('chat')
                  setAgentMode('docked')
                }}
                className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-well)] px-2.5 py-1 text-[10px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <PanelRightOpen className="h-3 w-3" />
                <span>{t('agent.dockSidebar')}</span>
              </button>
              <button
                type="button"
                aria-label={t('agent.close')}
                onClick={() => setAgentMode('closed')}
                className="flex h-6 w-6 items-center justify-center rounded-full text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </header>

          <div className="space-y-3 p-3.5">
            {/* Live Context Chip */}
            <div
              data-testid="agent-live-context-chip"
              className="flex items-center justify-between gap-2 rounded-xl bg-[var(--bg-well)] px-3 py-1.5 text-[11px]"
            >
              <span className="text-[var(--text-muted)]">{t('agent.contextLabel')}</span>
              <span className="truncate font-medium text-[var(--text-primary)]">
                {isZh ? liveContext.chipLabelZh : liveContext.chipLabelEn}
              </span>
            </div>

            {/* Quick Skills */}
            <div className="flex flex-wrap gap-1.5">
              {liveContext.quickActions.map((qa) => (
                <button
                  key={qa.id}
                  type="button"
                  data-testid={`agent-quick-${qa.id}`}
                  disabled={writeDisabled || sending}
                  onClick={() => void runMiniPrompt(isZh ? qa.promptZh : qa.promptEn, qa.agentId)}
                  className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-well)] px-2.5 py-1 text-[10.5px] font-medium text-[var(--text-secondary)] hover:bg-[var(--accent)] hover:text-[var(--accent-fg)] disabled:opacity-45 cursor-pointer"
                >
                  <Sparkles className="h-3 w-3" />
                  <span>{t(qa.labelKey)}</span>
                </button>
              ))}
            </div>

            {miniReply && (
              <div className="max-h-44 overflow-y-auto rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3">
                <WeftMarkdown content={miniReply} compact showToolbar={false} />
              </div>
            )}

            {error && (
              <p className="rounded-xl bg-[var(--danger-bg)] px-3 py-1.5 text-[11px] text-[var(--danger)]">
                {error}
              </p>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault()
                void runMiniPrompt(promptDraft)
              }}
              className="flex items-center gap-1.5"
            >
              <input
                value={promptDraft}
                data-testid="agent-mini-input"
                disabled={writeDisabled || sending}
                onChange={(e) => setPromptDraft(e.target.value)}
                placeholder={t('agent.promptPlaceholder')}
                className="weft-well h-9 min-w-0 flex-1 rounded-full px-3.5 text-xs placeholder:text-[var(--text-muted)]"
              />
              <Button
                type="submit"
                variant="primary"
                size="sm"
                data-testid="agent-mini-send-btn"
                disabled={writeDisabled || sending || !promptDraft.trim()}
              >
                {sending ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Send className="h-3.5 w-3.5" />
                )}
              </Button>
            </form>
          </div>
        </section>
      )}

      {/* Bottom-Right Frosted Capsule Orb */}
      <button
        type="button"
        data-testid="floating-agent-orb-btn"
        aria-expanded={agentMode === 'mini'}
        title={t('agent.orbTitle')}
        onClick={() => setAgentMode(agentMode === 'mini' ? 'closed' : 'mini')}
        className="weft-glass weft-float group flex items-center gap-2 rounded-full py-1.5 pl-1.5 pr-3.5 transition-all duration-150 hover:-translate-y-0.5 cursor-pointer"
      >
        <span className="relative flex items-center justify-center">
          <CreativeIconBadge
            icon={activeAgent.icon}
            accent={activeAgent.accent_color}
            size="sm"
          />
          <span
            data-testid="agent-orb-pulse"
            className={`absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-[var(--bg-panel)] ${
              agentRunningCount > 0 || sending
                ? 'animate-pulse bg-[var(--amber)]'
                : 'bg-[var(--emerald)]'
            }`}
          />
        </span>
        <span className="text-xs font-semibold tracking-tight text-[var(--text-primary)]">
          {isZh ? 'Agent' : 'Agent'}
        </span>
        <kbd className="rounded-md bg-[var(--bg-well)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-muted)]">
          ⌘J
        </kbd>
      </button>
    </div>
  )
}
