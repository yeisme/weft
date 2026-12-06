import { useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Loader2,
  Package,
  Upload,
} from 'lucide-react'
import {
  exportDramaPackBlob,
  importPackFile,
  listDramaProjects,
} from '../../api/endpoints/drama'
import type { ImportPackResponse } from '../../api/types.gen'
import { CreativeIconBadge } from '../../components/icons/CreativeIcon'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { getGenreLabel } from '../drama/dramaConstants'

interface PackHubPanelProps {
  writeDisabled: boolean
}

export function PackHubPanel({ writeDisabled }: PackHubPanelProps) {
  const { locale, t } = useI18n()
  const isZh = locale === 'zh-CN'
  const qc = useQueryClient()
  const pushToast = useUIStore((s) => s.pushToast)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const [dryRunResult, setDryRunResult] = useState<ImportPackResponse | null>(null)
  const [importedResult, setImportedResult] = useState<ImportPackResponse | null>(null)
  const [busy, setBusy] = useState(false)
  const [exportingId, setExportingId] = useState<string | null>(null)
  const [dragging, setDragging] = useState(false)
  const [error, setError] = useState('')

  const projectsQuery = useQuery({
    queryKey: queryKeys.dramaProjects,
    queryFn: ({ signal }) => listDramaProjects(signal),
  })
  const projects = projectsQuery.data?.items ?? []

  const runDryRun = async (file: File) => {
    setSelectedFile(file)
    setImportedResult(null)
    setDryRunResult(null)
    setError('')
    setBusy(true)
    try {
      const res = await importPackFile(file, true)
      setDryRunResult(res)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  const confirmImport = async () => {
    if (!selectedFile || busy || writeDisabled) return
    setBusy(true)
    setError('')
    try {
      const res = await importPackFile(selectedFile, false)
      setImportedResult(res)
      void qc.invalidateQueries({ queryKey: queryKeys.dramaProjects })
      void qc.invalidateQueries({ queryKey: queryKeys.vaultAssetsAll })
      void qc.invalidateQueries({ queryKey: queryKeys.vaultCollectionsAll })
      pushToast({ tone: 'success', title: t('templates.packImportSuccess') })
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  const handleExportProject = async (projectId: string, title: string) => {
    if (writeDisabled || exportingId) return
    setExportingId(projectId)
    try {
      const { blob, filename } = await exportDramaPackBlob(projectId, { name: title })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = filename
      document.body.appendChild(a)
      a.click()
      a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
      pushToast({ tone: 'success', title: t('drama.packExportedToast'), description: filename })
    } catch (err) {
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
    } finally {
      setExportingId(null)
    }
  }

  return (
    <div data-testid="pack-hub-panel" className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      {/* Left: .weftpack Importer with Dry-Run Preview */}
      <section className="weft-card space-y-5 rounded-3xl p-6 lg:col-span-7">
        <div className="flex items-center gap-3">
          <CreativeIconBadge icon="package" accent="teal" size="md" />
          <div>
            <h2 className="text-base font-semibold text-[var(--text-primary)]">
              {t('templates.packImportTitle')}
            </h2>
            <p className="text-xs text-[var(--text-secondary)]">
              {t('templates.packImportDesc')}
            </p>
          </div>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept=".weftpack,.zip,application/zip"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0]
            e.target.value = ''
            if (file) void runDryRun(file)
          }}
        />

        <div
          onDragOver={(e) => {
            e.preventDefault()
            setDragging(true)
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault()
            setDragging(false)
            const file = e.dataTransfer.files?.[0]
            if (file && !writeDisabled) void runDryRun(file)
          }}
          onClick={() => {
            if (!writeDisabled) fileInputRef.current?.click()
          }}
          className={`flex flex-col items-center justify-center gap-2.5 rounded-2xl border border-dashed px-6 py-10 text-center transition-colors cursor-pointer ${
            dragging
              ? 'border-[var(--accent)] bg-[var(--bg-hover)]/60'
              : 'border-[var(--border-strong)] bg-[var(--bg-well)] hover:bg-[var(--bg-hover)]/50'
          }`}
        >
          {busy ? (
            <Loader2 className="h-7 w-7 animate-spin text-[var(--amber)]" />
          ) : (
            <Upload className="h-7 w-7 text-[var(--text-secondary)]" />
          )}
          <div className="text-xs font-medium text-[var(--text-primary)]">
            {selectedFile ? selectedFile.name : t('templates.packDropPrompt')}
          </div>
          <p className="text-[11px] text-[var(--text-muted)]">
            {t('templates.packDropSub')}
          </p>
        </div>

        {error && (
          <div className="rounded-2xl bg-[var(--danger-bg)] px-4 py-3 text-xs text-[var(--danger)]">
            {error}
          </div>
        )}

        {dryRunResult && (
          <div
            data-testid="pack-dry-run-summary"
            className="space-y-4 rounded-2xl bg-[var(--bg-well)] p-4 text-xs"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-semibold text-[var(--text-primary)]">
                <CheckCircle2 className="h-4 w-4 text-[var(--emerald)]" />
                <span>
                  {importedResult ? t('templates.packImportDone') : t('templates.packDryRunReady')}
                </span>
              </div>
              <Badge tone="neutral" className="font-mono">
                {dryRunResult.schema}
              </Badge>
            </div>

            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
              {[
                { label: isZh ? '剧集项目' : 'Projects', val: dryRunResult.imported_projects },
                { label: isZh ? '阶段卡片' : 'Stage Cards', val: dryRunResult.imported_items },
                { label: isZh ? '新增资产' : 'New Assets', val: dryRunResult.imported_assets },
                { label: isZh ? '去重复用' : 'Deduped', val: dryRunResult.deduplicated_assets },
                { label: isZh ? '角色套件' : 'Kits', val: dryRunResult.imported_collections },
              ].map((stat) => (
                <div key={stat.label} className="rounded-xl bg-[var(--bg-panel)] p-2.5 text-center">
                  <div className="text-lg font-semibold tabular-nums text-[var(--text-primary)]">
                    {stat.val}
                  </div>
                  <div className="text-[10px] text-[var(--text-muted)]">{stat.label}</div>
                </div>
              ))}
            </div>

            {dryRunResult.issues && dryRunResult.issues.length > 0 && (
              <div className="space-y-1 rounded-xl bg-[var(--amber-bg)] p-3 text-[11px] text-[var(--amber)]">
                {dryRunResult.issues.map((iss, i) => (
                  <div key={i} className="flex items-start gap-1.5">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span>{iss}</span>
                  </div>
                ))}
              </div>
            )}

            {!importedResult && (
              <div className="flex justify-end gap-2">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setSelectedFile(null)
                    setDryRunResult(null)
                  }}
                >
                  {t('library.cancel')}
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  disabled={writeDisabled || busy}
                  data-testid="pack-confirm-import-btn"
                  onClick={() => void confirmImport()}
                >
                  <Package className="h-3.5 w-3.5" />
                  <span>{t('templates.packConfirmImport')}</span>
                </Button>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Right: Quick Export Drama Projects as .weftpack */}
      <section className="weft-card space-y-4 rounded-3xl p-6 lg:col-span-5">
        <div className="flex items-center gap-3">
          <CreativeIconBadge icon="clapperboard" accent="amber" size="md" />
          <div>
            <h2 className="text-base font-semibold text-[var(--text-primary)]">
              {t('templates.packExportTitle')}
            </h2>
            <p className="text-xs text-[var(--text-secondary)]">
              {t('templates.packExportDesc')}
            </p>
          </div>
        </div>

        {projects.length === 0 ? (
          <div className="rounded-2xl bg-[var(--bg-well)] p-6 text-center text-xs text-[var(--text-muted)]">
            {t('templates.noDramaProjectHint')}
          </div>
        ) : (
          <div className="space-y-2.5">
            {projects.map((proj) => (
              <div
                key={proj.id}
                className="flex items-center justify-between gap-3 rounded-2xl bg-[var(--bg-well)] p-3.5"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <CreativeIconBadge
                    icon={proj.icon || 'clapperboard'}
                    accent={proj.accent_color || 'amber'}
                    size="sm"
                  />
                  <div className="min-w-0">
                    <div className="truncate text-xs font-semibold text-[var(--text-primary)]">
                      {proj.title}
                    </div>
                    <div className="text-[10px] text-[var(--text-muted)]">
                      {getGenreLabel(proj.genre, locale)}
                    </div>
                  </div>
                </div>

                <Button
                  variant="secondary"
                  size="xs"
                  disabled={writeDisabled || exportingId === proj.id}
                  onClick={() => void handleExportProject(proj.id, proj.title)}
                >
                  {exportingId === proj.id ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <Download className="h-3 w-3" />
                  )}
                  <span>.weftpack</span>
                </Button>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  )
}
