import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { AlertTriangle, Check, Copy, Download, Loader2 } from 'lucide-react'
import { compileDramaExport } from '../../api/endpoints/drama'
import type { CompileExportTarget } from '../../api/types.gen'
import { CreativeIcon, CreativeIconBadge } from '../../components/icons/CreativeIcon'
import { WeftMarkdown } from '../../components/markdown/WeftMarkdown'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { Modal } from '../../components/ui/Modal'
import { host } from '../../host'
import { useI18n } from '../../i18n'
import { useUIStore } from '../../state/ui'
import { EXPORT_TARGETS } from './dramaConstants'

const EMPTY_ITEM_IDS: string[] = []

interface MultiModelExportModalProps {
  open: boolean
  projectId: string
  projectTitle?: string
  itemIds?: string[]
  onClose: () => void
}

export function MultiModelExportModal({
  open,
  projectId,
  projectTitle,
  itemIds,
  onClose,
}: MultiModelExportModalProps) {
  const { locale, t } = useI18n()
  const isZh = locale === 'zh-CN'
  const pushToast = useUIStore((s) => s.pushToast)

  const [target, setTarget] = useState<CompileExportTarget>('eikona_scaena')
  const [copied, setCopied] = useState(false)

  const effectiveItemIds = itemIds && itemIds.length > 0 ? itemIds : EMPTY_ITEM_IDS

  const compileQuery = useQuery({
    queryKey: ['dramaCompileExport', projectId, target, effectiveItemIds],
    queryFn: ({ signal }) =>
      compileDramaExport(projectId, { target, item_ids: effectiveItemIds }, signal),
    enabled: open && Boolean(projectId),
    staleTime: 0,
  })

  const result = compileQuery.data ?? null
  const loading = compileQuery.isLoading || compileQuery.isFetching
  const error = compileQuery.isError
    ? compileQuery.error instanceof Error
      ? compileQuery.error.message
      : String(compileQuery.error)
    : null

  const activeSpec = EXPORT_TARGETS.find((spec) => spec.id === target) ?? EXPORT_TARGETS[0]

  const handleCopyAll = async () => {
    if (!result?.content) return
    await host.copyText(result.content)
    setCopied(true)
    setTimeout(() => setCopied(false), 1600)
    pushToast({ tone: 'success', title: t('drama.exportCopied'), description: result.filename })
  }

  const handleDownload = () => {
    if (!result?.content) return
    const mime =
      result.format === 'json'
        ? 'application/json;charset=utf-8'
        : result.format === 'csv'
          ? 'text/csv;charset=utf-8'
          : result.format === 'markdown'
            ? 'text/markdown;charset=utf-8'
            : 'text/plain;charset=utf-8'
    const blob = new Blob([result.content], { type: mime })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = result.filename || `drama-${target}.txt`
    document.body.appendChild(link)
    link.click()
    link.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
    pushToast({ tone: 'success', title: t('drama.exportDownloaded'), description: link.download })
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      widthClass="max-w-4xl"
      title={t('drama.exportModalTitle')}
      subtitle={
        projectTitle
          ? `${projectTitle} · ${t('drama.exportModalSubtitle')}`
          : t('drama.exportModalSubtitle')
      }
    >
      <div data-testid="multi-model-export-modal" className="space-y-4 text-xs">
        {/* 7 Target Engine Icon Tabs */}
        <div
          role="tablist"
          aria-label={t('drama.exportTargetsAria')}
          className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7"
        >
          {EXPORT_TARGETS.map((spec) => {
            const active = spec.id === target
            return (
              <button
                key={spec.id}
                type="button"
                role="tab"
                aria-selected={active}
                data-testid={`export-tab-${spec.id}`}
                onClick={() => setTarget(spec.id)}
                className={`flex flex-col items-center gap-1.5 rounded-2xl px-2.5 py-2.5 text-center transition-all cursor-pointer ${
                  active
                    ? 'bg-[var(--accent)] text-[var(--accent-fg)] shadow-sm'
                    : 'bg-[var(--bg-well)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                }`}
              >
                {active ? (
                  <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-[var(--accent-fg)]/12 text-[var(--accent-fg)]">
                    <CreativeIcon name={spec.icon} className="h-3.5 w-3.5" />
                  </span>
                ) : (
                  <CreativeIconBadge icon={spec.icon} accent={spec.accent} size="xs" />
                )}
                <span className="line-clamp-1 text-[11px] font-medium">
                  {isZh ? spec.labelZh : spec.labelEn}
                </span>
                <span
                  className={`font-mono text-[9px] uppercase ${
                    active ? 'opacity-75' : 'text-[var(--text-muted)]'
                  }`}
                >
                  {spec.formatHint}
                </span>
              </button>
            )
          })}
        </div>

        {/* Active Target Info + Actions */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[var(--bg-well)] px-4 py-3">
          <div className="min-w-0 flex-1 space-y-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-[var(--text-primary)]">
                {isZh ? activeSpec.labelZh : activeSpec.labelEn}
              </span>
              {result && (
                <>
                  <Badge tone="emerald" className="font-mono">
                    {result.format.toUpperCase()}
                  </Badge>
                  <Badge tone="neutral">
                    {t('drama.exportItemCount', { count: result.item_count })}
                  </Badge>
                  <span className="truncate font-mono text-[11px] text-[var(--text-muted)]">
                    {result.filename}
                  </span>
                </>
              )}
            </div>
            <p className="text-[11px] text-[var(--text-secondary)]">
              {isZh ? activeSpec.descZh : activeSpec.descEn}
            </p>
          </div>

          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              disabled={!result?.content || loading}
              data-testid="export-copy-btn"
              onClick={() => void handleCopyAll()}
            >
              {copied ? (
                <Check className="h-3.5 w-3.5 text-[var(--emerald)]" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              <span>{copied ? t('designer.copied') : t('drama.copyAll')}</span>
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={!result?.content || loading}
              data-testid="export-download-btn"
              onClick={handleDownload}
            >
              <Download className="h-3.5 w-3.5" />
              <span>{t('drama.downloadFile')}</span>
            </Button>
          </div>
        </div>

        {/* Warnings */}
        {result?.warnings && result.warnings.length > 0 && (
          <div className="space-y-1 rounded-2xl bg-[var(--amber-bg)] px-4 py-3 text-[11px] text-[var(--amber)]">
            {result.warnings.map((w, idx) => (
              <div key={idx} className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>{w}</span>
              </div>
            ))}
          </div>
        )}

        {/* Preview Output */}
        <div className="relative overflow-hidden rounded-2xl bg-[var(--bg-canvas)] ring-1 ring-[var(--border-hairline)]">
          {loading ? (
            <div className="flex h-72 items-center justify-center gap-2 text-[var(--text-muted)]">
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>{t('drama.exportCompiling')}</span>
            </div>
          ) : error ? (
            <div className="flex h-72 items-center justify-center p-6 text-center text-[var(--danger)]">
              {error}
            </div>
          ) : result?.format === 'markdown' ? (
            <div className="max-h-[420px] min-h-[260px] overflow-auto p-5">
              <WeftMarkdown
                testId="export-preview-content"
                content={result.content}
                showToolbar
                compact
              />
            </div>
          ) : (
            <pre
              data-testid="export-preview-content"
              className="max-h-[420px] min-h-[260px] overflow-auto p-5 font-mono text-[12px] leading-relaxed text-[var(--text-primary)] whitespace-pre-wrap break-words"
            >
              {result?.content || ''}
            </pre>
          )}
        </div>
      </div>
    </Modal>
  )
}
