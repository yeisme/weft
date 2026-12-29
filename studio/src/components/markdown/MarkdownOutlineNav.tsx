import type { CSSProperties, RefObject } from 'react'
import { ArrowDownToLine, ArrowUpToLine, Check, Link2, Pin, Search, X } from 'lucide-react'
import { useI18n } from '../../i18n'
import { useDocsT } from '../../i18n/m18DocsCopy'
import { useM20EditorT } from '../../i18n/m20EditorCopy'
import './outline.css'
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
      className="weft-popover weft-outline-panel weft-outline"
    >
      <div className="weft-outline-find">
        <Search size={14} aria-hidden="true" />
        <input type="text" value={filter} onChange={(e) => onFilterChange(e.target.value)} data-testid="md-outline-filter" aria-label={mt('outline.filterPlaceholder')} placeholder={mt('outline.filterPlaceholder')} />
        {filter && <button type="button" data-size="sm" aria-label={mt('outline.filterClear')} title={mt('outline.filterClear')} onClick={() => onFilterChange('')} className="weft-icon-btn"><X size={13} /></button>}
        <button type="button" data-size="sm" data-testid="md-outline-pin" aria-pressed={pinned} title={pinLabel} aria-label={pinLabel} onClick={onTogglePin} className="weft-icon-btn"><Pin size={13} /></button>
      </div>

      {filteredHeadings.length === 0 ? <div data-testid="md-outline-empty" className="weft-outline-none">{mt('outline.noMatches')}</div> : (
        <div className="weft-outline-list">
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
              data-top={h.level === 1 || undefined}
              style={{ '--level': h.level } as CSSProperties}
              className="weft-outline-row"
            >
              <button type="button" data-testid={`md-outline-item-${idx}`} aria-current={idx === active ? 'location' : undefined} onClick={() => onJump(h.id)} className="weft-menu-row"><span>{h.text}</span></button>
              <button type="button" data-size="sm" data-testid={`md-outline-copy-${idx}`} aria-label={`${dt('outlineRailCopyHeading')}: ${h.text}`} title={dt('outlineRailCopyHeading')} onClick={() => onCopyHeading(h)} className="weft-icon-btn">
                {copiedId === h.id ? <Check size={13} className="text-[var(--ok)]" /> : <Link2 size={13} />}
              </button>
            </div>
          ))}
        </div>
      )}

      <div role="progressbar" aria-label={dt('outlineRailProgress')} aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress} data-testid="md-outline-progress" className="weft-outline-read">
        <div data-testid="md-outline-progress-fill" style={{ width: `${progress}%` }} />
      </div>
      <div className="weft-outline-foot">
        <span data-testid="md-outline-progress-label">{progress}%</span>
        {taskStats.total > 0 && <span data-testid="md-outline-tasks-progress">{mt('outline.tasksProgress', { done: taskStats.done, total: taskStats.total })}</span>}
        <button type="button" data-testid="md-outline-depth-toggle" aria-pressed={compactDepth} onClick={onToggleCompactDepth} className="weft-tool">{mt('outline.onlyLarge')}</button>
        <button type="button" data-size="sm" data-testid="md-outline-jump-top" title={mt('jump.top')} aria-label={mt('jump.top')} onClick={() => onJumpEdge('top')} className="weft-icon-btn"><ArrowUpToLine size={13} /></button>
        <button type="button" data-size="sm" data-testid="md-outline-jump-bottom" title={mt('jump.bottom')} aria-label={mt('jump.bottom')} onClick={() => onJumpEdge('bottom')} className="weft-icon-btn"><ArrowDownToLine size={13} /></button>
      </div>
    </nav>
  )
}
