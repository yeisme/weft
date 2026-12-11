import { useMemo } from 'react'
import { WeftMarkdown } from '../../components/markdown/WeftMarkdown'
import { revisionReasonLabel, useDocsT } from '../../i18n/m18DocsCopy'
import { compressDiff, diffLines, type RevisionView } from './revisionDiff'

export type { RevisionView }

/**
 * #32 Visual line diff — green additions on `--ok-bg`, red strikethrough deletions on
 * `--danger-bg`, monospace line numbers. Screen readers get a spoken "Added/Removed" prefix so
 * colour is never the only signal. Falls back to the summary beyond 2,000 lines.
 */
export function RevisionDiffView({ from, to, testId }: { from: string; to: string; testId: string }) {
  const dt = useDocsT()
  const result = useMemo(() => diffLines(from, to), [from, to])
  const lines = useMemo(() => compressDiff(result.lines, 2), [result])

  if (result.truncated) {
    return (
      <p data-testid={`${testId}-truncated`} className="rounded-[9px] border border-dashed border-[var(--line)] px-3 py-3 text-[11px] text-[var(--ink-3)]">
        {dt('diffTooLarge')}
      </p>
    )
  }

  return (
    <div data-testid={`${testId}-visual`} className="overflow-hidden rounded-[9px] border border-[var(--line)] bg-[var(--bg-canvas)] font-mono text-[10.5px] leading-relaxed">
      <div className="flex items-center gap-2 border-b border-[var(--line)] bg-[var(--bg-surface)] px-2 py-1 text-[10px] font-medium">
        <span className="rounded-[var(--radius-micro)] bg-[var(--ok-bg)] px-1.5 py-px text-[var(--ok)] tabular-nums">
          {dt('diffAddedLines', { count: result.added })}
        </span>
        <span className="rounded-[var(--radius-micro)] bg-[var(--danger-bg)] px-1.5 py-px text-[var(--danger)] tabular-nums">
          {dt('diffRemovedLines', { count: result.removed })}
        </span>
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
              <span className={`whitespace-pre-wrap break-words ${removed ? 'text-[var(--danger)] line-through' : added ? 'text-[var(--ink)]' : context ? 'text-center italic' : 'text-[var(--ink-2)]'}`}>
                {!context && <span className="sr-only">{spoken} </span>}
                {!context && <span aria-hidden="true" className="mr-1 inline-block w-2 text-center">{added ? '+' : removed ? '−' : ' '}</span>}
                {line.text || '\u00a0'}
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
