import { useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { auditShare, createShareCode, createShareSeries, exportShare, listShareCodes, listShareSeries, type ShareExportVisibility } from '../../api/endpoints/shareExports'
import { formatActionError } from '../../api/errorMessage'
import { subscribeShareProgressSSE } from '../../api/sse'
import type { CreatorProjectDTO } from '../../api/types.gen'
import { useI18n } from '../../i18n'
import { useUIStore } from '../../state/ui'
import { shareKeys } from './shareWords'
import { useShareSession } from './useShareSession'

export interface ExportedShare {
  seriesId: string
  fileName: string
  version: string
  visibility: ShareExportVisibility
  bytes: number
  sha256: string
  /** Only when this export made a code: it is shown this once. */
  accessCode?: string
}

/** Checks a work for one audience and writes its next version. */
export function useShareExport(project: CreatorProjectDTO, visibility: ShareExportVisibility) {
  const { t, locale } = useI18n()
  const qc = useQueryClient()
  const remember = useShareSession((s) => s.remember)
  const pushToast = useUIStore((s) => s.pushToast)
  const history = useQuery({ queryKey: shareKeys.series, queryFn: listShareSeries })
  const audit = useQuery({ queryKey: shareKeys.audit(project.id, visibility), queryFn: () => auditShare(project.id, visibility) })
  const [busy, setBusy] = useState(false)
  const [phase, setPhase] = useState('')
  const [error, setError] = useState<unknown>(null)
  const [result, setResult] = useState<ExportedShare | null>(null)

  useEffect(() => subscribeShareProgressSSE((event) => { if (event.operation === 'export') setPhase(event.phase ?? '') }), [])
  // Somebody may close the sheet while it is at work. What they cannot see there is said in a toast.
  const gone = useRef(false)
  useEffect(() => { gone.current = false; return () => { gone.current = true } }, [])

  const reset = () => { setResult(null); setError(null) }

  async function run() {
    if (busy) return
    setBusy(true)
    setPhase('')
    setError(null)
    try {
      const same = (item: { source_id: string; visibility: string }) => item.source_id === project.id && item.visibility === visibility
      let existing = history.data?.items?.find(same)
      if (visibility === 'sealed' && !existing) {
        try { existing = (await listShareSeries()).items?.find(same) } catch { /* the export makes a series when the ledger cannot be read */ }
      }
      let seriesId: string | undefined = existing?.id
      let accessCode = ''
      if (visibility === 'sealed') {
        if (!seriesId) seriesId = (await createShareSeries(project.id, project.title, visibility)).id
        const codes = (await listShareCodes(seriesId)).items ?? []
        if (!codes.some((code) => !code.revoked_at)) {
          const created = await createShareCode(seriesId)
          accessCode = created.code
          remember(created.id, created.code)
        }
      }
      const done = await exportShare(project, visibility, 'bilingual', seriesId)
      try { await history.refetch() } catch { /* the last list stays */ }
      const now = done.series_id || seriesId || ''
      if (now) {
        void qc.invalidateQueries({ queryKey: shareKeys.codes(now) })
        void qc.invalidateQueries({ queryKey: shareKeys.versions(now) })
      }
      const version = done.version ? `v${done.version}` : 'v1'
      if (gone.current && accessCode) pushToast({ tone: 'info', title: locale === 'zh-CN' ? '导出好了，访问码在「发出去的」里' : 'Exported. The code is under “Sent”' })
      setResult({ seriesId: now, fileName: `${project.slug || project.id}-share-${version}.weftpack`, version, visibility, bytes: done.bytes, sha256: done.sha256, accessCode: accessCode || undefined })
    } catch (err) {
      if (gone.current) pushToast({ tone: 'error', ...formatActionError(err, t('common.actionFailed')) })
      setError(err)
    } finally {
      setBusy(false)
    }
  }

  return { audit, busy, phase, error, result, run, reset }
}
