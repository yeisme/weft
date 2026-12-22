import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ListChecks, ListTree, Link2 } from 'lucide-react'
import { historyQueryKeys, getProjectBacklinks } from '../../api/endpoints/changes'
import { computeMarkdownStats } from '../../components/markdown/markdownBlocks'
import { useDocsT } from '../../i18n/m18DocsCopy'
import { useM20EditorT } from '../../i18n/m20EditorCopy'
import type { SaveState } from './useProjectDraft'

/**
 * #31 Document status micro-bar. Every segment is a button: "chars" toggles the outline rail,
 * "backlinks" toggles the backlinks panel. Anchored as a quiet integrated metadata row directly
 * beneath the document header inside the reading measure, so it never collides with the centered
 * `FloatingAgentBar` or obscures bottom lines of the document at any viewport width.
 */
export function DocumentStatusBar({
  doc,
  projectId,
  linkedAssets,
  saveState,
  outlineOpen,
  onToggleOutline,
  backlinksOpen,
  onToggleBacklinks,
}: {
  doc: string
  projectId: string
  linkedAssets: number
  saveState: SaveState
  outlineOpen: boolean
  onToggleOutline: () => void
  backlinksOpen: boolean
  onToggleBacklinks: () => void
}) {
  const dt = useDocsT()
  const mt = useM20EditorT()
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
  const unitLabel = dt('statusChars', { count: stats.totalUnits.toLocaleString() })
  const saveLabel = saveState === 'saving' ? dt('statusSaving') : saveState === 'dirty' ? dt('statusUnsaved') : dt('statusSaved')
  const dotClass = saveState === 'dirty' ? 'bg-[var(--star)]' : saveState === 'saving' ? 'bg-[var(--signal)] animate-pulse' : 'bg-[var(--ok)]'

  // Phones get generous tap height; desktop keeps a quiet 22px editorial metadata strip.
  const seg = 'inline-flex h-5 items-center gap-1 rounded-[var(--radius-chip)] px-1.5 text-[11px] text-[var(--ink-3)] tabular-nums transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer max-md:h-9 max-md:min-w-9 max-md:justify-center'

  return (
    <div className="weft-doc-measure mx-auto w-full max-w-[820px] shrink-0 px-6">
      <div
        data-testid="md-status-bar"
        data-save-state={saveState}
        className="flex w-full flex-wrap items-center gap-x-1 gap-y-1 border-b border-[var(--line)]/80 py-1.5 text-[11px]"
      >
      <button type="button" data-testid="md-status-chars" aria-pressed={outlineOpen} title={dt('statusToggleOutline')} onClick={onToggleOutline} className={`${seg} shrink-0`}>
        <ListTree className="h-3 w-3" />
        <span>{unitLabel}</span>
      </button>
      <span aria-hidden="true" className="text-[var(--line-strong)]">·</span>
      <div ref={detailsRef} className="relative hidden sm:inline-flex">
        <button
          type="button"
          data-testid="md-status-read-time"
          aria-expanded={detailsOpen}
          onClick={() => setDetailsOpen((v) => !v)}
          className={seg}
        >
          {dt('statusReadTime', { min: stats.readingMinutes })}
        </button>
        {detailsOpen && (
          <div
            role="dialog"
            aria-label={mt('stats.detailsTitle')}
            data-testid="md-status-details-popover"
            className="weft-glass-float absolute top-7 left-0 z-30 w-52 rounded-[10px] border border-[var(--line-strong)] p-2.5 shadow-[var(--shadow-float)]"
          >
            <div className="mb-1.5 border-b border-[var(--line)] pb-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-3)]">
              {mt('stats.detailsTitle')}
            </div>
            <dl className="space-y-1 text-[11px] text-[var(--ink-2)]">
              <div className="flex justify-between gap-2">
                <dt className="text-[var(--ink-3)]">{mt('stats.cjkChars')}</dt>
                <dd className="font-mono tabular-nums text-[var(--ink)]">{stats.cjkChars.toLocaleString()}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-[var(--ink-3)]">{mt('stats.englishWords')}</dt>
                <dd className="font-mono tabular-nums text-[var(--ink)]">{stats.words.toLocaleString()}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-[var(--ink-3)]">{mt('stats.lines')}</dt>
                <dd className="font-mono tabular-nums text-[var(--ink)]">
                  {(doc === '' ? 0 : doc.replace(/\r\n/g, '\n').split('\n').length).toLocaleString()}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-[var(--ink-3)]">{mt('stats.tasks')}</dt>
                <dd className="font-mono tabular-nums text-[var(--ink)]">
                  {stats.tasksDone}/{stats.tasksTotal}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-[var(--ink-3)]">{mt('stats.readingTime')}</dt>
                <dd className="font-mono tabular-nums text-[var(--ink)]">
                  {mt('stats.minutes', { count: stats.readingMinutes })}
                </dd>
              </div>
            </dl>
          </div>
        )}
      </div>
      <span aria-hidden="true" className="hidden text-[var(--line-strong)] sm:inline">·</span>
      {/* Live parity: checklist progress is visible without opening the details popover or Preview. */}
      {stats.tasksTotal > 0 && (
        <>
          <span data-testid="md-status-tasks" aria-label={mt('stats.tasks')} title={mt('stats.tasks')} className="inline-flex shrink-0 items-center gap-1 px-1 text-[11px] text-[var(--ink-3)] tabular-nums">
            <ListChecks className="h-3 w-3" />
            <span>{mt('outline.tasksProgress', { done: stats.tasksDone, total: stats.tasksTotal })}</span>
          </span>
          <span aria-hidden="true" className="text-[var(--line-strong)]">·</span>
        </>
      )}
      <span data-testid="md-status-linked" className="px-1 text-[11px] text-[var(--ink-3)] tabular-nums">
        {dt('statusLinkedAssets', { count: linkedAssets })}
      </span>
      <span aria-hidden="true" className="text-[var(--line-strong)]">·</span>
      <button
        type="button"
        data-testid="md-status-backlinks"
        aria-pressed={backlinksOpen}
        title={backlinksQuery.isError ? dt('statusBacklinksUnavailable') : dt('statusToggleBacklinks')}
        onClick={() => {
          if (backlinksQuery.isError) void backlinksQuery.refetch()
          onToggleBacklinks()
        }}
        className={seg}
      >
        <Link2 className="h-3 w-3" />
        <span>{backlinkLabel}</span>
      </button>
      <span aria-hidden="true" className="text-[var(--line-strong)]">·</span>
      <span data-testid="md-status-save" className="ml-auto inline-flex shrink-0 items-center gap-1 whitespace-nowrap px-1 text-[11px] text-[var(--ink-3)]">
        <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${dotClass}`} />
        {saveLabel}
      </span>
      </div>
    </div>
  )
}
