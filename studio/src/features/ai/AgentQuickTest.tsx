import { useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { X } from 'lucide-react'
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
import { Button } from '../../components/ui/Button'
import { Input } from '../../components/ui/Input'
import { useI18n } from '../../i18n'
import { useUIStore } from '../../state/ui'
import { formatProviderMode } from './agentLabels'
import { modeWords, took } from './runWords'
import './agentPages.css'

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

/** Says one thing to an Agent and shows what comes back, below its line. */
export function AgentQuickTest({ agent, onClose }: AgentQuickTestProps) {
  const { locale, t } = useI18n()
  const zh = locale === 'zh-CN'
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
        reply: text || (finalStatus === 'running' ? '' : zh ? '这次没有回话。' : 'No answer this time.'),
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
    <div data-testid={`agent-quicktest-box-${agent.slug}`} className="weft-unfold grid gap-3" data-indent="">
      <form onSubmit={(e) => void handleRun(e)} className="flex items-center gap-2">
        <Input data-testid={`agent-quicktest-input-${agent.slug}`} aria-label={zh ? `跟 ${agent.name} 说一句话` : `Say something to ${agent.name}`}
          disabled={daemonReadonly || running} value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder={zh ? '跟它说一句话' : 'Say something to it'} />
        <Button type="submit" loading={running} data-testid={`agent-quicktest-run-${agent.slug}`} disabled={daemonReadonly || !prompt.trim()}>
          {running ? (zh ? '等回话…' : 'Waiting…') : zh ? '发送' : 'Send'}
        </Button>
        <button type="button" className="weft-icon-btn" aria-label={t('common.close')} onClick={onClose}><X size={15} /></button>
      </form>

      {result && (
        <div data-testid={`agent-quicktest-result-${agent.slug}`} className="min-w-0">
          {result.error
            ? <p className="text-[13px] leading-5 text-[var(--danger)]">{result.error}</p>
            : <WeftMarkdown content={result.reply} compact showToolbar={false} hideMeta />}
          <p className="mt-1.5 text-[12px] leading-[18px] text-[var(--ink-3)]">
            {result.error ? t('agentMgr.statusError') : modeWords(result.providerMode, t) || formatProviderMode(result.providerMode ?? agent.kind, t)}
            {' · '}
            <span data-testid={`agent-quicktest-latency-${agent.slug}`} className="tabular-nums">{took(result.latencyMs, zh)}</span>
          </p>
        </div>
      )}
    </div>
  )
}
