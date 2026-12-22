import type { CSSProperties } from 'react'
import type { DesignLintReportDTO, DesignLintSeverity } from '../../api/endpoints/v3Interop'
import type { V3InteropT } from '../../i18n/v3InteropCopy'
import { gaugeAngle, gaugePoint, LINT_PASS_FLOOR, LINT_SEVERITY_ORDER, SEVERITY_TONE } from './designLintModel'

const ARC_R = 40
const START = gaugePoint(0, ARC_R)
const END = gaugePoint(100, ARC_R)
/** 270° from the bottom-left (0) over the top to the bottom-right (100); clockwise, large arc. */
const ARC_D = `M ${START.x} ${START.y} A ${ARC_R} ${ARC_R} 0 1 1 ${END.x} ${END.y}`
const TICKS = Array.from({ length: 11 }, (_, i) => i * 10)

const SEVERITY_TOP: Record<DesignLintSeverity, string> = {
  error: 'before:bg-[var(--danger)]',
  warn: 'before:bg-[var(--star)]',
  info: 'before:bg-[var(--signal)]',
}

/**
 * The Lint 2.0 scorecard as an instrument: a 270° dial with ticks, a notch at the gate floor and a bead
 * riding the arc to the score; the verdict inked as a rubber stamp; the deterministic severities as three
 * readouts (a clean one stays quiet). Arc and bead draw in together and ease to a new score on a re-lint.
 */
export function LintScorecard({
  report,
  score,
  severities,
  t,
}: {
  report: DesignLintReportDTO
  score: number
  severities: Record<DesignLintSeverity, number>
  t: V3InteropT
}) {
  const tone = report.passed ? 'text-[var(--ok)]' : 'text-[var(--danger)]'
  return (
    <div data-testid="lint-scorecard" className="at-sheet space-y-3 rounded-[14px] border border-[var(--line)] bg-[var(--bg-surface)] p-3">
      <div className="flex items-start gap-3">
        <ScoreGauge score={score} passed={report.passed} label={t('lint.score', { score })} />
        <div className="min-w-0 flex-1 space-y-2 pt-1">
          <span
            key={`${report.revision}-${report.passed}`}
            data-testid="lint-gate-pill"
            data-passed={report.passed}
            className={`v3-stamp inline-block rounded-[6px] px-2.5 py-1 font-mono text-[12px] font-bold uppercase tracking-[0.18em] ${tone}`}
          >
            {report.passed ? t('lint.pass') : t('lint.fail')}
          </span>
          <p className="at-caption">{t('lint.gateRule', { floor: LINT_PASS_FLOOR })}</p>
          <div className="at-folio">
            {t('lint.composite', { score: report.composite_score.toFixed(1) })} · {t('lint.revision', { rev: report.revision })}
          </div>
        </div>
      </div>
      <div data-testid="lint-severity-counters" className="grid grid-cols-3 gap-1.5">
        {LINT_SEVERITY_ORDER.map((sev) => {
          const n = severities[sev]
          return (
            <span
              key={sev}
              data-testid={`lint-count-${sev}`}
              data-zero={n === 0}
              className={`at-well relative flex min-w-0 items-baseline gap-1.5 overflow-hidden rounded-[9px] px-2 pb-1.5 pt-2 before:absolute before:inset-x-0 before:top-0 before:h-[2px] ${
                n > 0 ? SEVERITY_TOP[sev] : 'before:bg-[var(--line)]'
              }`}
            >
              <span key={n} className={`v3-pop at-numeral text-[18px] leading-none ${n > 0 ? SEVERITY_TONE[sev].text : 'text-[var(--ink-3)]'}`}>
                {n}
              </span>
              <span className={`truncate text-[10px] ${n > 0 ? 'text-[var(--ink-2)]' : 'text-[var(--ink-3)]'}`}>{t(`lint.${sev}`)}</span>
            </span>
          )
        })}
      </div>
    </div>
  )
}

/** 0-100 dial. The arc uses pathLength 100, so the dash offset is simply 100 - score. */
function ScoreGauge({ score, passed, label }: { score: number; passed: boolean; label: string }) {
  const tone = passed ? 'stroke-[var(--ok)]' : 'stroke-[var(--danger)]'
  const notchIn = gaugePoint(LINT_PASS_FLOOR, ARC_R - 8)
  const notchOut = gaugePoint(LINT_PASS_FLOOR, ARC_R + 7)
  return (
    <div role="img" aria-label={label} data-testid="lint-score-ring" data-score={score} className="relative h-[88px] w-[88px] shrink-0">
      <svg viewBox="0 0 100 100" className="h-full w-full" aria-hidden="true">
        <circle cx="50" cy="50" r="47" className="fill-[var(--bg-well)]" />
        {TICKS.map((v) => {
          const major = v % 50 === 0
          const a = gaugePoint(v, ARC_R - (major ? 10 : 8))
          const b = gaugePoint(v, ARC_R - 5.5)
          return (
            <line
              key={v}
              x1={a.x}
              y1={a.y}
              x2={b.x}
              y2={b.y}
              strokeWidth={major ? 1.4 : 0.9}
              strokeLinecap="round"
              className={major ? 'stroke-[var(--ink-3)]' : 'stroke-[var(--line-strong)]'}
            />
          )
        })}
        <path d={ARC_D} fill="none" strokeWidth="6" strokeLinecap="round" className="stroke-[var(--line)]" />
        <path
          d={ARC_D}
          fill="none"
          strokeWidth="6"
          strokeLinecap="round"
          pathLength={100}
          strokeDasharray="100"
          style={{ strokeDashoffset: 100 - score }}
          className={`v3-ring-arc ${tone}`}
        />
        <line x1={notchIn.x} y1={notchIn.y} x2={notchOut.x} y2={notchOut.y} strokeWidth="1.6" strokeLinecap="round" className="stroke-[var(--ink-2)]" />
      </svg>
      <span
        aria-hidden="true"
        className={`v3-bead absolute inset-0 ${passed ? 'text-[var(--ok)]' : 'text-[var(--danger)]'}`}
        style={{ '--v3-angle': `${Math.round(gaugeAngle(score) * 10) / 10}deg` } as CSSProperties}
      />
      <span className="absolute inset-x-0 top-[30px] flex flex-col items-center">
        <span className="at-numeral text-[22px] leading-none text-[var(--ink)]">{score}</span>
        <span className="at-folio mt-0.5 text-[9px] leading-none">/100</span>
      </span>
    </div>
  )
}
