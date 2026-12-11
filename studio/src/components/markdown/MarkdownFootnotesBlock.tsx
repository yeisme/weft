import { CornerUpLeft } from 'lucide-react'
import { useM20EditorT } from '../../i18n/m20EditorCopy'

interface MarkdownFootnotesBlockProps {
  items: Array<{ id: string; text: string }>
  renderInline: (text: string, keyPrefix: string) => React.ReactNode
}

export function MarkdownFootnotesBlock({ items, renderInline }: MarkdownFootnotesBlockProps) {
  const mt = useM20EditorT()

  const jumpBack = (id: string) => {
    if (typeof document === 'undefined') return
    const ref = document.getElementById(`fnref-${id}`)
    if (ref && typeof ref.scrollIntoView === 'function') {
      ref.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }
  }

  return (
    <section
      aria-label={mt('footnotes.title')}
      data-testid="md-footnotes-block"
      className="mt-5 border-t border-[var(--line)] pt-3 text-[12px] text-[var(--ink-2)]"
    >
      <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-3)]">
        {mt('footnotes.title')}
      </div>
      <ol className="space-y-1.5 pl-4">
        {items.map((item, idx) => (
          <li
            key={`${item.id}-${idx}`}
            id={`fn-${item.id}`}
            data-testid={`md-footnote-item-${item.id}`}
            className="flex items-baseline gap-2 leading-relaxed"
          >
            <span className="shrink-0 font-mono text-[10px] font-semibold text-[var(--signal)]">
              [{item.id}]
            </span>
            <span className="min-w-0 flex-1">{renderInline(item.text, `fn-${item.id}-${idx}`)}</span>
            <button
              type="button"
              data-testid={`md-footnote-back-${item.id}`}
              onClick={() => jumpBack(item.id)}
              title={mt('footnotes.backToRef')}
              aria-label={mt('footnotes.backToRef')}
              className="inline-flex shrink-0 items-center rounded-[4px] p-1 text-[var(--ink-3)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
            >
              <CornerUpLeft className="h-3 w-3" />
            </button>
          </li>
        ))}
      </ol>
    </section>
  )
}
