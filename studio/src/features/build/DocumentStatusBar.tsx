import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { historyQueryKeys, getProjectBacklinks } from '../../api/endpoints/changes'
import { computeMarkdownStats, countsWords } from '../../components/markdown/markdownBlocks'
import { SlotHost } from '../../components/page/Slots'
import { useI18n } from '../../i18n'
import { documentLengthLabel, useDocsT } from '../../i18n/m18DocsCopy'
import { useM20EditorT } from '../../i18n/m20EditorCopy'

/**
 * What there is to know about the document, on one quiet line under its title: length, time to read, how far the list is
 * done. Links from elsewhere are only named when there are some. The length opens the outline, the links their panel.
 */
export function DocumentStatusBar({
  doc,
  projectId,
  linkedAssets,
  outlineOpen,
  onToggleOutline,
  backlinksOpen,
  onToggleBacklinks,
}: {
  doc: string
  projectId: string
  linkedAssets: number
  outlineOpen: boolean
  onToggleOutline: () => void
  backlinksOpen: boolean
  onToggleBacklinks: () => void
}) {
  const dt = useDocsT()
  const mt = useM20EditorT()
  const { locale } = useI18n()
  const [detailsOpen, setDetailsOpen] = useState(false)
  const detailsRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!detailsOpen) return
    const onPointerDown = (e: MouseEvent) => {
      if (!detailsRef.current?.contains(e.target as Node)) setDetailsOpen(false)
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDetailsOpen(false)
    }
    document.addEventListener('mousedown', onPointerDown)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [detailsOpen])

  const backlinksQuery = useQuery({
    queryKey: historyQueryKeys.backlinks(projectId),
    queryFn: ({ signal }) => getProjectBacklinks(projectId, signal),
    enabled: Boolean(projectId),
    staleTime: 30_000,
    retry: false,
  })
  const backlinks = backlinksQuery.data?.total ?? backlinksQuery.data?.items.length ?? 0
  const backlinkLabel = backlinksQuery.isError
    ? dt('statusBacklinksUnavailable')
    : backlinks === 1
      ? dt('statusBacklinkSingular')
      : dt('statusBacklinks', { count: backlinks })
  const stats = computeMarkdownStats(doc)
  const unitLabel = documentLengthLabel(locale, stats.totalUnits, countsWords(stats, locale === 'zh-CN'))

  return (
    <div className="weft-doc-column">
      <div data-testid="md-status-bar" className="weft-doc-facts">
        <button type="button" data-testid="md-status-chars" aria-pressed={outlineOpen} title={dt('statusToggleOutline')} onClick={onToggleOutline}>{unitLabel}</button>
        <span ref={detailsRef}>
          <button type="button" data-testid="md-status-read-time" aria-expanded={detailsOpen} onClick={() => setDetailsOpen((v) => !v)}>
            {dt('statusReadTime', { min: stats.readingMinutes })}
          </button>
          {detailsOpen && (
            <dl role="dialog" aria-label={mt('stats.detailsTitle')} data-testid="md-status-details-popover" className="weft-popover absolute top-8 left-0 z-30 w-56 space-y-1.5 rounded-[var(--radius-card)] p-4 text-[var(--ink-2)]">
              {[
                [mt('stats.cjkChars'), stats.cjkChars.toLocaleString()],
                [mt('stats.englishWords'), stats.words.toLocaleString()],
                [mt('stats.lines'), (doc === '' ? 0 : doc.replace(/\r\n/g, '\n').split('\n').length).toLocaleString()],
                [mt('stats.tasks'), `${stats.tasksDone}/${stats.tasksTotal}`],
                [mt('stats.readingTime'), mt('stats.minutes', { count: stats.readingMinutes })],
              ].map(([name, value]) => (
                <div key={name} className="flex justify-between gap-3"><dt>{name}</dt><dd className="text-[var(--ink)] tabular-nums">{value}</dd></div>
              ))}
            </dl>
          )}
        </span>
        {stats.tasksTotal > 0 && (
          <span data-testid="md-status-tasks" title={mt('stats.tasks')}>{mt('outline.tasksProgress', { done: stats.tasksDone, total: stats.tasksTotal })}</span>
        )}
        {linkedAssets > 0 && (
          <div data-testid="md-status-linked">
            <SlotHost name="document-links" />
            <span className="weft-slot-rest">{dt('statusLinkedAssets', { count: linkedAssets })}</span>
          </div>
        )}
        {(backlinks > 0 || backlinksQuery.isError) && (
          <button type="button" data-testid="md-status-backlinks" aria-pressed={backlinksOpen} title={backlinksQuery.isError ? dt('statusBacklinksUnavailable') : dt('statusToggleBacklinks')}
            onClick={() => { if (backlinksQuery.isError) void backlinksQuery.refetch(); onToggleBacklinks() }}>
            {backlinkLabel}
          </button>
        )}
      </div>
    </div>
  )
}
