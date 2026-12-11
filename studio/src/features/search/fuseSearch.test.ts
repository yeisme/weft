import { describe, expect, it } from 'vitest'
import type { SearchHitDTO } from '../../api/endpoints/search'
import { rankHitsWithFuse } from './fuseSearch'

const HITS: SearchHitDTO[] = [
  {
    entity_kind: 'asset',
    id: 'ast_1',
    title: 'Swiss Grid Poster',
    snippet: 'Editorial typography and asymmetric layout',
    matched_terms: [],
    meta: {},
    route: '/library?asset=ast_1',
  },
  {
    entity_kind: 'task',
    id: 'tsk_2',
    title: 'Warm Paper Palette',
    snippet: 'Refine contrast tokens for dark mode',
    matched_terms: [],
    meta: {},
    route: '/tasks?task=tsk_2',
  },
]

describe('rankHitsWithFuse (#16)', () => {
  it('ranks typo-tolerant fuzzy matches first and extracts highlight indices', () => {
    const ranked = rankHitsWithFuse(HITS, 'Swis postr')
    expect(ranked[0]?.hit.id).toBe('ast_1')
    expect(ranked[0]?.fuzzyMatched).toBe(true)
    expect(ranked[0]?.titleIndices.length).toBeGreaterThan(0)
    // Preserves non-matching backend hits after fuzzy hits
    expect(ranked).toHaveLength(2)
  })

  it('returns original order when query is empty or predicate-only', () => {
    const ranked = rankHitsWithFuse(HITS, 'stage:curated')
    expect(ranked.map((r) => r.hit.id)).toEqual(['ast_1', 'tsk_2'])
    expect(ranked.every((r) => !r.fuzzyMatched)).toBe(true)
  })
})
