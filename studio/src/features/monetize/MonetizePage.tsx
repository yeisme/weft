import { useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { Copy, Download, ExternalLink, Plus, ShieldCheck, Upload } from 'lucide-react'
import {
  createProject,
  exportProjectPack,
  importPack,
  listProjects,
  updateProject,
} from '../../api/endpoints/projects'
import type { CreatorProjectDTO, ImportPackResponse, LicenseTier } from '../../api/types.gen'
import { buildBuildUrl } from '../../app/router'
import { Button } from '../../components/ui/Button'
import { CustomSelect } from '../../components/ui/CustomSelect'
import { host } from '../../host'
import { useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { ImportPreviewModal, NewPackModal } from './MonetizeModals'

function formatMoney(cents: number, currency = 'USD'): string {
  const amount = (cents / 100).toFixed(cents % 100 === 0 ? 0 : 2)
  return currency === 'CNY' ? `¥${amount}` : `$${amount}`
}

function buildShowcaseMarkdown(prj: CreatorProjectDTO): string {
  return [
    `# ${prj.title}`,
    '',
    prj.summary || '',
    '',
    `- **License**: ${prj.license_tier}`,
    `- **Price**: ${prj.price_cents > 0 ? formatMoney(prj.price_cents, prj.currency) : 'Free'}`,
    prj.showcase_url ? `- **Link**: ${prj.showcase_url}` : '',
    '',
    prj.markdown_doc || '',
  ]
    .filter(Boolean)
    .join('\n')
}

export function MonetizePage() {
  const { t } = useI18n()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const daemonReadonly = useUIStore((s) => s.daemonReadonly)
  const pushToast = useUIStore((s) => s.pushToast)

  const importRef = useRef<HTMLInputElement>(null)
  const [importFile, setImportFile] = useState<File | null>(null)
  const [importPreview, setImportPreview] = useState<ImportPackResponse | null>(null)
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
    for (const w of works) {
      exports += w.export_count || 0
      sales += w.sales_count || 0
      revenueCents += w.revenue_cents || 0
    }
    return { exports, sales, revenueCents }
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

  return (
    <div data-testid="monetize-page" className="flex h-full min-h-0 flex-col bg-[var(--bg-canvas)]">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--line)] px-5 py-3">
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

      {/* Metrics Strip */}
      <div className="grid grid-cols-2 divide-x divide-[var(--line)] border-b border-[var(--line)] bg-[var(--bg-surface)] sm:grid-cols-4">
        {[
          [t('monetize.publishedPacks'), String(works.length)],
          [t('monetize.totalExports'), String(totals.exports)],
          [t('monetize.totalSales'), String(totals.sales)],
          [t('monetize.trackedRevenue'), formatMoney(totals.revenueCents, 'USD')],
        ].map(([label, val]) => (
          <div key={label} className="px-5 py-3">
            <div className="text-[10px] font-medium uppercase tracking-wider text-[var(--ink-3)]">{label}</div>
            <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-[var(--ink)]">{val}</div>
          </div>
        ))}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
        <div className="mb-3 flex items-center gap-1.5 text-[11px] text-[var(--ok)]">
          <ShieldCheck className="h-3.5 w-3.5" />
          <span>{t('monetize.privacyBadge')}</span>
        </div>

        {works.length === 0 ? (
          <div className="py-14 text-center text-xs text-[var(--ink-3)]">{t('monetize.empty')}</div>
        ) : (
          <div className="divide-y divide-[var(--line)] rounded-[6px] border border-[var(--line)] bg-[var(--bg-surface)]">
            {works.map((prj) => (
              <div
                key={prj.id}
                data-testid={`monetize-row-${prj.id}`}
                className="flex flex-wrap items-center justify-between gap-4 px-4 py-3 text-xs"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="truncate font-semibold text-[var(--ink)]">{prj.title}</span>
                    <span className="rounded-[4px] border border-[var(--line)] bg-[var(--bg-rail)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--ink-2)]">
                      {t(`stage.${prj.stage}` as const)}
                    </span>
                  </div>
                  {prj.summary && <p className="mt-0.5 line-clamp-1 text-[11px] text-[var(--ink-2)]">{prj.summary}</p>}
                  <div className="mt-1 flex items-center gap-3 font-mono text-[10px] tabular-nums text-[var(--ink-3)]">
                    <span>{t('monetize.totalExports')}: {prj.export_count}</span>
                    <span>{t('monetize.sales')}: {prj.sales_count}</span>
                    <span className="text-[var(--star)]">
                      {t('monetize.revenue')}: {formatMoney(prj.revenue_cents, prj.currency)}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <CustomSelect
                    value={prj.license_tier}
                    disabled={daemonReadonly}
                    variant="compact"
                    className="w-28"
                    ariaLabel={`License for ${prj.title}`}
                    options={[
                      { value: 'private', label: t('monetize.licensePrivate') },
                      { value: 'free', label: t('monetize.licenseFree') },
                      { value: 'paid', label: t('monetize.licensePaid') },
                      { value: 'commercial', label: t('monetize.licenseCommercial') },
                    ]}
                    onChange={async (tier) => {
                      await updateProject(prj.id, { license_tier: tier as LicenseTier })
                      invalidate()
                    }}
                  />
                  <input
                    type="number"
                    min={0}
                    step={1}
                    disabled={daemonReadonly}
                    defaultValue={Math.round(prj.price_cents / 100)}
                    aria-label={`Price USD for ${prj.title}`}
                    onBlur={async (e) => {
                      const nextCents = Math.max(0, Math.round((Number(e.target.value) || 0) * 100))
                      if (nextCents !== prj.price_cents) {
                        await updateProject(prj.id, { price_cents: nextCents })
                        invalidate()
                      }
                    }}
                    className="h-7 w-16 rounded-[6px] border border-[var(--line)] bg-[var(--bg-canvas)] px-2 font-mono text-xs tabular-nums text-[var(--ink)] focus:border-[var(--line-strong)] focus:outline-none"
                  />
                  <Button size="xs" variant="primary" disabled={busyId === prj.id} onClick={() => void handleExport(prj)}>
                    <Download className="h-3 w-3" />
                    <span>{t('monetize.exportPack')}</span>
                  </Button>
                  <Button
                    size="xs"
                    variant="secondary"
                    onClick={async () => {
                      await host.copyText(buildShowcaseMarkdown(prj))
                      pushToast({ tone: 'success', title: t('monetize.showcaseCopied') })
                    }}
                  >
                    <Copy className="h-3 w-3" />
                    <span>{t('monetize.copyShowcase')}</span>
                  </Button>
                  <Button size="xs" variant="ghost" onClick={() => navigate(buildBuildUrl(prj.id))}>
                    <ExternalLink className="h-3 w-3" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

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
              assets: res.imported_assets ?? 0,
              projects: res.imported_projects ?? 0,
            }),
          })
        }}
      />
    </div>
  )
}
