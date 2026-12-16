import { useEffect, useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Archive,
  CheckCircle2,
  Cloud,
  Download,
  ExternalLink,
  Globe,
  Loader2,
  Rocket,
  Triangle,
  XCircle,
} from 'lucide-react'
import {
  deployQueryKeys,
  downloadDeployBundle,
  listDeployHistory,
  listDeployProviders,
  runCloudDeploy,
  type DeploymentDTO,
  type DeployProviderId,
  type DeployProviderStatusDTO,
  type DeployRunProvider,
  type DeployTargetKind,
} from '../../api/endpoints/deploy'
import type { ShowcaseLocale } from '../../api/endpoints/projects'
import { subscribeDeploySSE, type DeployProgressEventDTO } from '../../api/sse'
import type { CreatorProjectDTO } from '../../api/types.gen'
import { Button } from '../../components/ui/Button'
import { CustomSelect } from '../../components/ui/CustomSelect'
import { SegmentedPill } from '../../components/ui/SegmentedPill'
import { useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { DeployHistoryCard } from './DeployHistoryCard'
import { DeployProviderCard } from './DeployProviderCard'
import { BrandingStatusPill } from './BrandingControlsCard'

const FALLBACK_PROVIDERS: readonly DeployProviderStatusDTO[] = [
  { provider: 'vercel', connected: false, auth_source: 'none', cli_installed: false, token_create_url: 'https://vercel.com/account/tokens' },
  { provider: 'cloudflare', connected: false, auth_source: 'none', cli_installed: false, token_create_url: 'https://dash.cloudflare.com/profile/api-tokens' },
]

export interface CloudDeployPanelProps {
  projects: readonly CreatorProjectDTO[]
  readOnly: boolean
}

export function CloudDeployPanel({ projects, readOnly }: CloudDeployPanelProps) {
  const { t } = useI18n()
  const qc = useQueryClient()
  const pushToast = useUIStore((s) => s.pushToast)

  const [targetKind, setTargetKind] = useState<DeployTargetKind>('hub')
  const [projectId, setProjectId] = useState<string>(projects[0]?.id ?? '')
  const [provider, setProvider] = useState<DeployRunProvider>('vercel')
  const [siteName, setSiteName] = useState('weft-creator-hub')
  const [deployLocale, setDeployLocale] = useState<ShowcaseLocale>('bilingual')
  const [accountByProvider, setAccountByProvider] = useState<Record<string, string>>({})
  const [deploying, setDeploying] = useState(false)
  const [downloadingZip, setDownloadingZip] = useState(false)
  const [progressSteps, setProgressSteps] = useState<DeployProgressEventDTO[]>([])
  const [lastResult, setLastResult] = useState<DeploymentDTO | null>(null)

  const providersQuery = useQuery({
    queryKey: deployQueryKeys.providers,
    queryFn: ({ signal }) => listDeployProviders(signal),
  })
  const historyQuery = useQuery({
    queryKey: deployQueryKeys.history,
    queryFn: ({ signal }) => listDeployHistory(30, signal),
  })

  const providers = useMemo(() => {
    if (providersQuery.isError) return []
    const raw = providersQuery.data?.items
    return raw && raw.length > 0 ? raw : [...FALLBACK_PROVIDERS]
  }, [providersQuery.data?.items, providersQuery.isError])

  const history = useMemo(() => historyQuery.data?.items ?? [], [historyQuery.data?.items])
  const projectsById = useMemo(() => {
    const map = new Map<string, CreatorProjectDTO>()
    for (const p of projects) map.set(p.id, p)
    return map
  }, [projects])

  const activeProjectId = projectId || projects[0]?.id || ''
  const selectedProviderStatus = providers.find((p) => p.provider === provider)
  const cloudUnconnected =
    provider !== 'bundle' && Boolean(selectedProviderStatus && !selectedProviderStatus.connected)
  const providerDataUnavailable = providersQuery.isError && provider !== 'bundle'

  useEffect(() => {
    return subscribeDeploySSE((evt) => {
      if (evt.step === 'cli_login' || (evt.login_url && !evt.step)) return
      setProgressSteps((prev) => [...prev.slice(-6), evt])
    })
  }, [])

  const invalidateDeploy = (pid?: string) => {
    void qc.invalidateQueries({ queryKey: deployQueryKeys.providers })
    void qc.invalidateQueries({ queryKey: deployQueryKeys.history })
    void qc.invalidateQueries({ queryKey: queryKeys.projectsAll })
    if (pid) void qc.invalidateQueries({ queryKey: queryKeys.projectPackAudit(pid) })
  }

  const providerName = (p: DeployRunProvider) => {
    if (p === 'vercel') return t('deploy.providerVercel')
    if (p === 'cloudflare') return t('deploy.providerCloudflare')
    return t('deploy.providerBundle')
  }

  const handleDownloadZip = async (
    target = targetKind,
    pid = activeProjectId,
    loc = deployLocale,
  ) => {
    setDownloadingZip(true)
    try {
      const slug = target === 'project' && pid ? projectsById.get(pid)?.slug : undefined
      await downloadDeployBundle({
        target,
        project_id: target === 'project' ? pid : undefined,
        locale: loc,
        filename: slug ? `${slug}-deploy.zip` : 'weft-creator-hub.zip',
      })
      pushToast({ tone: 'success', title: t('deploy.zipDownloadedToast') })
    } catch {
      pushToast({ tone: 'error', title: t('deploy.actionError') })
    } finally {
      setDownloadingZip(false)
    }
  }

  const handleDeploy = async (
    override?: Partial<{ provider: DeployRunProvider; target_kind: DeployTargetKind; project_id?: string; site_name: string; locale: ShowcaseLocale }>,
  ) => {
    if (readOnly) return
    const runProvider = override?.provider ?? provider
    const runTarget = override?.target_kind ?? targetKind
    const runProjectId = runTarget === 'project' ? override?.project_id ?? activeProjectId : undefined
    const runSiteName = (override?.site_name ?? siteName).trim() || 'weft-creator-hub'
    const runLocale = override?.locale ?? deployLocale

    setDeploying(true)
    setProgressSteps([])
    try {
      const accountId =
        runProvider !== 'bundle'
          ? accountByProvider[runProvider] || providers.find((p) => p.provider === runProvider)?.selected_account_id
          : undefined
      const result = await runCloudDeploy({
        provider: runProvider,
        target_kind: runTarget,
        project_id: runProjectId,
        site_name: runSiteName,
        locale: runLocale,
        account_id: accountId,
      })
      setLastResult(result)
      invalidateDeploy(runProjectId)
      if (runProvider === 'bundle') {
        await handleDownloadZip(runTarget, runProjectId || '', runLocale)
      } else {
        pushToast({ tone: 'success', title: t('deploy.deploySuccessToast', { provider: providerName(runProvider) }) })
      }
    } catch {
      pushToast({ tone: 'error', title: t('deploy.actionError') })
    } finally {
      setDeploying(false)
    }
  }

  const projectOptions = useMemo(() => projects.map((p) => ({ value: p.id, label: p.title })), [projects])
  const latestProgress = progressSteps[progressSteps.length - 1]

  return (
    <div data-testid="cloud-deploy-panel" className="space-y-5">
      <section className="space-y-3">
        <div>
          <h2 className="text-[14px] font-semibold tracking-tight text-[var(--ink)]">
            {t('deploy.providersTitle')}
          </h2>
          <p className="mt-0.5 text-xs text-[var(--ink-2)]">{t('deploy.providersSubtitle')}</p>
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {providers.map((item) => (
            <DeployProviderCard
              key={item.provider}
              status={item}
              selectedAccountId={accountByProvider[item.provider] ?? item.selected_account_id ?? ''}
              readOnly={readOnly}
              onSelectAccount={(accId) =>
                setAccountByProvider((prev) => ({ ...prev, [item.provider]: accId }))
              }
              onChanged={() => invalidateDeploy()}
            />
          ))}
        </div>{providersQuery.isError && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-[var(--danger-border)] bg-[var(--danger-bg)]/45 px-3 py-2 text-[11px] text-[var(--danger)]">
            <span>{t('deploy.providersError')}</span>
            <Button size="xs" variant="secondary" onClick={() => void providersQuery.refetch()}>
              {t('monetize.retry')}
            </Button>
          </div>
        )}</section>

      <section
        data-testid="deploy-composer"
        className="weft-card space-y-4 rounded-[16px] border border-[var(--line)] bg-[var(--bg-surface)] p-5"
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="text-[14px] font-semibold tracking-tight text-[var(--ink)]">
              {t('deploy.composerTitle')}
            </h2>
            <p className="mt-0.5 text-xs text-[var(--ink-2)]">{t('deploy.composerSubtitle')}</p>
          </div>
          <BrandingStatusPill project={projectsById.get(activeProjectId)} />
          <Button
            size="xs"
            variant="secondary"
            disabled={downloadingZip}
            data-testid="deploy-download-zip-btn"
            onClick={() => void handleDownloadZip()}
          >
            {downloadingZip ? <Loader2 className="h-3 w-3 animate-spin" /> : <Download className="h-3 w-3" />}
            <span>{t('deploy.downloadZip')}</span>
          </Button>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="space-y-1.5">
            <span className="block text-[11px] font-medium text-[var(--ink-2)]">{t('deploy.targetLabel')}</span>
            <SegmentedPill<DeployTargetKind>
              value={targetKind}
              onChange={(val) => {
                setTargetKind(val)
                const prj = val === 'project' && activeProjectId ? projectsById.get(activeProjectId) : undefined
                setSiteName(prj ? prj.slug : 'weft-creator-hub')
              }}
              ariaLabel={t('deploy.targetLabel')}
              options={[
                { value: 'hub', label: t('deploy.targetHub'), testId: 'deploy-target-hub' },
                { value: 'project', label: t('deploy.targetProject'), disabled: projects.length === 0, testId: 'deploy-target-project' },
              ]}
            />
          </div>

          <div className="space-y-1.5">
            <span className="block text-[11px] font-medium text-[var(--ink-2)]">{t('deploy.platformLabel')}</span>
            <SegmentedPill<DeployRunProvider>
              value={provider}
              onChange={setProvider}
              ariaLabel={t('deploy.platformLabel')}
              options={[
                { value: 'vercel', label: t('deploy.providerVercel'), icon: <Triangle className="h-2.5 w-2.5 fill-current" />, testId: 'deploy-platform-vercel' },
                { value: 'cloudflare', label: t('deploy.providerCloudflare'), icon: <Cloud className="h-3 w-3" />, testId: 'deploy-platform-cloudflare' },
                { value: 'bundle', label: t('deploy.providerBundle'), icon: <Archive className="h-3 w-3" />, testId: 'deploy-platform-bundle' },
              ]}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          {targetKind === 'project' && (
            <div className="space-y-1">
              <span className="block text-[11px] font-medium text-[var(--ink-2)]">{t('deploy.selectProjectLabel')}</span>
              <CustomSelect
                value={activeProjectId}
                onChange={(pid) => {
                  setProjectId(pid)
                  const prj = projectsById.get(pid)
                  if (prj) setSiteName(prj.slug)
                }}
                options={projectOptions}
                ariaLabel={t('deploy.selectProjectLabel')}
                dataTestId="deploy-project-select"
                className="w-full"
              />
            </div>
          )}

          <label className="block space-y-1">
            <span className="block text-[11px] font-medium text-[var(--ink-2)]">{t('deploy.siteNameLabel')}</span>
            <input
              data-testid="deploy-site-name-input"
              value={siteName}
              onChange={(e) => setSiteName(e.target.value)}
              placeholder={t('deploy.siteNamePlaceholder')}
              className="h-8 w-full rounded-[6px] border border-[var(--line)] bg-[var(--bg-canvas)] px-2.5 font-mono text-xs text-[var(--ink)] focus:border-[var(--line-strong)] focus:outline-none"
            />
          </label>

          <div className="space-y-1">
            <span className="block text-[11px] font-medium text-[var(--ink-2)]">{t('deploy.localeLabel')}</span>
            <SegmentedPill<ShowcaseLocale>
              value={deployLocale}
              onChange={setDeployLocale}
              ariaLabel={t('deploy.localeLabel')}
              options={[
                { value: 'bilingual', label: t('deploy.localeBilingual'), testId: 'deploy-locale-bilingual' },
                { value: 'zh-CN', label: t('deploy.localeZh'), testId: 'deploy-locale-zh' },
                { value: 'en', label: t('deploy.localeEn'), testId: 'deploy-locale-en' },
              ]}
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--line)] pt-3.5">
          <div className="text-[11px] text-[var(--ink-2)]">
            {providerDataUnavailable ? (
              <span className="text-[var(--danger)]">{t('deploy.providersError')}</span>
            ) : cloudUnconnected ? (
              <span className="text-[var(--star)]">
                {t('deploy.noAccountWarn', { provider: providerName(provider as DeployProviderId) })}
              </span>
            ) : (
              <span>{t('deploy.zipHint')}</span>
            )}
          </div>
          {!readOnly && (
            <Button
              size="md"
              variant="primary"
              disabled={deploying || cloudUnconnected || providerDataUnavailable || (targetKind === 'project' && !activeProjectId)}
              data-testid="deploy-run-btn"
              onClick={() => void handleDeploy()}
            >
              {deploying ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Rocket className="h-3.5 w-3.5" />}
              <span>{deploying ? t('deploy.deploying') : t('deploy.deployNow')}</span>
            </Button>
          )}
        </div>

        {(progressSteps.length > 0 || lastResult) && (
          <div data-testid="deploy-live-progress" className="space-y-2 rounded-[12px] border border-[var(--line)] bg-[var(--bg-canvas)] p-3 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium text-[var(--ink)]">{t('deploy.liveProgressTitle')}</span>
              {latestProgress?.percent !== undefined && (
                <span className="font-mono text-[11px] tabular-nums text-[var(--ink-2)]">{latestProgress.percent}%</span>
              )}
            </div>
            {latestProgress?.percent !== undefined && (
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-well)]">
                <div className="h-full rounded-full bg-[var(--signal)] transition-all duration-300" style={{ width: `${Math.min(100, Math.max(4, latestProgress.percent))}%` }} />
              </div>
            )}
            <div className="space-y-1">
              {progressSteps.map((step, idx) => (
                <div key={`${step.step ?? 's'}-${idx}`} className="flex items-center gap-2 text-[11px] text-[var(--ink-2)]">
                  {step.status === 'failed' ? (
                    <XCircle className="h-3 w-3 shrink-0 text-[var(--danger)]" />
                  ) : (
                    <CheckCircle2 className="h-3 w-3 shrink-0 text-[var(--ok)]" />
                  )}
                  <span className="truncate">{step.message || step.step}</span>
                </div>
              ))}
            </div>
            {(lastResult?.url || latestProgress?.url) && (
              <a
                href={lastResult?.url || latestProgress?.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 font-mono text-[11px] font-medium text-[var(--signal)] hover:underline"
              >
                <Globe className="h-3 w-3" />
                <span>{lastResult?.url || latestProgress?.url}</span>
                <ExternalLink className="h-3 w-3" />
              </a>
            )}
          </div>
        )}
      </section>

      <DeployHistoryCard
        history={history}
        error={historyQuery.error}
        onRetry={() => void historyQuery.refetch()}
        projectsById={projectsById}
        readOnly={readOnly}
        deploying={deploying}
        providerName={providerName}
        onRedeploy={(dep, loc) =>
          void handleDeploy({
            provider: dep.provider,
            target_kind: dep.target_kind,
            project_id: dep.project_id,
            site_name: dep.site_name,
            locale: loc,
          })
        }
      />
    </div>
  )
}
