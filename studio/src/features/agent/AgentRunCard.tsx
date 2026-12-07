import { useState } from 'react'
import { CheckCircle2, ChevronDown, ChevronRight, Clock, GitCompareArrows, Loader2, Wrench } from 'lucide-react'
import type { AgentProposalDTO, AgentRunDTO } from '../../api/types.gen'
import { WeftMarkdown } from '../../components/markdown/WeftMarkdown'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { useI18n } from '../../i18n'

interface AgentRunCardProps {
  run: AgentRunDTO
  writeDisabled: boolean
  applyingProposalId: string | null
  onApplyProposal: (runId: string, proposal: AgentProposalDTO) => void
  onInspectAsset?: (assetId: string) => void
}

export function AgentRunCard({
  run,
  writeDisabled,
  applyingProposalId,
  onApplyProposal,
  onInspectAsset,
}: AgentRunCardProps) {
  const { t } = useI18n()
  const [traceOpen, setTraceOpen] = useState(false)

  return (
    <article
      data-testid={`agent-run-card-${run.id}`}
      className="space-y-2.5 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-panel)] p-3.5 text-xs"
    >
      {/* User Prompt */}
      <div className="rounded-xl bg-[var(--bg-well)] px-3 py-2 text-[11.5px] font-medium text-[var(--text-primary)]">
        {run.prompt}
      </div>

      {/* Meta Badges */}
      <div className="flex flex-wrap items-center justify-between gap-1.5 text-[10px]">
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge tone={run.mode === 'live_llm' ? 'emerald' : 'amber'}>
            {run.mode === 'live_llm' ? t('translate.modeLive') : t('translate.modeOffline')}
          </Badge>
          {run.context_kind && (
            <Badge tone="neutral" className="font-mono">
              {run.context_kind}
            </Badge>
          )}
        </div>
        <span className="inline-flex items-center gap-1 font-mono text-[var(--text-muted)]">
          <Clock className="h-2.5 w-2.5" />
          {run.duration_ms}ms
        </span>
      </div>

      {/* Collapsible Tool Call Trace */}
      {run.tool_calls && run.tool_calls.length > 0 && (
        <div className="overflow-hidden rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/70">
          <button
            type="button"
            data-testid={`agent-trace-toggle-${run.id}`}
            onClick={() => setTraceOpen((v) => !v)}
            className="flex w-full items-center justify-between px-3 py-1.5 text-[10.5px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <span className="inline-flex items-center gap-1.5">
              <Wrench className="h-3 w-3 text-[var(--pal-sky)]" />
              {t('agent.toolTrace', { count: run.tool_calls.length })}
            </span>
            {traceOpen ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
          </button>
          {traceOpen && (
            <div className="divide-y divide-[var(--border-hairline)] border-t border-[var(--border-hairline)]">
              {run.tool_calls.map((tc, idx) => (
                <div key={`${tc.tool}-${idx}`} className="space-y-1 px-3 py-2 font-mono text-[10px]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-[var(--pal-sky)]">{tc.tool}</span>
                    <div className="flex items-center gap-1.5">
                      <Badge tone={tc.status === 'ok' ? 'emerald' : 'danger'}>{tc.status}</Badge>
                      <span className="text-[var(--text-muted)]">{tc.duration_ms}ms</span>
                    </div>
                  </div>
                  {tc.args_summary && (
                    <div className="truncate text-[var(--text-muted)]">{tc.args_summary}</div>
                  )}
                  {tc.result_preview && (
                    <div className="line-clamp-2 text-[var(--text-secondary)]">{tc.result_preview}</div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Markdown Response */}
      <WeftMarkdown
        content={run.response_markdown}
        compact
        showToolbar={false}
        onAssetClick={onInspectAsset}
      />

      {/* Interactive Patch Proposals */}
      {run.proposals && run.proposals.length > 0 && (
        <div className="space-y-2 pt-1">
          {run.proposals.map((prop) => {
            const busy = applyingProposalId === prop.id
            return (
              <div
                key={prop.id}
                data-testid={`agent-proposal-${prop.id}`}
                className="space-y-2 rounded-2xl border border-[var(--amber-border)] bg-[var(--amber-bg)]/45 p-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 font-semibold text-[var(--text-primary)]">
                      <GitCompareArrows className="h-3.5 w-3.5 text-[var(--amber)]" />
                      <span className="truncate">{prop.title}</span>
                    </div>
                    {prop.summary && (
                      <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
                        {prop.summary}
                      </p>
                    )}
                  </div>
                  {prop.applied ? (
                    <Badge tone="emerald">
                      <CheckCircle2 className="h-3 w-3" />
                      {t('agent.proposalApplied')}
                    </Badge>
                  ) : (
                    <Button
                      variant="primary"
                      size="xs"
                      data-testid={`apply-proposal-btn-${prop.id}`}
                      disabled={writeDisabled || busy}
                      onClick={() => onApplyProposal(run.id, prop)}
                    >
                      {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : null}
                      <span>{t('agent.applyProposal')}</span>
                    </Button>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-1.5 font-mono text-[10px]">
                  {prop.before_text && (
                    <pre className="max-h-24 overflow-auto whitespace-pre-wrap rounded-xl bg-[var(--danger-bg)]/70 p-2 text-[var(--danger)]">
                      - {prop.before_text}
                    </pre>
                  )}
                  <pre className="max-h-32 overflow-auto whitespace-pre-wrap rounded-xl bg-[var(--emerald-bg)]/70 p-2 text-[var(--emerald)]">
                    + {prop.after_text}
                  </pre>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </article>
  )
}
