import { beforeEach, describe, expect, it } from 'vitest'
import type { AssetDTO } from '../api/types.gen'
import {
  buildDevilsAdvocatePrompt,
  computePairwiseRanking,
  computeQuadrantCoords,
  deriveRatingFromScore,
  evaluateAssetDecision,
  evaluateWithOverrides,
  generatePairwisePairs,
  upsertDecisionSectionInNote,
} from '../features/ai/decisionModels'
import { DECISION_OVERRIDES_STORAGE_KEY, useDecisionStore } from './decisionStore'

function makeAsset(overrides: Partial<AssetDTO> = {}): AssetDTO {
  return {
    id: 'ast_store_1',
    blob_sha256: 'sha_1',
    title: 'Editorial Grid Reference',
    summary: 'Short spark note',
    stage: 'spark',
    rating: 2,
    source_type: 'local',
    rights: 'user-private',
    sensitivity: 'normal',
    qa_status: 'pending',
    revision: 1,
    created_at: '2026-12-10T00:00:00Z',
    updated_at: '2026-12-10T00:00:00Z',
    ...overrides,
  }
}

describe('decisionStore & decisionModels math engine', () => {
  beforeEach(() => {
    localStorage.clear()
    useDecisionStore.getState().clearAll()
  })

  it('persists manual score overrides, weight presets, and rationale to localStorage and resets cleanly', () => {
    const store = useDecisionStore.getState()
    store.setCriterionScore('ast_1', 'jev', 'judgment', 92)
    store.setWeightPreset('ast_1', 'jev', 'leverage')
    store.setRationale('ast_1', 'jev', 'Direct template for Q1 launch')

    const raw = localStorage.getItem(DECISION_OVERRIDES_STORAGE_KEY)
    expect(raw).toBeTruthy()
    expect(raw).toContain('Direct template for Q1 launch')

    // Rehydrate from localStorage
    useDecisionStore.setState({ overrides: {}, pkSessions: [] })
    useDecisionStore.getState().rehydrate()
    const loaded = useDecisionStore.getState().getOverride('ast_1', 'jev')
    expect(loaded?.scores.judgment).toBe(92)
    expect(loaded?.preset).toBe('leverage')
    expect(loaded?.rationale).toBe('Direct template for Q1 launch')

    // Reset clears entry
    useDecisionStore.getState().resetOverride('ast_1', 'jev')
    expect(useDecisionStore.getState().getOverride('ast_1', 'jev')).toBeUndefined()
  })

  it('evaluateWithOverrides preserves baseline, recomputes weighted totals, and flips verdict/stage/badges live', () => {
    const baseJev = evaluateAssetDecision(makeAsset(), 'jev', 'zh-CN')
    expect(baseJev.verdict).not.toBe('go')

    // Raise all JEV scores -> flips verdict to 'go' & stage to 'building'
    const boosted = evaluateWithOverrides(
      baseJev,
      { scores: { judgment: 90, evidence: 85, value: 92 }, preset: 'leverage', rationale: '可复用到全部专题页' },
      'zh-CN',
    )
    expect(boosted.isOverridden).toBe(true)
    expect(boosted.baselineTotalScore).toBe(baseJev.totalScore)
    expect(boosted.totalScore).toBeGreaterThanOrEqual(85)
    expect(boosted.verdict).toBe('go')
    expect(boosted.recommendedStage).toBe('building')
    expect(boosted.summaryMarkdown).toContain('可复用到全部专题页')
    expect(boosted.criteria[0].baselineScore).toBe(baseJev.criteria[0].score)
    expect(deriveRatingFromScore(boosted.totalScore)).toBe(5)

    // Google model: dropping reversibility below 62 flips badge from Type-2 to Type-1
    const baseGoogle = evaluateAssetDecision(makeAsset(), 'google', 'zh-CN')
    expect(baseGoogle.priorityBadge).toContain('Type-2')
    const riskyGoogle = evaluateWithOverrides(baseGoogle, { scores: { reversibility: 35 } }, 'zh-CN')
    expect(riskyGoogle.priorityBadge).toContain('Type-1')

    // Weight preset changes weighted score meaningfully for asymmetric criteria
    const baseIce = evaluateAssetDecision(makeAsset(), 'ice', 'en')
    const speedIce = evaluateWithOverrides(
      baseIce,
      { scores: { impact: 30, confidence: 40, ease: 95 }, preset: 'velocity' },
      'en',
    )
    const leverageIce = evaluateWithOverrides(
      baseIce,
      { scores: { impact: 30, confidence: 40, ease: 95 }, preset: 'leverage' },
      'en',
    )
    expect(speedIce.totalScore).toBeGreaterThan(leverageIce.totalScore)
    expect(computeQuadrantCoords(speedIce).feasibility).toBeGreaterThan(60)
  })

  it('computePairwiseRanking ranks consistent votes accurately and flags A>B>C>A cycles', () => {
    expect(generatePairwisePairs(['a', 'b', 'c'])).toEqual([
      { aId: 'a', bId: 'b' },
      { aId: 'a', bId: 'c' },
      { aId: 'b', bId: 'c' },
    ])

    // Consistent ranking: a > b > c
    const clean = computePairwiseRanking(
      ['a', 'b', 'c'],
      [
        { aId: 'a', bId: 'b', choice: 'strong-a' },
        { aId: 'a', bId: 'c', choice: 'strong-a' },
        { aId: 'b', bId: 'c', choice: 'lean-a' },
      ],
    )
    expect(clean.completedPairs).toBe(3)
    expect(clean.totalPairs).toBe(3)
    expect(clean.rankings.map((r) => r.id)).toEqual(['a', 'b', 'c'])
    expect(clean.rankings[0].score).toBeGreaterThan(clean.rankings[1].score)
    expect(clean.rankings[1].score).toBeGreaterThan(clean.rankings[2].score)
    expect(clean.cycles).toHaveLength(0)
    expect(clean.hasInconsistency).toBe(false)

    // Contradictory cycle: a > b > c > a
    const cyclic = computePairwiseRanking(
      ['a', 'b', 'c'],
      [
        { aId: 'a', bId: 'b', choice: 'strong-a' },
        { aId: 'b', bId: 'c', choice: 'strong-a' },
        { aId: 'a', bId: 'c', choice: 'strong-b' },
      ],
    )
    expect(cyclic.cycles).toHaveLength(1)
    expect(cyclic.hasInconsistency).toBe(true)
  })

  it('builds targeted Devils Advocate prompts and idempotently upserts decision notes', () => {
    const asset = makeAsset({ id: 'ast_da', title: 'Checkout Redesign' })
    const ev = evaluateWithOverrides(
      evaluateAssetDecision(asset, 'jev', 'zh-CN'),
      { scores: { value: 94, evidence: 42 }, rationale: '直觉转化会翻倍' },
      'zh-CN',
    )
    const promptZh = buildDevilsAdvocatePrompt(asset, ev, '直觉转化会翻倍', 'zh-CN')
    expect(promptZh).toContain('weft://asset/ast_da')
    expect(promptZh).toContain('94')
    expect(promptZh).toContain('直觉转化会翻倍')

    const promptEn = buildDevilsAdvocatePrompt(asset, ev, 'Feels faster', 'en')
    expect(promptEn).toContain("Devil's Advocate")
    expect(promptEn).toContain('Feels faster')

    const note1 = upsertDecisionSectionInNote('Original context', '### JEV · 70/100')
    expect(note1).toContain('Original context')
    expect(note1).toContain('### JEV · 70/100')
    const note2 = upsertDecisionSectionInNote(note1, '### JEV · 88/100')
    expect(note2).toContain('Original context')
    expect(note2).toContain('### JEV · 88/100')
    expect(note2).not.toContain('### JEV · 70/100')
  })

  it('saves and retrieves recent PK sessions regardless of asset ordering', () => {
    const saved = useDecisionStore.getState().savePkSession({
      assetIds: ['a2', 'a1'],
      modelId: 'ice',
      votes: [{ aId: 'a2', bId: 'a1', choice: 'strong-a', rationale: 'Cleaner layout' }],
      winnerId: 'a2',
    })
    const found = useDecisionStore.getState().getLatestPkSessionForAssets(['a1', 'a2'])
    expect(found?.id).toBe(saved.id)
    expect(found?.winnerId).toBe('a2')
  })
})
