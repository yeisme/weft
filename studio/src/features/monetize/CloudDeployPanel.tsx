import { useEffect, useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertCircle, Check, Download, ExternalLink, X } from 'lucide-react'
import {
  deployQueryKeys,
  downloadDeployBundle,
  listDeployHistory,
  listDeployProviders,
  runCloudDeploy,
  type DeploymentDTO,
  type DeployProviderStatusDTO,
  type DeployRunProvider,
  type DeployTargetKind,
} from '../../api/endpoints/deploy'
import type { ShowcaseLocale } from '../../api/endpoints/projects'
import { subscribeDeploySSE, type DeployProgressEventDTO } from '../../api/sse'
import type { CreatorProjectDTO } from '../../api/types.gen'
import { Choice } from '../../components/page/PageBar'
import { Part, Say, SetRow, Sheet } from '../../components/page/Part'
import { Button } from '../../components/ui/Button'
import { CustomSelect } from '../../components/ui/CustomSelect'
import { Input } from '../../components/ui/Input'
import { useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import '../share/delivery.css'
import { BrandingStatus } from './BrandingControlsCard'
import { DeployHistoryCard } from './DeployHistoryCard'
import { DeployProviderCard } from './DeployProviderCard'

const FALLBACK_PROVIDERS: readonly DeployProviderStatusDTO[] = [
  { provider: 'vercel', connected: false, auth_source: 'none', cli_installed: false, token_create_url: 'https://vercel.com/account/tokens' },
  { provider: 'cloudflare', connected: false, auth_source: 'none', cli_installed: false, token_create_url: 'https://dash.cloudflare.com/profile/api-tokens' },
]

export interface CloudDeployPanelProps {
  projects: readonly CreatorProjectDTO[]
  readOnly: boolean
}

/** Publishing to a website: the accounts, what to publish and where, and what was published before. */
export function CloudDeployPanel({ projects, readOnly }: CloudDeployPanelProps) {
  const { t, locale } = useI18n()
  const zh = locale === 'zh-CN'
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

  const providersQuery = useQuery({ queryKey: deployQueryKeys.providers, queryFn: ({ signal }) => listDeployProviders(signal) })
  const historyQuery = useQuery({ queryKey: deployQueryKeys.history, queryFn: ({ signal }) => listDeployHistory(30, signal) })

  const providers = useMemo(() => {
    if (providersQuery.isError) return []
    const raw = providersQuery.data?.items
    return raw && raw.length > 0 ? raw : [...FALLBACK_PROVIDERS]
  }, [providersQuery.data?.items, providersQuery.isError])

  const history = historyQuery.data?.items ?? []
  const projectsById = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects])
  const activeProjectId = projectId || projects[0]?.id || ''
  const selected = providers.find((p) => p.provider === provider)
  const unconnected = provider !== 'bundle' && Boolean(selected && !selected.connected)
  const unavailable = providersQuery.isError && provider !== 'bundle'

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

  const providerName = (p: DeployRunProvider) => t(p === 'vercel' ? 'deploy.providerVercel' : p === 'cloudflare' ? 'deploy.providerCloudflare' : 'deploy.providerBundle')

  const handleDownloadZip = async (target = targetKind, pid = activeProjectId, loc = deployLocale) => {
    setDownloadingZip(true)
    try {
      const slug = target === 'project' && pid ? projectsById.get(pid)?.slug : undefined
      await downloadDeployBundle({ target, project_id: target === 'project' ? pid : undefined, locale: loc, filename: slug ? `${slug}-deploy.zip` : 'weft-creator-hub.zip' })
      pushToast({ tone: 'success', title: t('deploy.zipDownloadedToast') })
    } catch {
      pushToast({ tone: 'error', title: t('deploy.actionError') })
    } finally {
      setDownloadingZip(false)
    }
  }

  const handleDeploy = async (override?: Partial<{ provider: DeployRunProvider; target_kind: DeployTargetKind; project_id?: string; site_name: string; locale: ShowcaseLocale }>) => {
    if (readOnly) return
    const runProvider = override?.provider ?? provider
    const runTarget = override?.target_kind ?? targetKind
    const runProjectId = runTarget === 'project' ? override?.project_id ?? activeProjectId : undefined
    const runSiteName = (override?.site_name ?? siteName).trim() || 'weft-creator-hub'
    const runLocale = override?.locale ?? deployLocale

    setDeploying(true)
    setProgressSteps([])
    try {
      const accountId = runProvider !== 'bundle' ? accountByProvider[runProvider] || providers.find((p) => p.provider === runProvider)?.selected_account_id : undefined
      const result = await runCloudDeploy({ provider: runProvider, target_kind: runTarget, project_id: runProjectId, site_name: runSiteName, locale: runLocale, account_id: accountId })
      setLastResult(result)
      invalidateDeploy(runProjectId)
      if (runProvider === 'bundle') await handleDownloadZip(runTarget, runProjectId || '', runLocale)
      else pushToast({ tone: 'success', title: t('deploy.deploySuccessToast', { provider: providerName(runProvider) }) })
    } catch {
      pushToast({ tone: 'error', title: t('deploy.actionError') })
    } finally {
      setDeploying(false)
    }
  }

  const chooseTarget = (value: DeployTargetKind) => {
    setTargetKind(value)
    const prj = value === 'project' && activeProjectId ? projectsById.get(activeProjectId) : undefined
    setSiteName(prj ? prj.slug : 'weft-creator-hub')
  }
  const latest = progressSteps[progressSteps.length - 1]
  const url = lastResult?.url || latest?.url
  const platformHelp = unavailable ? t('deploy.providersError')
    : unconnected ? (zh ? `先在上面连接 ${providerName(provider)}，或者选离线部署包。` : `Connect ${providerName(provider)} above first, or choose the offline bundle.`)
    : provider === 'bundle' ? (zh ? '不用账号：里面有网页和部署配置，拖到任何静态网站上就行。' : 'No account needed: pages and settings that any static host takes.')
    : undefined

  return (
    <div data-testid="cloud-deploy-panel">
      <Sheet>
        <Part name={zh ? '账号' : 'Accounts'} note={zh ? '用浏览器登录，或者粘贴 Token。账号信息只存在这台电脑上。' : 'Sign in through the browser or paste a token. It is kept on this computer only.'}>
          {providers.map((item) => (
            <DeployProviderCard key={item.provider} status={item} selectedAccountId={accountByProvider[item.provider] ?? item.selected_account_id ?? ''} readOnly={readOnly}
              onSelectAccount={(accId) => setAccountByProvider((prev) => ({ ...prev, [item.provider]: accId }))} onChanged={() => invalidateDeploy()} />
          ))}
          {providersQuery.isError && (
            <Say tone="bad" role="alert" icon={<AlertCircle size={15} />}>
              <span className="min-w-0 flex-1">{t('deploy.providersError')}</span>
              <button type="button" className="weft-tool" onClick={() => void providersQuery.refetch()}>{t('monetize.retry')}</button>
            </Say>
          )}
        </Part>

        <Part name={zh ? '发布' : 'Publish'} testId="deploy-composer">
          <SetRow name={zh ? '发布什么' : 'What'} help={projects.length === 0 ? (zh ? '还没有定稿的作品，先发布整个作品集。' : 'No finished work yet, so only the whole collection.') : undefined}>
            <Choice label={t('deploy.targetLabel')} value={targetKind} onChange={chooseTarget}
              options={[{ value: 'hub' as const, label: zh ? '全部作品' : 'All works', testId: 'deploy-target-hub' }, ...(projects.length ? [{ value: 'project' as const, label: zh ? '一个作品' : 'One work', testId: 'deploy-target-project' }] : [])]} />
          </SetRow>
          {targetKind === 'project' && (
            <SetRow name={zh ? '作品' : 'Work'} help={<BrandingStatus project={projectsById.get(activeProjectId)} />}>
              <CustomSelect value={activeProjectId} onChange={(pid) => { setProjectId(pid); const prj = projectsById.get(pid); if (prj) setSiteName(prj.slug) }} className="w-64"
                options={projects.map((p) => ({ value: p.id, label: p.title }))} ariaLabel={t('deploy.selectProjectLabel')} dataTestId="deploy-project-select" />
            </SetRow>
          )}
          <SetRow name={zh ? '发到哪里' : 'Where'} help={platformHelp}>
            <Choice label={t('deploy.platformLabel')} value={provider} onChange={setProvider}
              options={[
                { value: 'vercel', label: 'Vercel', testId: 'deploy-platform-vercel' },
                { value: 'cloudflare', label: 'Cloudflare', testId: 'deploy-platform-cloudflare' },
                { value: 'bundle', label: zh ? '离线部署包' : 'Offline bundle', testId: 'deploy-platform-bundle' },
              ]} />
          </SetRow>
          <SetRow name={t('deploy.siteNameLabel')} htmlFor="deploy-site-name">
            <div className="w-64 max-w-full"><Input id="deploy-site-name" mono data-testid="deploy-site-name-input" value={siteName} onChange={(e) => setSiteName(e.target.value)} placeholder={t('deploy.siteNamePlaceholder')} /></div>
          </SetRow>
          <SetRow name={zh ? '页面语言' : 'Language of the page'}>
            <Choice label={t('deploy.localeLabel')} value={deployLocale} onChange={setDeployLocale}
              options={[
                { value: 'bilingual', label: t('deploy.localeBilingual'), testId: 'deploy-locale-bilingual' },
                { value: 'zh-CN', label: t('deploy.localeZh'), testId: 'deploy-locale-zh' },
                { value: 'en', label: t('deploy.localeEn'), testId: 'deploy-locale-en' },
              ]} />
          </SetRow>
          <div className="weft-publish-acts">
            <Button variant="ghost" loading={downloadingZip} data-testid="deploy-download-zip-btn" onClick={() => void handleDownloadZip()}>
              {!downloadingZip && <Download size={14} />}{t('deploy.downloadZip')}
            </Button>
            {!readOnly && (
              <Button loading={deploying} data-testid="deploy-run-btn" disabled={unconnected || unavailable || (targetKind === 'project' && !activeProjectId)} onClick={() => void handleDeploy()}>
                {deploying ? t('deploy.deploying') : t('deploy.deployNow')}
              </Button>
            )}
          </div>
          {(progressSteps.length > 0 || lastResult) && (
            <div className="weft-publish-progress" data-testid="deploy-live-progress">
              <p className="flex justify-between gap-3 font-medium text-[var(--ink)]">
                <span>{t('deploy.liveProgressTitle')}</span>
                {latest?.percent !== undefined && <span className="font-normal tabular-nums text-[var(--ink-3)]">{latest.percent}%</span>}
              </p>
              {latest?.percent !== undefined && <div className="weft-meter"><i style={{ transform: `scaleX(${Math.min(100, Math.max(4, latest.percent)) / 100})` }} /></div>}
              {progressSteps.map((step, idx) => (
                <p key={`${step.step ?? 's'}-${idx}`} className="flex items-center gap-2 text-[var(--ink-2)]">
                  {step.status === 'failed' ? <X size={14} className="flex-none text-[var(--danger)]" /> : <Check size={14} className="flex-none text-[var(--ok)]" />}
                  <span className="min-w-0 truncate">{step.message || step.step}</span>
                </p>
              ))}
              {url && <a href={url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 break-all text-[var(--signal)]">{url}<ExternalLink size={12} /></a>}
            </div>
          )}
        </Part>

        <Part name={zh ? '发布记录' : 'Published before'} count={history.length || undefined}>
          <DeployHistoryCard history={history} error={historyQuery.error} onRetry={() => void historyQuery.refetch()} projectsById={projectsById} readOnly={readOnly} deploying={deploying} providerName={providerName}
            onRedeploy={(dep, loc) => void handleDeploy({ provider: dep.provider, target_kind: dep.target_kind, project_id: dep.project_id, site_name: dep.site_name, locale: loc })} />
        </Part>
      </Sheet>
    </div>
  )
}
