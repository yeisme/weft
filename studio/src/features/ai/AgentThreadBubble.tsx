import { Check, Copy, LayoutGrid, Wrench } from 'lucide-react'
import type { AgentMessageDTO } from '../../api/endpoints/acp'
import { WeftMarkdown } from '../../components/markdown/WeftMarkdown'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { useI18n } from '../../i18n'
import { cleanAgentMarkdown, splitEntityText } from './agentEntities'
import { EntityPill } from './RichMentionComposer'
import { AgentStreamTimeline } from './AgentStreamTimeline'
import type { StreamTurn } from './agentStream'
import { agentCopy } from '../../i18n/m15AgentCopy'
import { formatProviderMode } from './agentLabels'

interface AgentThreadBubbleProps {
  msg: AgentMessageDTO
  turn?: StreamTurn
  daemonReadonly: boolean
  applyingId: string | null
  copied: boolean
  savedToCanvas?: boolean
  onCopy: (msg: AgentMessageDTO) => void
  onSaveToCanvas?: (msg: AgentMessageDTO) => void
  onApplyProposal: (runId: string, proposalId: string) => void
}

export function AgentThreadBubble({
  msg,
  turn,
  daemonReadonly,
  applyingId,
  copied,
  savedToCanvas = false,
  onCopy,
  onSaveToCanvas,
  onApplyProposal,
}: AgentThreadBubbleProps) {
  const { locale, t } = useI18n()
  const running = turn?.status === 'running'
  const rawContent = cleanAgentMarkdown(msg.content_markdown || '')
  const content = running
    ? rawContent.replace(/(?:@\[[^\]]*\]\([^)]*|weft:\/\/[^\s)]*)$/, '')
    : rawContent

  if (msg.role === 'user') {
    return (
      <div className="ml-6 rounded-[12px] border border-[var(--line)] bg-[var(--bg-well)] px-3 py-2 text-xs text-[var(--ink)]">
        <div className="whitespace-pre-wrap break-words">{splitEntityText(content).map((part, i) =>
          typeof part === 'string' ? part : <EntityPill key={i} entity={part} />)}</div>
      </div>
    )
  }

  if (msg.role === 'tool') {
    return (
      <details className="rounded-[10px] border border-[var(--line)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-[11px]">
        <summary className="flex items-center gap-1.5 font-mono text-[10px] text-[var(--ink-2)] cursor-pointer">
          <Wrench className="h-3 w-3 shrink-0 text-[var(--ink-3)]" />
          <span>{msg.tool_name || t('dock.toolCall')}</span>
        </summary>
        <pre className="mt-1.5 max-h-36 overflow-auto font-mono text-[10px] text-[var(--ink-3)]">
          {content}
        </pre>
      </details>
    )
  }

  return (
    <div data-testid={running ? 'agent-streaming-bubble' : undefined} className="group space-y-2 rounded-[12px] border border-[var(--line)] bg-[var(--bg-surface)] p-3">
      {turn && <AgentStreamTimeline turn={turn} />}
      <div className="flex items-center justify-between gap-2 text-[10px] text-[var(--ink-3)]">
        <Badge tone={msg.provider_mode === 'live_llm' ? 'signal' : 'neutral'}>
          {running ? t('dock.streaming') : formatProviderMode(msg.provider_mode, t)}
        </Badge>
        <div className="flex items-center gap-1.5">
          {msg.duration_ms !== undefined && msg.duration_ms > 0 && (
            <span className="font-mono tabular-nums">{msg.duration_ms}ms</span>
          )}
          {msg.content_markdown && !daemonReadonly && onSaveToCanvas && (
            <button
              type="button"
              data-testid={`thread-save-canvas-${msg.id}`}
              title={t('dock.saveToCanvas')}
              aria-label={t('dock.saveToCanvas')}
              onClick={() => onSaveToCanvas(msg)}
              className="inline-flex h-5 items-center gap-1 rounded-[6px] px-1.5 text-[10px] font-medium text-[var(--ink-3)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--signal)] cursor-pointer"
            >
              {savedToCanvas ? (
                <Check className="h-3 w-3 text-[var(--ok)]" />
              ) : (
                <LayoutGrid className="h-3 w-3" />
              )}
              <span>{t('dock.saveToCanvas')}</span>
            </button>
          )}
          {msg.content_markdown && (
            <button
              type="button"
              data-testid={`thread-copy-${msg.id}`}
              title={t('dock.copyReply')}
              aria-label={t('dock.copyReply')}
              onClick={() => onCopy(msg)}
              className="flex h-5 w-5 items-center justify-center rounded-[6px] text-[var(--ink-3)] opacity-0 transition-opacity hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] group-hover:opacity-100 focus-visible:opacity-100 cursor-pointer"
            >
              {copied ? (
                <Check className="h-3 w-3 text-[var(--ok)]" />
              ) : (
                <Copy className="h-3 w-3" />
              )}
            </button>
          )}
        </div>
      </div>

      {msg.content_markdown && (
        <WeftMarkdown content={content} compact showToolbar={false} hideMeta />
      )}

      {running && <span aria-hidden className="inline-block h-3 w-1 rounded-sm bg-[var(--ink)] motion-safe:animate-pulse" />}
      {turn?.status === 'cancelled' && <p role="status">{agentCopy(locale, 'cancelled')}</p>}
      {(turn?.status === 'error' || turn?.status === 'failed') && <p role="alert">{turn.error || agentCopy(locale, 'failed')}</p>}
      {(msg.proposals ?? []).map((prop) => (
        <div
          key={prop.id}
          className="space-y-1.5 rounded-[10px] border border-[var(--line)] bg-[var(--bg-canvas)] p-2.5"
        >
          <div className="font-medium text-[var(--ink)]">{prop.title}</div>
          {prop.summary && <p className="text-[11px] text-[var(--ink-2)]">{prop.summary}</p>}
          {(prop.before_text || prop.after_text) && (
            <div className="space-y-1 font-mono text-[10px]">
              {prop.before_text && (
                <div className="rounded-[6px] bg-[var(--danger-bg)] px-2 py-0.5 text-[var(--danger)]">
                  - {prop.before_text}
                </div>
              )}
              {prop.after_text && (
                <div className="rounded-[6px] bg-[var(--ok-bg)] px-2 py-0.5 text-[var(--ok)]">
                  + {prop.after_text}
                </div>
              )}
            </div>
          )}
          <div className="flex justify-end">
            {prop.applied ? (
              <Badge tone="ok">
                <Check className="h-3 w-3" />
                {t('common.applied')}
              </Badge>
            ) : (
              <Button
                size="xs"
                variant="primary"
                disabled={daemonReadonly || applyingId === prop.id}
                onClick={() => onApplyProposal(msg.run_id || '', prop.id)}
              >
                {t('ai.approveAndApply')}
              </Button>
            )}
          </div>
        </div>
      ))}
    </div>
  )
}
