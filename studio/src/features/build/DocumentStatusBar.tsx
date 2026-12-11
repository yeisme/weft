import { useQuery } from '@tanstack/react-query'
import { ListTree, Link2 } from 'lucide-react'
import { historyQueryKeys, getProjectBacklinks } from '../../api/endpoints/changes'
import { computeMarkdownStats } from '../../components/markdown/markdownBlocks'
import { useDocsT } from '../../i18n/m18DocsCopy'
import { useUIStore } from '../../state/ui'
import type { SaveState } from './useProjectDraft'

/**
 * #31 Document status micro-bar. Every segment is a button: "chars" toggles the outline rail,
 * "backlinks" toggles the backlinks bar. Reading time is hidden on phones.
 *
 * - `<768px`: a quiet full-width hairline footer strip in normal flex flow (directly below the
 *   editor, which is `min-h-0 flex-1 overflow-y-auto`), so it never covers the document.
 * - `≥768px`: the floating bottom-right pill, lifted 56px above the floating agent bar when the
 *   composer is open.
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
  const composerOpen = useUIStore((s) => s.floatingComposerOpen)
  const backlinksQuery = useQuery({
    queryKey: historyQueryKeys.backlinks(projectId),
    queryFn: ({ signal }) => getProjectBacklinks(projectId, signal),
    enabled: Boolean(projectId),
    staleTime: 30_000,
    retry: false,
  })
  const backlinks = backlinksQuery.data?.total ?? backlinksQuery.data?.items.length ?? 0
  const stats = computeMarkdownStats(doc)
  const unitLabel = dt('statusChars', { count: stats.totalUnits.toLocaleString() })
  const saveLabel = saveState === 'saving' ? dt('statusSaving') : saveState === 'dirty' ? dt('statusUnsaved') : dt('statusSaved')
  const dotClass = saveState === 'dirty' ? 'bg-[var(--star)]' : saveState === 'saving' ? 'bg-[var(--signal)] animate-pulse' : 'bg-[var(--ok)]'

  const seg = 'inline-flex h-5 items-center gap-1 rounded-[var(--radius-chip)] px-1.5 text-[11px] text-[var(--ink-3)] tabular-nums transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer'

  return (
    <div
      data-testid="md-status-bar"
      data-save-state={saveState}
      className={`flex w-full max-w-full shrink-0 items-center justify-between gap-1 border-t border-[var(--line)] bg-[var(--bg-surface)]/95 px-3 py-1.5 md:mx-0 md:my-0 md:w-fit md:shrink md:flex-wrap md:justify-start md:rounded-full md:border md:border-[var(--line)] md:px-1.5 md:py-0.5 md:shadow-xs md:backdrop-blur-sm md:absolute md:right-4 md:z-10 ${
        composerOpen ? 'md:bottom-[4.5rem]' : 'md:bottom-3'
      }`}
    >
      <button type="button" data-testid="md-status-chars" aria-pressed={outlineOpen} title={dt('statusToggleOutline')} onClick={onToggleOutline} className={`${seg} shrink-0`}>
        <ListTree className="h-3 w-3" />
        <span>{unitLabel}</span>
      </button>
      <span aria-hidden="true" className="text-[var(--line-strong)]">·</span>
      <span data-testid="md-status-read-time" className="hidden px-1 text-[11px] text-[var(--ink-3)] tabular-nums sm:inline">
        {dt('statusReadTime', { min: stats.readingMinutes })}
      </span>
      <span aria-hidden="true" className="hidden text-[var(--line-strong)] sm:inline">·</span>
      <span data-testid="md-status-linked" className="px-1 text-[11px] text-[var(--ink-3)] tabular-nums">
        {dt('statusLinkedAssets', { count: linkedAssets })}
      </span>
      <span aria-hidden="true" className="text-[var(--line-strong)]">·</span>
      <button type="button" data-testid="md-status-backlinks" aria-pressed={backlinksOpen} title={dt('statusToggleBacklinks')} onClick={onToggleBacklinks} className={seg}>
        <Link2 className="h-3 w-3" />
        <span>{backlinks === 1 ? dt('statusBacklinkSingular') : dt('statusBacklinks', { count: backlinks })}</span>
      </button>
      <span aria-hidden="true" className="text-[var(--line-strong)]">·</span>
      <span data-testid="md-status-save" className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap px-1 text-[11px] text-[var(--ink-3)]">
        <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${dotClass}`} />
        {saveLabel}
      </span>
    </div>
  )
}
