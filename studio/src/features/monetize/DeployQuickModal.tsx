import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertCircle, ExternalLink } from 'lucide-react'
import { deployQueryKeys, downloadDeployBundle, listDeployProviders, runCloudDeploy, type DeploymentDTO, type DeployRunProvider } from '../../api/endpoints/deploy'
import type { ShowcaseLocale } from '../../api/endpoints/projects'
import { subscribeDeploySSE, type DeployProgressEventDTO } from '../../api/sse'
import type { CreatorProjectDTO } from '../../api/types.gen'
import { Choice } from '../../components/page/PageBar'
import { Say, SetRow } from '../../components/page/Part'
import { Button } from '../../components/ui/Button'
import { Input } from '../../components/ui/Input'
import { Modal } from '../../components/ui/Modal'
import { useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import '../share/delivery.css'
import { BrandingStatus } from './BrandingControlsCard'

export interface DeployQuickModalProps {
  project: CreatorProjectDTO | null
  readOnly: boolean
  onClose: () => void
  onOpenDeployTab: () => void
}

/** Publishes one work without leaving the index. */
export function DeployQuickModal({ project, readOnly, onClose, onOpenDeployTab }: DeployQuickModalProps) {
  const { t, locale: ui } = useI18n()
  const zh = ui === 'zh-CN'
  const qc = useQueryClient()
  const pushToast = useUIStore((s) => s.pushToast)

  const [chosenProvider, setChosenProvider] = useState<DeployRunProvider | null>(null)
  const [siteName, setSiteName] = useState(project?.slug || project?.id || '')
  const [locale, setLocale] = useState<ShowcaseLocale>('bilingual')
  const [deploying, setDeploying] = useState(false)
  const [progress, setProgress] = useState<DeployProgressEventDTO | null>(null)
  const [result, setResult] = useState<DeploymentDTO | null>(null)

  const providersQuery = useQuery({ queryKey: deployQueryKeys.providers, queryFn: ({ signal }) => listDeployProviders(signal), enabled: Boolean(project) })

  const providers = providersQuery.data?.items ?? []
  const vercelConnected = Boolean(providers.find((p) => p.provider === 'vercel')?.connected)
  const cfConnected = Boolean(providers.find((p) => p.provider === 'cloudflare')?.connected)
  const provider: DeployRunProvider = chosenProvider ?? (vercelConnected ? 'vercel' : cfConnected ? 'cloudflare' : 'bundle')

  useEffect(() => {
    if (!project) return
    return subscribeDeploySSE((evt) => {
      if (evt.step === 'cli_login') return
      if (evt.project_id && evt.project_id !== project.id) return
      if (evt.step || evt.message) setProgress(evt)
    })
  }, [project])

  if (!project) return null

  const needsConnect = (provider === 'vercel' && !vercelConnected) || (provider === 'cloudflare' && !cfConnected)
  const platform = provider === 'vercel' ? t('deploy.providerVercel') : t('deploy.providerCloudflare')

  const handleRun = async () => {
    if (readOnly) return
    setDeploying(true)
    try {
      const accountId = provider !== 'bundle' ? providers.find((p) => p.provider === provider)?.selected_account_id : undefined
      const dep = await runCloudDeploy({ provider, target_kind: 'project', project_id: project.id, site_name: siteName.trim() || project.slug, locale, account_id: accountId })
      setResult(dep)
      void qc.invalidateQueries({ queryKey: deployQueryKeys.history })
      void qc.invalidateQueries({ queryKey: queryKeys.projectsAll })
      void qc.invalidateQueries({ queryKey: queryKeys.projectPackAudit(project.id) })

      if (provider === 'bundle') {
        await downloadDeployBundle({ target: 'project', project_id: project.id, locale, filename: `${project.slug || project.id}-deploy.zip` })
        pushToast({ tone: 'success', title: t('deploy.zipDownloadedToast') })
      } else {
        pushToast({ tone: 'success', title: t('deploy.deploySuccessToast', { provider: platform }) })
      }
    } catch {
      pushToast({ tone: 'error', title: t('deploy.actionError') })
    } finally {
      setDeploying(false)
    }
  }

  return (
    <Modal open onClose={onClose} title={zh ? `发布到网站 · ${project.title}` : `Publish · ${project.title}`} widthClass="max-w-lg">
      <div data-testid="deploy-quick-modal">
        <SetRow name={zh ? '发到哪里' : 'Where'}>
          <Choice label={t('deploy.platformLabel')} value={provider} onChange={setChosenProvider}
            options={[
              { value: 'vercel', label: 'Vercel', testId: 'quick-deploy-vercel' },
              { value: 'cloudflare', label: 'Cloudflare', testId: 'quick-deploy-cloudflare' },
              { value: 'bundle', label: zh ? '离线部署包' : 'Offline bundle', testId: 'quick-deploy-bundle' },
            ]} />
        </SetRow>
        <SetRow name={t('deploy.siteNameLabel')} htmlFor="quick-deploy-site">
          <div className="w-56 max-w-full"><Input id="quick-deploy-site" mono data-testid="quick-deploy-site-input" value={siteName} onChange={(e) => setSiteName(e.target.value)} /></div>
        </SetRow>
        <SetRow name={zh ? '页面语言' : 'Language of the page'}>
          <Choice label={t('deploy.localeLabel')} value={locale} onChange={setLocale}
            options={[{ value: 'bilingual', label: t('deploy.localeBilingual') }, { value: 'zh-CN', label: t('deploy.localeZh') }, { value: 'en', label: t('deploy.localeEn') }]} />
        </SetRow>
        <SetRow name={zh ? '署名' : 'Credit'}><BrandingStatus project={project} /></SetRow>

        {needsConnect && (
          <Say tone="warn" icon={<AlertCircle size={15} />}>
            <span className="min-w-0 flex-1">{zh ? `还没有连接 ${platform}。` : `${platform} is not connected yet.`}</span>
            <button type="button" className="weft-tool" onClick={() => { onClose(); onOpenDeployTab() }}>{zh ? '去连接' : 'Connect'}</button>
          </Say>
        )}

        {(progress?.message || result?.url) && (
          <div className="weft-publish-progress">
            {progress?.message && <p className="text-[var(--ink-2)]">{progress.message}</p>}
            {result?.url && <a href={result.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 break-all text-[var(--signal)]">{result.url}<ExternalLink size={12} /></a>}
          </div>
        )}

        <div className="mt-4 flex items-center justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>{t('common.close')}</Button>
          {!readOnly && (
            <Button variant="primary" loading={deploying} disabled={needsConnect} data-testid="quick-deploy-submit" onClick={() => void handleRun()}>
              {deploying ? t('deploy.deploying') : provider === 'bundle' ? t('deploy.downloadZip') : t('deploy.deployNow')}
            </Button>
          )}
        </div>
      </div>
    </Modal>
  )
}
