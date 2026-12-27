import type { SearchHitDTO } from '../../api/endpoints/search'
import type { FuseRange } from './fuseSearch'

/** The words somebody looked for, without the conditions among them. */
export function searchedWords(hit: SearchHitDTO, query: string): string[] {
  const words = hit.matched_terms?.length ? hit.matched_terms : query.split(/\s+/).filter((word) => !word.includes(':'))
  return [...new Set(words.map((word) => word.trim()).filter(Boolean))].slice(0, 6)
}

/** Text with what was looked for marked in it: where the search says it is, or else wherever the words stand. */
export function Marked({ text, words, ranges = [] }: { text: string; words: readonly string[]; ranges?: readonly FuseRange[] }) {
  const spans: [number, number][] = []
  if (ranges.length) spans.push(...ranges.map(([from, to]): [number, number] => [Math.max(0, from), Math.min(text.length, to + 1)]))
  else if (words.length) {
    const found = new RegExp(words.map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'gi')
    for (const match of text.matchAll(found)) spans.push([match.index, match.index + match[0].length])
  }
  const parts: { from: number; to: number; on: boolean }[] = []
  let at = 0
  for (const [from, to] of spans.sort((a, b) => a[0] - b[0])) {
    if (to <= at) continue
    const start = Math.max(from, at)
    if (start > at) parts.push({ from: at, to: start, on: false })
    parts.push({ from: start, to, on: true })
    at = to
  }
  if (at < text.length) parts.push({ from: at, to: text.length, on: false })
  return <>{parts.map((part) => (part.on ? <mark key={part.from}>{text.slice(part.from, part.to)}</mark> : text.slice(part.from, part.to)))}</>
}
