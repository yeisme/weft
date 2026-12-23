import { Check, Globe, Pencil, Play, Trash2, Zap } from 'lucide-react'
import type { AcpAgentDTO, AcpAgentKind } from '../../api/endpoints/acp'
import { AcpNodeIcon, HeadlessTermIcon, WeftMarkIcon } from '../../components/icons/WeftIcons'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { useI18n } from '../../i18n'
import { AgentQuickTest } from './AgentQuickTest'
import {
  agentStatusDotClass,
  formatAgentKind,
  formatAgentStatus,
  permissionLabelKey,
  permissionNoteKey,
} from './agentLabels'

interface AgentCardRowProps {
  agent: AcpAgentDTO
  isActive: boolean
  isQuickTesting: boolean
  isChecking: boolean
  confirmDelete: boolean
  daemonReadonly: boolean
  onToggleQuickTest: () => void
  onCloseQuickTest: () => void
  onSetDefault: () => void
  onHealth: () => void
  onToggleEnabled: () => void
  onEdit: () => void
  onDelete: () => void
}

function renderKindIcon(kind: AcpAgentKind) {
  if (kind === 'acp_remote') return <Globe className="h-3.5 w-3.5 text-[var(--ink-2)]" />
  if (kind === 'acp_stdio') return <AcpNodeIcon size={14} className="text-[var(--ink-2)]" />
  if (kind === 'headless_cli') return <HeadlessTermIcon size={14} className="text-[var(--ink-2)]" />
  return <WeftMarkIcon size={14} className="text-[var(--ink-2)]" />
}

export function AgentCardRow({
  agent,
  isActive,
  isQuickTesting,
  isChecking,
  confirmDelete,
  daemonReadonly,
  onToggleQuickTest,
  onCloseQuickTest,
  onSetDefault,
  onHealth,
  onToggleEnabled,
  onEdit,
  onDelete,
}: AgentCardRowProps) {
  const { t } = useI18n()
  const noteKey = permissionNoteKey(agent.permission_support)

  return (
    <div
      data-testid={`agent-card-${agent.slug}`}
      className="at-card at-card-link at-press p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        {/* The name and permission keep a readable width; on a phone the buttons wrap below them. */}
        <div className="min-w-[min(100%,15rem)] flex-1">
          <div className="flex items-center gap-2">
            <span
              title={formatAgentStatus(agent.status, t)}
              className={`h-[7px] w-[7px] shrink-0 rounded-full ${agentStatusDotClass(
                agent.status,
                agent.enabled,
              )}`}
            />
            {renderKindIcon(agent.kind)}
            <span className="truncate font-semibold text-[var(--ink)]">{agent.name}</span>
            <Badge tone="neutral">{formatAgentKind(agent.kind, t)}</Badge>
            {isActive && <Badge tone="signal">{t('agentMgr.defaultActive')}</Badge>}
          </div>
          <div data-testid={`agent-summary-${agent.slug}`} className="mt-1 truncate text-[11px] text-[var(--ink-2)]">
            {t('permission.name', { mode: t(permissionLabelKey(agent.sandbox_mode, agent.permission_support)) })}
            {' · '}
            {t('agentMgr.metaLine', { concurrency: agent.max_concurrency, timeout: agent.timeout_sec })}
            {agent.engine_id ? ` · ${agent.engine_id}` : agent.command ? ` · ${agent.command}` : ''}
          </div>
          {noteKey && (
            <div data-testid={`agent-permission-note-${agent.slug}`} className="mt-1 text-[11px] text-[var(--ink-2)]">
              {t(noteKey)}
            </div>
          )}
          {(agent.provider_id || agent.model) && <div className="mt-1 truncate font-mono text-[11px] text-[var(--ink-2)]">
            {[agent.provider_id, agent.model].filter(Boolean).join(' · ')}
          </div>}
          {agent.last_error && (
            <div className="mt-1 truncate text-[11px] text-[var(--danger)]">{agent.last_error}</div>
          )}
        </div>

        <div className="flex max-w-full shrink-0 flex-wrap items-center gap-1.5">
          {agent.enabled && (
            <Button
              size="xs"
              variant={isQuickTesting ? 'primary' : 'secondary'}
              data-testid={`agent-quicktest-toggle-${agent.slug}`}
              onClick={onToggleQuickTest}
            >
              <Play className="h-3 w-3" />
              <span>{t('agentMgr.quickTest')}</span>
            </Button>
          )}
          {agent.enabled && !isActive && (
            <Button size="xs" variant="ghost" onClick={onSetDefault}>
              <Check className="h-3 w-3" />
              <span>{t('agentMgr.setDefault')}</span>
            </Button>
          )}
          <Button size="xs" variant="secondary" disabled={isChecking} onClick={onHealth}>
            <Zap className="h-3 w-3" />
            <span>{t('agentMgr.healthCheck')}</span>
          </Button>
          {!daemonReadonly && (
            <>
              <Button
                size="xs"
                variant={agent.enabled ? 'secondary' : 'primary'}
                onClick={onToggleEnabled}
              >
                {agent.enabled ? t('agentMgr.disable') : t('agentMgr.enable')}
              </Button>
              <button
                type="button"
                aria-label={t('common.edit')}
                onClick={onEdit}
                className="rounded-[7px] p-1.5 text-[var(--ink-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
              >
                <Pencil className="h-3.5 w-3.5" />
              </button>
              {!agent.builtin && (
                <button
                  type="button"
                  aria-label={confirmDelete ? t('common.confirmDelete') : t('common.delete')}
                  title={confirmDelete ? t('common.confirmDelete') : t('common.delete')}
                  onClick={onDelete}
                  className={`rounded-[7px] p-1.5 cursor-pointer ${
                    confirmDelete
                      ? 'bg-[var(--danger-bg)] text-[var(--danger)]'
                      : 'text-[var(--ink-3)] hover:bg-[var(--danger-bg)] hover:text-[var(--danger)]'
                  }`}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {agent.enabled && isQuickTesting && (
        <AgentQuickTest agent={agent} onClose={onCloseQuickTest} />
      )}
    </div>
  )
}
