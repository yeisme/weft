import { useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useSearchParams } from 'react-router-dom'
import {
  Cloud,
  Coins,
  Download,
  Hammer,
  Package,
  Plus,
  ShieldCheck,
  TrendingUp,
  Upload,
} from 'lucide-react'
import {
  createProject,
  exportProjectPack,
  importPack,
  listProjects,
  updateProject,
  type ShowcaseLocale,
} from '../../api/endpoints/projects'
import type {
  CreatorProjectDTO,
  ImportPackResponse,
  UpdateProjectRequest,
} from '../../api/types.gen'
import { buildBuildUrl } from '../../app/router'
import { Button } from '../../components/ui/Button'
import { PageFrame } from '../../components/ui/PageFrame'
import { SegmentedPill } from '../../components/ui/SegmentedPill'
import { host } from '../../host'
import { useI18n } from '../../i18n'
import { useCraftT } from '../../i18n/craftCopy'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { CloudDeployPanel } from './CloudDeployPanel'
import { DeployQuickModal } from './DeployQuickModal'
import { buildGumroadXListingMarkdown, formatMoney } from './monetizeCopy'
import { ImportPreviewModal, NewPackModal } from './MonetizeModals'
import { PackProductCard } from './PackProductCard'
import { PricingLicenseCalculator } from './PricingLicenseCalculator'
import { StorefrontPreviewModal } from './StorefrontPreviewModal'

type MonetizeTab = 'packs' | 'deploy'

export function MonetizePage() {
  const { locale, t } = useI18n()
  const { ct } = useCraftT()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const daemonReadonly = useUIStore((s) => s.daemonReadonly)
  const pushToast = useUIStore((s) => s.pushToast)

  const activeTab: MonetizeTab = searchParams.get('tab') === 'deploy' ? 'deploy' : 'packs'
  const setActiveTab = (tab: MonetizeTab) => {
    const next = new URLSearchParams(searchParams)
    if (tab === 'deploy') next.set('tab', 'deploy')
    else next.delete('tab')
    setSearchParams(next, { replace: true })
  }

  const importRef = useRef<HTMLInputElement>(null)
  const [importFile, setImportFile] = useState<File | null>(null)
  const [importPreview, setImportPreview] = useState<ImportPackResponse | null>(null)
  const [previewState, setPreviewState] = useState<{
    project: CreatorProjectDTO
    locale: ShowcaseLocale
  } | null>(null)
  const [deployProject, setDeployProject] = useState<CreatorProjectDTO | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [newOpen, setNewOpen] = useState(false)

  const projectsQuery = useQuery({
    queryKey: queryKeys.projectsAll,
    queryFn: ({ signal }) => listProjects(undefined, signal),
  })

  const works = useMemo(
    () =>
      (projectsQuery.data?.items ?? []).filter(
        (p) => p.stage === 'realized' || p.stage === 'monetized',
      ),
    [projectsQuery.data?.items],
  )

  const totals = useMemo(() => {
    let exports = 0
    let sales = 0
    let revenueCents = 0
    let catalogValueCents = 0
    for (const w of works) {
      exports += w.export_count || 0
      sales += w.sales_count || 0
      revenueCents += w.revenue_cents || 0
      catalogValueCents += w.price_cents || 0
    }
    return { exports, sales, revenueCents, catalogValueCents }
  }, [works])

  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: queryKeys.projectsAll })
    void qc.invalidateQueries({ queryKey: queryKeys.vaultAssetsAll })
    void qc.invalidateQueries({ queryKey: queryKeys.insights })
  }

  const handleExport = async (prj: CreatorProjectDTO) => {
    setBusyId(prj.id)
    try {
      await exportProjectPack(prj.id, prj.slug, false)
      invalidate()
      pushToast({ tone: 'success', title: t('monetize.packExported') })
    } catch (err) {
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
    } finally {
      setBusyId(null)
    }
  }

  const handleUpdatePricing = async (
    prj: CreatorProjectDTO,
    patch: UpdateProjectRequest,
    toastMessage?: string,
  ) => {
    try {
      await updateProject(prj.id, patch)
      invalidate()
      void qc.invalidateQueries({ queryKey: queryKeys.projectPackAudit(prj.id) })
      pushToast({ tone: 'success', title: toastMessage || t('common.saved') })
    } catch (err) {
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
    }
  }

  const kpiCards = [
    {
      id: 'packs',
      label: t('monetize.publishedPacks'),
      val: String(works.length),
      icon: Package,
      accent: false,
    },
    {
      id: 'catalog',
      label: t('monetize.catalogValue'),
      val: formatMoney(totals.catalogValueCents, 'USD'),
      icon: Coins,
      accent: false,
    },
    {
      id: 'exports',
      label: `${t('monetize.totalExports')} / ${t('monetize.totalSales')}`,
      val: `${totals.exports} / ${totals.sales}`,
      icon: Download,
      accent: false,
    },
    {
      id: 'revenue',
      label: t('monetize.trackedRevenue'),
      val: formatMoney(totals.revenueCents, 'USD'),
      icon: TrendingUp,
      accent: true,
    },
  ] as const

  return (
    <PageFrame
      testId="monetize-page"
      title={t('monetize.title')}
      subtitle={t('monetize.subtitle')}
      bottomClearance
      actions={
        <>
          <SegmentedPill<MonetizeTab>
            value={activeTab}
            onChange={setActiveTab}
            size="xs"
            ariaLabel={t('monetize.tabsAria')}
            options={[
              {
                value: 'packs',
                label: t('monetize.tabPacks'),
                icon: <Package className="h-3 w-3" />,
                count: works.length,
                testId: 'monetize-tab-packs',
              },
              {
                value: 'deploy',
                label: t('monetize.tabDeploy'),
                icon: <Cloud className="h-3 w-3" />,
                testId: 'monetize-tab-deploy',
              },
            ]}
          />
          {!daemonReadonly && activeTab === 'packs' && (
            <>
              <input
                ref={importRef}
                type="file"
                accept=".weftpack,.zip"
                className="hidden"
                onChange={async (e) => {
                  const file = e.target.files?.[0]
                  e.target.value = ''
                  if (!file) return
                  try {
                    const preview = await importPack(file, true)
                    setImportFile(file)
                    setImportPreview(preview)
                  } catch (err) {
                    pushToast({
                      tone: 'error',
                      title: err instanceof Error ? err.message : String(err),
                    })
                  }
                }}
              />
              <Button size="sm" variant="secondary" onClick={() => importRef.current?.click()}>
                <Upload className="h-3.5 w-3.5" />
                <span>{t('monetize.importPack')}</span>
              </Button>
              <Button size="sm" variant="primary" onClick={() => setNewOpen(true)}>
                <Plus className="h-3.5 w-3.5" />
                <span>{t('monetize.newPack')}</span>
              </Button>
            </>
          )}
        </>
      }
    >
      {activeTab === 'deploy' ? (
        <CloudDeployPanel projects={works} readOnly={daemonReadonly} />
      ) : (
        <>
      {/* 4 Independent Rounded Bento KPI Cards */}
      <div
        data-testid="monetize-kpi-bento"
        className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-4"
      >
        {kpiCards.map(({ id, label, val, icon: Icon, accent }) => (
          <div
            key={id}
            className="weft-card flex flex-col justify-between rounded-[14px] border border-[var(--line)] bg-[var(--bg-surface)] px-4 py-3.5"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="truncate text-[11px] font-medium text-[var(--ink-2)]">
                {label}
              </span>
              <Icon className="h-3.5 w-3.5 shrink-0 text-[var(--ink-3)]" />
            </div>
            <div
              className={`mt-2 font-mono text-xl font-semibold tracking-tight tabular-nums ${
                accent ? 'text-[var(--star)]' : 'text-[var(--ink)]'
              }`}
            >
              {val}
            </div>
          </div>
        ))}
      </div>

      {/* Privacy & Portable Archive Sub-strip */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <span className="inline-flex items-center gap-1.5 text-[var(--ok)]">
          <ShieldCheck className="h-3.5 w-3.5" />
          <span>{t('monetize.privacyBadge')}</span>
        </span>
        <span className="hidden font-mono text-[10px] text-[var(--ink-3)] sm:inline">
          {ct('monetize.archiveMeta')}
        </span>
      </div>

      {/* Product Catalog Grid */}
      {works.length === 0 ? (
        <div className="mx-auto my-12 max-w-md rounded-[16px] border border-[var(--line)] bg-[var(--bg-surface)] p-6 text-center weft-card">
          <div className="text-sm font-semibold text-[var(--ink)]">{t('monetize.title')}</div>
          <p className="mt-1.5 text-xs leading-relaxed text-[var(--ink-2)]">
            {t('monetize.empty')}
          </p>
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
            {!daemonReadonly && (
              <>
                <Button size="sm" variant="primary" onClick={() => setNewOpen(true)}>
                  <Plus className="h-3.5 w-3.5" />
                  <span>{t('monetize.newPack')}</span>
                </Button>
                <Button size="sm" variant="secondary" onClick={() => importRef.current?.click()}>
                  <Upload className="h-3.5 w-3.5" />
                  <span>{t('monetize.importPack')}</span>
                </Button>
              </>
            )}
            <Button size="sm" variant="ghost" onClick={() => navigate('/build')}>
              <Hammer className="h-3.5 w-3.5" />
              <span>{t('monetize.goToBuild')}</span>
            </Button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          {works.map((prj) => (
            <PackProductCard
              key={prj.id}
              project={prj}
              readOnly={daemonReadonly}
              exporting={busyId === prj.id}
              onPreviewStorefront={(loc) => setPreviewState({ project: prj, locale: loc })}
              onExportPack={() => void handleExport(prj)}
              onCopyListing={async () => {
                await host.copyText(buildGumroadXListingMarkdown(prj, locale))
                pushToast({ tone: 'success', title: t('monetize.listingMdCopied') })
              }}
              onQuickDeploy={() => setDeployProject(prj)}
              onOpenBuild={() => navigate(buildBuildUrl(prj.id))}
              onUpdatePricing={(patch, toastMessage) =>
                handleUpdatePricing(prj, patch, toastMessage)
              }
            />
          ))}
        </div>
      )}
          <PricingLicenseCalculator />
        </>
      )}

      {deployProject && (
        <DeployQuickModal
          key={deployProject.id}
          project={deployProject}
          readOnly={daemonReadonly}
          onClose={() => setDeployProject(null)}
          onOpenDeployTab={() => setActiveTab('deploy')}
        />
      )}

      <StorefrontPreviewModal
        project={previewState?.project ?? null}
        initialLocale={previewState?.locale}
        onClose={() => setPreviewState(null)}
      />

      <NewPackModal
        open={newOpen}
        onClose={() => setNewOpen(false)}
        onCreate={async (title, license_tier, price_cents) => {
          await createProject({
            title,
            stage: 'monetized',
            license_tier,
            price_cents,
            currency: 'USD',
          })
          setNewOpen(false)
          invalidate()
          pushToast({ tone: 'success', title: t('common.saved') })
        }}
      />

      <ImportPreviewModal
        preview={importPreview}
        onClose={() => {
          setImportFile(null)
          setImportPreview(null)
        }}
        onConfirm={async () => {
          if (!importFile) return
          const res = await importPack(importFile, false)
          setImportFile(null)
          setImportPreview(null)
          invalidate()
          pushToast({
            tone: 'success',
            title: t('monetize.importedToast', {
              assets: res.imported ?? 0,
              projects: res.projects_imported ?? 0,
            }),
          })
        }}
      />
    </PageFrame>
  )
}
