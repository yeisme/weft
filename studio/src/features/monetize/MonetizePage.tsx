import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { PackageOpen, RefreshCw } from 'lucide-react'
import { createProject, exportProjectPack, listProjects } from '../../api/endpoints/projects'
import { listShareSeries } from '../../api/endpoints/shareExports'
import { formatActionError } from '../../api/errorMessage'
import type { CreatorProjectDTO, LicenseTier } from '../../api/types.gen'
import { buildBuildUrl } from '../../app/router'
import { DeliverIcon } from '../../components/icons/places'
import { Kinds } from '../../components/page/PageBar'
import { AsyncState } from '../../components/ui/AsyncState'
import { EmptyState } from '../../components/ui/EmptyState'
import { Modal } from '../../components/ui/Modal'
import { PageFrame } from '../../components/ui/PageFrame'
import { host } from '../../host'
import { useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import '../share/delivery.css'
import { OpenShareDialog } from '../share/OpenShareDialog'
import { SentPanel } from '../share/SentPanel'
import { shareKeys } from '../share/shareWords'
import { BrandingControlsCard } from './BrandingControlsCard'
import { CloudDeployPanel } from './CloudDeployPanel'
import { DeployQuickModal } from './DeployQuickModal'
import { buildReleaseSummaryMarkdown, projectItemCount } from './monetizeCopy'
import { NewPackModal } from './MonetizeModals'
import { PackProductCard } from './PackProductCard'
import { ShareExportPanel } from './ShareExportPanel'
import { StorefrontPreviewModal } from './StorefrontPreviewModal'

type View = 'works' | 'sent' | 'publish'
/** Which dialog is open, and for which work. */
type Dialog = { what: 'export' | 'preview' | 'footer' | 'deploy'; id: string } | null

/** Everything that goes out: the works that are done, what was sent, and publishing to a website. */
export function MonetizePage() {
  const { locale, t } = useI18n()
  const zh = locale === 'zh-CN'
  const qc = useQueryClient()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const readOnly = useUIStore((s) => s.daemonReadonly)
  const pushToast = useUIStore((s) => s.pushToast)
  const [dialog, setDialog] = useState<Dialog>(null)
  const [adding, setAdding] = useState(false)
  const [opening, setOpening] = useState(false)
  const [busyId, setBusyId] = useState('')

  const tab = params.get('tab')
  const view: View = tab === 'sent' || tab === 'publish' ? tab : 'works'
  const setView = (next: View) => {
    const now = new URLSearchParams(params)
    if (next === 'works') now.delete('tab')
    else now.set('tab', next)
    setParams(now, { replace: true })
  }

  const projects = useQuery({ queryKey: queryKeys.projectsAll, queryFn: ({ signal }) => listProjects(undefined, signal) })
  const series = useQuery({ queryKey: shareKeys.series, queryFn: listShareSeries })
  const works = useMemo(() => (projects.data?.items ?? []).filter((p) => p.stage === 'realized' || p.stage === 'monetized'), [projects.data?.items])
  const chosen = dialog ? works.find((work) => work.id === dialog.id) : undefined
  const close = () => setDialog(null)

  /** How often a work went out: as a pack, and as the versions of its shares. */
  const exportsOf = (prj: CreatorProjectDTO) => (series.data?.items ?? []).reduce((n, item) => (item.source_id === prj.id ? n + (item.latest_version || 0) : n), prj.export_count || 0)

  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: queryKeys.projectsAll })
    void qc.invalidateQueries({ queryKey: queryKeys.vaultAssetsAll })
    void qc.invalidateQueries({ queryKey: queryKeys.insights })
  }
  const fail = (err: unknown) => pushToast({ tone: 'error', ...formatActionError(err, t('common.actionFailed')) })

  const downloadPack = async (prj: CreatorProjectDTO) => {
    setBusyId(prj.id)
    try {
      await exportProjectPack(prj.id, prj.slug, false)
      invalidate()
      pushToast({ tone: 'success', title: t('monetize.packExported') })
    } catch (err) {
      fail(err)
    } finally {
      setBusyId('')
    }
  }

  const copyListing = async (prj: CreatorProjectDTO) => {
    try {
      await host.copyText(buildReleaseSummaryMarkdown(prj, locale))
      pushToast({ tone: 'success', title: t('monetize.listingMdCopied') })
    } catch (err) {
      fail(err)
    }
  }

  const create = async (title: string, license_tier: LicenseTier) => {
    try {
      // New works belong in Deliver, but creating a shell is not a delivery.
      await createProject({ title, stage: 'realized', license_tier, price_cents: 0, currency: 'USD' })
    } catch (err) {
      fail(err)
      throw err
    }
    setAdding(false)
    setView('works')
    invalidate()
  }

  const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`
  const total = () => {
    const assets = works.reduce((n, work) => n + projectItemCount(work), 0)
    const exported = works.reduce((n, work) => n + exportsOf(work), 0)
    // The address is written down when a work is published to a website. A licence alone puts nothing there.
    const online = works.filter((work) => work.showcase_url?.trim()).length
    return zh
      ? [`${works.length} 个作品`, `${assets} 件素材`, exported ? `导出过 ${exported} 次` : '还没导出过', online && `${online} 个已发布到网站`].filter(Boolean).join(' · ')
      : [count(works.length, 'work', 'works'), count(assets, 'asset', 'assets'), exported ? `exported ${exported === 1 ? 'once' : `${exported} times`}` : 'not exported yet', online && `${online} on a website`].filter(Boolean).join(' · ')
  }

  const openWords = zh ? '打开别人给的' : 'Open a share'
  const refreshSent = () => {
    void series.refetch()
    void qc.invalidateQueries({ queryKey: ['shareVersions'] })
    void qc.invalidateQueries({ queryKey: ['shareCodes'] })
  }
  return (
    <PageFrame
      testId="monetize-page"
      title={t('share.title')}
      main={readOnly ? undefined : { label: t('monetize.newPack'), onClick: () => setAdding(true), testId: 'share-new-work' }}
      toolbar={
        <Kinds<View> label={t('monetize.tabsAria')} value={view} onChange={setView}
          options={[
            { value: 'works', label: zh ? '作品' : 'Works', count: works.length || undefined, testId: 'monetize-tab-packs' },
            { value: 'sent', label: zh ? '发出去的' : 'Sent', count: series.data?.items?.length || undefined, testId: 'share-tab-sent' },
            { value: 'publish', label: zh ? '发布到网站' : 'Publish', testId: 'monetize-tab-deploy' },
          ]} />
      }
      actions={(
        <>
          {view === 'sent' && <button type="button" className="weft-icon-btn" data-testid="share-refresh" aria-label={t('common.refresh')} title={t('common.refresh')} onClick={refreshSent}><RefreshCw size={15} strokeWidth={1.8} /></button>}
          <button type="button" className="weft-tool" data-testid="share-open" aria-label={openWords} onClick={() => setOpening(true)}>
            <PackageOpen size={15} strokeWidth={1.8} /><span>{openWords}</span>
          </button>
        </>
      )}
    >
      {view === 'sent' ? (
        <SentPanel readOnly={readOnly} onShowWorks={() => setView('works')} />
      ) : (
        <AsyncState isLoading={projects.isPending} error={projects.error} onRetry={() => void projects.refetch()}>
          {view === 'publish' ? (
            <CloudDeployPanel projects={works} readOnly={readOnly} />
          ) : works.length === 0 ? (
            <EmptyState testId="works-empty" icon={<DeliverIcon size={30} />} title={zh ? '还没有能交付的作品' : 'Nothing to deliver yet'}
              body={zh ? '在「落地」里把文档推到「已定稿」，它就会出现在这里。' : 'Mark a document ready in Build and it shows up here.'}
              action={{ label: zh ? '去落地' : 'Go to Build', onClick: () => navigate('/build') }} />
          ) : (
            <div className="weft-works">
              {works.map((prj) => (
                <PackProductCard key={prj.id} project={prj} exports={exportsOf(prj)} downloading={busyId === prj.id}
                  onExport={() => setDialog({ what: 'export', id: prj.id })}
                  onPreviewStorefront={() => setDialog({ what: 'preview', id: prj.id })}
                  onFooter={() => setDialog({ what: 'footer', id: prj.id })}
                  onQuickDeploy={() => setDialog({ what: 'deploy', id: prj.id })}
                  onCopyListing={() => void copyListing(prj)}
                  onDownloadPack={() => void downloadPack(prj)}
                  onOpenBuild={() => navigate(buildBuildUrl(prj.id))} />
              ))}
              <p className="weft-works-total" data-testid="monetize-kpi-bento">{total()}</p>
            </div>
          )}
        </AsyncState>
      )}

      {chosen && dialog?.what === 'export' && (
        <ShareExportPanel key={chosen.id} project={chosen} readOnly={readOnly} onClose={close}
          onShowSent={() => { close(); setView('sent') }} onOpenBuild={() => navigate(buildBuildUrl(chosen.id))} />
      )}
      <StorefrontPreviewModal project={dialog?.what === 'preview' ? chosen ?? null : null} initialLocale={zh ? 'bilingual' : 'en'} readOnly={readOnly} onClose={close} />
      {chosen && dialog?.what === 'footer' && (
        <Modal open onClose={close} title={zh ? '署名和页脚' : 'Credit and footer'} subtitle={chosen.title} widthClass="max-w-md">
          <BrandingControlsCard key={chosen.id} project={chosen} readOnly={readOnly} />
        </Modal>
      )}
      {chosen && dialog?.what === 'deploy' && <DeployQuickModal key={chosen.id} project={chosen} readOnly={readOnly} onClose={close} onOpenDeployTab={() => setView('publish')} />}
      {adding && <NewPackModal open onClose={() => setAdding(false)} onCreate={create} />}
      {opening && <OpenShareDialog readOnly={readOnly} onClose={() => setOpening(false)} />}
    </PageFrame>
  )
}
