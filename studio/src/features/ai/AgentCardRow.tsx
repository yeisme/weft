import { Ellipsis, Globe, Pencil, Play } from 'lucide-react'
import type { AcpAgentDTO, AcpAgentKind } from '../../api/endpoints/acp'
import { AcpNodeIcon, HeadlessTermIcon, WeftMarkIcon } from '../../components/icons/WeftIcons'
import { Switch } from '../../components/ui/Switch'
import { useI18n } from '../../i18n'
import { AgentQuickTest } from './AgentQuickTest'
import { agentName, formatAgentKind, formatAgentStatus, permissionLabelKey, permissionNoteKey } from './agentLabels'

interface AgentCardRowProps {
  agent: AcpAgentDTO
  isActive: boolean
  isQuickTesting: boolean
  isChecking: boolean
  daemonReadonly: boolean
  onToggleQuickTest: () => void
  onCloseQuickTest: () => void
  onToggleEnabled: () => void
  onEdit: () => void
  onMenu: (at: { x: number; y: number }) => void
}

const SIGNS: Record<AcpAgentKind, typeof WeftMarkIcon | typeof Globe> = { byok: WeftMarkIcon, acp_stdio: AcpNodeIcon, headless_cli: HeadlessTermIcon, acp_remote: Globe }

/** One Agent on a line: who it is and what it may do. What can be done with it comes with the pointer, on and off is always there. */
export function AgentCardRow({ agent, isActive, isQuickTesting, isChecking, daemonReadonly, onToggleQuickTest, onCloseQuickTest, onToggleEnabled, onEdit, onMenu }: AgentCardRowProps) {
  const { locale, t } = useI18n()
  const name = agentName(agent)
  const noteKey = permissionNoteKey(agent.permission_support)
  const Sign = SIGNS[agent.kind] ?? WeftMarkIcon
  const model = [agent.provider_id, agent.model].filter(Boolean).join(' · ')
  // That it works is what one expects. Only something else is worth a word.
  const state = isChecking ? (locale === 'zh-CN' ? '检查中…' : 'Checking…') : agent.enabled && ['running', 'error', 'unavailable'].includes(agent.status) ? formatAgentStatus(agent.status, t) : ''

  return (
    <>
      <div className="weft-line" data-tall="" data-testid={`agent-card-${agent.slug}`} onContextMenu={(e) => { e.preventDefault(); onMenu({ x: e.clientX, y: e.clientY }) }} data-off={!agent.enabled || undefined} data-current={isQuickTesting || undefined}>
        <span className="weft-line-sign"><Sign size={17} /></span>
        <div className="weft-line-words">
          <b>
            {name}
            <em>{formatAgentKind(agent.kind, t)}</em>
            {isActive && <em data-tone="signal">{t('agentMgr.defaultActive')}</em>}
            {state && <em data-tone={!isChecking && agent.status !== 'running' ? 'bad' : undefined}>{state}</em>}
          </b>
          <small data-testid={`agent-summary-${agent.slug}`}>
            {t('permission.name', { mode: t(permissionLabelKey(agent.sandbox_mode, agent.permission_support)) })}
            {' · '}
            {t('agentMgr.metaLine', { concurrency: agent.max_concurrency, timeout: agent.timeout_sec })}
            {agent.engine_id ? ` · ${agent.engine_id}` : agent.command ? ` · ${agent.command}` : ''}
          </small>
          {model && <small>{model}</small>}
          {noteKey && <small data-testid={`agent-permission-note-${agent.slug}`} data-wrap="">{t(noteKey)}</small>}
          {agent.last_error && <small data-tone="bad" data-wrap="">{agent.last_error}</small>}
        </div>
        <div className="weft-line-acts" data-on={isQuickTesting || undefined}>
          {agent.enabled && (
            <button type="button" className="weft-tool @max-[520px]:hidden" data-testid={`agent-quicktest-toggle-${agent.slug}`} aria-expanded={isQuickTesting} onClick={onToggleQuickTest}><Play size={14} /><span>{t('agentMgr.quickTest')}</span></button>
          )}
          {!daemonReadonly && <button type="button" className="weft-icon-btn @max-[520px]:hidden" aria-label={`${t('common.edit')} · ${name}`} title={t('common.edit')} onClick={onEdit}><Pencil size={15} strokeWidth={1.8} /></button>}
          <button type="button" className="weft-icon-btn" data-testid={`agent-more-${agent.slug}`} aria-haspopup="menu" aria-label={`${locale === 'zh-CN' ? '更多' : 'More'} · ${name}`}
            onClick={(e) => { const box = e.currentTarget.getBoundingClientRect(); onMenu({ x: box.right - 208, y: box.bottom + 4 }) }}><Ellipsis size={16} /></button>
        </div>
        <Switch checked={agent.enabled} disabled={daemonReadonly} ariaLabel={`${agent.enabled ? t('agentMgr.disable') : t('agentMgr.enable')} · ${name}`} onCheckedChange={onToggleEnabled} />
      </div>
      {agent.enabled && isQuickTesting && <AgentQuickTest agent={agent} onClose={onCloseQuickTest} />}
    </>
  )
}
