import Fuse, { type FuseResultMatch } from 'fuse.js'
import type { SearchHitDTO } from '../../api/endpoints/search'

export type FuseRange = readonly [number, number]

export interface RankedSearchHit {
  hit: SearchHitDTO
  titleIndices: FuseRange[]
  snippetIndices: FuseRange[]
  fuzzyMatched: boolean
}

function stripPredicates(query: string): string {
  return query
    .split(/\s+/)
    .filter((token) => token.trim().length > 0 && !token.includes(':'))
    .join(' ')
    .trim()
}

function extractIndices(
  matches: readonly FuseResultMatch[] | undefined,
  key: 'title' | 'snippet',
): FuseRange[] {
  if (!matches) return []
  const out: FuseRange[] = []
  for (const m of matches) {
    if (m.key === key && m.indices) {
      for (const pair of m.indices) {
        out.push(pair)
      }
    }
  }
  return out
}

/**
 * Re-rank loaded search hits with Fuse.js weighted fuzzy matching and extract
 * character match indices for `title` and `snippet`. Preserves any backend hits
 * that didn't trigger Fuse's threshold after the fuzzy-ranked hits.
 */
export function rankHitsWithFuse(
  hits: readonly SearchHitDTO[],
  query: string,
): RankedSearchHit[] {
  const cleanQuery = stripPredicates(query)
  if (!cleanQuery || hits.length === 0) {
    return hits.map((hit) => ({
      hit,
      titleIndices: [],
      snippetIndices: [],
      fuzzyMatched: false,
    }))
  }

  const fuse = new Fuse(hits, {
    includeMatches: true,
    includeScore: true,
    threshold: 0.42,
    ignoreLocation: true,
    minMatchCharLength: 1,
    keys: [
      { name: 'title', weight: 0.55 },
      { name: 'snippet', weight: 0.25 },
      { name: 'entity_kind', weight: 0.1 },
      { name: 'id', weight: 0.1 },
    ],
  })

  const results = fuse.search(cleanQuery)
  const seen = new Set<string>()
  const ranked: RankedSearchHit[] = []

  for (const res of results) {
    seen.add(res.item.id)
    ranked.push({
      hit: res.item,
      titleIndices: extractIndices(res.matches, 'title'),
      snippetIndices: extractIndices(res.matches, 'snippet'),
      fuzzyMatched: true,
    })
  }

  for (const hit of hits) {
    if (!seen.has(hit.id)) {
      ranked.push({
        hit,
        titleIndices: [],
        snippetIndices: [],
        fuzzyMatched: false,
      })
    }
  }

  return ranked
}
