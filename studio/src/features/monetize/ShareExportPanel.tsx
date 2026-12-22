import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Check, Copy, Download, FileDown, Loader2, QrCode, ShieldCheck } from 'lucide-react'
import QRCode from 'qrcode'
import { formatActionError } from '../../api/errorMessage'
import type { CreatorProjectDTO, ImportPackResponse } from '../../api/types.gen'
import { importPack } from '../../api/endpoints/projects'
import { subscribeShareProgressSSE, type ShareProgressEventDTO } from '../../api/sse'
import { auditShare, createShareCode, createShareSeries, exportShare, listShareCodes, listShareSeries, listShareVersions, revokeShareCode, type ShareExportVisibility } from '../../api/endpoints/shareExports'
import { extractSharePack, fetchShareArchive, inspectShareTeaser, type ShareTeaser } from './shareViewer'
import { ImportPreviewModal } from './MonetizeModals'
import { buildShareRecipientLink, rebaseShareRecipientLink } from './shareLink'
import { Button } from '../../components/ui/Button'
import { CustomSelect } from '../../components/ui/CustomSelect'
import { Input } from '../../components/ui/Input'
import { SegmentedPill } from '../../components/ui/SegmentedPill'
import { useI18n } from '../../i18n'
import { useUIStore } from '../../state/ui'

interface ShareRecipientCode {
  id: string
  label: string
  created_at?: string
  revoked_at?: string
  link?: string
}

interface ExportedPackSummary {
  fileName: string
  version: string
  visibility: ShareExportVisibility
  bytes: number
  sha256: string
  accessCode?: string
}

function formatPackSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

export function buildShareCodesCsv(codes: readonly ShareRecipientCode[]): string {
  const escape = (value: string) => `"${value.replace(/"/g, '""')}"`
  return ['id,label,created_at,revoked_at', ...codes.map((code) => [code.id, code.label, code.created_at ?? '', code.revoked_at ?? ''].map(escape).join(','))].join('\n') + '\n'
}

export function ShareExportPanel({ projects, readOnly }: { projects: readonly CreatorProjectDTO[]; readOnly: boolean }) {
  const { t } = useI18n()
  const pushToast = useUIStore((s) => s.pushToast)
  const [projectId, setProjectId] = useState(projects[0]?.id ?? '')
  const [visibility, setVisibility] = useState<ShareExportVisibility>('unlisted')
  const [busy, setBusy] = useState(false)
  const [seriesId, setSeriesId] = useState('')
  const [codes, setCodes] = useState<ShareRecipientCode[]>([])
  const [siteUrl, setSiteUrl] = useState('')
  const [newCodeLabel, setNewCodeLabel] = useState('')
  const [codeBusy, setCodeBusy] = useState(false)
  const [revokingCodeId, setRevokingCodeId] = useState('')
  const [copiedCodeId, setCopiedCodeId] = useState('')
  const [qrCode, setQrCode] = useState<{ id: string; dataUrl: string } | null>(null)
  const [lastExport, setLastExport] = useState<ExportedPackSummary | null>(null)
  const [sealedFile, setSealedFile] = useState<File | null>(null)
  const [shareUrl, setShareUrl] = useState('')
  const [sealedCode, setSealedCode] = useState('')
  const [opening, setOpening] = useState(false)
  const [progress, setProgress] = useState<ShareProgressEventDTO | null>(null)
  const [openedPack, setOpenedPack] = useState<File | null>(null)
  const [shareTeaser, setShareTeaser] = useState<ShareTeaser | null>(null)
  const [importPreview, setImportPreview] = useState<ImportPackResponse | null>(null)

  const historyQuery = useQuery({ queryKey: ['shareSeries'], queryFn: listShareSeries })
  const seriesItems = historyQuery.data?.items ?? []
  const versionsQuery = useQuery({ queryKey: ['shareVersions', seriesId], queryFn: () => listShareVersions(seriesId), enabled: Boolean(seriesId) })
  const project = projects.find((item) => item.id === projectId) ?? projects[0]
  const auditQuery = useQuery({ queryKey: ['shareAudit', project?.id, visibility], queryFn: () => auditShare(project!.id, visibility), enabled: Boolean(project) })
  const visibilityLabel = (vis: ShareExportVisibility) =>
    vis === 'public' ? t('monetize.sharePublic') : vis === 'sealed' ? t('monetize.shareSealed') : t('monetize.shareUnlisted')
  const refreshHistory = async () => {
    try { await historyQuery.refetch() } catch { /* retain the last successful history */ }
  }
  const resetSelection = () => {
    setSeriesId('')
    setCodes([])
    setQrCode(null)
    setLastExport(null)
  }

  async function handleSelectSeries(id: string) {
    setSeriesId(id)
    try {
      const listed = (await listShareCodes(id)).items ?? []
      setCodes(listed.map((item) => ({ ...item, link: '' })))
    } catch (err) {
      setCodes([])
      pushToast({ tone: 'error', ...formatActionError(err, t('common.actionFailed')) })
    }
  }

  const handleSiteUrlChange = (nextSiteUrl: string) => {
    setSiteUrl(nextSiteUrl)
    setCodes((current) => current.map((code) => {
      if (!code.link) return code
      if (!nextSiteUrl.trim()) return { ...code, link: '' }
      const rebased = rebaseShareRecipientLink(nextSiteUrl, code.link)
      return rebased ? { ...code, link: rebased } : code
    }))
  }

  useEffect(() => subscribeShareProgressSSE((event) => {
    if (event.operation === 'export' || event.operation === 'import') setProgress(event)
  }), [])

  async function handleExport() {
    if (!project || busy || readOnly) return
    setBusy(true)
    try {
      let existingSeries = seriesItems.find((item) => item.source_id === project.id && item.visibility === visibility)
      const createdLinks = new Map<string, string>()
      if (visibility === 'sealed' && !existingSeries) {
        try {
          const latest = await listShareSeries()
          existingSeries = latest.items?.find((item) => item.source_id === project.id && item.visibility === visibility)
        } catch { /* export will create a series when the ledger is unavailable */ }
      }
      let activeSeriesId: string | undefined = existingSeries?.id
      let accessCode = ''
      if (visibility === 'sealed') {
        if (!activeSeriesId) {
          const series = await createShareSeries(project.id, project.title, visibility)
          activeSeriesId = series.id
        }
        const existingCodes = await listShareCodes(activeSeriesId)
        const activeCode = (existingCodes.items ?? []).find((code) => !code.revoked_at)
        if (!activeCode) {
          const created = await createShareCode(activeSeriesId)
          accessCode = created.code
          const link = buildShareRecipientLink(siteUrl, created.code)
          if (link) createdLinks.set(created.id, link)
          setCodes((current) => [...current.filter((item) => item.id !== created.id), { id: created.id, label: 'Primary recipient', link }])
        }
        setSeriesId(activeSeriesId)
      }
      const result = await exportShare(project, visibility, 'bilingual', activeSeriesId)
      setSeriesId(result.series_id || activeSeriesId || '')
      await refreshHistory()
      if (result.series_id || activeSeriesId) {
        const listed = (await listShareCodes(result.series_id || activeSeriesId!)).items ?? []
        setCodes((current) => listed.map((item) => ({ ...item, link: createdLinks.get(item.id) ?? current.find((known) => known.id === item.id)?.link })))
      }
      const versionLabel = result.version ? `v${result.version}` : 'v1'
      const fileName = `${project.slug || project.id}-share-${versionLabel}.weftpack`
      const shortSha = result.sha256 ? result.sha256.slice(0, 12) : ''
      const summaryLine = [fileName, formatPackSize(result.bytes), shortSha ? `SHA-256 ${shortSha}` : ''].filter(Boolean).join(' · ')
      setLastExport({ fileName, version: versionLabel, visibility, bytes: result.bytes, sha256: result.sha256, accessCode: accessCode || undefined })
      pushToast({
        tone: 'success',
        title: `${t('monetize.shareExported')} · ${versionLabel}${accessCode ? ` · ${accessCode}` : ''}`,
        description: summaryLine,
      })
    } catch (err) {
      pushToast({ tone: 'error', ...formatActionError(err, t('common.actionFailed')) })
    } finally { setBusy(false) }
  }

  async function handleOpenSealed() {
    if ((!sealedFile && !shareUrl.trim()) || opening) return
    setOpening(true)
    try {
      const source = sealedFile ?? await fetchShareArchive(shareUrl)
      setShareTeaser(await inspectShareTeaser(source))
      const pack = await extractSharePack(source, sealedCode)
      setOpenedPack(pack)
      setImportPreview(await importPack(pack, true))
    } catch (err) {
      pushToast({ tone: 'error', ...formatActionError(err, t('monetize.shareOpenFailed')) })
    } finally { setOpening(false) }
  }

  async function handleImportOpened() {
    if (!openedPack) return
    const res = await importPack(openedPack, false)
    setOpenedPack(null)
    setShareTeaser(null)
    setImportPreview(null)
    pushToast({
      tone: 'success',
      title: t('monetize.shareOpened'),
      description: t('monetize.importedToast', { assets: res.imported ?? 0, projects: res.projects_imported ?? 0 }),
    })
  }

  async function handleCreateCode() {
    if (!seriesId || codeBusy) return
    setCodeBusy(true)
    try {
      const created = await createShareCode(seriesId, newCodeLabel.trim() || undefined)
      if (!created.id || !created.code) throw new Error('Recipient code creation returned incomplete metadata')
      const link = buildShareRecipientLink(siteUrl, created.code)
      setCodes((current) => [...current, { id: created.id, label: created.label || newCodeLabel.trim() || t('monetize.shareDefaultRecipient'), link }])
      setNewCodeLabel('')
      pushToast({ tone: 'success', title: `${t('monetize.shareCodeCreated')} · ${created.code}` })
    } catch (err) {
      pushToast({ tone: 'error', ...formatActionError(err, t('common.actionFailed')) })
    } finally { setCodeBusy(false) }
  }

  async function handleRevokeCode(codeId: string) {
    if (!seriesId || revokingCodeId) return
    setRevokingCodeId(codeId)
    try {
      await revokeShareCode(seriesId, codeId)
      setCodes((await listShareCodes(seriesId)).items ?? [])
      setQrCode((current) => current?.id === codeId ? null : current)
    } catch (err) {
      pushToast({ tone: 'error', ...formatActionError(err, t('common.actionFailed')) })
    } finally { setRevokingCodeId('') }
  }

  async function handleShowQr(code: { id: string; link?: string }) {
    if (!code.link) return
    try {
      setQrCode({ id: code.id, dataUrl: await QRCode.toDataURL(code.link, { width: 168, margin: 1 }) })
    } catch (err) {
      pushToast({ tone: 'error', ...formatActionError(err, t('common.actionFailed')) })
    }
  }

  async function handleCopyCodeLink(code: ShareRecipientCode) {
    if (!code.link) return
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard API unavailable')
      await navigator.clipboard.writeText(code.link)
      setCopiedCodeId(code.id)
      window.setTimeout(() => setCopiedCodeId(''), 1200)
    } catch (err) {
      pushToast({ tone: 'error', ...formatActionError(err, t('common.actionFailed')) })
    }
  }

  function handleDownloadCodesCsv() {
    if (!codes.length) return
    const url = URL.createObjectURL(new Blob([buildShareCodesCsv(codes)], { type: 'text/csv;charset=utf-8' }))
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'weft-share-recipients.csv'
    document.body.appendChild(anchor)
    anchor.click()
    anchor.remove()
    URL.revokeObjectURL(url)
  }

  const auditError = auditQuery.isError ? formatActionError(auditQuery.error, t('common.actionFailed')) : null

  return (
    <section data-testid="share-export-panel" className="weft-card space-y-3 rounded-[16px] border border-[var(--line)] bg-[var(--bg-surface)] p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-[14px] font-semibold text-[var(--ink)]"><ShieldCheck className="h-4 w-4 text-[var(--signal)]" />{t('monetize.shareExportTitle')}</h2>
          <p className="mt-0.5 text-xs text-[var(--ink-2)]">{t('monetize.shareExportSubtitle')}</p>
        </div>
        <div className="flex items-center gap-2">
          {busy && progress?.operation === 'export' ? <span className="text-[11px] text-[var(--ink-2)]" role="status">{progress.phase}</span> : null}
          <Button size="sm" variant="primary" disabled={readOnly || busy || !project || auditQuery.data?.ready !== true} onClick={() => void handleExport()}>
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}{t('common.export')}
          </Button>
        </div>
      </div>

      <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_auto]">
        <CustomSelect value={project?.id ?? ''} onChange={(id) => { setProjectId(id); resetSelection() }} disabled={readOnly || busy} placeholder={t('monetize.shareProjectPlaceholder')} ariaLabel={t('monetize.shareProjectPlaceholder')} options={projects.map((item) => ({ value: item.id, label: item.title }))} />
        <SegmentedPill<ShareExportVisibility> value={visibility} onChange={(vis) => { setVisibility(vis); resetSelection() }} ariaLabel={t('monetize.shareVisibility')} options={[{ value: 'public', label: t('monetize.sharePublic') }, { value: 'unlisted', label: t('monetize.shareUnlisted') }, { value: 'sealed', label: t('monetize.shareSealed') }]} />
      </div>

      {auditError ? (
        <div data-testid="share-audit-error" role="alert" className="rounded-[var(--radius-control,10px)] border border-[var(--danger-border)] bg-[var(--danger-bg)] px-3 py-2 text-[11px] text-[var(--danger)]">{auditError.description ?? auditError.title}</div>
      ) : auditQuery.data ? (
        <div className={`rounded-[var(--radius-control,10px)] border px-3 py-2 text-[11px] ${auditQuery.data.ready ? 'border-[var(--line)] bg-[var(--bg-well)] text-[var(--ink-2)]' : 'border-[var(--star-border)] bg-[var(--star-bg)] text-[var(--star)]'}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>{auditQuery.data.ready ? t('monetize.shareAuditReady') : t('monetize.shareAuditBlocked')}</span>
            <span>{auditQuery.data.eligible_count ?? 0} · {Math.round((auditQuery.data.total_bytes ?? 0) / 1024)} KB</span>
          </div>
          {(auditQuery.data.warnings ?? []).length ? <ul className="mt-1 list-disc pl-4">{(auditQuery.data.warnings ?? []).slice(0, 2).map((warning) => <li key={warning}>{warning}</li>)}</ul> : null}
        </div>
      ) : null}

      {lastExport ? (
        <div data-testid="share-export-summary" role="status" className="space-y-1 rounded-[var(--radius-control,10px)] border border-[var(--ok-border)] bg-[var(--ok-bg)] px-3 py-2 text-[11px]">
          <div className="flex flex-wrap items-center justify-between gap-2 font-medium text-[var(--ok)]">
            <span className="inline-flex items-center gap-1.5"><Check className="h-3.5 w-3.5 shrink-0" /><span>{t('monetize.shareExported')} · {lastExport.version} · {visibilityLabel(lastExport.visibility)}</span></span>
            <span className="font-mono tabular-nums">{formatPackSize(lastExport.bytes)}</span>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[10px] text-[var(--ink-2)]">
            <span className="truncate text-[var(--ink)]">{lastExport.fileName}</span>
            {lastExport.sha256 ? <span>SHA-256 {lastExport.sha256.slice(0, 12)}</span> : null}
          </div>
          {lastExport.accessCode ? <div className="font-mono text-[10px] text-[var(--ink)]">{lastExport.accessCode}</div> : null}
        </div>
      ) : null}

      <div className="border-t border-[var(--line)] pt-3">
        <div className="mb-2 flex items-center justify-between text-[11px] font-medium text-[var(--ink-2)]">
          <span>{t('monetize.shareHistory')}</span>
          <button type="button" aria-label={t('common.refresh')} title={t('common.refresh')} className="cursor-pointer text-[var(--signal)] disabled:cursor-wait disabled:opacity-50" disabled={historyQuery.isFetching} onClick={() => void refreshHistory()}>↻</button>
        </div>
        {seriesItems.length ? (
          <ul className="space-y-1">
            {seriesItems.slice(0, 5).map((item) => (
              <li key={item.id}>
                <button type="button" className={`flex w-full items-center justify-between gap-2 rounded-[var(--radius-control-sm,8px)] px-2 py-1 text-left text-xs transition-colors hover:bg-[var(--bg-hover)] ${seriesId === item.id ? 'bg-[var(--bg-well)] font-medium' : ''}`} aria-pressed={seriesId === item.id} onClick={() => void handleSelectSeries(item.id)}>
                  <span className="truncate text-[var(--ink)]">{item.title}</span>
                  <span className="shrink-0 text-[var(--ink-3)]">{item.visibility} · v{item.latest_version}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : <p className="text-[11px] text-[var(--ink-3)]">—</p>}
        {versionsQuery.data?.items?.length ? (
          <ul className="mt-2 space-y-1 border-t border-[var(--line)] pt-2">
            {versionsQuery.data.items.slice(0, 5).map((version) => (
              <li key={version.version} className="flex items-center justify-between text-[11px] text-[var(--ink-3)]">
                <span>v{version.version}</span><span>{version.asset_count} · {Math.round(version.bytes / 1024)} KB</span>
              </li>
            ))}
          </ul>
        ) : null}
      </div>

      {seriesId ? (
        <div className="border-t border-[var(--line)] pt-3">
          <div className="mb-2 flex items-center justify-between gap-2 text-[11px] font-medium text-[var(--ink-2)]">
            <span>{t('monetize.shareRecipients')}</span>
            <Input size="sm" value={siteUrl} onChange={(event) => handleSiteUrlChange(event.target.value)} placeholder={t('monetize.shareSiteUrlPlaceholder')} aria-label={t('monetize.shareSiteUrl')} className="!w-[min(18rem,55%)]" />
          </div>
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <Input size="sm" value={newCodeLabel} onChange={(event) => setNewCodeLabel(event.target.value)} placeholder={t('monetize.shareRecipientLabelPlaceholder')} aria-label={t('monetize.shareRecipientLabel')} className="min-w-[12rem] flex-1" />
            <Button size="sm" variant="secondary" disabled={codeBusy || Boolean(revokingCodeId)} onClick={() => void handleCreateCode()}>
              {codeBusy ? <Loader2 className="h-3 w-3 animate-spin" /> : null}{t('monetize.shareAddRecipient')}
            </Button>
            {codes.length > 0 ? <Button size="sm" variant="ghost" onClick={handleDownloadCodesCsv}><FileDown className="h-3 w-3" />{t('monetize.shareDownloadCsv')}</Button> : null}
          </div>
          {codes.length > 0 ? (
            <ul className="space-y-1">
              {codes.map((code) => (
                <li key={code.id} className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="truncate text-[var(--ink)]">{code.label || code.id}</span>
                  {code.revoked_at ? <span className="text-[var(--ink-3)]">{t('monetize.shareRevoked')}</span> : (
                    <span className="flex items-center gap-1">
                      {code.link ? (
                        <>
                          <Button size="xs" variant="ghost" onClick={() => void handleCopyCodeLink(code)}>
                            {copiedCodeId === code.id ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}{copiedCodeId === code.id ? t('common.copied') : t('common.copy')}
                          </Button>
                          <Button size="xs" variant="ghost" onClick={() => void handleShowQr(code)}><QrCode className="h-3 w-3" />{t('monetize.shareQr')}</Button>
                        </>
                      ) : null}
                      <Button size="xs" variant="ghost" disabled={Boolean(revokingCodeId)} onClick={() => void handleRevokeCode(code.id)}>
                        {revokingCodeId === code.id ? <Loader2 className="h-3 w-3 animate-spin" /> : null}{t('monetize.shareRevoke')}
                      </Button>
                    </span>
                  )}
                  {qrCode?.id === code.id ? <img src={qrCode.dataUrl} alt={t('monetize.shareQrAlt')} className="h-24 w-24 rounded-[6px] border border-[var(--line)] bg-white p-1" /> : null}
                </li>
              ))}
            </ul>
          ) : <p className="text-[11px] text-[var(--ink-3)]">—</p>}
        </div>
      ) : null}

      <div className="border-t border-[var(--line)] pt-3">
        <div className="mb-2 text-[11px] font-medium text-[var(--ink-2)]">{t('monetize.shareOpenTitle')}</div>
        <div className="flex flex-wrap items-center gap-2">
          <input type="file" accept=".weftpack,.zip" onChange={(event) => { setSealedFile(event.target.files?.[0] ?? null); setShareUrl(''); setShareTeaser(null) }} disabled={opening} className="max-w-full text-xs text-[var(--ink-2)]" />
          <Input value={shareUrl} onChange={(event) => { setShareUrl(event.target.value); if (event.target.value) { setSealedFile(null); setShareTeaser(null) } }} placeholder={t('monetize.shareUrlPlaceholder')} aria-label={t('monetize.shareUrl')} disabled={opening} className="min-w-[14rem] flex-1" />
          <Input mono value={sealedCode} onChange={(event) => setSealedCode(event.target.value)} placeholder={t('monetize.shareCodePlaceholder')} disabled={opening} className="min-w-[12rem] flex-1" />
          <Button size="md" variant="secondary" disabled={(!sealedFile && !shareUrl.trim()) || opening} onClick={() => void handleOpenSealed()}>
            {opening ? <Loader2 className="h-3 w-3 animate-spin" /> : <ShieldCheck className="h-3 w-3" />}{t('monetize.shareOpen')}
          </Button>
        </div>
        {shareTeaser ? (
          <div className="mt-2 rounded-[var(--radius-control,10px)] border border-[var(--line)] bg-[var(--bg-well)] px-3 py-2 text-[11px] text-[var(--ink-2)]">
            <div className="flex items-center justify-between gap-2"><strong className="truncate text-[var(--ink)]">{shareTeaser.title || t('monetize.shareUntitled')}</strong><span>{shareTeaser.visibility || '—'}</span></div>
            {shareTeaser.summary ? <p className="mt-1 line-clamp-2">{shareTeaser.summary}</p> : null}
          </div>
        ) : null}
      </div>

      {opening && progress?.operation === 'import' ? <p className="text-[11px] text-[var(--ink-2)]" role="status">{progress.phase}</p> : null}
      <ImportPreviewModal preview={importPreview} onClose={() => { setImportPreview(null); setOpenedPack(null); setShareTeaser(null) }} onConfirm={handleImportOpened} onError={(err) => pushToast({ tone: 'error', ...formatActionError(err, t('common.actionFailed')) })} />
    </section>
  )
}
