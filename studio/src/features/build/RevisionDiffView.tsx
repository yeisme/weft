import { useMemo, useState, type ReactNode } from 'react'
import { DiffRows, type DiffRow } from '../../components/page/DiffRows'
import { Choice } from '../../components/page/PageBar'
import { WeftMarkdown } from '../../components/markdown/WeftMarkdown'
import { useI18n } from '../../i18n'
import { compressDiff, diffLines, type DiffLine } from './revisionDiff'
import { sameState } from './revisionWords'
import type { RevisionSnapshot } from './useProjectDocUndo'

/** A line with the words that differ marked inside it. */
const marked = (line: DiffLine): ReactNode => line.wordSpans?.length
  ? line.wordSpans.map((span, i) => (span.kind === 'unchanged' ? <span key={i}>{span.text}</span> : <mark key={i}>{span.text}</mark>))
  : line.text

function rowOf(line: DiffLine, zh: boolean): DiffRow {
  if (line.kind === 'context') {
    const left = /\d+/.exec(line.text)?.[0] ?? ''
    return { kind: 'gap', text: zh ? `… ${left} 行没变 …` : `… ${left} lines the same …` }
  }
  return { kind: line.kind === 'added' ? 'add' : line.kind === 'removed' ? 'del' : 'same', text: marked(line) }
}

/** What was taken away and what was put in between two texts. A few lines stand around each change; on request only the changes. */
export function RevisionDiffView({ from, to, testId, label, head = [] }: {
  from: string
  to: string
  testId: string
  label?: string
  /** Changes to what is not in the text: the title, the summary. */
  head?: readonly DiffRow[]
}) {
  const zh = useI18n().locale === 'zh-CN'
  const [onlyChanges, setOnlyChanges] = useState(false)
  const result = useMemo(() => diffLines(from, to), [from, to])

  if (result.truncated) {
    return <>
      {head.length > 0 && <DiffRows prose rows={head} label={label ?? (zh ? '改了什么' : 'What changed')} />}
      <p className="weft-part-none" data-testid={`${testId}-truncated`}>{zh ? '这一版太长，没法逐行比较。看全文吧。' : 'Too long to compare line by line. Read the full text.'}</p>
    </>
  }

  const lines = onlyChanges ? result.lines.filter((line) => line.kind === 'added' || line.kind === 'removed') : compressDiff(result.lines, 2)
  // Blank lines say nothing when words are compared.
  const rows = [...head, ...lines.filter((line) => line.kind === 'context' || line.text.trim() !== '').map((line) => rowOf(line, zh))]
  return (
    <div data-testid={`${testId}-visual`}>
      {rows.some((row) => row.kind === 'add' || row.kind === 'del')
        ? <DiffRows prose rows={rows} label={label ?? (zh ? '改了什么' : 'What changed')} rowTestId={`${testId}-line`} />
        : <p className="weft-part-none">{zh ? '文字没有看得出的变化。' : 'No change you could see in the words.'}</p>}
      {result.lines.some((line) => line.kind === 'unchanged') && (
        <button type="button" className="weft-tool weft-rev-only" data-testid={`${testId}-changes-only`} aria-pressed={onlyChanges} onClick={() => setOnlyChanges((v) => !v)}>
          {zh ? '只看改动' : 'Changes only'}
        </button>
      )}
    </div>
  )
}

const titleRows = (from: RevisionSnapshot, to: RevisionSnapshot, zh: boolean): DiffRow[] => ([
  [zh ? '标题' : 'Title', from.title, to.title],
  [zh ? '摘要' : 'Summary', from.summary, to.summary],
] as const).flatMap(([name, was, is]) => (was === is ? [] : [
  ...(was ? [{ kind: 'del' as const, text: `${name}${zh ? '：' : ': '}${was}` }] : []),
  ...(is ? [{ kind: 'add' as const, text: `${name}${zh ? '：' : ': '}${is}` }] : []),
]))

type View = 'made' | 'now' | 'page'

/** What opens below a version: what it changed, how it differs from what is on screen, or the whole of it as a page. */
export function RevisionChanges({ id, state, before, current }: {
  id: string
  state: RevisionSnapshot
  /** What was there before this version, if a record of it is kept. */
  before?: RevisionSnapshot
  current: RevisionSnapshot
}) {
  const zh = useI18n().locale === 'zh-CN'
  const views = [
    before && { value: 'made' as const, label: zh ? '这一版改了什么' : 'What it changed', testId: `revision-view-made-${id}` },
    !sameState(state, current) && { value: 'now' as const, label: zh ? '和现在比' : 'Against now', testId: `revision-view-now-${id}` },
    { value: 'page' as const, label: zh ? '全文' : 'Full text', testId: `revision-view-page-${id}` },
  ].filter((view) => !!view)
  const [chosen, setChosen] = useState<View | null>(null)
  const view = views.some((v) => v.value === chosen) ? chosen : views[0].value

  return (
    <div className="weft-rev-changes" data-testid={`revision-changes-${id}`}>
      {views.length > 1 && <Choice label={zh ? '看什么' : 'What to see'} value={view!} onChange={setChosen} options={views} />}
      {view === 'made' && before && (
        <RevisionDiffView from={before.doc} to={state.doc} head={titleRows(before, state, zh)} testId={`revision-visual-${id}`} label={zh ? '这一版改了什么' : 'What it changed'} />
      )}
      {view === 'now' && (
        <>
          <p className="weft-rev-note">{zh ? '回到这一版会这样改现在的文档：' : 'Going back to it would change the document like this:'}</p>
          <RevisionDiffView from={current.doc} to={state.doc} head={titleRows(current, state, zh)} testId={`revision-visual-${id}`} label={zh ? '回到这一版会改什么' : 'What going back would change'} />
        </>
      )}
      {view === 'page' && (
        <div className="weft-rev-page">
          <WeftMarkdown content={state.doc} compact uiMode="readonly" showToolbar={false} hideMeta testId={`revision-preview-${id}`} />
        </div>
      )}
    </div>
  )
}
