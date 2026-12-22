import type { CritiqueIssueDTO } from '../../api/endpoints/prototypes'
import type { DesignLintIssueDTO, DesignLintSeverity } from '../../api/endpoints/v3Interop'
import type { V3InteropKey, V3InteropT } from '../../i18n/v3InteropCopy'

/** Pure rules behind the Design Lint 2.0 drawer (yeisme.design-lint.v1). */

/** The deterministic composite is 0-10; the ring reads 0-100. Values above 10 are taken as already 0-100. */
export function normalizeLintScore(composite: number): number {
  if (!Number.isFinite(composite)) return 0
  const pct = composite <= 10 ? composite * 10 : composite
  return Math.round(Math.min(100, Math.max(0, pct)))
}

/** Deterministic findings are the gate; advisory findings never touch pass/fail or the score. */
export function splitLintChannels(issues: readonly DesignLintIssueDTO[]) {
  return {
    deterministic: issues.filter((i) => i.channel !== 'advisory'),
    advisory: issues.filter((i) => i.channel === 'advisory'),
  }
}

export function countLintSeverities(issues: readonly DesignLintIssueDTO[]): Record<DesignLintSeverity, number> {
  const out: Record<DesignLintSeverity, number> = { error: 0, warn: 0, info: 0 }
  for (const i of issues) if (i.severity in out) out[i.severity] += 1
  return out
}

/** The fixed filter row, plus any other category the report actually contains (e.g. `safezone`). */
export const LINT_CATEGORY_FILTERS = ['all', 'a11y', 'antislop', 'typography', 'layout', 'brand', 'states'] as const

export function lintCategoryOptions(issues: readonly DesignLintIssueDTO[]): Array<{ value: string; count: number }> {
  const counts = new Map<string, number>()
  for (const i of issues) counts.set(i.category, (counts.get(i.category) ?? 0) + 1)
  const fixed: readonly string[] = LINT_CATEGORY_FILTERS
  const extra = [...counts.keys()].filter((c) => !fixed.includes(c)).sort()
  return [...fixed, ...extra].map((value) => ({
    value,
    count: value === 'all' ? issues.length : (counts.get(value) ?? 0),
  }))
}

export function filterLintIssues(issues: readonly DesignLintIssueDTO[], category: string) {
  return category === 'all' ? [...issues] : issues.filter((i) => i.category === category)
}

/**
 * The gate floor of `internal/prototype/design_lint.go` (`passed := detErrors == 0 && score >= 6.0`), on
 * the ring's 0-100 scale. Only drawn as a notch: pass / fail always comes from the report itself.
 */
export const LINT_PASS_FLOOR = 60

/** Score → needle angle on the 270° gauge: 0 sits at -135°, 100 at +135°, straight up is 50. */
export function gaugeAngle(score: number): number {
  return -135 + (Math.min(100, Math.max(0, score)) / 100) * 270
}

/** A point on the gauge arc (viewBox 0 0 100 100, centre 50,50) for a score, at radius `r`. */
export function gaugePoint(score: number, r: number): { x: number; y: number } {
  const rad = ((gaugeAngle(score) - 90) * Math.PI) / 180
  return { x: Math.round((50 + r * Math.cos(rad)) * 100) / 100, y: Math.round((50 + r * Math.sin(rad)) * 100) / 100 }
}

export const LINT_SEVERITY_ORDER: readonly DesignLintSeverity[] = ['error', 'warn', 'info']

/** Findings split into severity groups, blocking first; empty groups are dropped. */
export function groupLintBySeverity(issues: readonly DesignLintIssueDTO[]) {
  return LINT_SEVERITY_ORDER.map((severity) => ({ severity, issues: issues.filter((i) => i.severity === severity) })).filter(
    (g) => g.issues.length > 0,
  )
}

/**
 * Progressive disclosure for the category row: a chip for "all" and for every category that has a
 * finding (plus the active one, so a filter never hides itself), and the fixed categories that came
 * back clean as one quiet list.
 */
export function lintCategoryChips(issues: readonly DesignLintIssueDTO[], active: string) {
  const options = lintCategoryOptions(issues)
  return {
    chips: options.filter((o) => o.value === 'all' || o.count > 0 || o.value === active),
    clean: options.filter((o) => o.value !== 'all' && o.count === 0 && o.value !== active).map((o) => o.value),
  }
}

const CATEGORY_KEY: Record<string, V3InteropKey> = {
  a11y: 'lint.cat.a11y',
  antislop: 'lint.cat.antislop',
  typography: 'lint.cat.typography',
  layout: 'lint.cat.layout',
  brand: 'lint.cat.brand',
  states: 'lint.cat.states',
  safezone: 'lint.cat.safezone',
}

/** A readable name for a lint category; the raw enum stays in the monospace rule id. */
export function lintCategoryLabel(category: string, t: V3InteropT): string {
  const key = CATEGORY_KEY[category]
  return key ? t(key) : category
}

export const SEVERITY_TONE: Record<DesignLintSeverity, { text: string; rail: string; chip: string }> = {
  error: {
    text: 'text-[var(--danger)]',
    rail: 'before:bg-[var(--danger)]',
    chip: 'border-[var(--danger-border)] bg-[var(--danger-bg)] text-[var(--danger)]',
  },
  warn: {
    text: 'text-[var(--star)]',
    rail: 'before:bg-[var(--star)]',
    chip: 'border-[var(--star-border)] bg-[var(--star-bg)] text-[var(--star)]',
  },
  info: {
    text: 'text-[var(--signal)]',
    rail: 'before:bg-[var(--signal)]',
    chip: 'border-[var(--signal-border)] bg-[var(--signal-bg)] text-[var(--signal)]',
  },
}

export const GATE_CHIP = {
  pass: 'border-[var(--ok-border)] bg-[var(--ok-bg)] text-[var(--ok)]',
  fail: 'border-[var(--danger-border)] bg-[var(--danger-bg)] text-[var(--danger)]',
} as const

/** Renders a patch-preview value: strings as-is, everything else as compact JSON. */
export function formatPatchValue(value: unknown): string {
  if (typeof value === 'string') return value
  try {
    return JSON.stringify(value)
  } catch {
    return String(value)
  }
}

/** Maps a lint finding onto the critique-issue shape the workbench's "Ask Agent" hand-off expects. */
export function lintIssueToCritique(issue: DesignLintIssueDTO): CritiqueIssueDTO {
  return {
    axis: issue.category,
    severity: issue.severity,
    selector: issue.locator || undefined,
    message: `${issue.rule_id}: ${issue.message}`,
    suggestion: issue.autofix?.summary,
  }
}
