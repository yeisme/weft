import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { Check, ChevronRight, Crosshair, Sparkles, Wand2 } from 'lucide-react'
import type { DesignLintIssueDTO } from '../../api/endpoints/v3Interop'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import type { V3InteropT } from '../../i18n/v3InteropCopy'
import { patchTokens } from '../ai/v3SpecimenModel'
import { formatPatchValue, lintCategoryLabel, SEVERITY_TONE } from './designLintModel'

export interface LintIssueActions {
  busy?: boolean
  onHighlightSelector?: (selector: string) => void
  onApproveFix?: (issue: DesignLintIssueDTO) => void
  onAskAgent?: (issue: DesignLintIssueDTO) => void
  /** Resolves a `--ds-*` custom property to the prototype's colour, when its design system is loaded. */
  resolveToken?: (name: string) => string | undefined
}

/**
 * One finding: severity rail, monospace rule id, a locator chip that rings as it sends the selector to the
 * preview, and the Approve-Before-Apply AutoFix sheet with a before / after diff whose colours and tokens
 * are shown as swatches. Blocking errors are spotlighted: lifted higher, with a heavier rail.
 */
export function DesignLintIssueCard({
  issue,
  index,
  t,
  busy = false,
  onHighlightSelector,
  onApproveFix,
  onAskAgent,
  resolveToken,
}: { issue: DesignLintIssueDTO; index: number; t: V3InteropT } & LintIssueActions) {
  const [open, setOpen] = useState(false)
  const [sent, setSent] = useState(0)
  const timer = useRef<number | undefined>(undefined)
  useEffect(() => () => window.clearTimeout(timer.current), [])
  const tone = SEVERITY_TONE[issue.severity] ?? SEVERITY_TONE.info
  const fix = issue.autofix?.supported ? issue.autofix : undefined
  const advisory = issue.channel === 'advisory'
  const spotlight = !advisory && issue.severity === 'error'
  const locate = () => {
    onHighlightSelector?.(issue.locator)
    setSent((n) => n + 1)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setSent(0), 1600)
  }
  return (
    <li
      data-testid={`lint-issue-${issue.issue_id}`}
      data-channel={issue.channel}
      data-spotlight={spotlight || undefined}
      style={{ '--v3-i': index } as CSSProperties}
      className={`v3-rise relative space-y-1.5 rounded-[11px] border p-2.5 pl-3.5 before:pointer-events-none before:absolute before:inset-y-2.5 before:left-0 before:rounded-full ${tone.rail} ${
        advisory
          ? 'border-[var(--line)] bg-transparent before:w-[2px]'
          : spotlight
            ? 'at-sheet border-[var(--danger-border)] bg-[var(--bg-surface)] before:w-[3px]'
            : 'at-paper border-[var(--line)] bg-[var(--bg-surface)] before:w-[2px]'
      }`}
    >
      <div className="flex flex-wrap items-center gap-1.5">
        <span className={`rounded-full border px-1.5 py-px font-mono text-[9px] font-semibold uppercase tracking-[0.08em] ${tone.chip}`}>
          {t(`lint.${issue.severity}`)}
        </span>
        <span className="at-caption">{lintCategoryLabel(issue.category, t)}</span>
        {issue.platform && <span className="at-folio">· {issue.platform}</span>}
      </div>
      <div className="break-all font-mono text-[11px] font-semibold text-[var(--ink)]">{issue.rule_id}</div>
      <p className="text-[11px] leading-snug text-[var(--ink-2)]">{issue.message}</p>
      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
        {issue.locator && onHighlightSelector && (
          <button
            type="button"
            data-testid={`lint-locate-${issue.issue_id}`}
            title={t('lint.locate')}
            aria-label={`${t('lint.locate')}: ${issue.locator}`}
            onClick={locate}
            className="v3-tint inline-flex max-w-[170px] cursor-pointer items-center gap-1 rounded-[var(--radius-chip)] border border-[var(--line)] bg-[var(--bg-well)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--signal)]"
          >
            <span key={sent} className={`inline-flex rounded-full ${sent > 0 ? 'v3-ping' : ''}`}>
              <Crosshair className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
            </span>
            <span className="truncate">{issue.locator}</span>
          </button>
        )}
        {sent > 0 && (
          <span role="status" className="v3-rise inline-flex items-center gap-0.5 text-[10px] text-[var(--ok)]">
            <Check className="h-2.5 w-2.5" aria-hidden="true" />
            {t('lint.located')}
          </span>
        )}
        {fix ? (
          <button
            type="button"
            aria-expanded={open}
            data-testid={`lint-autofix-toggle-${issue.issue_id}`}
            onClick={() => setOpen((v) => !v)}
            className={`v3-tint inline-flex cursor-pointer items-center gap-1 rounded-[var(--radius-chip)] px-1.5 py-0.5 text-[10px] font-medium ${
              open ? 'text-[var(--ink)]' : 'text-[var(--ink-2)]'
            }`}
          >
            <Wand2 className="h-2.5 w-2.5" aria-hidden="true" />
            <span>{t('lint.autofix', { risk: fix.risk_level ?? 'R1' })}</span>
            <ChevronRight
              aria-hidden="true"
              className={`h-2.5 w-2.5 transition-transform duration-[var(--dur-micro)] ease-[var(--ease-spring)] motion-reduce:transition-none ${open ? 'rotate-90' : ''}`}
            />
          </button>
        ) : (
          onAskAgent && (
            <button
              type="button"
              data-testid={`lint-ask-agent-${issue.issue_id}`}
              onClick={() => onAskAgent(issue)}
              className="v3-tint inline-flex cursor-pointer items-center gap-1 rounded-[var(--radius-chip)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--ink-2)]"
            >
              <Sparkles className="h-2.5 w-2.5" aria-hidden="true" />
              <span>{t('lint.askAgent')}</span>
            </button>
          )
        )}
      </div>
      {fix && open && (
        <div data-testid={`lint-autofix-${issue.issue_id}`} className="v3-unfold at-well space-y-2.5 rounded-[10px] p-2.5">
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <span className="at-kicker">{t('lint.approveTitle')}</span>
            <Badge tone={fix.risk_level === 'R2' ? 'star' : 'ok'} className="shrink-0 whitespace-nowrap">
              {fix.risk_level === 'R2' ? t('lint.riskR2') : t('lint.riskR1')}
            </Badge>
          </div>
          {fix.summary && <p className="text-[11px] leading-snug text-[var(--ink)]">{fix.summary}</p>}
          {fix.patch_preview && Object.keys(fix.patch_preview).length > 0 && (
            <PatchPreview patch={fix.patch_preview} label={t('lint.patch')} t={t} resolveToken={resolveToken} />
          )}
          <p className="at-caption">{t('lint.approveHint')}</p>
          <div className="flex flex-wrap gap-1.5">
            {onApproveFix && (
              <Button size="xs" variant="primary" disabled={busy} data-testid={`lint-approve-${issue.issue_id}`} onClick={() => onApproveFix(issue)}>
                <Wand2 className="h-3 w-3" />
                <span>{t('lint.applyFix')}</span>
              </Button>
            )}
            {onAskAgent && (
              <Button size="xs" variant="ghost" data-testid={`lint-ask-agent-${issue.issue_id}`} onClick={() => onAskAgent(issue)}>
                <Sparkles className="h-3 w-3" />
                <span>{t('lint.askAgent')}</span>
              </Button>
            )}
          </div>
        </div>
      )}
    </li>
  )
}

/** `old_text` → `new_text` as a before / after diff with token swatches; any other key as a labelled row. */
function PatchPreview({
  patch,
  label,
  t,
  resolveToken,
}: {
  patch: Record<string, unknown>
  label: string
  t: V3InteropT
  resolveToken?: (name: string) => string | undefined
}) {
  const { old_text: oldText, new_text: newText, ...rest } = patch
  return (
    <div className="space-y-1">
      <div className="at-folio">{label}</div>
      {(oldText !== undefined || newText !== undefined) && (
        <div className="overflow-hidden rounded-[8px] border border-[var(--line)] bg-[var(--bg-surface)] font-mono text-[10px] leading-relaxed">
          {oldText !== undefined && (
            <DiffLine kind="old" caption={t('lint.before')} text={formatPatchValue(oldText)} resolveToken={resolveToken} />
          )}
          {newText !== undefined && (
            <DiffLine kind="new" caption={t('lint.after')} text={formatPatchValue(newText)} resolveToken={resolveToken} />
          )}
        </div>
      )}
      {Object.keys(rest).length > 0 && (
        <dl className="space-y-0.5 font-mono text-[10px]">
          {Object.entries(rest).map(([key, value]) => (
            <div key={key} className="flex gap-2">
              <dt className="shrink-0 text-[var(--ink-3)]">{key}</dt>
              <dd className="min-w-0 break-all text-[var(--ink)]">{formatPatchValue(value)}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  )
}

function DiffLine({
  kind,
  caption,
  text,
  resolveToken,
}: {
  kind: 'old' | 'new'
  caption: string
  text: string
  resolveToken?: (name: string) => string | undefined
}) {
  const tokens = patchTokens(text)
  const old = kind === 'old'
  return (
    <div className={`px-2 py-1.5 ${old ? 'bg-[var(--danger-bg)] text-[var(--danger)]' : 'bg-[var(--ok-bg)] text-[var(--ok)]'}`}>
      <span className="sr-only">{caption}: </span>
      <div className="[overflow-wrap:anywhere]">{`${old ? '−' : '+'} ${text}`}</div>
      {tokens.length > 0 && (
        <div aria-hidden="true" className="mt-1 flex flex-wrap gap-1 pl-3">
          {tokens.map((tok) => {
            const hex = tok.kind === 'color' ? tok.value : resolveToken?.(tok.value)
            return (
              <span
                key={`${tok.kind}-${tok.value}`}
                className="inline-flex items-center gap-1 rounded-full border border-[var(--line)] bg-[var(--bg-surface)] py-px pl-[3px] pr-1.5 text-[9.5px] text-[var(--ink-2)]"
              >
                <span
                  className={`v3-swatch inline-block h-2.5 w-2.5 rounded-full ${hex ? '' : 'bg-[var(--bg-well)]'}`}
                  style={hex ? { backgroundColor: hex } : undefined}
                />
                {tok.kind === 'var' && hex ? `${tok.value} · ${hex.toUpperCase()}` : tok.value}
              </span>
            )
          })}
        </div>
      )}
    </div>
  )
}
