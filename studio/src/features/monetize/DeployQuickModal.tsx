import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Archive,
  Cloud,
  Download,
  ExternalLink,
  Globe,
  Loader2,
  Rocket,
  Triangle,
} from 'lucide-react'
import {
  deployQueryKeys,
  downloadDeployBundle,
  listDeployProviders,
  runCloudDeploy,
  type DeploymentDTO,
  type DeployRunProvider,
} from '../../api/endpoints/deploy'
import type { ShowcaseLocale } from '../../api/endpoints/projects'
import { subscribeDeploySSE, type DeployProgressEventDTO } from '../../api/sse'
import type { CreatorProjectDTO } from '../../api/types.gen'
import { Button } from '../../components/ui/Button'
import { Modal } from '../../components/ui/Modal'
import { SegmentedPill } from '../../components/ui/SegmentedPill'
import { useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { BrandingStatusPill } from './BrandingControlsCard'

export interface DeployQuickModalProps {
  project: CreatorProjectDTO | null
  readOnly: boolean
  onClose: () => void
  onOpenDeployTab: () => void
}

export function DeployQuickModal({
  project,
  readOnly,
  onClose,
  onOpenDeployTab,
}: DeployQuickModalProps) {
  const { t } = useI18n()
  const qc = useQueryClient()
  const pushToast = useUIStore((s) => s.pushToast)

  const [chosenProvider, setChosenProvider] = useState<DeployRunProvider | null>(null)
  const [siteName, setSiteName] = useState(project?.slug || project?.id || '')
  const [locale, setLocale] = useState<ShowcaseLocale>('bilingual')
  const [deploying, setDeploying] = useState(false)
  const [progress, setProgress] = useState<DeployProgressEventDTO | null>(null)
  const [result, setResult] = useState<DeploymentDTO | null>(null)

  const providersQuery = useQuery({
    queryKey: deployQueryKeys.providers,
    queryFn: ({ signal }) => listDeployProviders(signal),
    enabled: Boolean(project),
  })

  const providers = providersQuery.data?.items ?? []
  const vercelConnected = Boolean(providers.find((p) => p.provider === 'vercel')?.connected)
  const cfConnected = Boolean(providers.find((p) => p.provider === 'cloudflare')?.connected)
  const provider: DeployRunProvider =
    chosenProvider ?? (vercelConnected ? 'vercel' : cfConnected ? 'cloudflare' : 'bundle')

  useEffect(() => {
    if (!project) return
    return subscribeDeploySSE((evt) => {
      if (evt.step === 'cli_login') return
      if (evt.project_id && evt.project_id !== project.id) return
      if (evt.step || evt.message) setProgress(evt)
    })
  }, [project])

  if (!project) return null

  const needsConnect =
    (provider === 'vercel' && !vercelConnected) || (provider === 'cloudflare' && !cfConnected)

  const handleRun = async () => {
    if (readOnly) return
    setDeploying(true)
    try {
      const accountId =
        provider !== 'bundle'
          ? providers.find((p) => p.provider === provider)?.selected_account_id
          : undefined
      const dep = await runCloudDeploy({
        provider,
        target_kind: 'project',
        project_id: project.id,
        site_name: siteName.trim() || project.slug,
        locale,
        account_id: accountId,
      })
      setResult(dep)
      void qc.invalidateQueries({ queryKey: deployQueryKeys.history })
      void qc.invalidateQueries({ queryKey: queryKeys.projectsAll })
      void qc.invalidateQueries({ queryKey: queryKeys.projectPackAudit(project.id) })

      if (provider === 'bundle') {
        await downloadDeployBundle({
          target: 'project',
          project_id: project.id,
          locale,
          filename: `${project.slug || project.id}-deploy.zip`,
        })
        pushToast({ tone: 'success', title: t('deploy.zipDownloadedToast') })
      } else {
        pushToast({
          tone: 'success',
          title: t('deploy.deploySuccessToast', {
            provider:
              provider === 'vercel'
                ? t('deploy.providerVercel')
                : t('deploy.providerCloudflare'),
          }),
        })
      }
    } catch (err) {
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
    } finally {
      setDeploying(false)
    }
  }

  return (
    <Modal
      open={Boolean(project)}
      onClose={onClose}
      title={t('deploy.quickModalTitle', { title: project.title })}
      subtitle={t('deploy.quickModalSubtitle')}
      widthClass="max-w-lg"
    >
      <div data-testid="deploy-quick-modal" className="space-y-4">
        <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--ink-2)]">
          <span>{t('monetize.hideBranding')}</span>
          <BrandingStatusPill />
        </div>
        <div className="space-y-1.5">
          <span className="block text-[11px] font-medium text-[var(--ink-2)]">
            {t('deploy.platformLabel')}
          </span>
          <SegmentedPill<DeployRunProvider>
            value={provider}
            onChange={setChosenProvider}
            ariaLabel={t('deploy.platformLabel')}
            options={[
              { value: 'vercel', label: t('deploy.providerVercel'), icon: <Triangle className="h-2.5 w-2.5 fill-current" />, testId: 'quick-deploy-vercel' },
              { value: 'cloudflare', label: t('deploy.providerCloudflare'), icon: <Cloud className="h-3 w-3" />, testId: 'quick-deploy-cloudflare' },
              { value: 'bundle', label: t('deploy.providerBundle'), icon: <Archive className="h-3 w-3" />, testId: 'quick-deploy-bundle' },
            ]}
          />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="block space-y-1">
            <span className="block text-[11px] font-medium text-[var(--ink-2)]">
              {t('deploy.siteNameLabel')}
            </span>
            <input
              data-testid="quick-deploy-site-input"
              value={siteName}
              onChange={(e) => setSiteName(e.target.value)}
              className="h-8 w-full rounded-[8px] border border-[var(--line)] bg-[var(--bg-surface)] px-2.5 font-mono text-xs text-[var(--ink)] focus:border-[var(--line-strong)] focus:outline-none"
            />
          </label>
          <div className="space-y-1">
            <span className="block text-[11px] font-medium text-[var(--ink-2)]">
              {t('deploy.localeLabel')}
            </span>
            <SegmentedPill<ShowcaseLocale>
              value={locale}
              onChange={setLocale}
              size="xs"
              ariaLabel={t('deploy.localeLabel')}
              options={[
                { value: 'bilingual', label: t('deploy.localeBilingual') },
                { value: 'zh-CN', label: t('deploy.localeZh') },
                { value: 'en', label: t('deploy.localeEn') },
              ]}
            />
          </div>
        </div>

        {needsConnect && (
          <div className="flex items-center justify-between gap-2 rounded-[10px] border border-[var(--star-border)] bg-[var(--star-bg)] px-3 py-2 text-[11px] text-[var(--star)]">
            <span>
              {t('deploy.noAccountWarn', {
                provider:
                  provider === 'vercel'
                    ? t('deploy.providerVercel')
                    : t('deploy.providerCloudflare'),
              })}
            </span>
            <Button
              size="xs"
              variant="secondary"
              onClick={() => {
                onClose()
                onOpenDeployTab()
              }}
            >
              {t('monetize.tabDeploy')}
            </Button>
          </div>
        )}

        {(progress?.message || result?.url) && (
          <div className="space-y-1.5 rounded-[10px] border border-[var(--line)] bg-[var(--bg-canvas)] p-3 text-xs">
            {progress?.message && <div className="text-[var(--ink-2)]">{progress.message}</div>}
            {result?.url && (
              <a
                href={result.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 font-mono text-[11px] font-medium text-[var(--signal)] hover:underline"
              >
                <Globe className="h-3 w-3" />
                <span>{result.url}</span>
                <ExternalLink className="h-3 w-3" />
              </a>
            )}
          </div>
        )}

        <div className="flex items-center justify-end gap-2 border-t border-[var(--line)] pt-3">
          <Button size="sm" variant="ghost" onClick={onClose}>
            {t('common.close')}
          </Button>
          {!readOnly && (
            <Button
              size="sm"
              variant="primary"
              disabled={deploying || needsConnect}
              data-testid="quick-deploy-submit"
              onClick={() => void handleRun()}
            >
              {deploying ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : provider === 'bundle' ? (
                <Download className="h-3.5 w-3.5" />
              ) : (
                <Rocket className="h-3.5 w-3.5" />
              )}
              <span>
                {deploying
                  ? t('deploy.deploying')
                  : provider === 'bundle'
                    ? t('deploy.downloadZip')
                    : t('deploy.deployNow')}
              </span>
            </Button>
          )}
        </div>
      </div>
    </Modal>
  )
}
