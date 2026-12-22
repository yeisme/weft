import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { agentPromptLabel } from './agentPromptLabel'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, ChevronDown, History, Plus, ShieldCheck, Square, Trash2, Zap } from 'lucide-react'
import {
  acpQueryKeys,
  listAgentSessions,
  updateAcpAgent,
  type AcpAgentDTO,
  type AgentSessionDTO,
} from '../../api/endpoints/acp'
import { cancelAgentSessionRun } from '../../api/endpoints/agents'
import { formatActionError } from '../../api/errorMessage'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { agentCopy } from '../../i18n/m15AgentCopy'
import { useI18n } from '../../i18n'
import { useUIStore } from '../../state/ui'
import { emitWeftUndo } from '../vault/undoEvent'
import { isAgentRunRunning, type AgentRunPhase } from '../../state/agentRunStore'
import { formatRunPhaseLabel } from './AgentRunTimeline'
import { formatSessionStatus, sessionStatusTone } from './agentLabels'
import { DecisionLensStrip } from './DecisionLensControls'

const HIDDEN_SESSIONS_KEY = 'weft-hidden-agent-sessions'
const BYOK_SANDBOX_KEY = 'weft-byok-sandbox-mode'

function readByokSandbox(): 'workspace_write' | 'confirm_all' {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(BYOK_SANDBOX_KEY) === 'confirm_all' ? 'confirm_all' : 'workspace_write'
  } catch { return 'workspace_write' }
}

function readHiddenSessions(): string[] {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(HIDDEN_SESSIONS_KEY) : null
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : []
  } catch { return [] }
}

function writeHiddenSessions(ids: string[]): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(HIDDEN_SESSIONS_KEY, JSON.stringify(ids))
  } catch { /* ignore storage errors */ }
}

export interface AgentSessionBarProps {
  enabledAgents: AcpAgentDTO[]
  currentAgent?: AcpAgentDTO
  activeSessionId: string | null
  isRunning: boolean
  cancelling?: boolean
  runPhase?: AgentRunPhase
  daemonReadonly: boolean
  onSelectSession: (id: string | null) => void
  onNewSession: () => void
  onCancel: () => void
}

export function AgentSessionBar({
  enabledAgents,
  currentAgent,
  activeSessionId,
  isRunning,
  cancelling,
  runPhase,
  daemonReadonly,
  onSelectSession,
  onNewSession,
  onCancel,
}: AgentSessionBarProps) {
  const { locale, t } = useI18n()
  const qc = useQueryClient()
  const pushToast = useUIStore((s) => s.pushToast)

  const [menuOpen, setMenuOpen] = useState(false)
  const [togglingTrust, setTogglingTrust] = useState(false)
  const [byokSandbox, setByokSandbox] = useState<'workspace_write' | 'confirm_all'>(readByokSandbox)
  const [hiddenIds, setHiddenIds] = useState<string[]>(readHiddenSessions)
  const listId = useId()
  const switchRef = useRef<HTMLButtonElement>(null)
  const popRef = useRef<HTMLDivElement>(null)

  const isSyntheticByok = currentAgent?.id === 'weft-byok'
  const isReviewMode = (isSyntheticByok ? byokSandbox : currentAgent?.sandbox_mode) === 'confirm_all'

  const handleToggleTrustMode = async () => {
    if (!currentAgent || daemonReadonly || togglingTrust) return
    const nextMode = isReviewMode ? 'workspace_write' : 'confirm_all'
    const successTitle = nextMode === 'confirm_all'
      ? (locale === 'zh-CN' ? '已切换为审阅模式（写操作需确认）' : 'Switched to Review mode (Approve-Before-Apply)')
      : (locale === 'zh-CN' ? '已切换为流畅协作模式' : 'Switched to Collaborative mode')

    if (isSyntheticByok) {
      setByokSandbox(nextMode)
      try { if (typeof localStorage !== 'undefined') localStorage.setItem(BYOK_SANDBOX_KEY, nextMode) } catch { /* ignore */ }
      pushToast({ tone: 'success', title: successTitle })
      return
    }

    setTogglingTrust(true)
    try {
      await updateAcpAgent(currentAgent.id, { sandbox_mode: nextMode })
      void qc.invalidateQueries({ queryKey: acpQueryKeys.agents })
      pushToast({ tone: 'success', title: successTitle })
    } catch (err) {
      pushToast({ tone: 'error', ...formatActionError(err, t('common.actionFailed')) })
    } finally {
      setTogglingTrust(false)
    }
  }

  const sessionsQuery = useQuery({
    queryKey: acpQueryKeys.sessions,
    queryFn: ({ signal }) => listAgentSessions({ limit: 15 }, signal),
    staleTime: 10_000,
    retry: false,
  })

  const visibleSessions = useMemo(
    () => (sessionsQuery.data?.items ?? []).filter((s) => !hiddenIds.includes(s.id)),
    [hiddenIds, sessionsQuery.data?.items],
  )

  const activeSession = visibleSessions.find((s) => s.id === activeSessionId)

  const sessionLabel = agentPromptLabel(activeSession?.title?.trim()) ||
    (activeSessionId ? t('sessionBar.untitled') : t('sessionBar.recentSessions'))

  useEffect(() => {
    if (!menuOpen) return
    const onDown = (e: MouseEvent) => {
      if (!popRef.current?.contains(e.target as Node)) setMenuOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMenuOpen(false)
        switchRef.current?.focus()
      }
    }
    document.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [menuOpen])

  const handleDeleteSession = async (sess: AgentSessionDTO) => {
    if (sess.status === 'running' && !daemonReadonly) {
      await cancelAgentSessionRun(sess.id).catch(() => undefined)
      void qc.invalidateQueries({ queryKey: acpQueryKeys.sessions })
    }
    const prevHidden = hiddenIds
    const nextHidden = Array.from(new Set([...prevHidden, sess.id]))
    setHiddenIds(nextHidden)
    writeHiddenSessions(nextHidden)
    const wasActive = activeSessionId === sess.id
    if (wasActive) onSelectSession(null)

    const title = agentPromptLabel(sess.title?.trim()) || t('sessionBar.untitled')
    pushToast({ tone: 'info', title: t('sessionBar.deletedToast') })
    emitWeftUndo({
      label: t('sessionBar.undoDeleteLabel', { title }),
      undo: () => {
        setHiddenIds((curr) => {
          const restored = curr.filter((id) => id !== sess.id)
          writeHiddenSessions(restored)
          return restored
        })
        if (wasActive) onSelectSession(sess.id)
      },
      redo: () => {
        setHiddenIds((curr) => {
          const again = Array.from(new Set([...curr, sess.id]))
          writeHiddenSessions(again)
          return again
        })
        if (wasActive) onSelectSession(null)
      },
    })
  }

  return (
    <div
      data-testid="agent-session-bar"
      className="weft-session-bar relative flex shrink-0 flex-wrap items-center gap-1 border-b border-[var(--line)] px-3 py-1.5"
    >
      <div ref={popRef} className="flex min-w-0 flex-1 items-center justify-between gap-1">
        <button
          type="button"
          ref={switchRef}
          data-testid="agent-session-switcher"
          title={[sessionLabel, currentAgent?.name].filter(Boolean).join(' · ')}
          aria-haspopup="listbox"
          aria-controls={menuOpen ? listId : undefined}
          data-running={isRunning ? 'true' : 'false'}
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen((v) => !v)}
          className="flex h-8 min-w-0 flex-1 cursor-pointer items-center gap-1.5 rounded-[var(--radius-control-sm)] px-1 text-xs font-medium text-[var(--ink)] hover:bg-[var(--bg-hover)] aria-expanded:bg-[var(--bg-hover)]"
        >
          <span className="flex min-w-0 items-center gap-1.5">
            {isRunning ? (
              <span
                data-testid="agent-session-running-dot"
                aria-hidden="true"
                className="h-2 w-2 shrink-0 rounded-full bg-[var(--signal)]"
              />
            ) : (
              <History className="h-3 w-3 shrink-0 text-[var(--ink-3)]" />
            )}
            <span className="truncate font-semibold" title={sessionLabel}>
              {sessionLabel}
            </span>
          </span>
          <span className="flex shrink-0 items-center gap-1">
            {isRunning && (
              <span data-testid="agent-session-running-badge" className="text-[10px] text-[var(--signal)]">
                <span data-testid={isAgentRunRunning(runPhase) ? 'agent-run-phase-pill' : undefined} role="status">
                  {runPhase && isAgentRunRunning(runPhase) ? formatRunPhaseLabel(runPhase, locale) : formatSessionStatus('running', t)}
                </span>
              </span>
            )}
            <ChevronDown className="h-3 w-3 shrink-0 text-[var(--ink-3)]" />
          </span>
        </button>

        <Button size="xs" variant="ghost" data-testid="agent-session-new" aria-label={t('sessionBar.newSession')} title={t('sessionBar.newSession')} onClick={() => { setMenuOpen(false); onNewSession() }}>
          <Plus className="h-3 w-3" />
          <span>{t('sessionBar.newSession')}</span>
        </Button>

        {menuOpen && (
          <div
            id={listId}
            role="listbox"
            aria-label={t('sessionBar.recentSessions')}
            data-popover-open="true"
            data-testid="agent-session-popover"
            className="weft-popover absolute left-0 right-0 top-full z-[80] mt-1.5 max-h-64 overflow-y-auto rounded-[var(--radius-card)] p-1.5"
          >
            {visibleSessions.length === 0 ? (
              <div className="px-2 py-4 text-center text-[11px] text-[var(--ink-3)]">
                {t('sessionBar.emptySessions')}
              </div>
            ) : (
              <div className="space-y-0.5">
                {visibleSessions.map((sess) => {
                  const selected = sess.id === activeSessionId
                  return (
                    <div
                      key={sess.id}
                      className={`group flex items-center justify-between gap-1.5 rounded-[8px] px-2 py-1.5 ${
                        selected
                          ? 'bg-[var(--bg-active)] text-[var(--ink)]'
                          : 'text-[var(--ink-2)] hover:bg-[var(--bg-hover)]'
                      }`}
                    >
                      <button
                        type="button"
                        role="option"
                        aria-selected={selected}
                        data-testid={`agent-session-item-${sess.id}`}
                        onClick={() => {
                          onSelectSession(sess.id)
                          setMenuOpen(false)
                          switchRef.current?.focus()
                        }}
                        className="min-w-0 flex-1 text-left cursor-pointer"
                      >
                        <div className="truncate text-[11px] font-medium text-[var(--ink)]">
                          {agentPromptLabel(sess.title?.trim()) || t('sessionBar.untitled')}
                        </div>
                        <div className="mt-0.5 flex items-center gap-1.5 text-[10px] text-[var(--ink-3)]">
                          <span className="truncate font-mono">{enabledAgents.find((a) => a.id === sess.agent_id || a.slug === sess.agent_slug)?.name ?? sess.agent_slug}</span>
                          <Badge tone={sessionStatusTone(sess.status)} className="text-[9px]">
                            {formatSessionStatus(sess.status, t)}
                          </Badge>
                        </div>
                      </button>

                      {!daemonReadonly && (
                        <button
                          type="button"
                          data-testid={`agent-session-delete-${sess.id}`}
                          title={t('sessionBar.deleteSession')}
                          aria-label={t('sessionBar.deleteSession')}
                          onClick={(e) => {
                            e.stopPropagation()
                            void handleDeleteSession(sess)
                          }}
                          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[6px] text-[var(--ink-3)] hover:bg-[var(--danger-bg)] hover:text-[var(--danger)] cursor-pointer"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        )}
      </div>

      <div className="weft-session-tools flex items-center justify-between gap-1">
        {/* Read-only: the agent, provider and model are switched in one place, the composer's model menu. */}
        <div data-testid={activeSessionId ? 'bound-session-agent' : 'session-agent-label'}
          className={`min-w-0 flex-1 truncate px-1 text-[11px] font-medium text-[var(--ink)] ${currentAgent ? 'weft-session-identity' : ''}`}
          title={locale === 'zh-CN' ? '在输入栏切换 Agent 与模型' : 'Switch agent and model in the composer'}>
          {currentAgent?.name ?? (activeSessionId && activeSession ? t('ai.dataUnavailable') : t('common.loading'))}
        </div>
        {currentAgent && !isRunning && (
          <button
            type="button"
            data-testid="agent-trust-mode-toggle"
            aria-pressed={isReviewMode}
            aria-label={locale === 'zh-CN' ? '审阅模式' : 'Review mode'}
            disabled={daemonReadonly || togglingTrust}
            onClick={() => void handleToggleTrustMode()}
            title={
              isReviewMode
                ? locale === 'zh-CN'
                  ? '审阅模式：写操作会先生成审批卡片，点击切换为流畅协作'
                  : 'Review mode: writes queue Approve-Before-Apply proposals. Click to switch.'
                : locale === 'zh-CN'
                  ? '流畅协作：允许工具直接执行可撤销编辑，点击切换为审阅模式'
                  : 'Collaborative mode: reversible edits apply directly. Click for Review mode.'
            }
            className={`inline-flex h-7 shrink-0 items-center gap-1 rounded-[var(--radius-control-sm)] px-1.5 text-[11px] font-medium hover:bg-[var(--bg-hover)] cursor-pointer disabled:opacity-50 ${
              isReviewMode
                ? 'text-[var(--ok)]'
                : 'text-[var(--ink-2)] hover:text-[var(--ink)]'
            }`}
          >
            {isReviewMode ? <ShieldCheck className="h-3 w-3" /> : <Zap className="h-3 w-3" />}
            <span>{isReviewMode ? (locale === 'zh-CN' ? '审阅' : 'Review') : (locale === 'zh-CN' ? '协作' : 'Collab')}</span>
          </button>
        )}
        <DecisionLensStrip disabled={daemonReadonly} />
        {isRunning && activeSessionId && (
          <Button size="xs" variant="danger" data-testid="agent-run-stop-btn" disabled={daemonReadonly || cancelling} onClick={onCancel}>
            <Square className="h-2.5 w-2.5" />
            <span>{agentCopy(locale, 'stop')}</span>
          </Button>
        )}
      </div>
      {sessionsQuery.isError && (
        <div data-testid="agent-sessions-query-error" role="status" className="flex w-full items-center gap-1.5 text-[10px] text-[var(--danger)]">
          <AlertTriangle className="h-3 w-3 shrink-0" />
          <span className="min-w-0 flex-1">{t('ai.dataUnavailable')}</span>
          <button type="button" className="font-medium underline underline-offset-2 cursor-pointer" onClick={() => void sessionsQuery.refetch()}>
            {t('ai.retryData')}
          </button>
        </div>
      )}
    </div>
  )
}
