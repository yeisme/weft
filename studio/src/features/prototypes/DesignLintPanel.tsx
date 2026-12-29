import type { CSSProperties } from 'react'
import { useQuery } from '@tanstack/react-query'
import { RefreshCw } from 'lucide-react'
import type { DesignSystemDTO, PrototypeScreenDTO, ScreenObservationDTO } from '../../api/endpoints/prototypes'
import { lintPrototypeScreen, v3InteropQueryKeys } from '../../api/endpoints/v3Interop'
import { AsyncState } from '../../components/ui/AsyncState'
import { Button } from '../../components/ui/Button'
import { useI18nStore } from '../../i18n'
import { cleanCategories, findingsOf, LINT_PASS_FLOOR, verdictOf, WEIGHTS, type Finding } from './designLintModel'
import { fixFor, type SourceFix } from './lintFixes'
import { LintFinding } from './LintFinding'

export interface DesignLintPanelProps {
  prototypeId: string
  screen: Pick<PrototypeScreenDTO, 'id' | 'revision' | 'title' | 'html' | 'critique'>
  system?: DesignSystemDTO
  seen?: ScreenObservationDTO | null
  busy?: boolean
  onPoint?: (selector: string) => void
  onFix?: (finding: Finding, fix: SourceFix) => void
  /** Mends everything at once that can be mended without anybody's opinion. */
  onMendAll?: () => void
  onAskAgent?: (finding: Finding) => void
}

const GROUPS: Record<Finding['weight'], readonly [string, string]> = { must: ['必须改', 'Must change'], better: ['改了更好', 'Would be better'], note: ['可以看看', 'Worth a look'], idea: ['另外的建议', 'Other ideas'] }

/**
 * Whether the screen can be handed over: one number, one sentence, and what is still wrong. It looks again by itself with every
 * new version, and the last answer stays until the next one is there.
 */
export function DesignLintPanel({ prototypeId, screen, system, seen, busy = false, onPoint, onFix, onMendAll, onAskAgent }: DesignLintPanelProps) {
  const zh = useI18nStore((s) => s.locale) === 'zh-CN'
  const query = useQuery({
    queryKey: v3InteropQueryKeys.lint(prototypeId, screen.id, screen.revision),
    queryFn: () => lintPrototypeScreen(prototypeId, screen.id),
    placeholderData: (last, was) => (was?.queryKey[2] === screen.id ? last : undefined),
    staleTime: 60_000, retry: false,
  })
  const report = query.data
  const findings = findingsOf(report, screen.critique?.issues, zh)
  const verdict = report && verdictOf(report, findings)
  const mended = findings.filter((finding) => finding.mended).length
  const clean = report ? cleanCategories(report, zh) : []
  const colors = system?.tokens?.colors

  return (
    <div data-testid="design-lint-panel">
      <AsyncState isLoading={query.isPending} error={!report && query.isError ? query.error : undefined} onRetry={() => void query.refetch()}>
        {verdict && report && (
          <>
            <section className="weft-verdict" data-testid="lint-verdict" data-passed={verdict.passed} data-score={verdict.score}>
              <button type="button" className="weft-icon-btn" data-testid="lint-run-btn" aria-label={zh ? '再检查一次' : 'Check again'} title={zh ? '再检查一次' : 'Check again'} disabled={query.isFetching} onClick={() => void query.refetch()}>
                <RefreshCw size={15} className={query.isFetching ? 'motion-safe:animate-spin' : undefined} />
              </button>
              <b>{verdict.score}<small>/ 100</small></b>
              <div className="weft-verdict-line" style={{ '--floor': `${LINT_PASS_FLOOR}%` } as CSSProperties} aria-hidden="true"><div className="weft-meter"><i style={{ transform: `scaleX(${verdict.score / 100})` }} /></div></div>
              <p>{verdictWords(verdict, zh)}</p>
              <small>{zh ? `第 ${report.revision} 版 · ${LINT_PASS_FLOOR} 分以上、没有必须改的，才算过` : `Version ${report.revision} · passes with ${LINT_PASS_FLOOR} or more and nothing that must change`}</small>
              {mended > 0 && onMendAll && <footer><Button data-testid="proto-autofix-btn" loading={busy} onClick={onMendAll}>{zh ? `自动改好 ${mended} 处` : mended === 1 ? 'Mend one of them' : `Mend ${mended} of them`}</Button></footer>}
            </section>

            {WEIGHTS.map((weight) => {
              const mine = findings.filter((finding) => finding.weight === weight)
              return mine.length > 0 && (
                <section key={weight} data-testid={`lint-group-${weight}`}>
                  <h3>{GROUPS[weight][zh ? 0 : 1]}<small>{mine.length}</small></h3>
                  <ul>{mine.map((finding) => <LintFinding key={finding.id} finding={finding} busy={busy} fixOf={(one) => (one.lint ? fixFor(one.lint, screen.html, colors) : null)} onFix={onFix} onPoint={onPoint} onAskAgent={onAskAgent} />)}</ul>
                </section>
              )
            })}

            <h3>{zh ? '没有问题的' : 'What is fine'}</h3>
            <p className="weft-bench-fine" data-testid="lint-clean">{[...clean, ...running(seen, zh)].join(zh ? '、' : ', ') || (zh ? '这次没有' : 'Nothing this time')}</p>
          </>
        )}
      </AsyncState>
    </div>
  )
}

function verdictWords({ passed, must, better }: { passed: boolean; must: number; better: number }, zh: boolean): string {
  if (must) return zh ? `还不能交，有 ${must} 处必须改` : `Not ready: ${must} must change`
  if (!passed) return zh ? '还不能交，小毛病太多' : 'Not ready: too many small things'
  if (better) return zh ? `可以交了，还有 ${better} 处能更好` : `Ready, and ${better} could be better`
  return zh ? '可以交了' : 'Ready'
}

/** What was seen to work while the page ran. Nothing is said about what was not looked at yet. */
function running(seen: ScreenObservationDTO | null | undefined, zh: boolean): string[] {
  if (!seen) return []
  return [
    ...(seen.runtime_errors?.length ? [] : [zh ? '脚本没有报错' : 'no script fails']),
    ...(seen.horizontal_overflow ? [] : [zh ? '宽度放得下' : 'it fits the width']),
    ...(seen.broken_images?.length ? [] : [zh ? '图片都在' : 'all pictures show']),
  ]
}
