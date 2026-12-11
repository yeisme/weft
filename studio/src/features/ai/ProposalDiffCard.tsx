import { useMemo, useState } from 'react'
import { Check } from 'lucide-react'
import type { SkillProposalDTO } from '../../api/types.gen'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { useI18n } from '../../i18n'
import { useAgentT } from '../../i18n/m18AgentCopy'
import { computeWordDiff } from './wordDiff'

interface ProposalDiffCardProps {
  proposal: SkillProposalDTO
  checked?: boolean
  selectable?: boolean
  disabled?: boolean
  applying?: boolean
  onToggle?: (proposalId: string) => void
  onApplySingle?: (proposalId: string) => void
}

export function ProposalDiffCard({
  proposal,
  checked = true,
  selectable = false,
  disabled = false,
  applying = false,
  onToggle,
  onApplySingle,
}: ProposalDiffCardProps) {
  const { t } = useI18n()
  const agentT = useAgentT()

  const diffSegments = useMemo(
    () => computeWordDiff(proposal.before_text ?? '', proposal.after_text ?? ''),
    [proposal.after_text, proposal.before_text],
  )
  const hasDiff = Boolean(proposal.before_text || proposal.after_text)

  return (
    <div
      data-testid={`proposal-card-${proposal.id}`}
      className="space-y-2 rounded-[var(--radius-card)] border border-[var(--line)] bg-[var(--bg-surface)] p-3"
    >
      <div className="flex items-start gap-2">
        {selectable && !proposal.applied && (
          <label className="flex min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 shrink-0 items-center justify-center sm:pt-0.5 cursor-pointer">
            <input
              type="checkbox"
              checked={checked}
              disabled={disabled}
              aria-label={agentT('selectProposal', { title: proposal.title })}
              onChange={() => onToggle?.(proposal.id)}
              className="h-3.5 w-3.5 rounded-[var(--radius-micro)] accent-[var(--accent)] cursor-pointer"
            />
          </label>
        )}
        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="flex items-center justify-between gap-2">
            <div className="font-medium text-[var(--ink)]">{proposal.title}</div>
            {proposal.applied && (
              <Badge tone="ok">
                <Check className="h-3 w-3" />
                {t('common.applied')}
              </Badge>
            )}
          </div>
          {proposal.summary && <p className="text-[11px] text-[var(--ink-2)]">{proposal.summary}</p>}
        </div>
      </div>

      {hasDiff && (
        <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 font-mono text-[11px] leading-relaxed">
          <div className="rounded-[var(--radius-control-sm)] bg-[var(--bg-well)] px-2.5 py-1.5 text-[var(--ink-2)]">
            <div className="mb-0.5 text-[10px] font-sans font-medium uppercase tracking-wider text-[var(--ink-3)]">
              {agentT('beforeLabel')}
            </div>
            <div className="break-words whitespace-pre-wrap">
              {diffSegments
                .filter((seg) => seg.type !== 'added')
                .map((seg, idx) =>
                  seg.type === 'removed' ? (
                    <span
                      key={idx}
                      className="rounded-[2px] bg-[var(--danger-bg)] px-0.5 text-[var(--danger)] line-through"
                    >
                      <span className="sr-only">{agentT('diffRemovedPrefix')} </span>
                      {seg.text}
                    </span>
                  ) : (
                    <span key={idx}>{seg.text}</span>
                  ),
                )}
            </div>
          </div>

          <div className="rounded-[var(--radius-control-sm)] bg-[var(--bg-well)] px-2.5 py-1.5 text-[var(--ink)]">
            <div className="mb-0.5 text-[10px] font-sans font-medium uppercase tracking-wider text-[var(--ink-3)]">
              {agentT('afterLabel')}
            </div>
            <div className="break-words whitespace-pre-wrap">
              {diffSegments
                .filter((seg) => seg.type !== 'removed')
                .map((seg, idx) =>
                  seg.type === 'added' ? (
                    <span
                      key={idx}
                      className="rounded-[2px] bg-[var(--ok-bg)] px-0.5 text-[var(--ok)]"
                    >
                      <span className="sr-only">{agentT('diffAddedPrefix')} </span>
                      {seg.text}
                    </span>
                  ) : (
                    <span key={idx}>{seg.text}</span>
                  ),
                )}
            </div>
          </div>
        </div>
      )}

      {!selectable && !proposal.applied && onApplySingle && (
        <div className="flex justify-end">
          <Button
            size="xs"
            variant="primary"
            disabled={disabled || applying}
            onClick={() => onApplySingle(proposal.id)}
          >
            {t('ai.approveAndApply')}
          </Button>
        </div>
      )}
    </div>
  )
}

interface ProposalBatchGroupProps {
  proposals: SkillProposalDTO[]
  daemonReadonly: boolean
  applyingId: string | null
  onApplyBatch: (proposalIds: string[]) => void
}

export function ProposalBatchGroup({
  proposals,
  daemonReadonly,
  applyingId,
  onApplyBatch,
}: ProposalBatchGroupProps) {
  const { t } = useI18n()
  const agentT = useAgentT()
  const [deselected, setDeselected] = useState<Set<string>>(() => new Set())

  const pending = proposals.filter((p) => !p.applied)
  const selectedIds = pending.filter((p) => !deselected.has(p.id)).map((p) => p.id)

  const toggleProposal = (id: string) => {
    setDeselected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  return (
    <div className="space-y-2">
      {proposals.map((prop) => (
        <ProposalDiffCard
          key={prop.id}
          proposal={prop}
          selectable={pending.length > 1}
          checked={!deselected.has(prop.id)}
          disabled={daemonReadonly || Boolean(applyingId)}
          applying={applyingId === prop.id}
          onToggle={toggleProposal}
          onApplySingle={(id) => onApplyBatch([id])}
        />
      ))}

      {pending.length > 1 && (
        <div className="flex items-center justify-end pt-0.5">
          <Button
            size="xs"
            variant="primary"
            data-testid="proposal-batch-apply"
            disabled={daemonReadonly || Boolean(applyingId) || selectedIds.length === 0}
            onClick={() => onApplyBatch(selectedIds)}
          >
            {selectedIds.length === pending.length
              ? `${t('ai.approveAndApply')} (${selectedIds.length}/${pending.length})`
              : agentT('applySelected', { selected: selectedIds.length, total: pending.length })}
          </Button>
        </div>
      )}
    </div>
  )
}
