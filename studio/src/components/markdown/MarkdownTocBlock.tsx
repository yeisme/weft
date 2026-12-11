import { ListTree } from 'lucide-react'
import { useM20EditorT } from '../../i18n/m20EditorCopy'

export interface TocHeading {
  id: string
  level: number
  title: string
}

interface MarkdownTocBlockProps {
  headings: TocHeading[]
  onSelectHeading?: (id: string) => void
}

export function MarkdownTocBlock({ headings, onSelectHeading }: MarkdownTocBlockProps) {
  const mt = useM20EditorT()

  const handleJump = (id: string) => {
    onSelectHeading?.(id)
    if (typeof document !== 'undefined') {
      const target = document.getElementById(id)
      if (target && typeof target.scrollIntoView === 'function') {
        target.scrollIntoView({ behavior: 'smooth', block: 'start' })
      }
    }
  }

  return (
    <nav
      aria-label={mt('toc.title')}
      data-testid="md-toc-block"
      className="my-3 rounded-[9px] border border-[var(--line)] bg-[var(--bg-surface)] px-3.5 py-3"
    >
      <div className="mb-2 flex items-center justify-between gap-2 border-b border-[var(--line)] pb-1.5">
        <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-2)]">
          <ListTree className="h-3.5 w-3.5 text-[var(--signal)]" />
          <span>{mt('toc.title')}</span>
        </span>
        <span className="text-[10px] text-[var(--ink-3)] tabular-nums">
          {mt('toc.headingCount', { count: headings.length })}
        </span>
      </div>
      {headings.length === 0 ? (
        <p className="text-[11px] text-[var(--ink-3)]">{mt('toc.empty')}</p>
      ) : (
        <ul className="space-y-1">
          {headings.map((h) => (
            <li
              key={h.id}
              style={{ paddingLeft: `${Math.max(0, h.level - 1) * 12}px` }}
            >
              <button
                type="button"
                data-testid={`md-toc-item-${h.id}`}
                onClick={() => handleJump(h.id)}
                className="flex w-full items-center gap-1.5 rounded-[5px] px-1.5 py-0.5 text-left text-[12px] text-[var(--ink-2)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
              >
                <span className="font-mono text-[9.5px] text-[var(--ink-3)]">H{h.level}</span>
                <span className="truncate">{h.title}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </nav>
  )
}
