import { Fragment, useMemo } from 'react'
import { ChevronRight, Loader2, RotateCcw } from 'lucide-react'
import { useI18n } from '../../i18n'
import { RevisionChanges } from './RevisionDiffView'
import { sameState, sizeWords, whenWords, whyWords, type Version } from './revisionWords'
import type { RevisionSnapshot } from './useProjectDocUndo'

/** One version in one line: when it was made, by what, and how much it changed. Pressing the line shows the change. */
export function RevisionCard({ version, cue, before, current, open, readOnly, restoring, onOpen, onRestore }: {
  version: Version
  cue: string
  /** What was there before it. */
  before?: RevisionSnapshot
  current: RevisionSnapshot
  open: boolean
  readOnly: boolean
  /** Whether this one, or another, is being gone back to. */
  restoring: 'this' | 'other' | null
  onOpen: () => void
  onRestore: () => void
}) {
  const { locale, t } = useI18n()
  const zh = locale === 'zh-CN'
  const isCurrent = !version.id
  const same = !isCurrent && sameState(version.state, current)
  const when = version.made ? whenWords(version.made.created_at, zh) : zh ? '更早' : 'Earlier'
  const restoreLabel = version.made
    ? (zh ? `回到 ${when} 的版本` : `Restore version from ${when}`)
    : (zh ? '回到最早的版本' : 'Restore oldest version')
  // Comparing two long texts takes a moment, so it is not done again for every press in the list.
  const size = useMemo(() => (before ? sizeWords(before, version.state, zh) : []), [before, version.state, zh])
  const made = version.made && before
  // Why, how much, and whether it is what one sees anyway: three groups, and the middle one has its clauses.
  const said = [
    [made ? whyWords(version.made!, zh) : zh ? '最早能找回的一版' : 'Oldest saved version'],
    made ? size : [],
    same ? [zh ? '和现在一样' : 'same as current'] : [],
  ].filter((group) => group.length > 0)
  // Each sign stays with the words before it, so that no line begins with one.
  const clauses = said.flatMap((group, i) => group.map((words, j) => ({
    words,
    after: j < group.length - 1 ? (zh ? '，' : ',') : i < said.length - 1 ? '\u00a0·' : '',
  })))

  return (
    <li data-testid={`revision-item-${version.key}`}>
      <div className="weft-line" data-tall="" data-current={open || undefined}>
        <button type="button" className="weft-rev-open" aria-expanded={open} data-testid={`revision-open-${version.key}`} onClick={onOpen}>
          <span className="weft-line-sign"><ChevronRight size={15} aria-hidden="true" data-turn={open || undefined} /></span>
          <span className="weft-line-words">
            <b>{when}{isCurrent && <em>{zh ? '现在这一版' : 'current version'}</em>}{cue && <em>{cue}</em>}</b>
            <small data-wrap="" data-testid={`revision-diff-${version.key}`}>
              {clauses.map(({ words, after }, i) => (
                <Fragment key={i}>
                  <span className="weft-rev-clause">{words}{after}</span>
                  {after && after !== '，' && ' '}
                </Fragment>
              ))}
            </small>
          </span>
        </button>
        {!isCurrent && !same && !readOnly && (
          <span className="weft-line-acts" data-on={restoring === 'this' || undefined}>
            <button type="button" className="weft-tool" data-testid={`revision-restore-${version.key}`} disabled={restoring !== null}
              aria-label={cue ? `${restoreLabel} · ${cue}` : restoreLabel}
              onClick={onRestore}>
              {restoring === 'this' ? <Loader2 size={15} className="motion-safe:animate-spin" /> : <RotateCcw size={15} />}
              <span>{restoring === 'this' ? t('revisions.restoring') : zh ? '回到这一版' : 'Restore'}</span>
            </button>
          </span>
        )}
      </div>
      {open && <RevisionChanges id={version.key} state={version.state} before={before} current={current} />}
    </li>
  )
}
