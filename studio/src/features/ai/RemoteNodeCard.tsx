import { Ellipsis, Globe, Link2, Zap } from 'lucide-react'
import type { RemoteAcpNodeDTO } from '../../api/endpoints/remoteAcp'
import { useI18n, type TranslationKey } from '../../i18n'
import { riskName } from './remoteWords'

const STATES: Record<string, TranslationKey> = {
  online: 'remoteAcp.stateOnline', enrolling: 'remoteAcp.stateEnrolling', degraded: 'remoteAcp.stateDegraded',
  draining: 'remoteAcp.stateDraining', revoked: 'remoteAcp.stateRevoked',
}

/** One remote computer on a line. */
export function RemoteNodeCard({ node, checking, canBind, onBind, onHealth, onMenu }: {
  node: RemoteAcpNodeDTO
  checking: boolean
  canBind: boolean
  onBind: () => void
  onHealth: () => void
  /** Revoking and deleting, where writing is allowed. */
  onMenu?: (at: { x: number; y: number }) => void
}) {
  const { t, locale } = useI18n()
  const zh = locale === 'zh-CN'
  const tone = node.state === 'revoked' ? 'bad' : node.state === 'degraded' || node.state === 'draining' ? 'warn' : undefined
  const blanked = node.redaction_count ?? 0
  const bind = zh ? '建 Agent' : 'Add Agent'
  const facts = [
    node.transport === 'wss' ? t('remoteAcp.transportWss') : t('remoteAcp.transportHttpsSse'),
    `${zh ? '风险上限：' : 'Risk limit: '}${riskName(node.allowed_risk_tier, zh)}`,
    blanked > 0 && (zh ? `涂掉过 ${blanked} 处密钥` : `${blanked} secrets blanked`),
  ].filter(Boolean)

  return (
    <div className="weft-line" data-tall="" data-testid={`remote-node-card-${node.id}`} onContextMenu={(e) => { if (onMenu) { e.preventDefault(); onMenu({ x: e.clientX, y: e.clientY }) } }}>
      <span className="weft-line-sign"><Globe size={17} /></span>
      <div className="weft-line-words">
        <b>{node.name}<em data-tone={tone}>{t(STATES[node.state] ?? 'remoteAcp.stateOffline')}</em></b>
        <small data-wrap="">{facts.join(' · ')}</small>
        {node.endpoint_url && <small className="font-mono">{node.endpoint_url}</small>}
        {node.last_error && node.state !== 'revoked' && <small data-tone="bad" data-wrap="">{node.last_error}</small>}
      </div>
      <div className="weft-line-acts" data-on={checking || undefined}>
        {canBind && (
          <button type="button" className="weft-tool" data-testid={`remote-node-bind-${node.id}`} aria-label={`${bind} · ${node.name}`} title={bind} onClick={onBind}>
            <Link2 size={14} /><span className="@max-[520px]:sr-only">{bind}</span>
          </button>
        )}
        <button type="button" className="weft-tool" data-testid={`remote-node-health-${node.id}`} disabled={checking} aria-label={`${zh ? '检查' : 'Check'} · ${node.name}`} title={zh ? '检查' : 'Check'} onClick={onHealth}>
          <Zap size={14} /><span className="@max-[520px]:sr-only">{checking ? (zh ? '检查中…' : 'Checking…') : zh ? '检查' : 'Check'}</span>
        </button>
        {onMenu && (
          <button type="button" className="weft-icon-btn" data-testid={`remote-node-more-${node.id}`} aria-haspopup="menu" aria-label={`${zh ? '更多' : 'More'} · ${node.name}`}
            onClick={(e) => { const box = e.currentTarget.getBoundingClientRect(); onMenu({ x: box.right - 208, y: box.bottom + 4 }) }}><Ellipsis size={16} /></button>
        )}
      </div>
    </div>
  )
}
