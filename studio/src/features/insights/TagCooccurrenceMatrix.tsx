import { useMemo, useState } from 'react'
import type { TagCooccurrenceDTO } from '../../api/endpoints/insights'
import { useCraftT } from '../../i18n/craftCopy'

interface TagCooccurrenceMatrixProps {
  pairs: TagCooccurrenceDTO[]
  onSelectPair: (tagA: string, tagB: string) => void
}

export function TagCooccurrenceMatrix({ pairs, onSelectPair }: TagCooccurrenceMatrixProps) {
  const { ct } = useCraftT()
  const [hovered, setHovered] = useState<{ a: string; b: string; count: number } | null>(null)

  const { tags, lookup, maxCount } = useMemo(() => {
    const score = new Map<string, number>()
    const map = new Map<string, number>()
    let max = 0
    for (const p of pairs) {
      if (!p.tag_a || !p.tag_b || p.tag_a === p.tag_b || p.count <= 0) continue
      score.set(p.tag_a, (score.get(p.tag_a) ?? 0) + p.count)
      score.set(p.tag_b, (score.get(p.tag_b) ?? 0) + p.count)
      map.set(`${p.tag_a}\0${p.tag_b}`, p.count)
      map.set(`${p.tag_b}\0${p.tag_a}`, p.count)
      if (p.count > max) max = p.count
    }
    const top = [...score.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 7)
      .map(([tag]) => tag)
    return { tags: top, lookup: map, maxCount: Math.max(1, max) }
  }, [pairs])

  return (
    <div
      data-testid="insights-cooccurrence-matrix"
      className="flex flex-col rounded-[8px] border border-[var(--line)] bg-[var(--bg-surface)] p-4"
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-xs font-semibold text-[var(--ink)]">{ct('charts.cooccurrenceTitle')}</h3>
        <span className="h-4 truncate font-mono text-[10px] tabular-nums text-[var(--ink-3)]">
          {hovered
            ? ct('charts.cooccurrencePair', {
                a: hovered.a,
                b: hovered.b,
                count: hovered.count,
              })
            : ct('charts.cooccurrenceHint')}
        </span>
      </div>

      {tags.length < 2 ? (
        <div className="flex h-36 items-center justify-center px-4 text-center text-xs text-[var(--ink-3)]">
          {ct('charts.cooccurrenceEmpty')}
        </div>
      ) : (
        <div className="overflow-x-auto">
          <div
            className="grid gap-1"
            style={{ gridTemplateColumns: `72px repeat(${tags.length}, minmax(22px, 1fr))` }}
          >
            <div />
            {tags.map((col) => (
              <div
                key={`h-${col}`}
                title={`#${col}`}
                className={`truncate text-center font-mono text-[9px] ${
                  hovered?.b === col ? 'font-semibold text-[var(--ink)]' : 'text-[var(--ink-3)]'
                }`}
              >
                {col.slice(0, 6)}
              </div>
            ))}

            {tags.map((row) => (
              <div key={`r-${row}`} className="contents">
                <div
                  title={`#${row}`}
                  className={`flex items-center truncate pr-1 font-mono text-[10px] ${
                    hovered?.a === row ? 'font-semibold text-[var(--ink)]' : 'text-[var(--ink-2)]'
                  }`}
                >
                  #{row}
                </div>
                {tags.map((col) => {
                  const isSelf = row === col
                  const count = isSelf ? 0 : lookup.get(`${row}\0${col}`) ?? 0
                  const opacity = count > 0 ? 0.16 + (count / maxCount) * 0.68 : 0
                  return (
                    <button
                      key={`${row}-${col}`}
                      type="button"
                      disabled={count === 0}
                      title={
                        count > 0
                          ? ct('charts.cooccurrencePair', { a: row, b: col, count })
                          : undefined
                      }
                      onMouseEnter={() => {
                        if (count > 0) setHovered({ a: row, b: col, count })
                      }}
                      onMouseLeave={() => setHovered(null)}
                      onClick={() => {
                        if (count > 0) onSelectPair(row, col)
                      }}
                      className={`flex h-6 items-center justify-center rounded-[3px] border font-mono text-[9px] tabular-nums transition-colors ${
                        isSelf
                          ? 'border-transparent bg-[var(--bg-rail)]/60'
                          : count > 0
                            ? 'border-[var(--line)] text-[var(--ink)] hover:border-[var(--line-strong)] cursor-pointer'
                            : 'border-transparent bg-[var(--bg-canvas)]'
                      }`}
                      style={
                        count > 0
                          ? {
                              backgroundColor: `color-mix(in srgb, var(--chart-1, #2563eb) ${Math.round(opacity * 100)}%, var(--bg-canvas))`,
                            }
                          : undefined
                      }
                    >
                      {count > 0 ? count : ''}
                    </button>
                  )
                })}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
