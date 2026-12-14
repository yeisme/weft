import { Ban, Link2, Trash2, Zap } from 'lucide-react'
import type { RemoteAcpNodeDTO } from '../../api/endpoints/remoteAcp'
import { Badge, type BadgeTone } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { useI18n, type TranslatorFn } from '../../i18n'

function formatNodeState(state: string, t: TranslatorFn): { label: string; tone: BadgeTone } {
  switch (state) {
    case 'online':
      return { label: t('remoteAcp.stateOnline'), tone: 'ok' }
    case 'enrolling':
      return { label: t('remoteAcp.stateEnrolling'), tone: 'signal' }
    case 'degraded':
    case 'draining':
      return {
        label: state === 'degraded' ? t('remoteAcp.stateDegraded') : t('remoteAcp.stateDraining'),
        tone: 'star',
      }
    case 'revoked':
      return { label: t('remoteAcp.stateRevoked'), tone: 'danger' }
    default:
      return { label: t('remoteAcp.stateOffline'), tone: 'neutral' }
  }
}

interface RemoteNodeCardProps {
  node: RemoteAcpNodeDTO
  daemonReadonly: boolean
  checking: boolean
  revoking: boolean
  confirmingDelete: boolean
  bindDisabled?: boolean
  onBind: (node: RemoteAcpNodeDTO) => void
  onHealth: (node: RemoteAcpNodeDTO) => void
  onRevoke: (node: RemoteAcpNodeDTO) => void
  onDelete: (id: string) => void
}

export function RemoteNodeCard({
  node,
  daemonReadonly,
  checking,
  revoking,
  confirmingDelete,
  bindDisabled = false,
  onBind,
  onHealth,
  onRevoke,
  onDelete,
}: RemoteNodeCardProps) {
  const { t } = useI18n()
  const st = formatNodeState(node.state, t)
  const transportLabel =
    node.transport === 'wss' ? t('remoteAcp.transportWss') : t('remoteAcp.transportHttpsSse')
  const canBind = !daemonReadonly && !bindDisabled && node.state === 'online'

  return (
    <div
      data-testid={`remote-node-card-${node.id}`}
      className="flex flex-wrap items-center justify-between gap-2.5 rounded-[var(--radius-card)] border border-[var(--line)] bg-[var(--bg-canvas)] p-3"
    >
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="truncate font-semibold text-[var(--ink)]">{node.name}</span>
          <Badge tone={st.tone}>{st.label}</Badge>
          <Badge tone="neutral">{transportLabel}</Badge>
          <Badge tone="signal">
            {t('remoteAcp.riskTierLabel', { tier: node.allowed_risk_tier })}
          </Badge>
          <Badge tone="neutral">
            {t('remoteAcp.redactionsLabel', { count: node.redaction_count ?? 0 })}
          </Badge>
        </div>
        {node.endpoint_url && (
          <div className="truncate font-mono text-[10px] text-[var(--ink-3)]">
            {node.endpoint_url}
          </div>
        )}
        {node.last_error && (
          <div className="truncate text-[11px] text-[var(--danger)]">{node.last_error}</div>
        )}
      </div>

      <div className="flex shrink-0 flex-wrap items-center gap-1.5">
        {canBind && (
          <Button
            size="xs"
            variant="primary"
            data-testid={`remote-node-bind-${node.id}`}
            onClick={() => onBind(node)}
          >
            <Link2 className="h-3 w-3" />
            <span>{t('remoteAcp.bindAgent')}</span>
          </Button>
        )}
        <Button
          size="xs"
          variant="secondary"
          data-testid={`remote-node-health-${node.id}`}
          disabled={checking}
          onClick={() => onHealth(node)}
        >
          <Zap className="h-3 w-3" />
          <span>{t('remoteAcp.healthTest')}</span>
        </Button>
        {!daemonReadonly && node.state !== 'revoked' && (
          <Button
            size="xs"
            variant="danger"
            data-testid={`remote-node-revoke-${node.id}`}
            disabled={revoking}
            onClick={() => onRevoke(node)}
          >
            <Ban className="h-3 w-3" />
            <span>{t('remoteAcp.revoke')}</span>
          </Button>
        )}
        {!daemonReadonly && (
          <button
            type="button"
            data-testid={`remote-node-delete-${node.id}`}
            aria-label={confirmingDelete ? t('common.confirmDelete') : t('common.delete')}
            onClick={() => onDelete(node.id)}
            className={`rounded-[7px] p-1.5 cursor-pointer ${
              confirmingDelete
                ? 'bg-[var(--danger-bg)] text-[var(--danger)]'
                : 'text-[var(--ink-3)] hover:bg-[var(--danger-bg)] hover:text-[var(--danger)]'
            }`}
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
    </div>
  )
}
