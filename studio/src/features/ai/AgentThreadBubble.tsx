import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { BookMarked, Check, Code2, Copy, FilePlus2, Layers, LayoutGrid, StickyNote, Wrench } from 'lucide-react'
import type { AgentMessageDTO } from '../../api/endpoints/acp'
import { createPatternCard } from '../../api/endpoints/playbook'
import { createPrototype } from '../../api/endpoints/prototypes'
import { formatActionError } from '../../api/errorMessage'
import { ComparisonSnapshot } from '../../components/markdown/comparisonSnapshot'
import { WeftMarkdown } from '../../components/markdown/WeftMarkdown'
import { Disclosure } from '../../components/ui/Disclosure'
import { Tooltip } from '../../components/ui/Tooltip'
import { host } from '../../host'
import { useI18n } from '../../i18n'
import { agentCopy } from '../../i18n/m15AgentCopy'
import { useAgentT } from '../../i18n/m18AgentCopy'
import { useM20ShellAiT } from '../../i18n/m20ShellAiCopy'
import { useUIStore } from '../../state/ui'
import { cleanAgentMarkdown, splitEntityText } from './agentEntities'
import { AgentExecutionCaption } from './AgentExecutionCaption'
import { agentTimeoutLabel, formatProviderMode } from './agentLabels'
import type { StreamTurn } from './agentStream'
import { AgentStepTimeline } from './AgentStreamTimeline'
import { replyHeadline, saveMarkdownNoteToCanvas } from './canvasNoteHelper'
import { OutputFormatBadge, splitUserPromptOutputFormat } from './OutputFormatChips'
import { ProposalBatchGroup } from './ProposalDiffCard'
import { replyBlockActions, stripFencedBlocks } from './replyBlockExtractor'
import { EntityPill } from './RichMentionComposer'

const ACTION_RESET_MS = 1800

function ActionIcon({ saved, children }: { saved: boolean; children: ReactNode }) {
  return (
    <span className={`relative inline-flex shrink-0 items-center justify-center ${saved ? 'text-[var(--ok)]' : ''}`}>
      {children}
      {saved && (
        <span
          aria-hidden="true"
          data-saved-dot="true"
          className="absolute -right-0.5 -top-0.5 h-1.5 w-1.5 rounded-full bg-[var(--ok)] ring-1 ring-[var(--bg-surface)]"
        />
      )}
    </span>
  )
}

interface AgentThreadBubbleProps {
  msg: AgentMessageDTO
  turn?: StreamTurn
  daemonReadonly: boolean
  applyingId: string | null
  copied: boolean
  savedToCanvas?: boolean
  wide?: boolean
  hideStepTimeline?: boolean
  onCopy: (msg: AgentMessageDTO) => void
  onSaveToCanvas?: (msg: AgentMessageDTO) => void
  /** Present while `/build` has a document open: appends this reply (SVG, cards, LaTeX included) to it. */
  onInsertToDoc?: (msg: AgentMessageDTO) => void
  insertedToDoc?: boolean
  /** Title of the open document, for the button's tooltip. */
  insertDocTitle?: string
  onApplyProposal: (runId: string, proposalId: string) => void
  onApplyProposals?: (runId: string, proposalIds: string[]) => void
}

const ACTION_BTN_BASE =
  'inline-flex h-6 shrink-0 items-center gap-1 whitespace-nowrap rounded-[var(--radius-chip)] px-1.5 text-[10px] font-medium text-[var(--ink-3)] motion-safe:transition-opacity duration-[var(--dur-micro)] ease-[var(--ease-spring)] hover:bg-[var(--bg-hover)] hover:text-[var(--signal)] cursor-pointer'

export function AgentThreadBubble({
  msg, turn, daemonReadonly, applyingId, copied, savedToCanvas = false, wide, hideStepTimeline = false,
  onCopy, onSaveToCanvas, onInsertToDoc, insertedToDoc = false, insertDocTitle = '',
  onApplyProposal, onApplyProposals,
}: AgentThreadBubbleProps) {
  const { locale, t } = useI18n()
  const agentT = useAgentT()
  const tM20 = useM20ShellAiT()
  const qc = useQueryClient()
  const pushToast = useUIStore((s) => s.pushToast)
  const rightDrawerWidth = useUIStore((s) => (s as unknown as { rightDrawerWidth?: number }).rightDrawerWidth ?? 360)
  const isWide = wide ?? rightDrawerWidth >= 480
  const snapshot = useRef<string | null>(null)
  const protoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const playbookTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const blockCopyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [blockCopied, setBlockCopied] = useState(false)
  const [savedProto, setSavedProto] = useState(false)
  const [savedPlaybook, setSavedPlaybook] = useState(false)

  useEffect(() => () => {
    if (protoTimerRef.current) clearTimeout(protoTimerRef.current)
    if (playbookTimerRef.current) clearTimeout(playbookTimerRef.current)
    if (blockCopyTimerRef.current) clearTimeout(blockCopyTimerRef.current)
  }, [])

  const handleSaveToPrototype = async () => {
    if (!msg.content_markdown || daemonReadonly) return
    // Title and summary are prose only: a reply that opens with a ```weft-ui card must not print the
    // fence marker as the prototype heading. The whole reply still goes along as the prompt.
    const title = replyHeadline(msg.content_markdown, 'Agent Prototype')
    const summary = (stripFencedBlocks(msg.content_markdown) || title).slice(0, 180)
    try {
      const created = await createPrototype({ title, summary, prompt: msg.content_markdown, locale })
      void qc.invalidateQueries({ queryKey: ['prototypes'] })
      setSavedProto(true)
      if (protoTimerRef.current) clearTimeout(protoTimerRef.current)
      protoTimerRef.current = setTimeout(() => { setSavedProto(false); protoTimerRef.current = null }, ACTION_RESET_MS)
      pushToast({ tone: 'success', title: locale === 'zh-CN' ? `已生成原型：${created.title}` : `Saved to Prototype: ${created.title}` })
    } catch (err) { pushToast({ tone: 'error', ...formatActionError(err, t('common.actionFailed')) }) }
  }

  const handleDistillPlaybook = async () => {
    if (!msg.content_markdown || daemonReadonly) return
    const title = replyHeadline(msg.content_markdown, 'Agent Pattern')
    const summary = (stripFencedBlocks(msg.content_markdown) || title).slice(0, 200)
    try {
      await createPatternCard({ title, summary, layout_notes_md: msg.content_markdown, tags: ['agent-distilled'] })
      void qc.invalidateQueries({ queryKey: ['playbook-patterns'] })
      setSavedPlaybook(true)
      if (playbookTimerRef.current) clearTimeout(playbookTimerRef.current)
      playbookTimerRef.current = setTimeout(() => { setSavedPlaybook(false); playbookTimerRef.current = null }, ACTION_RESET_MS)
      pushToast({ tone: 'success', title: locale === 'zh-CN' ? '已沉淀为设计模式卡' : 'Distilled into Playbook pattern' })
    } catch (err) { pushToast({ tone: 'error', ...formatActionError(err, t('common.actionFailed')) }) }
  }

  const running = turn?.status === 'running'
  const rawContent = cleanAgentMarkdown(msg.content_markdown || '')
  const content = running ? rawContent.replace(/(?:@\[[^\]]*\]\([^)]*|weft:\/\/[^\s)]*)$/, '') : rawContent
  const { extractedBlocks, comparisonOnly } = useMemo(
    () => replyBlockActions(!running && msg.role === 'assistant' ? content : ''),
    [content, msg.role, running],
  )

  if (msg.role === 'user') {
    const parsedUser = splitUserPromptOutputFormat(content)
    return (
      <div
        data-testid="agent-user-message"
        data-wide={isWide ? 'true' : 'false'}
        className={`at-paper ml-auto rounded-[var(--radius-card)] bg-[var(--bg-well)] text-[var(--ink)] ${
          isWide ? 'max-w-[78%] px-3.5 py-2.5 text-[12.5px] leading-relaxed' : 'max-w-[85%] px-3 py-2 text-xs'
        }`}
      >
        {parsedUser.body && (
          <div className="whitespace-pre-wrap [overflow-wrap:anywhere] leading-relaxed">
            {splitEntityText(parsedUser.body).map((part, i) =>
              typeof part === 'string' ? part : <EntityPill key={i} entity={part} />,
            )}
          </div>
        )}
        {parsedUser.format && <OutputFormatBadge format={parsedUser.format} />}
      </div>
    )
  }

  if (msg.role === 'tool') {
    return (
      <Disclosure
        variant="card"
        icon={<Wrench className="h-3 w-3" />}
        label={<span className="font-mono text-[10px]">{msg.tool_name || t('dock.toolCall')}</span>}
        className="bg-[var(--bg-well)]/60"
        summaryClassName="!px-2.5 !py-1.5"
        contentClassName="!px-2.5 !py-1.5"
      >
        <pre className={`overflow-auto font-mono text-[var(--ink-3)] ${isWide ? 'max-h-56 text-[11px]' : 'max-h-36 text-[10px]'}`}>
          {content}
        </pre>
      </Disclosure>
    )
  }

  const metaDuration = msg.duration_ms !== undefined && msg.duration_ms > 0 ? ` · ${(msg.duration_ms / 1000).toFixed(1)} s` : ''
  const receipt = /^Agent execution (failed|cancelled): (.+)$/s.exec(msg.content_markdown ?? '')
  if (msg.role === 'assistant' && receipt && msg.status === receipt[1]) {
    const cancelled = msg.status === 'cancelled'
    const detail = receipt[2]
    const timeout = agentTimeoutLabel(detail, locale)
    return (
      <p role="status" data-testid="agent-turn-receipt" className="break-words text-[11px] leading-relaxed text-[var(--ink-2)]">
        {!hideStepTimeline && <AgentExecutionCaption execution={msg} />}
        {cancelled ? agentCopy(locale, 'cancelled') : timeout ?? agentCopy(locale, 'failed')}{!hideStepTimeline && metaDuration}
        {!cancelled && !timeout && <span className="block text-[var(--ink-3)]">{detail}</span>}
      </p>
    )
  }

  const effectiveTurn: StreamTurn | undefined =
    turn ??
    (msg.tool_calls && msg.tool_calls.length > 0
      ? {
          status: 'completed', runId: msg.run_id || msg.id, messageId: msg.id,
          text: msg.content_markdown || '', proposals: msg.proposals ?? [], startedWithHistory: true,
          steps: msg.tool_calls.map((tc, idx) => ({
            id: `${msg.id}-tc-${idx}`, kind: 'tool',
            label: tc.args_summary ? `${tc.tool}(${tc.args_summary})` : tc.tool,
            toolName: tc.tool, status: tc.status || 'ok', durationMs: tc.duration_ms,
            outputPreview: tc.result_preview, done: true,
          })),
        }
      : undefined)

  const protoLabel = locale === 'zh-CN' ? '存原型' : 'Prototype'
  const protoHint = locale === 'zh-CN' ? '转为可交互原型' : 'Save to Prototype'
  const playbookLabel = locale === 'zh-CN' ? '沉淀' : 'Playbook'
  const playbookHint = locale === 'zh-CN' ? '沉淀到方法论库' : 'Distill to Playbook'

  return (
    <article
      data-testid={running ? 'agent-streaming-bubble' : undefined}
      data-wide={isWide ? 'true' : 'false'}
      className={isWide ? 'at-agent-reply group flex flex-col gap-2.5 py-1.5' : 'at-agent-reply group flex flex-col gap-2 py-1'}
    >
      <div className="contents text-[11px] text-[var(--ink-3)]">
        <span className={hideStepTimeline ? 'hidden' : 'flex min-w-0 flex-wrap items-center gap-x-1.5 [overflow-wrap:anywhere]'}>
          {msg.role === 'assistant' && <AgentExecutionCaption execution={msg} />}
          {running ? t('dock.streaming') : msg.provider_mode ? formatProviderMode(msg.provider_mode, t) : null}
          {metaDuration && <span className="font-mono tabular-nums">{metaDuration}</span>}
        </span>

        <div data-comparison-only={comparisonOnly || undefined} className="weft-reply-actions order-last flex flex-wrap items-center gap-1 [@media(hover:none)]:[&_button]:opacity-100">
          {msg.content_markdown && !daemonReadonly && onSaveToCanvas && (
            <Tooltip label={agentT('saveToCanvasHint')}>
              <button type="button" data-testid={`thread-save-canvas-${msg.id}`} data-canvas-primary={comparisonOnly || undefined} data-saved={savedToCanvas ? 'true' : undefined} aria-label={t('dock.saveToCanvas')}
                onClick={() => onSaveToCanvas(snapshot.current ? { ...msg, content_markdown: snapshot.current } : msg)}
                className={`${ACTION_BTN_BASE} ${savedToCanvas || comparisonOnly ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100'}`}>
                <ActionIcon saved={savedToCanvas}><LayoutGrid className="h-3 w-3" /></ActionIcon>
                <span data-action-label="true">{t('dock.saveToCanvas')}</span>
              </button>
            </Tooltip>
          )}
          {msg.content_markdown && !running && !comparisonOnly && onInsertToDoc && (
            <Tooltip label={agentT('insertHint', { title: insertDocTitle })}>
              <button type="button" data-testid={`thread-insert-doc-${msg.id}`} data-saved={insertedToDoc ? 'true' : undefined} aria-label={agentT('insertToDoc')}
                onClick={() => onInsertToDoc(msg)}
                className={`${ACTION_BTN_BASE} ${insertedToDoc ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100'}`}>
                <ActionIcon saved={insertedToDoc}><FilePlus2 className="h-3 w-3" /></ActionIcon>
                <span data-action-label="true">{agentT('insertToDoc')}</span>
              </button>
            </Tooltip>
          )}
          {msg.content_markdown && !running && !daemonReadonly && !comparisonOnly && (
            <>
              <Tooltip label={protoHint}>
                <button type="button" data-testid={`thread-save-proto-${msg.id}`} data-saved={savedProto ? 'true' : undefined} aria-label={protoHint}
                  onClick={() => void handleSaveToPrototype()}
                  className={`${ACTION_BTN_BASE} ${savedProto ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100'}`}>
                  <ActionIcon saved={savedProto}><Layers className="h-3 w-3" /></ActionIcon>
                  <span data-action-label="true">{protoLabel}</span>
                </button>
              </Tooltip>
              <Tooltip label={playbookHint}>
                <button type="button" data-testid={`thread-distill-playbook-${msg.id}`} data-saved={savedPlaybook ? 'true' : undefined} aria-label={playbookHint}
                  onClick={() => void handleDistillPlaybook()}
                  className={`${ACTION_BTN_BASE} ${savedPlaybook ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100'}`}>
                  <ActionIcon saved={savedPlaybook}><BookMarked className="h-3 w-3" /></ActionIcon>
                  <span data-action-label="true">{playbookLabel}</span>
                </button>
              </Tooltip>
            </>
          )}
          {msg.content_markdown && (
            <Tooltip label={t('dock.copyReply')}>
              <button type="button" data-testid={`thread-copy-${msg.id}`} data-saved={copied ? 'true' : undefined} aria-label={t('dock.copyReply')}
                onClick={() => onCopy(msg)}
                className={`flex h-6 w-6 items-center justify-center rounded-[var(--radius-chip)] text-[var(--ink-3)] motion-safe:transition-opacity duration-[var(--dur-micro)] ease-[var(--ease-spring)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer ${
                  copied || comparisonOnly ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100'
                }`}>
                <ActionIcon saved={copied}><Copy className="h-3 w-3" /></ActionIcon>
              </button>
            </Tooltip>
          )}
        </div>
      </div>

      {!hideStepTimeline && effectiveTurn && <AgentStepTimeline turn={effectiveTurn} />}

      {msg.content_markdown && (
        <div className={`weft-prose text-[var(--ink)] ${isWide ? '[&_pre]:max-w-full [&_pre]:overflow-x-auto [&_pre]:text-[12px]' : ''}`}>
          <ComparisonSnapshot.Provider value={comparisonOnly ? snapshot : null}>
            <WeftMarkdown content={content} compact={!isWide} showToolbar={false} hideMeta />
          </ComparisonSnapshot.Provider>
        </div>
      )}

      {extractedBlocks.length > 0 && (
        <div data-testid={`reply-block-actions-${msg.id}`} className="flex flex-wrap items-center gap-1.5 pt-0.5 text-[10px]">
          <span className="inline-flex items-center gap-1 py-0.5 font-mono text-[var(--ink-3)]">
            <Code2 className="h-3 w-3" />
            {extractedBlocks[0].lang} · {tM20('extractBlocksLabel', { count: extractedBlocks.length })}
          </span>
          <button
            type="button" data-testid={`extract-copy-block-${msg.id}`}
            onClick={() => {
              void host.copyText(extractedBlocks[0].code).then(
                () => {
                  setBlockCopied(true)
                  pushToast({ tone: 'success', title: tM20('extractCopiedToast') })
                  if (blockCopyTimerRef.current) clearTimeout(blockCopyTimerRef.current)
                  blockCopyTimerRef.current = setTimeout(() => { setBlockCopied(false); blockCopyTimerRef.current = null }, 1500)
                },
                (err) => pushToast({ tone: 'error', ...formatActionError(err, tM20('copyFailed')) }),
              )
            }}
            className="inline-flex h-6 items-center gap-1 rounded-[var(--radius-control-sm)] px-1.5 text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
          >
            {blockCopied ? <Check className="h-2.5 w-2.5 text-[var(--ok)]" /> : <Copy className="h-2.5 w-2.5" />}
            <span>{tM20('extractCopyBlock')}</span>
          </button>
          {!daemonReadonly && (
            <button
              type="button" data-testid={`extract-create-note-${msg.id}`}
              onClick={() => {
                void saveMarkdownNoteToCanvas({
                  qc, markdown: extractedBlocks[0].raw, fallbackTitle: `${extractedBlocks[0].lang.toUpperCase()} Note`,
                  undoLabel: () => t('dock.undoSaveCanvasLabel'),
                }).then(
                  () => pushToast({ tone: 'success', title: tM20('extractNoteCreatedToast') }),
                  (err) => pushToast({ tone: 'error', ...formatActionError(err, t('common.actionFailed')) }),
                )
              }}
              className="inline-flex h-6 items-center gap-1 rounded-[var(--radius-control-sm)] px-1.5 text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--signal)] cursor-pointer"
            >
              <StickyNote className="h-2.5 w-2.5" /><span>{tM20('extractCreateNote')}</span>
            </button>
          )}
        </div>
      )}

      {running && <span aria-hidden className="inline-block h-3 w-1 rounded-sm bg-[var(--ink)] motion-safe:animate-pulse" />}
      {turn?.status === 'cancelled' && <p role="status" className="text-[11px] text-[var(--ink-3)]">{agentCopy(locale, 'cancelled')}</p>}
      {(turn?.status === 'error' || turn?.status === 'failed') && (() => {
        const failedLabel = agentCopy(locale, 'failed')
        const detail = turn.error ? formatActionError(turn.error, failedLabel, locale).description : undefined
        return (
          <p role="alert" className="rounded-[var(--radius-control-sm)] bg-[var(--danger-bg)] px-2.5 py-1.5 text-[11px] text-[var(--danger)]">
            {detail ? `${failedLabel} · ${detail}` : failedLabel}
          </p>
        )
      })()}

      {(msg.proposals ?? []).length > 0 && (
        <ProposalBatchGroup
          proposals={msg.proposals ?? []}
          daemonReadonly={daemonReadonly}
          applyingId={applyingId}
          onApplyBatch={(ids) => {
            if (onApplyProposals) onApplyProposals(msg.run_id || '', ids)
            else if (ids[0]) onApplyProposal(msg.run_id || '', ids[0])
          }}
        />
      )}
    </article>
  )
}
