import { useEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, ChevronDown, History, Plus, ShieldCheck, Square, Trash2, Zap } from 'lucide-react'
import {
  acpQueryKeys,
  cancelAgentSession,
  listAgentSessions,
  updateAcpAgent,
  type AcpAgentDTO,
  type AgentSessionDTO,
} from '../../api/endpoints/acp'
import { listProviders } from '../../api/endpoints/ai'
import { queryKeys } from '../../state/queryClient'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { CustomSelect } from '../../components/ui/CustomSelect'
import { agentCopy } from '../../i18n/m15AgentCopy'
import { useI18n } from '../../i18n'
import { useUIStore } from '../../state/ui'
import { emitWeftUndo } from '../vault/undoEvent'
import { formatAgentKind, formatSessionStatus, sessionStatusTone } from './agentLabels'

const HIDDEN_SESSIONS_KEY = 'weft-hidden-agent-sessions'

function readHiddenSessions(): string[] {
  try {
    const raw =
      typeof localStorage !== 'undefined' ? localStorage.getItem(HIDDEN_SESSIONS_KEY) : null
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : []
  } catch {
    return []
  }
}

function writeHiddenSessions(ids: string[]): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(HIDDEN_SESSIONS_KEY, JSON.stringify(ids))
    }
  } catch {
    // Ignore storage quota or sandbox errors.
  }
}

export interface AgentSessionBarProps {
  enabledAgents: AcpAgentDTO[]
  currentAgent?: AcpAgentDTO
  activeSessionId: string | null
  isRunning: boolean
  daemonReadonly: boolean
  onSelectAgent: (id: string) => void
  onSelectSession: (id: string | null) => void
  onNewSession: () => void
  onCancel: () => void
}

export function AgentSessionBar({
  enabledAgents,
  currentAgent,
  activeSessionId,
  isRunning,
  daemonReadonly,
  onSelectAgent,
  onSelectSession,
  onNewSession,
  onCancel,
}: AgentSessionBarProps) {
  const { locale, t } = useI18n()
  const qc = useQueryClient()
  const pushToast = useUIStore((s) => s.pushToast)

  const [menuOpen, setMenuOpen] = useState(false)
  const [togglingTrust, setTogglingTrust] = useState(false)
  const [hiddenIds, setHiddenIds] = useState<string[]>(readHiddenSessions)
  const popRef = useRef<HTMLDivElement>(null)

  const providersQuery = useQuery({
    queryKey: queryKeys.providers,
    queryFn: ({ signal }) => listProviders(signal),
    staleTime: 30_000,
    retry: false,
  })

  const defaultProvider = useMemo(() => {
    const items = providersQuery.data?.items ?? []
    return items.find((p) => p.is_default) ?? items[0]
  }, [providersQuery.data?.items])

  const isReviewMode = currentAgent?.sandbox_mode === 'confirm_all'

  const handleToggleTrustMode = async () => {
    if (!currentAgent || daemonReadonly || togglingTrust) return
    const nextMode = isReviewMode ? 'workspace_write' : 'confirm_all'
    setTogglingTrust(true)
    try {
      await updateAcpAgent(currentAgent.id, { sandbox_mode: nextMode })
      void qc.invalidateQueries({ queryKey: acpQueryKeys.agents })
      pushToast({
        tone: 'success',
        title:
          nextMode === 'confirm_all'
            ? locale === 'zh-CN'
              ? '已切换为审阅模式（写操作需确认）'
              : 'Switched to Review mode (Approve-Before-Apply)'
            : locale === 'zh-CN'
              ? '已切换为流畅协作模式'
              : 'Switched to Collaborative mode',
      })
    } catch {
      pushToast({ tone: 'error', title: t('common.actionFailed') })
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

  useEffect(() => {
    if (!menuOpen) return
    const onDown = (e: MouseEvent) => {
      if (!popRef.current?.contains(e.target as Node)) setMenuOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false)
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
      await cancelAgentSession(sess.id).catch(() => undefined)
      void qc.invalidateQueries({ queryKey: acpQueryKeys.sessions })
    }
    const prevHidden = hiddenIds
    const nextHidden = Array.from(new Set([...prevHidden, sess.id]))
    setHiddenIds(nextHidden)
    writeHiddenSessions(nextHidden)
    const wasActive = activeSessionId === sess.id
    if (wasActive) onSelectSession(null)

    const title = sess.title?.trim() || t('sessionBar.untitled')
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
      className="space-y-1.5 border-b border-[var(--line)] px-3 py-2"
    >
      <div className="flex items-center justify-between gap-1.5">
        <CustomSelect
          value={currentAgent?.id ?? 'weft-byok'}
          onChange={onSelectAgent}
          variant="compact"
          menuClassName="!z-[80]"
          ariaLabel={t('agentBar.pickAgent')}
          className="min-w-0 flex-1"
          options={enabledAgents.map((a) => ({
            value: a.id,
            label:
              a.kind === 'byok' && defaultProvider?.default_model
                ? `${a.name} · ${defaultProvider.default_model}`
                : a.name,
            badge:
              a.kind === 'byok' && !defaultProvider
                ? locale === 'zh-CN'
                  ? '离线原生'
                  : 'Offline'
                : formatAgentKind(a.kind, t),
          }))}
        />
        {currentAgent && !isRunning && (
          <button
            type="button"
            data-testid="agent-trust-mode-toggle"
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
            className={`inline-flex h-7 shrink-0 items-center gap-1 rounded-[var(--radius-control-sm,8px)] border px-2 text-[10px] font-medium transition-colors cursor-pointer disabled:opacity-50 ${
              isReviewMode
                ? 'border-[var(--ok-border)] bg-[var(--ok-bg)] text-[var(--ok)]'
                : 'border-[var(--line)] bg-[var(--bg-surface)] text-[var(--ink-2)] hover:border-[var(--line-strong)] hover:text-[var(--ink)]'
            }`}
          >
            {isReviewMode ? <ShieldCheck className="h-3 w-3" /> : <Zap className="h-3 w-3" />}
            <span>
              {isReviewMode
                ? locale === 'zh-CN'
                  ? '审阅'
                  : 'Review'
                : locale === 'zh-CN'
                  ? '协作'
                  : 'Collab'}
            </span>
          </button>
        )}
        {isRunning && activeSessionId && (
          <Button size="xs" variant="danger" disabled={daemonReadonly} onClick={onCancel}>
            <Square className="h-2.5 w-2.5" />
            <span>{agentCopy(locale, 'stop')}</span>
          </Button>
        )}
      </div>

      <div ref={popRef} className="relative flex items-center justify-between gap-1.5">
        <button
          type="button"
          data-testid="agent-session-switcher"
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen((v) => !v)}
          className="flex h-7 min-w-0 flex-1 items-center justify-between gap-1.5 rounded-[8px] border border-[var(--line)] bg-[var(--bg-surface)] px-2 text-[11px] text-[var(--ink)] transition-colors hover:border-[var(--line-strong)] cursor-pointer"
        >
          <span className="flex min-w-0 items-center gap-1.5">
            <History className="h-3 w-3 shrink-0 text-[var(--ink-3)]" />
            <span className="truncate font-medium">
              {activeSession?.title?.trim() ||
                (activeSessionId ? t('sessionBar.untitled') : t('sessionBar.recentSessions'))}
            </span>
          </span>
          <ChevronDown className="h-3 w-3 shrink-0 text-[var(--ink-3)]" />
        </button>

        <Button
          size="xs"
          variant="ghost"
          data-testid="agent-session-new"
          onClick={() => {
            setMenuOpen(false)
            onNewSession()
          }}
        >
          <Plus className="h-3 w-3" />
          <span>{t('sessionBar.newSession')}</span>
        </Button>

        {menuOpen && (
          <div
            role="listbox"
            data-popover-open="true"
            data-testid="agent-session-popover"
            className="absolute left-0 right-0 top-full z-[80] mt-1.5 max-h-64 overflow-y-auto rounded-[12px] border border-[var(--line-strong)] bg-[var(--bg-surface)] p-1.5 shadow-[var(--shadow-float)]"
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
                      className={`group flex items-center justify-between gap-1.5 rounded-[8px] px-2 py-1.5 transition-colors ${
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
                        }}
                        className="min-w-0 flex-1 text-left cursor-pointer"
                      >
                        <div className="truncate text-[11px] font-medium text-[var(--ink)]">
                          {sess.title?.trim() || t('sessionBar.untitled')}
                        </div>
                        <div className="mt-0.5 flex items-center gap-1.5 text-[10px] text-[var(--ink-3)]">
                          <span className="truncate font-mono">{sess.agent_slug}</span>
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
      {sessionsQuery.isError && (
        <div
          data-testid="agent-sessions-query-error"
          role="status"
          className="flex items-center gap-1.5 text-[10px] text-[var(--danger)]"
        >
          <AlertTriangle className="h-3 w-3 shrink-0" />
          <span className="min-w-0 flex-1">{t('ai.dataUnavailable')}</span>
          <button
            type="button"
            className="font-medium underline underline-offset-2 cursor-pointer"
            onClick={() => void sessionsQuery.refetch()}
          >
            {t('ai.retryData')}
          </button>
        </div>
      )}
    </div>
  )
}
