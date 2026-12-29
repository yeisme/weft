import type { CritiqueIssueDTO } from '../../api/endpoints/prototypes'
import type { DesignLintIssueDTO, DesignLintReportDTO } from '../../api/endpoints/v3Interop'
import { MENDED_AT_ONCE } from './lintFixes'
import { lintColors, lintWords, seenWords, type FindingWords } from './lintWords'

/** One thing that is wrong with a screen, whoever found it. */
export interface Finding extends FindingWords {
  id: string
  /** `must` stands in the way, `better` does not, and `idea` is somebody's opinion. */
  weight: 'must' | 'better' | 'note' | 'idea'
  /** Where it is, when that is something one can see. */
  selector?: string
  colors: string[]
  /** The rule behind it, for whoever wants to look it up. */
  rule?: string
  /** The finding of the check, when it comes from there. */
  lint?: DesignLintIssueDTO
  /** How it is told to the Agent. */
  told: CritiqueIssueDTO
  /** The daemon can mend it together with the others. */
  mended: boolean
}

export const WEIGHTS = ['must', 'better', 'note', 'idea'] as const

const WEIGHT_OF: Record<string, Finding['weight']> = { error: 'must', high: 'must', warn: 'better', warning: 'better', medium: 'better', info: 'note', low: 'note' }

/** The check counts from 0 to 10 and the page shows 0 to 100. */
export function normalizeLintScore(composite: number): number {
  if (!Number.isFinite(composite)) return 0
  return Math.round(Math.min(100, Math.max(0, composite <= 10 ? composite * 10 : composite)))
}

/** The mark a screen has to reach, on the same scale: `score >= 6.0` in `internal/prototype/design_lint.go`. */
export const LINT_PASS_FLOOR = 60

/** `style`, `:root` and the like are places in the source. There is nothing to point at in the picture. */
const NOWHERE = new Set(['', 'style', 'inline-style', ':root', 'head', 'body', 'main', 'dom', 'grid', 'button,a,input', 'button:empty'])
const visible = (selector: string | undefined) => (selector && !NOWHERE.has(selector) && !/^(?:script|link|img:not)/.test(selector) ? selector : undefined)

/** The older look at a screen knows most of what the check knows. Only what the check cannot see is worth saying twice. */
const KNOWN_TWICE = new Set(['contrast', 'copy', 'layout'])
const isKnown = ({ axis, selector }: CritiqueIssueDTO) => KNOWN_TWICE.has(axis) || (axis === 'a11y' && selector !== 'main')

export function lintIssueToCritique(issue: DesignLintIssueDTO): CritiqueIssueDTO {
  return { axis: issue.category, severity: issue.severity, selector: issue.locator || undefined, message: `${issue.rule_id}: ${issue.message}`, suggestion: issue.autofix?.summary }
}

/** Everything that was found, the most pressing first. */
export function findingsOf(report: DesignLintReportDTO | undefined, seen: readonly CritiqueIssueDTO[] | undefined, zh: boolean): Finding[] {
  const checked = (report?.issues ?? []).map((lint): Finding => ({
    ...lintWords(lint, zh), id: lint.issue_id, weight: lint.channel === 'advisory' ? 'idea' : WEIGHT_OF[lint.severity] ?? 'note',
    selector: visible(lint.locator), colors: lintColors(lint), rule: lint.rule_id, lint, told: lintIssueToCritique(lint), mended: MENDED_AT_ONCE.has(lint.rule_id),
  }))
  const watched = (seen ?? []).filter((issue) => !isKnown(issue)).map((issue, i): Finding => ({
    ...seenWords(issue, zh), id: `seen-${i}`, weight: WEIGHT_OF[issue.severity] ?? 'note', selector: visible(issue.selector), colors: [], told: issue,
    mended: MENDED_AT_ONCE.has(issue.axis) || MENDED_AT_ONCE.has(`${issue.axis} ${issue.selector ?? ''}`),
  }))
  const all = [...checked, ...watched]
  return WEIGHTS.flatMap((weight) => all.filter((finding) => finding.weight === weight))
}

/** Whether the screen can be handed over, and why not. A script that fails counts, though the check itself never runs one. */
export function verdictOf(report: DesignLintReportDTO, findings: readonly Finding[]) {
  const count = (weight: Finding['weight']) => findings.filter((finding) => finding.weight === weight).length
  const must = count('must')
  return { score: normalizeLintScore(report.composite_score), passed: report.passed && must === 0, must, better: count('better') }
}

const CATEGORIES: Record<string, readonly [string, string]> = {
  a11y: ['看得清、点得着', 'Reading and reaching'], antislop: ['模板感', 'Template looks'], typography: ['排版', 'Typography'], layout: ['布局', 'Layout'], brand: ['颜色', 'Colours'], states: ['空的和出错的样子', 'Empty and failing states'],
}

/** What was looked at and is fine. */
export function cleanCategories(report: DesignLintReportDTO, zh: boolean): string[] {
  const hit = new Set<string>(report.issues.filter((issue) => issue.channel !== 'advisory').map((issue) => issue.category))
  return Object.entries(CATEGORIES).filter(([id]) => !hit.has(id)).map(([, name]) => name[zh ? 0 : 1])
}
