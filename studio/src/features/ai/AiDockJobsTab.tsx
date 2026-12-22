import { useQueryClient } from '@tanstack/react-query'
import { Square } from 'lucide-react'
import { acpQueryKeys, cancelAgentSession, type AgentSessionDTO } from '../../api/endpoints/acp'
import { HeadlessTermIcon } from '../../components/icons/WeftIcons'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { EmptyState } from '../../components/ui/EmptyState'
import { useI18n } from '../../i18n'
import { useAgentT } from '../../i18n/m18AgentCopy'
import { useUIStore, type AiDockTab } from '../../state/ui'
import { formatSessionStatus, sessionStatusTone } from './agentLabels'

interface AiDockJobsTabProps {
  sessions: AgentSessionDTO[]
  sessionsUnavailable?: boolean
  onRetrySessions?: () => void
  daemonReadonly: boolean
  setActiveSessionId: (id: string | null) => void
  setAiDockTab: (tab: AiDockTab) => void
}

export function AiDockJobsTab({
  sessions,
  sessionsUnavailable = false,
  onRetrySessions,
  daemonReadonly,
  setActiveSessionId,
  setAiDockTab,
}: AiDockJobsTabProps) {
  const { t } = useI18n()
  const agentT = useAgentT()
  const qc = useQueryClient()
  const pushToast = useUIStore((s) => s.pushToast)

  return (
    <div data-testid="ai-dock-jobs" className="at-paper min-h-0 flex-1 space-y-2 overflow-y-auto p-3">
      {sessionsUnavailable ? (
        <EmptyState
          variant="error"
          testId="ai-dock-jobs-query-error"
          title={t('ai.dataUnavailable')}
          action={
            onRetrySessions ? { label: t('ai.retryData'), onClick: onRetrySessions } : undefined
          }
        />
      ) : sessions.length === 0 ? (
        <EmptyState
          icon={<HeadlessTermIcon size={18} />}
          title={agentT('jobsEmptyTitle')}
          body={t('dock.emptyJobs')}
        />
      ) : (
        sessions.map((sess) => (
          <div
            key={sess.id}
            className="space-y-2 rounded-[var(--radius-card)] border border-[var(--line)] bg-[var(--bg-surface)] p-3"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="truncate font-medium text-[var(--ink)]">
                  {sess.title || sess.agent_slug}
                </div>
                <div className="mt-0.5 text-[10px] text-[var(--ink-3)]">
                  {sess.agent_slug}
                  {sess.headless ? ` · ${t('agentBar.backgroundRun')}` : ''}
                </div>
              </div>
              <Badge tone={sessionStatusTone(sess.status)}>
                {formatSessionStatus(sess.status, t)}
              </Badge>
            </div>
            <div className="flex items-center justify-end gap-1">
              {sess.status === 'running' && !daemonReadonly && (
                <Button
                  size="xs"
                  variant="danger"
                  onClick={async () => {
                    try {
                      await cancelAgentSession(sess.id)
                      void qc.invalidateQueries({ queryKey: acpQueryKeys.sessions })
                    } catch {
                      pushToast({
                        tone: 'error',
                        title: t('common.actionFailed'),
                      })
                    }
                  }}
                >
                  <Square className="h-2.5 w-2.5" />
                  <span>{t('dock.cancelRun')}</span>
                </Button>
              )}
              <Button
                size="xs"
                variant="secondary"
                onClick={() => {
                  setActiveSessionId(sess.id)
                  setAiDockTab('thread')
                }}
              >
                {t('dock.viewThread')}
              </Button>
            </div>
          </div>
        ))
      )}
    </div>
  )
}
