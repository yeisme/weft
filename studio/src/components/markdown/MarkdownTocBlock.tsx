import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { ChevronDown } from 'lucide-react'
import { useM20EditorT } from '../../i18n/m20EditorCopy'
import './embeds.css'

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

/** `[TOC]`: the headings of the document, one under the other. A press goes there. */
export function MarkdownTocBlock({ headings, activeHeadingId, onSelectHeading }: MarkdownTocBlockProps) {
  const mt = useM20EditorT()
  const [collapsed, setCollapsed] = useState(false)
  const navRef = useRef<HTMLElement>(null)
  const flashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const top = Math.min(...headings.map((h) => h.level))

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
    <nav ref={navRef} aria-label={mt('toc.title')} data-testid="md-toc-block" data-closed={collapsed || undefined} className="weft-embed weft-toc">
      <button type="button" onClick={() => setCollapsed((v) => !v)} aria-expanded={!collapsed} className="weft-toc-head">
        {mt('toc.title')}
        <ChevronDown size={13} aria-hidden="true" />
      </button>
      {!collapsed && (headings.length === 0 ? <div className="weft-toc-none">{mt('toc.empty')}</div> : headings.map((h) => (
        <button
          key={h.id} type="button" data-testid={`md-toc-item-${h.id}`} aria-current={activeHeadingId === h.id ? 'location' : undefined}
          data-top={h.level === top || undefined} style={{ '--toc-depth': Math.min(3, h.level - top) } as CSSProperties}
          onClick={() => handleJump(h.id)} className="weft-toc-item"
        >
          {h.title}
        </button>
      )))}
    </nav>
  )
}
