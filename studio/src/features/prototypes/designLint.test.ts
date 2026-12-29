import { describe, expect, it } from 'vitest'
import type { CritiqueIssueDTO } from '../../api/endpoints/prototypes'
import type { DesignLintIssueDTO, DesignLintReportDTO } from '../../api/endpoints/v3Interop'
import { cleanCategories, findingsOf, normalizeLintScore, verdictOf } from './designLintModel'
import { lintColors, lintWords, seenWords } from './lintWords'

const issue = (over: Partial<DesignLintIssueDTO> & Pick<DesignLintIssueDTO, 'rule_id'>): DesignLintIssueDTO => ({ issue_id: over.rule_id, severity: 'warn', category: 'layout', channel: 'deterministic', locator: 'body', message: `${over.rule_id} message`, ...over })
const report = (issues: DesignLintIssueDTO[], over: Partial<DesignLintReportDTO> = {}): DesignLintReportDTO => ({ schema: 'yeisme.design-lint.v1', domain: 'weft.prototype', target_id: 's', revision: '1', deterministic: true, composite_score: 8, passed: true, issues, ...over })
const seen = (over: Partial<CritiqueIssueDTO>): CritiqueIssueDTO => ({ axis: 'runtime', severity: 'error', message: 'x', ...over })

/** Every rule of `internal/prototype/design_lint.go`, with the evidence it sends. A rule without words of its own would speak English. */
const RULES: Record<string, Record<string, unknown>> = {
  'antislop.purple_glow': { match: 'linear-gradient(#7c3aed' }, 'antislop.rounded_card_wall': { card_count: 9, heavy_radius_rules: 3 }, 'antislop.three_card_row': { card_count: 3 }, 'antislop.lorem_placeholder': { match: 'Lorem ipsum' }, 'antislop.emoji_chrome': { tag: 'button', emoji: '🚀' },
  'a11y.wcag_contrast': { ratio: 2.41, fg: '#999999', bg: 'rgb(255, 255, 255)' }, 'a11y.unlabeled_control': { count: 1 }, 'a11y.missing_alt': { count: 4 }, 'a11y.small_touch_target': { px: 20, min_recommended_px: 36 }, 'a11y.missing_viewport': {},
  'typography.cjk_orphan_punctuation': { match: '，' }, 'typography.font_fallback': { font_family: 'Söhne' }, 'typography.tiny_body_text': { font_size_px: 11 },
  'layout.horizontal_overflow': { scroll_width: 1400, viewport_width: 390 }, 'layout.excessive_nesting': { max_depth: 15, limit: 12 }, 'layout.mixed_sibling_radius': { distinct_radii_px: [4, 8, 12, 16] },
  'brand.off_palette_hex': { off_palette_hex: ['#B91C1C', '#16794B'] }, 'states.missing_empty_error': { missing_states: ['empty', 'error'] },
}

describe('the check in plain words', () => {
  it.each(Object.entries(RULES))('has words of its own for %s in both languages', (rule_id, evidence) => {
    const found = issue({ rule_id, evidence })
    for (const zh of [true, false]) {
      const { title, help } = lintWords(found, zh)
      expect(title).not.toContain('message')
      expect(`${title}${help ?? ''}`).not.toMatch(/undefined|NaN|null/)
      expect(/[\u4e00-\u9fff]/.test(title)).toBe(zh)
    }
    // Without the numbers it still says something that makes sense.
    expect(`${lintWords(issue({ rule_id }), true).title}${lintWords(issue({ rule_id }), false).title}`).not.toMatch(/undefined|NaN|null/)
  })

  it('counts in English as one does', () => {
    expect(lintWords(issue({ rule_id: 'a11y.unlabeled_control', evidence: { count: 1 } }), false).title).toBe('One button without a name')
    expect(lintWords(issue({ rule_id: 'a11y.missing_alt', evidence: { count: 4 } }), false).title).toBe('4 pictures without a description')
  })

  it('lets a rule it does not know, and a suggestion, speak for themselves', () => {
    expect(lintWords(issue({ rule_id: 'new.rule', message: 'Something new.' }), true).title).toBe('Something new.')
    expect(lintWords(issue({ rule_id: 'a11y.missing_alt', channel: 'advisory', message: 'The tone is loud.' }), true).title).toBe('The tone is loud.')
  })

  it('shows the colours a finding is about', () => {
    expect(lintColors(issue({ rule_id: 'brand.off_palette_hex', evidence: RULES['brand.off_palette_hex'] }))).toEqual(['#B91C1C', '#16794B'])
    expect(lintColors(issue({ rule_id: 'a11y.wcag_contrast', evidence: RULES['a11y.wcag_contrast'] }))).toEqual(['#999999', 'rgb(255, 255, 255)'])
    expect(lintColors(issue({ rule_id: 'x', evidence: { off_palette_hex: ['url(javascript:1)'] } }))).toEqual([])
  })

  it('says what was seen while the page ran', () => {
    expect(seenWords(seen({ message: 'Live runtime error: x is not defined (line 3)' }), true)).toEqual({ title: '脚本出错了', help: 'x is not defined' })
    expect(seenWords(seen({ message: 'Interactive navigation target "pay" does not match any screen slug in this prototype.' }), true).help).toContain('「pay」')
    expect(seenWords(seen({ message: 'Contrast ratio 2.4:1', suggestion: 'Darken it' }), true)).toEqual({ title: 'Contrast ratio 2.4:1', help: 'Darken it' })
  })
})

describe('what stands in the way', () => {
  const ERROR = issue({ rule_id: 'a11y.missing_alt', severity: 'error', category: 'a11y', locator: 'img.hero' })
  const WARN = issue({ rule_id: 'typography.tiny_body_text', category: 'typography', locator: 'style' })
  const IDEA = issue({ rule_id: 'brand.tone', category: 'brand', channel: 'advisory', severity: 'error', locator: '.cta' })

  it('puts the pressing things first and keeps opinions out of the verdict', () => {
    const findings = findingsOf(report([WARN, IDEA, ERROR]), [], true)
    expect(findings.map((f) => f.weight)).toEqual(['must', 'better', 'idea'])
    expect(verdictOf(report([WARN, IDEA, ERROR], { passed: false }), findings)).toEqual({ score: 80, passed: false, must: 1, better: 1 })
    expect(verdictOf(report([IDEA]), findingsOf(report([IDEA]), [], true)).passed).toBe(true)
  })

  it('points only at what can be seen in the picture', () => {
    const [must, better] = findingsOf(report([WARN, ERROR]), [], true)
    expect(must.selector).toBe('img.hero')
    expect(better.selector).toBeUndefined()
  })

  it('does not say twice what the check and the older look both know', () => {
    const twice = [seen({ axis: 'contrast', selector: 'p' }), seen({ axis: 'copy' }), seen({ axis: 'layout', selector: 'head' }), seen({ axis: 'a11y', selector: 'img:not([alt])' })]
    expect(findingsOf(report([]), [...twice, seen({ axis: 'a11y', selector: 'main', severity: 'info' }), seen({ axis: 'media', selector: 'img.x' })], true).map((f) => f.told.axis)).toEqual(['media', 'a11y'])
  })

  it('knows what can be mended together, and what is fine', () => {
    expect(findingsOf(report([WARN, ERROR]), [seen({ axis: 'links', selector: '[x]' }), seen({ axis: 'runtime' })], true).filter((f) => f.mended).map((f) => f.id)).toEqual(['a11y.missing_alt', 'seen-0'])
    expect(cleanCategories(report([WARN, IDEA]), true)).toEqual(['看得清、点得着', '模板感', '布局', '颜色', '空的和出错的样子'])
  })

  it('counts to a hundred', () => {
    expect([0, 6, 7.2, 8.6, 10, 86, 120, -3, Number.NaN].map(normalizeLintScore)).toEqual([0, 60, 72, 86, 100, 86, 100, 0, 0])
  })
})
