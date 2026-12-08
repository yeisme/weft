import { useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { Hammer, Plus, ShieldCheck, Upload } from 'lucide-react'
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
import { host } from '../../host'
import { useI18n } from '../../i18n'
import { useCraftT } from '../../i18n/craftCopy'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { buildGumroadXListingMarkdown, formatMoney } from './monetizeCopy'
import { ImportPreviewModal, NewPackModal } from './MonetizeModals'
import { PackProductCard } from './PackProductCard'
import { StorefrontPreviewModal } from './StorefrontPreviewModal'

export function MonetizePage() {
  const { locale, t } = useI18n()
  const { ct } = useCraftT()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const daemonReadonly = useUIStore((s) => s.daemonReadonly)
  const pushToast = useUIStore((s) => s.pushToast)

  const importRef = useRef<HTMLInputElement>(null)
  const [importFile, setImportFile] = useState<File | null>(null)
  const [importPreview, setImportPreview] = useState<ImportPackResponse | null>(null)
  const [previewState, setPreviewState] = useState<{
    project: CreatorProjectDTO
    locale: ShowcaseLocale
  } | null>(null)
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

  return (
    <div data-testid="monetize-page" className="flex h-full min-h-0 flex-col bg-[var(--bg-canvas)]">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--line)] px-6 py-3.5">
        <div>
          <h1 className="text-sm font-semibold tracking-tight text-[var(--ink)]">{t('monetize.title')}</h1>
          <p className="mt-0.5 text-xs text-[var(--ink-2)]">{t('monetize.subtitle')}</p>
        </div>
        {!daemonReadonly && (
          <div className="flex items-center gap-2">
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
                  pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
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
          </div>
        )}
      </div>

      {/* Revenue Summary Strip */}
      <div className="grid grid-cols-2 divide-x divide-[var(--line)] border-b border-[var(--line)] bg-[var(--bg-surface)] sm:grid-cols-4">
        {[
          { label: t('monetize.publishedPacks'), val: String(works.length), accent: false },
          {
            label: t('monetize.catalogValue'),
            val: formatMoney(totals.catalogValueCents, 'USD'),
            accent: false,
          },
          {
            label: `${t('monetize.totalExports')} / ${t('monetize.totalSales')}`,
            val: `${totals.exports} / ${totals.sales}`,
            accent: false,
          },
          {
            label: t('monetize.trackedRevenue'),
            val: formatMoney(totals.revenueCents, 'USD'),
            accent: true,
          },
        ].map((metric) => (
          <div key={metric.label} className="px-6 py-3">
            <div className="text-[10px] font-medium uppercase tracking-wider text-[var(--ink-3)]">
              {metric.label}
            </div>
            <div
              className={`mt-1 font-mono text-lg font-semibold tabular-nums ${
                metric.accent ? 'text-[var(--star)]' : 'text-[var(--ink)]'
              }`}
            >
              {metric.val}
            </div>
          </div>
        ))}
      </div>

      {/* Product Catalog Grid */}
      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
        <div className="mb-4 flex items-center justify-between gap-2 text-[11px]">
          <span className="inline-flex items-center gap-1.5 text-[var(--ok)]">
            <ShieldCheck className="h-3.5 w-3.5" />
            <span>{t('monetize.privacyBadge')}</span>
          </span>
          <span className="hidden font-mono text-[10px] text-[var(--ink-3)] sm:inline">
            {ct('monetize.archiveMeta')}
          </span>
        </div>

        {works.length === 0 ? (
          <div className="mx-auto my-12 max-w-md rounded-[8px] border border-[var(--line)] bg-[var(--bg-surface)] p-6 text-center weft-card">
            <div className="text-sm font-medium text-[var(--ink)]">{t('monetize.title')}</div>
            <p className="mt-1.5 text-xs leading-relaxed text-[var(--ink-2)]">{t('monetize.empty')}</p>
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
                onOpenBuild={() => navigate(buildBuildUrl(prj.id))}
                onUpdatePricing={(patch, toastMessage) =>
                  handleUpdatePricing(prj, patch, toastMessage)
                }
              />
            ))}
          </div>
        )}
      </div>

      <StorefrontPreviewModal
        project={previewState?.project ?? null}
        initialLocale={previewState?.locale}
        onClose={() => setPreviewState(null)}
      />

      <NewPackModal
        open={newOpen}
        onClose={() => setNewOpen(false)}
        onCreate={async (title, license_tier, price_cents) => {
          await createProject({ title, stage: 'monetized', license_tier, price_cents, currency: 'USD' })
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
    </div>
  )
}
