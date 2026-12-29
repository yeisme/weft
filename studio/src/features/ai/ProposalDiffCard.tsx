import { useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Check, Undo2 } from 'lucide-react'
import { getProject } from '../../api/endpoints/projects'
import { formatActionError } from '../../api/errorMessage'
import type { SkillProposalDTO } from '../../api/types.gen'
import { DiffRows, type DiffRow } from '../../components/page/DiffRows'
import { Button } from '../../components/ui/Button'
import { Checkbox } from '../../components/ui/Checkbox'
import { useI18n } from '../../i18n'
import { useAgentT } from '../../i18n/m18AgentCopy'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { useUndoStore } from '../../state/undoStore'
import { compressDiff, diffLines } from '../build/revisionDiff'
import { agentPromptLabel } from './agentPromptLabel'
import { useProposalState, watchForUndo } from './proposalState'
import { sayProposal, type ProposalSaid } from './proposalWords'
import { computeWordDiff } from './wordDiff'
import './agentWork.css'

/** More rows than this wait behind a word, so a long document does not push the conversation away. */
const ROWS = 14

const LINE_KIND = { added: 'add', removed: 'del', unchanged: 'same', context: 'gap' } as const

/** Two texts line by line, the unchanged stretches left out. */
function lineRows(before: string, after: string): DiffRow[] {
  const diff = diffLines(before, after)
  if (diff.truncated) return after.split('\n').map((text) => ({ kind: 'add', text: agentPromptLabel(text) }))
  return compressDiff(diff.lines, 1).map((line) => ({ kind: LINE_KIND[line.kind], text: agentPromptLabel(line.text) }))
}

/** One paragraph before and after, the changed words marked where enough of it stayed to tell them apart. */
function wordRows(before: string, after: string): DiffRow[] {
  const parts = computeWordDiff(agentPromptLabel(before), agentPromptLabel(after))
  const marked = parts.some((part) => part.type === 'equal' && part.text.trim())
  const side = (own: 'removed' | 'added') => parts.filter((part) => part.type === 'equal' || part.type === own)
    .map((part, at) => (marked && part.type === own && part.text.trim() ? <mark key={at}>{part.text}</mark> : part.text))
  return [...(before ? [{ kind: 'del' as const, text: side('removed') }] : []), ...(after ? [{ kind: 'add' as const, text: side('added') }] : [])]
}

function rowsOf(said: ProposalSaid): DiffRow[] {
  if (!said.words) return said.rows
  const { before, after } = said.words
  const long = before.includes('\n') || after.includes('\n')
  return [...(long ? lineRows(before, after) : wordRows(before, after)), ...said.rows]
}

interface ProposalDiffCardProps {
  proposal: SkillProposalDTO
  checked?: boolean
  selectable?: boolean
  disabled?: boolean
  applying?: boolean
  onToggle?: (proposalId: string) => void
  onApplySingle?: (proposalId: string) => void
}

/** What is left of a change once it was answered: one line. */
function Answered({ id, say, word, done, children }: { id: string; say: string; word: string; done?: boolean; children?: ReactNode }) {
  return (
    <div data-testid={`proposal-card-${id}`} className="weft-proposal weft-proposal-answered">
      <p>{done && <Check size={13} aria-hidden="true" />}<b>{word}</b><span title={say}>{say}</span></p>
      {children}
    </div>
  )
}

function Applied({ id, say }: { id: string; say: string }) {
  const { locale, t } = useI18n()
  const zh = locale === 'zh-CN'
  const kept = useProposalState((s) => s.undo[id])
  const canUndo = useUndoStore((s) => Boolean(kept) && s.past.some((entry) => entry.id === kept.step))
  const undone = useUndoStore((s) => Boolean(kept) && s.future.some((entry) => entry.id === kept.step))
  const busy = useUndoStore((s) => s.busy)
  const readonly = useUIStore((s) => s.daemonReadonly)
  const [error, setError] = useState<string>()

  const undo = async () => {
    setError(undefined)
    try {
      const step = await useUndoStore.getState().undoStep(kept.step)
      // The bar at the bottom offers the same way back. Once taken it has nothing left to offer.
      if (step && useUIStore.getState().undoBanner?.changeId === step.serverChangeId) useUIStore.getState().setUndoBanner(null)
    } catch (err) {
      setError(formatActionError(err, t('common.actionFailed'), locale).description)
    }
  }

  return (
    <Answered id={id} say={say} done={!undone} word={undone ? (zh ? '撤销了' : 'Taken back') : (zh ? '改好了' : 'Applied')}>
      {canUndo && (
        <button type="button" className="weft-tool" disabled={busy || readonly} onClick={() => void undo()}>
          <Undo2 size={13} aria-hidden="true" /><span>{kept.together ? (zh ? '撤销这一批' : 'Undo the batch') : (zh ? '撤销' : 'Undo')}</span>
        </button>
      )}
      {error && <p role="alert" className="weft-say" data-tone="bad">{error}</p>}
    </Answered>
  )
}

function Proposal({ proposal, said, checked = true, selectable = false, disabled = false, applying = false, onToggle, onApplySingle }: ProposalDiffCardProps & { said: ProposalSaid }) {
  const zh = useI18n().locale === 'zh-CN'
  const agentT = useAgentT()
  const [all, setAll] = useState(false)
  const rows = rowsOf(said)
  return (
    <article data-testid={`proposal-card-${proposal.id}`} className="weft-proposal" data-code={said.code || undefined}>
      {selectable && (
        <Checkbox checked={checked} disabled={disabled} ariaLabel={agentT('selectProposal', { title: said.say })}
          onCheckedChange={() => onToggle?.(proposal.id)} className="weft-proposal-pick" />
      )}
      <div>
        <p className="weft-proposal-say">{said.say}</p>
        {said.note && <p className="weft-proposal-note">{said.note}</p>}
        {rows.length > 0 && <DiffRows rows={all ? rows : rows.slice(0, ROWS)} label={said.say} prose={!said.code} />}
        {rows.length > ROWS && (
          <button type="button" className="weft-more" aria-expanded={all} onClick={() => setAll(!all)}>
            {all ? (zh ? '收起' : 'Show less') : (zh ? `看全部 ${rows.length} 行` : `Show all ${rows.length} lines`)}
          </button>
        )}
        {!selectable && onApplySingle && (
          <div className="weft-proposal-acts">
            <Button size="sm" variant="primary" loading={applying} disabled={disabled} onClick={() => onApplySingle(proposal.id)}>
              {/* "Change it to this" needs a this: with nothing shown, or something new, it is simply done. */}
              {said.act || rows.length === 0 ? (zh ? '照这样做' : 'Apply') : (zh ? '改成这样' : 'Apply')}
            </Button>
            <button type="button" className="weft-tool" disabled={disabled} onClick={() => useProposalState.getState().dismiss([proposal.id])}>
              {zh ? '不用' : 'Skip'}
            </button>
          </div>
        )}
      </div>
    </article>
  )
}

/** A change to a document comes with the new text only, so the old one is read to show what goes. */
function WithDocument({ said, ...props }: ProposalDiffCardProps & { said: ProposalSaid }) {
  const zh = useI18n().locale === 'zh-CN'
  const { id, next } = said.doc!
  const project = useQuery({ queryKey: queryKeys.project(id), queryFn: ({ signal }) => getProject(id, signal), retry: false })
  const current = project.data
  if (!current?.title) return <Proposal {...props} said={said} />
  const name = current.title.trim()
  return (
    <Proposal {...props} said={{
      ...said,
      say: next ? (zh ? `改「${name}」的正文` : `Change the text of “${name}”`) : (zh ? `在「${name}」末尾加一段` : `Add to the end of “${name}”`),
      rows: next ? lineRows(current.markdown_doc ?? '', next) : said.rows,
    }} />
  )
}

/** What an Agent wants to change: a sentence, what goes and what comes, and the answer. */
export function ProposalDiffCard(props: ProposalDiffCardProps) {
  const { locale, t } = useI18n()
  const zh = locale === 'zh-CN'
  const { proposal } = props
  const dismissed = useProposalState((s) => s.dismissed.includes(proposal.id))
  const said = sayProposal(proposal, zh, t)

  if (proposal.applied) return <Applied id={proposal.id} say={said.say} />
  if (dismissed) {
    return (
      <Answered id={proposal.id} say={said.say} word={zh ? '没有改' : 'Skipped'}>
        <button type="button" className="weft-tool" onClick={() => useProposalState.getState().restore([proposal.id])}>{zh ? '再看看' : 'Look again'}</button>
      </Answered>
    )
  }
  return said.doc?.id ? <WithDocument {...props} said={said} /> : <Proposal {...props} said={said} />
}

interface ProposalBatchGroupProps {
  proposals: SkillProposalDTO[]
  daemonReadonly: boolean
  applyingId: string | null
  onApplyBatch: (proposalIds: string[]) => void
}

export function ProposalBatchGroup({ proposals, daemonReadonly, applyingId, onApplyBatch }: ProposalBatchGroupProps) {
  const { locale, t } = useI18n()
  const zh = locale === 'zh-CN'
  const agentT = useAgentT()
  const [deselected, setDeselected] = useState<Set<string>>(() => new Set())
  const dismissed = useProposalState((s) => s.dismissed)

  const pending = proposals.filter((p) => !p.applied && !dismissed.includes(p.id))
  const selectedIds = pending.filter((p) => !deselected.has(p.id)).map((p) => p.id)
  const busy = daemonReadonly || Boolean(applyingId)

  const apply = (ids: string[]) => {
    // Only a change of tags or stage can be taken back. These are the words its step goes by on the undo list.
    const undoable = proposals.filter((p) => ids.includes(p.id) && p.kind === 'tag_batch').map((p) => p.id)
    if (undoable.length > 0) {
      const all = ids.length > 1 ? agentT('batchAppliedSummary', { count: ids.length }) : t('common.applied')
      watchForUndo(undoable, (label) => label === all || (ids.length === 1 && label.startsWith('Applied tags/stage')))
    }
    onApplyBatch(ids)
  }

  const toggle = (id: string) => setDeselected((was) => {
    const next = new Set(was)
    if (!next.delete(id)) next.add(id)
    return next
  })

  return (
    <div className="weft-proposals">
      {proposals.map((proposal) => (
        <ProposalDiffCard
          key={proposal.id}
          proposal={proposal}
          selectable={pending.length > 1}
          checked={!deselected.has(proposal.id)}
          disabled={busy}
          applying={applyingId === proposal.id}
          onToggle={toggle}
          onApplySingle={(id) => apply([id])}
        />
      ))}

      {pending.length > 1 && (
        <div className="weft-proposal-acts">
          <Button size="sm" variant="primary" data-testid="proposal-batch-apply" loading={proposals.some((p) => p.id === applyingId)}
            disabled={busy || selectedIds.length === 0} onClick={() => apply(selectedIds)}>
            {zh ? `改成这样（${selectedIds.length}/${pending.length}）` : `Apply ${selectedIds.length}/${pending.length}`}
          </Button>
          <button type="button" className="weft-tool" disabled={busy} onClick={() => useProposalState.getState().dismiss(pending.map((p) => p.id))}>
            {zh ? '都不用' : 'Skip all'}
          </button>
        </div>
      )}
    </div>
  )
}
