import { ExternalLink, RefreshCw } from 'lucide-react'
import type {
  DeploymentDTO,
  DeploymentStatus,
  DeployRunProvider,
} from '../../api/endpoints/deploy'
import type { ShowcaseLocale } from '../../api/endpoints/projects'
import type { CreatorProjectDTO } from '../../api/types.gen'
import { Badge, type BadgeTone } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { useI18n } from '../../i18n'

function deployStatusMeta(
  status: DeploymentStatus,
  t: ReturnType<typeof useI18n>['t'],
): { label: string; tone: BadgeTone } {
  switch (status) {
    case 'ready':
      return { label: t('deploy.statusReady'), tone: 'ok' }
    case 'building':
      return { label: t('deploy.statusBuilding'), tone: 'signal' }
    case 'failed':
      return { label: t('deploy.statusFailed'), tone: 'danger' }
    default:
      return { label: t('deploy.statusPending'), tone: 'star' }
  }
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

export function DeployHistoryCard({
  history,
  error,
  onRetry,
  projectsById,
  readOnly,
  deploying,
  providerName,
  onRedeploy,
}: DeployHistoryCardProps) {
  const { t } = useI18n()

  return (
    <section
      data-testid="deploy-history-list"
      className="weft-card overflow-hidden rounded-[16px] border border-[var(--line)] bg-[var(--bg-surface)]"
    >
      <div className="border-b border-[var(--line)] px-4 py-3">
        <h2 className="text-[13px] font-semibold tracking-tight text-[var(--ink)]">
          {t('deploy.historyTitle')}
        </h2>
      </div>

      {error ? (
        <div className="flex flex-col items-center gap-2 px-4 py-8 text-center text-xs text-[var(--danger)]">
          <span>{t('deploy.historyError')}</span>
          {onRetry && (
            <Button size="xs" variant="secondary" onClick={onRetry}>
              {t('monetize.retry')}
            </Button>
          )}
        </div>
      ) : history.length === 0 ? (
        <div className="px-4 py-8 text-center text-xs text-[var(--ink-3)]">
          {t('deploy.historyEmpty')}
        </div>
      ) : (
        <div className="divide-y divide-[var(--line)]">
          {history.map((dep) => {
            const meta = deployStatusMeta(dep.status, t)
            const targetTitle =
              dep.target_kind === 'hub'
                ? t('deploy.targetHub')
                : projectsById.get(dep.project_id ?? '')?.title || dep.site_name
            return (
              <div
                key={dep.id}
                data-testid={`deploy-history-row-${dep.id}`}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs"
              >
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-[var(--ink)]">{dep.site_name}</span>
                    <Badge tone={meta.tone} className="text-[10px]">
                      {meta.label}
                    </Badge>
                    <span className="text-[11px] text-[var(--ink-2)]">
                      {providerName(dep.provider)} · {targetTitle}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-2 text-[11px] text-[var(--ink-3)]">
                    {(dep.account_name || dep.provider === 'bundle') && (
                      <span>
                        {dep.provider === 'bundle' &&
                        (!dep.account_name || dep.account_name === 'Local Bundle')
                          ? t('deploy.accountLocalBundle')
                          : dep.account_name}
                      </span>
                    )}
                    {dep.duration_ms !== undefined && dep.duration_ms > 0 && (
                      <span className="font-mono tabular-nums">{dep.duration_ms}ms</span>
                    )}
                    {dep.summary && <span className="truncate">{dep.summary}</span>}
                    {dep.error_message && (
                      <span className="text-[var(--danger)]">{dep.error_message}</span>
                    )}
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  {dep.url && (
                    <a
                      href={dep.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex h-6 items-center gap-1 rounded-[8px] border border-[var(--line)] bg-[var(--bg-canvas)] px-2 text-[11px] font-medium text-[var(--signal)] hover:border-[var(--line-strong)]"
                    >
                      <span>{t('deploy.openLiveUrl')}</span>
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                  {!readOnly && (
                    <Button
                      size="xs"
                      variant="ghost"
                      disabled={deploying}
                      data-testid={`deploy-redeploy-${dep.id}`}
                      onClick={() =>
                        onRedeploy(dep, (dep.locale as ShowcaseLocale) || 'bilingual')
                      }
                    >
                      <RefreshCw className="h-3 w-3" />
                      <span>{t('deploy.redeploy')}</span>
                    </Button>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      )}
    </section>
  )
}
