import { useMemo, useState } from 'react'
import { WeftMarkdown } from '../../components/markdown/WeftMarkdown'
import { revisionReasonLabel, useDocsT } from '../../i18n/m18DocsCopy'
import { useM20EditorT } from '../../i18n/m20EditorCopy'
import { compressDiff, diffLines, type DiffLine, type RevisionView } from './revisionDiff'

export type { RevisionView }

function renderLineBody(line: DiffLine) {
  if (!line.wordSpans || line.wordSpans.length === 0) {
    return line.text || '\u00a0'
  }
  return line.wordSpans.map((span, idx) => {
    if (span.kind === 'added') {
      return (
        <mark
          key={idx}
          className="rounded-[2px] bg-[var(--ok-border)]/40 px-0.5 text-[var(--ink)] font-semibold"
        >
          {span.text}
        </mark>
      )
    }
    if (span.kind === 'removed') {
      return (
        <mark
          key={idx}
          className="rounded-[2px] bg-[var(--danger)]/20 px-0.5 text-[var(--danger)] line-through"
        >
          {span.text}
        </mark>
      )
    }
    return <span key={idx}>{span.text}</span>
  })
}

/**
 * #32 Visual line diff — green additions on `--ok-bg`, red strikethrough deletions on
 * `--danger-bg`, Myers word-level highlight spans, monospace line numbers, and a "Changes only" toggle.
 */
export function RevisionDiffView({ from, to, testId }: { from: string; to: string; testId: string }) {
  const dt = useDocsT()
  const mt = useM20EditorT()
  const [changesOnly, setChangesOnly] = useState(false)
  const result = useMemo(() => diffLines(from, to), [from, to])
  const lines = useMemo(() => {
    const compressed = compressDiff(result.lines, 2)
    return changesOnly
      ? compressed.filter((l) => l.kind === 'added' || l.kind === 'removed')
      : compressed
  }, [result, changesOnly])

  if (result.truncated) {
    return (
      <p data-testid={`${testId}-truncated`} className="rounded-[var(--radius-control)] bg-[var(--bg-well)] px-3 py-3 text-[11px] text-[var(--ink-3)]">
        {dt('diffTooLarge')}
      </p>
    )
  }

  return (
    <div data-testid={`${testId}-visual`} className="overflow-hidden rounded-[9px] border border-[var(--line)] bg-[var(--bg-canvas)] font-mono text-[10.5px] leading-relaxed">
      <div className="flex items-center justify-between gap-2 border-b border-[var(--line)] bg-[var(--bg-surface)] px-2 py-1 text-[10px] font-medium">
        <div className="flex items-center gap-1.5">
          <span className="rounded-[var(--radius-micro)] bg-[var(--ok-bg)] px-1.5 py-px text-[var(--ok)] tabular-nums">
            {dt('diffAddedLines', { count: result.added })}
          </span>
          <span className="rounded-[var(--radius-micro)] bg-[var(--danger-bg)] px-1.5 py-px text-[var(--danger)] tabular-nums">
            {dt('diffRemovedLines', { count: result.removed })}
          </span>
        </div>
        <button
          type="button"
          data-testid={`${testId}-changes-only`}
          aria-pressed={changesOnly}
          onClick={() => setChangesOnly((v) => !v)}
          className={`rounded-[var(--radius-micro)] border px-1.5 py-0.5 text-[10px] font-sans transition-colors ${
            changesOnly
              ? 'border-[var(--signal-border)] bg-[var(--signal-bg)] text-[var(--signal)]'
              : 'border-[var(--line)] bg-[var(--bg-well)] text-[var(--ink-2)] hover:text-[var(--ink)]'
          }`}
        >
          {changesOnly ? mt('diff.showAll') : mt('diff.changesOnly')}
        </button>
      </div>
      <ol className="divide-y divide-[var(--line)]">
        {lines.map((line, idx) => {
          const added = line.kind === 'added'
          const removed = line.kind === 'removed'
          const context = line.kind === 'context'
          const spoken = added ? dt('diffAddedPrefix') : removed ? dt('diffRemovedPrefix') : dt('diffUnchangedPrefix')
          return (
            <li
              key={`${line.oldNo}-${line.newNo}-${idx}`}
              data-testid={`${testId}-line`}
              data-kind={line.kind}
              className={`grid grid-cols-[2.25rem_1fr] items-start gap-1 px-1 py-px ${
                added ? 'bg-[var(--ok-bg)]' : removed ? 'bg-[var(--danger-bg)]' : context ? 'text-[var(--ink-3)]' : ''
              }`}
            >
              <span className="select-none pr-1 text-right text-[var(--ink-3)] tabular-nums">
                {context ? '' : (line.newNo ?? line.oldNo ?? '')}
              </span>
              <span className={`whitespace-pre-wrap break-words ${removed && !line.wordSpans ? 'text-[var(--danger)] line-through' : removed ? 'text-[var(--danger)]' : added ? 'text-[var(--ink)]' : context ? 'text-center italic' : 'text-[var(--ink-2)]'}`}>
                {!context && <span className="sr-only">{spoken} </span>}
                {!context && <span aria-hidden="true" className="mr-1 inline-block w-2 text-center">{added ? '+' : removed ? '−' : ' '}</span>}
                {renderLineBody(line)}
              </span>
            </li>
          )
        })}
      </ol>
    </div>
  )
}

/** Localised `reason` pill for a revision (never leaks raw enum codes like `autosave`). */
export function RevisionReasonPill({ reason, locale }: { reason: string; locale: 'zh-CN' | 'en' }) {
  if (!reason) return null
  return (
    <span
      data-testid="revision-reason"
      className="shrink-0 rounded-full border border-[var(--line)] bg-[var(--bg-well)] px-1.5 py-px text-[9px] font-medium text-[var(--ink-2)]"
    >
      {revisionReasonLabel(locale, reason)}
    </span>
  )
}

export function RenderedRevisionPreview({ content, testId }: { content: string; testId: string }) {
  return (
    <div className="mt-2.5 max-h-64 overflow-auto rounded-[9px] border border-[var(--line)] bg-[var(--bg-surface)] p-2.5">
      <WeftMarkdown content={content} compact showToolbar={false} hideMeta testId={testId} />
    </div>
  )
}
