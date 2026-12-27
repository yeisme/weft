import { ExternalLink, RefreshCw } from 'lucide-react'
import type { DeploymentDTO, DeploymentStatus, DeployRunProvider } from '../../api/endpoints/deploy'
import type { ShowcaseLocale } from '../../api/endpoints/projects'
import type { CreatorProjectDTO } from '../../api/types.gen'
import { useI18n } from '../../i18n'

const STATE: Record<DeploymentStatus, { key: 'deploy.statusReady' | 'deploy.statusBuilding' | 'deploy.statusFailed' | 'deploy.statusPending'; tone: string }> = {
  ready: { key: 'deploy.statusReady', tone: 'ok' },
  building: { key: 'deploy.statusBuilding', tone: 'signal' },
  failed: { key: 'deploy.statusFailed', tone: 'bad' },
  pending: { key: 'deploy.statusPending', tone: 'warn' },
}

export interface DeployHistoryCardProps {
  history: readonly DeploymentDTO[]
  error?: unknown
  onRetry?: () => void
  projectsById: Map<string, CreatorProjectDTO>
  readOnly: boolean
  deploying: boolean
  providerName: (provider: DeployRunProvider) => string
  onRedeploy: (dep: DeploymentDTO, locale: ShowcaseLocale) => void
}

/** What was published before, a line each. */
export function DeployHistoryCard({ history, error, onRetry, projectsById, readOnly, deploying, providerName, onRedeploy }: DeployHistoryCardProps) {
  const { t, locale } = useI18n()
  const zh = locale === 'zh-CN'

  return (
    <div data-testid="deploy-history-list">
      {error ? (
        <p className="weft-part-none" role="alert">
          {t('deploy.historyError')} {onRetry && <button type="button" className="weft-tool" onClick={onRetry}>{t('monetize.retry')}</button>}
        </p>
      ) : history.length === 0 ? (
        <p className="weft-part-none">{zh ? '还没有发布过。' : 'Nothing has been published yet.'}</p>
      ) : history.map((dep) => {
        const state = STATE[dep.status] ?? STATE.pending
        const target = dep.target_kind === 'hub' ? t('deploy.targetHub') : projectsById.get(dep.project_id ?? '')?.title || dep.site_name
        const account = dep.provider === 'bundle' && (!dep.account_name || dep.account_name === 'Local Bundle') ? t('deploy.accountLocalBundle') : dep.account_name
        const facts = [providerName(dep.provider), target, account, dep.duration_ms ? `${dep.duration_ms}ms` : '', dep.summary].filter(Boolean).join(' · ')
        return (
          <div key={dep.id} className="weft-line" data-tall="" data-testid={`deploy-history-row-${dep.id}`}>
            <div className="weft-line-words">
              <b>{dep.site_name}<em data-tone={state.tone}>{t(state.key)}</em></b>
              <small>{facts}</small>
              {dep.error_message && <small data-wrap="" data-tone="bad">{dep.error_message}</small>}
            </div>
            <div className="weft-line-acts">
              {dep.url && <a href={dep.url} target="_blank" rel="noopener noreferrer" className="weft-tool"><ExternalLink size={14} /><span>{t('deploy.openLiveUrl')}</span></a>}
              {!readOnly && (
                <button type="button" className="weft-tool" disabled={deploying} data-testid={`deploy-redeploy-${dep.id}`} onClick={() => onRedeploy(dep, (dep.locale as ShowcaseLocale) || 'bilingual')}>
                  <RefreshCw size={14} /><span>{t('deploy.redeploy')}</span>
                </button>
              )}
            </div>
          </div>
        )
      })}
    </div>
  )
}
