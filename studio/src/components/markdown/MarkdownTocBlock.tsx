import { useEffect, useRef, useState } from 'react'
import { ChevronDown, ListTree } from 'lucide-react'
import { useM20EditorT } from '../../i18n/m20EditorCopy'

export interface TocHeading {
  id: string
  level: number
  title: string
  lineIndex?: number
}

interface MarkdownTocBlockProps {
  headings: TocHeading[]
  activeHeadingId?: string
  onSelectHeading?: (id: string) => void
}

function escapeCssId(id: string): string {
  return typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
    ? `#${CSS.escape(id)}`
    : `[id="${id.replace(/"/g, '\\"')}"]`
}

export function MarkdownTocBlock({
  headings,
  activeHeadingId,
  onSelectHeading,
}: MarkdownTocBlockProps) {
  const mt = useM20EditorT()
  const [collapsed, setCollapsed] = useState(false)
  const navRef = useRef<HTMLElement>(null)
  const flashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(
    () => () => {
      if (flashTimerRef.current !== null) clearTimeout(flashTimerRef.current)
    },
    [],
  )

  const handleJump = (id: string) => {
    onSelectHeading?.(id)
    if (typeof document === 'undefined') return
    const scope = navRef.current?.closest(
      '.weft-doc, [data-testid="shared-document-page"], [data-testid="weft-md-rendered"]',
    )
    const target =
      scope?.querySelector<HTMLElement>(escapeCssId(id)) ?? document.getElementById(id)
    if (!target) return
    if (typeof target.scrollIntoView === 'function') {
      target.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }
    target.classList.remove('weft-heading-flash')
    void target.offsetWidth
    target.classList.add('weft-heading-flash')
    if (flashTimerRef.current !== null) clearTimeout(flashTimerRef.current)
    flashTimerRef.current = setTimeout(() => {
      target.classList.remove('weft-heading-flash')
      flashTimerRef.current = null
    }, 1200)
  }

  return (
    <nav
      ref={navRef}
      aria-label={mt('toc.title')}
      data-testid="md-toc-block"
      className="my-4 rounded-[12px] border border-[var(--line)] bg-[var(--bg-surface)] px-4 py-3 shadow-[var(--shadow-card)]"
    >
      <div className={`flex items-center justify-between gap-2 ${collapsed ? '' : 'mb-2.5 border-b border-[var(--line)] pb-2'}`}>
        <button
          type="button"
          onClick={() => setCollapsed((v) => !v)}
          aria-expanded={!collapsed}
          className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-2)] hover:text-[var(--ink)] cursor-pointer"
        >
          <ListTree className="h-3.5 w-3.5 text-[var(--signal)]" />
          <span>{mt('toc.title')}</span>
          <ChevronDown className={`h-3 w-3 text-[var(--ink-3)] transition-transform ${collapsed ? '-rotate-90' : ''}`} />
        </button>
        <span className="rounded-full bg-[var(--bg-well)] px-2 py-0.5 text-[10px] font-medium text-[var(--ink-3)] tabular-nums">
          {mt('toc.headingCount', { count: headings.length })}
        </span>
      </div>
      {!collapsed && (
        headings.length === 0 ? (
          <p className="text-[11px] text-[var(--ink-3)]">{mt('toc.empty')}</p>
        ) : (
          <ul className="!m-0 !list-none space-y-0.5 border-l border-[var(--line)] !pl-2.5">
            {headings.map((h) => {
              const isActive = activeHeadingId === h.id
              const indent = Math.max(0, Math.min(3, h.level - 1)) * 12
              return (
                <li key={h.id} style={{ paddingLeft: `${indent}px` }}>
                  <button
                    type="button"
                    data-testid={`md-toc-item-${h.id}`}
                    aria-current={isActive ? 'location' : undefined}
                    onClick={() => handleJump(h.id)}
                    className={`group flex w-full items-center gap-2 rounded-[7px] px-2 py-1 text-left transition-colors cursor-pointer ${
                      isActive
                        ? 'bg-[var(--signal-bg)] text-[var(--signal)] font-semibold'
                        : h.level === 1
                          ? 'text-[12.5px] font-medium text-[var(--ink)] hover:bg-[var(--bg-hover)] hover:text-[var(--signal)]'
                          : h.level === 2
                            ? 'text-[12px] text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]'
                            : 'text-[11.5px] text-[var(--ink-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink-2)]'
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className={`shrink-0 rounded-full transition-colors ${
                        isActive
                          ? 'h-1.5 w-1.5 bg-[var(--signal)]'
                          : h.level === 1
                            ? 'h-1.5 w-1.5 bg-[var(--signal)]/70 group-hover:bg-[var(--signal)]'
                            : h.level === 2
                              ? 'h-1 w-1 bg-[var(--line-strong)] group-hover:bg-[var(--ink-2)]'
                              : 'h-px w-2 bg-[var(--line-strong)]'
                      }`}
                    />
                    <span className="min-w-0 flex-1 truncate">{h.title}</span>
                  </button>
                </li>
              )
            })}
          </ul>
        )
      )}
    </nav>
  )
}
