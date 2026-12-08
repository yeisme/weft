import { useMemo, useState } from 'react'
import type { TagCooccurrenceDTO } from '../../api/endpoints/insights'
import { useCraftT } from '../../i18n/craftCopy'

interface TagCooccurrenceMatrixProps {
  pairs: TagCooccurrenceDTO[]
  onSelectPair: (tagA: string, tagB: string) => void
}

function compactTagToken(tag: string, maxLen: number): string {
  if (tag.length <= maxLen) return tag
  return tag.slice(0, maxLen)
}

function disambiguateTag(tag: string, maxLen: number): string {
  const parts = tag.split(/[-_/:]+/).filter(Boolean)
  if (parts.length >= 2) {
    const first = parts[0].slice(0, 3)
    const last = parts[parts.length - 1]
    const budget = Math.max(2, maxLen - first.length - 1)
    return `${first}-${last.slice(0, budget)}`
  }
  const head = Math.max(2, maxLen - 3)
  return `${tag.slice(0, head)}…${tag.slice(-2)}`
}

export function buildDisambiguatedTagLabels(
  tags: readonly string[],
  maxLen = 7,
): Record<string, string> {
  const initial = new Map<string, string>()
  const groups = new Map<string, string[]>()

  for (const tag of tags) {
    const short = compactTagToken(tag, maxLen)
    initial.set(tag, short)
    const list = groups.get(short) ?? []
    list.push(tag)
    groups.set(short, list)
  }

  const result: Record<string, string> = {}
  const used = new Set<string>()

  // First pass: assign non-colliding labels and exact matches inside colliding groups
  for (const tag of tags) {
    const short = initial.get(tag) ?? tag
    const group = groups.get(short) ?? [tag]
    if (group.length === 1 || tag === short) {
      result[tag] = short
      used.add(short)
    }
  }

  // Second pass: disambiguate remaining colliding tags cleanly
  for (const tag of tags) {
    if (result[tag]) continue
    let candidate = disambiguateTag(tag, maxLen)
    if (used.has(candidate)) {
      const parts = tag.split(/[-_/:]+/).filter(Boolean)
      const tail = parts[parts.length - 1] ?? tag
      candidate = `${tag.slice(0, 2)}-${tail.slice(0, Math.max(2, maxLen - 3))}`
    }
    if (used.has(candidate)) {
      const base = candidate.slice(0, Math.max(2, maxLen - 1))
      let n = 2
      while (used.has(`${base}${n}`)) n += 1
      candidate = `${base}${n}`
    }
    result[tag] = candidate
    used.add(candidate)
  }

  return result
}

export function TagCooccurrenceMatrix({ pairs, onSelectPair }: TagCooccurrenceMatrixProps) {
  const { ct } = useCraftT()
  const [hovered, setHovered] = useState<{ a: string; b: string; count: number } | null>(null)

  const { tags, lookup, maxCount, shortLabels } = useMemo(() => {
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
    return {
      tags: top,
      lookup: map,
      maxCount: Math.max(1, max),
      shortLabels: buildDisambiguatedTagLabels(top, 7),
    }
  }, [pairs])

  return (
    <div
      data-testid="insights-cooccurrence-matrix"
      className="weft-card flex flex-col rounded-[14px] border border-[var(--line)] bg-[var(--bg-surface)] p-4"
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-xs font-semibold text-[var(--ink)]">{ct('charts.cooccurrenceTitle')}</h3>
        <span
          data-testid="cooccurrence-banner"
          className={`inline-flex max-w-full items-center truncate rounded-full px-2 py-0.5 font-mono text-[10px] tabular-nums transition-colors ${
            hovered
              ? 'border border-[var(--signal-border)] bg-[var(--signal-bg)] font-medium text-[var(--signal)]'
              : 'text-[var(--ink-3)]'
          }`}
        >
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
            className="grid gap-1.5"
            style={{ gridTemplateColumns: `84px repeat(${tags.length}, minmax(30px, 1fr))` }}
          >
            <div />
            {tags.map((col) => (
              <div
                key={`h-${col}`}
                data-testid={`cooccurrence-col-${col}`}
                title={`#${col}`}
                className={`truncate text-center font-mono text-[10px] transition-colors ${
                  hovered?.b === col ? 'font-semibold text-[var(--ink)]' : 'text-[var(--ink-3)]'
                }`}
              >
                {shortLabels[col]}
              </div>
            ))}

            {tags.map((row) => (
              <div key={`r-${row}`} className="contents">
                <div
                  title={`#${row}`}
                  className={`flex items-center truncate pr-1 font-mono text-[10px] transition-colors ${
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
                      data-testid={`cooccurrence-cell-${row}-${col}`}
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
                      onFocus={() => {
                        if (count > 0) setHovered({ a: row, b: col, count })
                      }}
                      onBlur={() => setHovered(null)}
                      onClick={() => {
                        if (count > 0) onSelectPair(row, col)
                      }}
                      className={`flex h-7 items-center justify-center rounded-[6px] border font-mono text-[10px] tabular-nums transition-all duration-150 ${
                        isSelf
                          ? 'border-transparent bg-[var(--bg-well)]'
                          : count > 0
                            ? 'border-[var(--line)] font-medium text-[var(--ink)] hover:scale-[1.04] hover:border-[var(--line-strong)] cursor-pointer'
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
