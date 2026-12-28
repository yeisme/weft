import { useRef, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { ArrowDown } from 'lucide-react'
import type { AgentMessageDTO } from '../../../api/endpoints/acp'
import { isResearchOpen, type ResearchRun } from '../../../api/endpoints/researchRuns'
import { host } from '../../../host'
import { useI18n } from '../../../i18n'
import { useUIStore } from '../../../state/ui'
import { AgentRunTimeline } from '../AgentRunTimeline'
import { AgentThreadBubble } from '../AgentThreadBubble'
import { saveMarkdownNoteToCanvas } from '../canvasNoteHelper'
import { useInsertToDoc } from '../useInsertToDoc'
import { useThreadScroll } from '../useThreadScroll'
import { AgentAsk } from './AgentAsk'
import { ResearchCard } from './ResearchCard'
import { sameAddress } from './pasted'
import type { AgentThread } from './useAgentThread'
import { useProposals } from './useProposals'
import './agentLog.css'

/** Marks one message for a moment after something was done with it. */
function useFlash() {
  const [id, setId] = useState<string | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const flash = (next: string) => { clearTimeout(timer.current); setId(next); timer.current = setTimeout(() => setId(null), 1600) }
  return [id, flash] as const
}

function askedLinks(run: ResearchRun) {
  return run.links.map((link) => ({ url: link.url, label: link.host + new URL(sameAddress(link.url)).pathname.replace(/\/$/, '') }))
}

/** The conversation itself. It scrolls, everything around it stays. */
export function AgentThreadLog({ thread, empty, onAsk }: { thread: AgentThread; empty?: ReactNode; onAsk: (words: string) => void }) {
  const { t } = useI18n()
  const { zh, sessionId, pages, visible, current, run, running, readonly, stopping, draft, research, fail, messages } = thread
  const qc = useQueryClient()
  const insertToDoc = useInsertToDoc()
  const { apply, applyingId, applied } = useProposals(sessionId)
  const [copied, flashCopied] = useFlash()
  const [saved, flashSaved] = useFlash()
  const comparison = !running && messages.length === 2 && messages[1]?.tool_calls?.some((call) => call.tool === 'weft_asset_compare') ? messages[1].id : null
  const reading = research[0]
  const { viewport, onScroll, away, jump } = useThreadScroll(sessionId, comparison, [
    visible.length, visible.at(-1)?.msg.content_markdown?.length, run?.steps.length, run?.phase, reading?.steps.length, reading?.status,
  ].join(':'), reading && !isResearchOpen(reading.status) && visible.at(-1)?.msg.run_id === reading.id ? reading.id : null)

  const copy = (msg: AgentMessageDTO) => {
    if (msg.content_markdown) void host.copyText(msg.content_markdown).then(() => flashCopied(msg.id), fail)
  }
  const toCanvas = (msg: AgentMessageDTO) => {
    if (!msg.content_markdown || readonly) return
    void saveMarkdownNoteToCanvas({ qc, markdown: msg.content_markdown, fallbackTitle: t('dock.saveToCanvas'), undoLabel: () => t('dock.undoSaveCanvasLabel') }).then(() => {
      flashSaved(msg.id)
      useUIStore.getState().pushToast({ tone: 'success', title: t('dock.savedToCanvasToast') })
    }, fail)
  }

  const runs = new Map(research.map((item) => [item.id, item]))
  const shown = new Set<string>()
  const lastAsk = [...visible].reverse().find((row) => row.msg.role === 'user')?.msg.id
  const lastAnswer = visible.at(-1)?.msg.role === 'assistant' ? visible.at(-1)?.msg.id : undefined
  const timeline = run && !runs.has(run.runId) ? (
    <AgentRunTimeline inThread run={run} daemonReadonly={readonly} cancelling={stopping} retrying={draft.sending}
      onCancel={() => void thread.stop()} onRetry={() => void thread.retry()} />
  ) : null

  return (
    <div className="agent-log">
      <div ref={viewport} onScroll={onScroll} data-testid="thread-scroll" className="agent-log-scroll">
        <div key={sessionId ?? 'new'} role="log" aria-live="polite" aria-relevant="additions" className="agent-log-pages">
          {visible.length === 0 && !running && !run ? empty : (
            <>
              {pages.map((page, index) => {
                const found = page.rows.flatMap(({ msg }) => runs.get(msg.run_id ?? '') ?? [])[0]
                if (found) {
                  // Words added while it ran are steps of the same research, and its report is on the card.
                  if (shown.has(found.id)) return null
                  shown.add(found.id)
                  return (
                    <section key={page.key} data-testid="agent-turn-card" className="agent-turn">
                      <AgentAsk markdown={found.question ?? ''} links={askedLinks(found)} />
                      <ResearchCard run={found} onAsk={onAsk} />
                    </section>
                  )
                }
                return (
                  <section key={page.key} data-testid="agent-turn-card" className="agent-turn">
                    {page.rows.map(({ msg, key, turn }) => (
                      <AgentThreadBubble key={key}
                        msg={{ ...msg, proposals: msg.proposals?.map((p) => (applied.has(p.id) ? { ...p, applied: true } : p)) }}
                        turn={turn} wide hideStepTimeline={Boolean(run && current?.msg.id === msg.id)}
                        runDetails={current?.msg.id === msg.id ? timeline : null}
                        daemonReadonly={readonly} applyingId={applyingId} copied={copied === msg.id} savedToCanvas={saved === msg.id}
                        onCopy={copy} onSaveToCanvas={toCanvas}
                        onInsertToDoc={insertToDoc.available ? insertToDoc.insert : undefined} insertedToDoc={insertToDoc.insertedId === msg.id} insertDocTitle={insertToDoc.title}
                        onApplyProposal={(runId, id) => void apply(runId, [id])} onApplyProposals={(runId, ids) => void apply(runId, ids)}
                        onEdit={msg.role === 'user' && !readonly && !running ? () => void thread.rewind(msg.id, 'edit').then(() => onAsk('')) : undefined}
                        onAgain={msg.id === lastAnswer && lastAsk && !readonly && !running ? () => void thread.rewind(lastAsk, 'again') : undefined}
                      />
                    ))}
                    {!current && index === pages.length - 1 && timeline}
                  </section>
                )
              })}
              {pages.length === 0 && timeline && <section className="agent-turn">{timeline}</section>}
            </>
          )}
        </div>
      </div>
      {away && (
        <button type="button" className="agent-log-jump" onClick={jump} data-testid="thread-jump-latest">
          <ArrowDown size={14} />{zh ? '回到最新' : 'Jump to latest'}
        </button>
      )}
    </div>
  )
}
