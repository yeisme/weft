import { useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Loader2, Play, X } from 'lucide-react'
import {
  acpQueryKeys,
  createAgentSession,
  getAgentSession,
  promptAgentSession,
  type AcpAgentDTO,
  type PromptAgentSessionResponse,
} from '../../api/endpoints/acp'
import { subscribeAgentSSE } from '../../api/sse'
import { formatActionError } from '../../api/errorMessage'
import { WeftMarkdown } from '../../components/markdown/WeftMarkdown'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { useI18n } from '../../i18n'
import { useUIStore } from '../../state/ui'
import { formatProviderMode } from './agentLabels'

interface AgentQuickTestProps {
  agent: AcpAgentDTO
  onClose: () => void
}

interface QuickTestResult {
  reply: string
  latencyMs: number
  providerMode?: string
  status?: string
  error?: string
}

function extractAssistantReply(res: PromptAgentSessionResponse): {
  text: string
  providerMode?: string
  durationMs?: number
} {
  const direct = res.assistant_message ?? res.message
  if (direct?.content_markdown) {
    return {
      text: direct.content_markdown,
      providerMode: direct.provider_mode,
      durationMs: direct.duration_ms,
    }
  }
  const fromList = [...(res.messages ?? res.session?.messages ?? [])]
    .reverse()
    .find((m) => m.role === 'assistant' && m.content_markdown)
  if (fromList) {
    return {
      text: fromList.content_markdown,
      providerMode: fromList.provider_mode,
      durationMs: fromList.duration_ms,
    }
  }
  return { text: '' }
}

export function AgentQuickTest({ agent, onClose }: AgentQuickTestProps) {
  const { locale, t } = useI18n()
  const qc = useQueryClient()
  const daemonReadonly = useUIStore((s) => s.daemonReadonly)

  const [prompt, setPrompt] = useState(() => t('agentMgr.quickTestDefaultPrompt'))
  const [running, setRunning] = useState(false)
  const [result, setResult] = useState<QuickTestResult | null>(null)
  const activeSessionRef = useRef<string | null>(null)
  const startTimeRef = useRef<number>(0)

  useEffect(() => {
    return subscribeAgentSSE((evt) => {
      const sid = activeSessionRef.current
      if (!sid) return
      if (evt.type === 'agent.chunk' && evt.payload.session_id === sid) {
        const chunk = evt.payload.delta ?? evt.payload.content ?? ''
        if (!chunk || evt.payload.kind === 'tool') return
        setResult((prev) => ({
          reply: (prev?.reply ?? '') + chunk,
          latencyMs: Math.max(1, Math.round(performance.now() - startTimeRef.current)),
          providerMode: evt.payload.provider_mode ?? prev?.providerMode,
          status: 'running',
        }))
      } else if (evt.type === 'agent.status' && evt.payload.session_id === sid) {
        if (evt.payload.status !== 'running') {
          setRunning(false)
          const rawErr =
            evt.payload.error ||
            (evt.payload.status === 'failed' || evt.payload.status === 'error'
              ? evt.payload.message || t('common.actionFailed')
              : undefined)
          const formattedErr = rawErr
            ? formatActionError(rawErr, t('common.actionFailed'))
            : undefined
          const errText = formattedErr ? (formattedErr.description ?? formattedErr.title) : undefined
          setResult((prev) =>
            prev
              ? {
                  ...prev,
                  status: evt.payload.status,
                  error: errText ?? prev.error,
                }
              : errText
                ? {
                    reply: '',
                    latencyMs: Math.max(1, Math.round(performance.now() - startTimeRef.current)),
                    status: evt.payload.status,
                    error: errText,
                  }
                : prev,
          )
        }
      }
    })
  }, [t])

  const handleRun = async (e: React.FormEvent) => {
    e.preventDefault()
    const clean = prompt.trim()
    if (!clean || daemonReadonly || running) return

    setRunning(true)
    setResult(null)
    startTimeRef.current = performance.now()

    try {
      const session = await createAgentSession({
        agent_id: agent.id,
        agent_slug: agent.slug,
        title: `${agent.name} · ${clean.slice(0, 40)}`,
        locale,
      })
      activeSessionRef.current = session.id

      const res = await promptAgentSession(session.id, {
        prompt: clean,
        locale,
      })
      let { text, providerMode, durationMs } = extractAssistantReply(res)
      const finalStatus = res.session?.status ?? res.status

      if (!text && finalStatus !== 'running') {
        try {
          const full = await getAgentSession(session.id)
          const lastMsg = [...(full.messages ?? [])]
            .reverse()
            .find((m) => m.role === 'assistant' && m.content_markdown)
          if (lastMsg) {
            text = lastMsg.content_markdown
            providerMode = lastMsg.provider_mode
            durationMs = lastMsg.duration_ms
          }
        } catch {
          // Keep graceful fallback below if session reload fails.
        }
      }

      const elapsed =
        durationMs && durationMs > 0
          ? durationMs
          : Math.max(1, Math.round(performance.now() - startTimeRef.current))

      setResult({
        reply: text || (finalStatus === 'running' ? '' : t('agentMgr.quickTestNoReply')),
        latencyMs: elapsed,
        providerMode,
        status: finalStatus ?? 'completed',
      })
      void qc.invalidateQueries({ queryKey: acpQueryKeys.sessions })
      if (finalStatus !== 'running') setRunning(false)
    } catch (err) {
      const formatted = formatActionError(err, t('common.actionFailed'))
      setRunning(false)
      setResult({
        reply: '',
        latencyMs: Math.max(1, Math.round(performance.now() - startTimeRef.current)),
        status: 'failed',
        error: formatted.description ?? formatted.title,
      })
    }
  }

  return (
    <div
      data-testid={`agent-quicktest-box-${agent.slug}`}
      className="mt-3 space-y-2.5 rounded-[12px] border border-[var(--line)] bg-[var(--bg-canvas)] p-3 text-xs"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-medium text-[var(--ink-2)]">
          {t('agentMgr.quickTestTitle')} · {agent.name}
        </span>
        <button
          type="button"
          aria-label={t('common.close')}
          onClick={onClose}
          className="rounded-[6px] p-0.5 text-[var(--ink-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <form onSubmit={(e) => void handleRun(e)} className="flex items-center gap-2">
        <input
          type="text"
          disabled={daemonReadonly || running}
          data-testid={`agent-quicktest-input-${agent.slug}`}
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder={t('agentMgr.quickTestPlaceholder')}
          className="h-8 min-w-0 flex-1 rounded-[9px] border border-[var(--line)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:border-[var(--line-strong)] focus:outline-none"
        />
        <Button
          type="submit"
          size="sm"
          variant="primary"
          data-testid={`agent-quicktest-run-${agent.slug}`}
          disabled={daemonReadonly || running || !prompt.trim()}
        >
          {running ? <Loader2 className="h-3 w-3 animate-spin" /> : <Play className="h-3 w-3" />}
          <span>{running ? t('agentMgr.quickTestRunning') : t('agentMgr.quickTestRun')}</span>
        </Button>
      </form>

      {result && (
        <div
          data-testid={`agent-quicktest-result-${agent.slug}`}
          className="space-y-1.5 rounded-[10px] border border-[var(--line)] bg-[var(--bg-surface)] p-2.5"
        >
          <div className="flex items-center justify-between gap-2 text-[10px] text-[var(--ink-3)]">
            <Badge
              tone={result.error ? 'danger' : result.providerMode === 'live_llm' ? 'signal' : 'ok'}
            >
              {result.error
                ? t('agentMgr.statusError')
                : formatProviderMode(result.providerMode ?? agent.kind, t)}
            </Badge>
            <span
              data-testid={`agent-quicktest-latency-${agent.slug}`}
              className="font-mono tabular-nums"
            >
              {result.latencyMs}ms
            </span>
          </div>
          {result.error ? (
            <div className="text-[11px] text-[var(--danger)]">{result.error}</div>
          ) : (
            <WeftMarkdown content={result.reply} compact showToolbar={false} hideMeta />
          )}
        </div>
      )}
    </div>
  )
}
