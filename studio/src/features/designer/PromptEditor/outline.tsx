import { useMemo } from 'react'
import { ArrowDown, ArrowUp, ListTree, Lock, Unlock } from 'lucide-react'
import { extractOutline, findReorderSiblingIndex, reorderOutlineSection } from './model'

interface OutlinePanelProps {
  text: string
  lockedIds: readonly string[]
  readOnly?: boolean
  onJump: (offset: number) => void
  onReorder: (nextText: string) => void
  onToggleLock: (sectionId: string) => void
}

export function OutlinePanel({
  text,
  lockedIds,
  readOnly = false,
  onJump,
  onReorder,
  onToggleLock,
}: OutlinePanelProps) {
  const outline = useMemo(() => extractOutline(text), [text])
  const lockedSet = useMemo(() => new Set(lockedIds), [lockedIds])

  const handleMove = (index: number, direction: 'up' | 'down') => {
    const res = reorderOutlineSection(text, index, direction)
    if (res) {
      onReorder(res.text)
    }
  }

  return (
    <div className="flex flex-col border-b border-[var(--border-hairline)]">
      <div className="flex items-center justify-between px-3 py-2">
        <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
          <ListTree className="h-3.5 w-3.5" />
          Outline ({outline.length})
        </span>
        <span
          className="text-[10px] text-[var(--text-muted)]"
          title="Outline and section locks are read-only projections; source bytes are never rewritten."
        >
          Source-first
        </span>
      </div>

      {outline.length === 0 ? (
        <div className="px-3 pb-3 text-[11px] text-[var(--text-muted)]">
          No ATX headings (<code>#</code>–<code>######</code>) detected.
        </div>
      ) : (
        <ul className="max-h-56 space-y-0.5 overflow-y-auto px-2 pb-2.5">
          {outline.map((item, idx) => {
            const locked = lockedSet.has(item.id)
            const upIdx = findReorderSiblingIndex(outline, idx, 'up')
            const downIdx = findReorderSiblingIndex(outline, idx, 'down')
            const upBlocked =
              readOnly || locked || upIdx === null || lockedSet.has(outline[upIdx].id)
            const downBlocked =
              readOnly || locked || downIdx === null || lockedSet.has(outline[downIdx].id)

            return (
              <li
                key={item.id}
                className="group flex items-center gap-1 rounded px-1.5 py-1 hover:bg-[var(--bg-hover)]"
                style={{ paddingLeft: `${Math.min(item.level - 1, 4) * 10 + 6}px` }}
              >
                <button
                  type="button"
                  onClick={() => onJump(item.from)}
                  className="min-w-0 flex-1 truncate text-left text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                  title={`Line ${item.line}: ${item.title}`}
                >
                  <span className="mr-1 font-mono text-[10px] text-[var(--text-muted)]">
                    H{item.level}
                  </span>
                  {item.title}
                </button>

                <div className="flex shrink-0 items-center gap-0.5 opacity-65 group-hover:opacity-100">
                  <button
                    type="button"
                    disabled={upBlocked}
                    onClick={() => handleMove(idx, 'up')}
                    title="Move section up (lossless byte-range swap)"
                    aria-label={`Move ${item.title} up`}
                    className="rounded p-0.5 text-[var(--text-muted)] hover:bg-[var(--bg-active)] hover:text-[var(--text-primary)] disabled:opacity-25 cursor-pointer"
                  >
                    <ArrowUp className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    disabled={downBlocked}
                    onClick={() => handleMove(idx, 'down')}
                    title="Move section down (lossless byte-range swap)"
                    aria-label={`Move ${item.title} down`}
                    className="rounded p-0.5 text-[var(--text-muted)] hover:bg-[var(--bg-active)] hover:text-[var(--text-primary)] disabled:opacity-25 cursor-pointer"
                  >
                    <ArrowDown className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onToggleLock(item.id)}
                    title={
                      locked
                        ? 'Unlock local section guard'
                        : 'Lock section locally (never written to file)'
                    }
                    aria-label={locked ? `Unlock ${item.title}` : `Lock ${item.title}`}
                    className={`rounded p-0.5 cursor-pointer ${
                      locked
                        ? 'text-[var(--amber)] hover:bg-[var(--amber-bg)]'
                        : 'text-[var(--text-muted)] hover:bg-[var(--bg-active)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {locked ? <Lock className="h-3 w-3" /> : <Unlock className="h-3 w-3" />}
                  </button>
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
