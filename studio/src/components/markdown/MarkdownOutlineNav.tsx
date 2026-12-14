import type { RefObject } from 'react'
import { ArrowDownToLine, ArrowUpToLine, Check, CheckCircle2, Copy, Pin, Search, X } from 'lucide-react'
import { useI18n } from '../../i18n'
import { useDocsT } from '../../i18n/m18DocsCopy'
import { useM20EditorT } from '../../i18n/m20EditorCopy'
import { extractSectionMarkdownFromContainer, type OutlineHeading } from './outlineRailUtils'

interface MarkdownOutlineNavProps {
  navRef: RefObject<HTMLElement | null>
  scrollRef: RefObject<HTMLElement | null>
  side: 'left' | 'right'
  effectiveOpen: boolean
  pinned: boolean
  onTogglePin: () => void
  taskStats: { done: number; total: number }
  compactDepth: boolean
  onToggleCompactDepth: () => void
  progress: number
  onJumpEdge: (edge: 'top' | 'bottom') => void
  filter: string
  onFilterChange: (next: string) => void
  filteredHeadings: Array<{ h: OutlineHeading; idx: number }>
  active: number
  copiedId: string | null
  onJump: (id: string) => void
  onCopyHeading: (heading: OutlineHeading) => void
}

export function MarkdownOutlineNav({
  navRef,
  scrollRef,
  side,
  effectiveOpen,
  pinned,
  onTogglePin,
  taskStats,
  compactDepth,
  onToggleCompactDepth,
  progress,
  onJumpEdge,
  filter,
  onFilterChange,
  filteredHeadings,
  active,
  copiedId,
  onJump,
  onCopyHeading,
}: MarkdownOutlineNavProps) {
  const { locale } = useI18n()
  const isZh = locale === 'zh-CN'
  const dt = useDocsT()
  const mt = useM20EditorT()

  const pinLabel = pinned
    ? isZh ? '取消固定大纲' : 'Unpin outline'
    : isZh ? '固定大纲' : 'Pin outline'

  return (
    <nav
      ref={navRef}
      aria-label={dt('outlineRailLabel')}
      aria-hidden={!effectiveOpen}
      data-testid="md-outline-nav"
      data-side={side}
      data-open={effectiveOpen ? 'true' : 'false'}
      className={`weft-glass-float weft-outline-panel absolute top-2 z-[65] max-h-[min(64vh,calc(100dvh-10rem))] w-[272px] overflow-y-auto rounded-[var(--radius-card)] border border-[var(--line-strong)] p-2.5 shadow-[var(--shadow-float)] ${
        side === 'left' ? 'left-1' : 'right-1'
      }`}
    >
      <div className="mb-2 space-y-1 px-1">
        <div className="flex items-center justify-between gap-2 text-[10px] font-semibold uppercase tracking-wide text-[var(--ink-3)]">
          <span className="whitespace-nowrap">{dt('outlineRailLabel')}</span>
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              data-testid="md-outline-pin"
              aria-pressed={pinned}
              title={pinLabel}
              aria-label={pinLabel}
              onClick={onTogglePin}
              className={`rounded-[4px] p-0.5 transition-colors cursor-pointer ${
                pinned
                  ? 'bg-[var(--signal-bg)] text-[var(--signal)]'
                  : 'text-[var(--ink-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]'
              }`}
            >
              <Pin className="h-3 w-3" />
            </button>
            <button
              type="button"
              data-testid="md-outline-jump-top"
              title={mt('jump.top')}
              aria-label={mt('jump.top')}
              onClick={() => onJumpEdge('top')}
              className="rounded-[4px] p-0.5 text-[var(--ink-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
            >
              <ArrowUpToLine className="h-3 w-3" />
            </button>
            <button
              type="button"
              data-testid="md-outline-jump-bottom"
              title={mt('jump.bottom')}
              aria-label={mt('jump.bottom')}
              onClick={() => onJumpEdge('bottom')}
              className="rounded-[4px] p-0.5 text-[var(--ink-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
            >
              <ArrowDownToLine className="h-3 w-3" />
            </button>
          </div>
        </div>
        <div className="flex items-center justify-between gap-2 text-[10px] text-[var(--ink-2)]">
          <div className="flex items-center gap-1.5 whitespace-nowrap">
            {taskStats.total > 0 && (
              <span
                data-testid="md-outline-tasks-progress"
                className="inline-flex items-center gap-0.5 rounded-full bg-[var(--bg-well)] px-1.5 py-px font-mono text-[9.5px] font-medium text-[var(--ink-2)] tabular-nums"
              >
                <CheckCircle2 className="h-2.5 w-2.5 text-[var(--ok)]" />
                {mt('outline.tasksProgress', { done: taskStats.done, total: taskStats.total })}
              </span>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-1.5 whitespace-nowrap">
            <button
              type="button"
              data-testid="md-outline-depth-toggle"
              onClick={onToggleCompactDepth}
              className={`rounded-[4px] px-1 py-px font-mono text-[9.5px] transition-colors cursor-pointer ${
                compactDepth
                  ? 'bg-[var(--signal-bg)] text-[var(--signal)]'
                  : 'text-[var(--ink-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]'
              }`}
            >
              {compactDepth ? 'H1–2' : 'All'}
            </button>
            <span data-testid="md-outline-progress-label" className="font-mono text-[10px] font-semibold tabular-nums text-[var(--signal)]">
              {progress}%
            </span>
          </div>
        </div>
        <div
          role="progressbar"
          aria-label={dt('outlineRailProgress')}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={progress}
          data-testid="md-outline-progress"
          className="mt-1.5 h-1 overflow-hidden rounded-full bg-[var(--bg-active)]"
        >
          <div
            data-testid="md-outline-progress-fill"
            style={{ width: `${progress}%` }}
            className="h-full rounded-full bg-[var(--signal)] transition-[width] duration-[var(--dur-micro)]"
          />
        </div>
        <div className="relative mt-2 flex items-center">
          <Search className="pointer-events-none absolute left-2 h-3 w-3 text-[var(--ink-3)]" />
          <input
            type="text"
            value={filter}
            onChange={(e) => onFilterChange(e.target.value)}
            data-testid="md-outline-filter"
            placeholder={mt('outline.filterPlaceholder')}
            className="weft-bare-input h-6 w-full rounded-[6px] border border-[var(--line)] bg-[var(--bg-canvas)] pr-6 pl-6 text-[11px] text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:border-[var(--line-strong)]"
          />
          {filter && (
            <button
              type="button"
              aria-label={mt('outline.filterClear')}
              onClick={() => onFilterChange('')}
              className="absolute right-1.5 rounded-[4px] p-0.5 text-[var(--ink-3)] hover:text-[var(--ink)] cursor-pointer"
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>
      </div>
      {filteredHeadings.length === 0 ? (
        <p data-testid="md-outline-empty" className="px-2 py-2 text-center text-[11px] text-[var(--ink-3)]">
          {mt('outline.noMatches')}
        </p>
      ) : (
        <div className="space-y-0.5 border-l border-[var(--line)] pl-1">
          {filteredHeadings.map(({ h, idx }) => (
            <div
              key={h.id}
              draggable
              onDragStart={(e) => {
                const sectionMarkdown = extractSectionMarkdownFromContainer(scrollRef.current, h)
                const payload = {
                  kind: 'section' as const,
                  id: h.id,
                  title: h.text,
                  sectionMarkdown,
                }
                if (e.dataTransfer) {
                  e.dataTransfer.effectAllowed = 'copy'
                  e.dataTransfer.setData('application/x-weft-entity', JSON.stringify(payload))
                  e.dataTransfer.setData('text/plain', sectionMarkdown || h.text)
                }
              }}
              className={`group/row flex items-center rounded-[var(--radius-chip)] transition-colors ${
                idx === active ? 'bg-[var(--signal-bg)]' : 'hover:bg-[var(--bg-hover)]'
              }`}
            >
              <button
                type="button"
                data-testid={`md-outline-item-${idx}`}
                aria-current={idx === active ? 'location' : undefined}
                onClick={() => onJump(h.id)}
                style={{ paddingLeft: 6 + (h.level - 1) * 10 }}
                className={`min-w-0 flex-1 truncate py-1.5 pr-1 text-left text-xs cursor-pointer ${
                  idx === active
                    ? 'font-semibold text-[var(--signal)]'
                    : h.level === 1
                      ? 'font-medium text-[var(--ink)] hover:text-[var(--signal)]'
                      : 'text-[var(--ink-2)] hover:text-[var(--ink)]'
                }`}
              >
                {h.text}
              </button>
              <button
                type="button"
                data-testid={`md-outline-copy-${idx}`}
                aria-label={`${dt('outlineRailCopyHeading')}: ${h.text}`}
                title={dt('outlineRailCopyHeading')}
                onClick={() => onCopyHeading(h)}
                className="mr-1 flex h-6 w-6 shrink-0 items-center justify-center rounded-[var(--radius-chip)] text-[var(--ink-3)] opacity-0 transition-opacity hover:bg-[var(--bg-active)] hover:text-[var(--ink)] focus-visible:opacity-100 group-hover/row:opacity-100 cursor-pointer"
              >
                {copiedId === h.id ? <Check className="h-3 w-3 text-[var(--ok)]" /> : <Copy className="h-3 w-3" />}
              </button>
            </div>
          ))}
        </div>
      )}
    </nav>
  )
}
