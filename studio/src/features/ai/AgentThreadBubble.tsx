import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { BookMarked, Check, Code2, Copy, FilePlus2, Layers, LayoutGrid, StickyNote, Wrench } from 'lucide-react'
import type { AgentMessageDTO } from '../../api/endpoints/acp'
import { createPatternCard } from '../../api/endpoints/playbook'
import { createPrototype } from '../../api/endpoints/prototypes'
import { formatActionError } from '../../api/errorMessage'
import { useUiChoices } from '../../components/markdown/uiChoiceContext'
import { deferUiPrefix } from '../../components/markdown/uiSource'
import { plainUiMarkdown, snapshotMarkdown } from '../../components/markdown/uiDocument'
import { WeftMarkdown } from '../../components/markdown/WeftMarkdown'
import { Disclosure } from '../../components/ui/Disclosure'
import { ReplyMore } from './ReplyMore'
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
  runDetails?: ReactNode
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

export function AgentThreadBubble({
  msg, turn, daemonReadonly, applyingId, copied, savedToCanvas = false, wide, hideStepTimeline = false, runDetails,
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
  const state = useUiChoices()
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
  const content = running ? deferUiPrefix(rawContent).replace(/(?:@\[[^\]]*\]\([^)]*|weft:\/\/[^\s)]*)$/, '') : rawContent
  const savedResult = () => ({ ...msg, content_markdown: snapshotMarkdown(content, state.choices) })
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
        className="weft-turn-question"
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
        variant="ghost"
        icon={<Wrench className="h-3 w-3" />}
        label={<span className="font-mono text-[10px]">{msg.tool_name || t('dock.toolCall')}</span>}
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
    if (runDetails) return <>{runDetails}</>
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

  const protoLabel = locale === 'zh-CN' ? '存为原型' : 'Prototype'
  const protoHint = locale === 'zh-CN' ? '转为可交互原型' : 'Save to Prototype'
  const playbookLabel = locale === 'zh-CN' ? '存入方法库' : 'Playbook'
  const playbookHint = locale === 'zh-CN' ? '存入方法库' : 'Distill to Playbook'

  const steps = !hideStepTimeline && effectiveTurn && <AgentStepTimeline key={effectiveTurn.status} turn={effectiveTurn} inThread />

  return (
    <article
      data-testid={running ? 'agent-streaming-bubble' : undefined}
      data-wide={isWide ? 'true' : 'false'}
      className={isWide ? 'at-agent-reply group flex flex-col gap-2.5 py-1.5' : 'at-agent-reply group flex flex-col gap-2 py-1'}
    >
      {msg.content_markdown && (
        <div className={`weft-prose text-[var(--ink)] ${isWide ? '[&_pre]:max-w-full [&_pre]:overflow-x-auto [&_pre]:text-[12px]' : ''}`}>
          <WeftMarkdown content={content} compact={!isWide} showToolbar={false} hideMeta
            uiState={state} uiMode="reply" streaming={running} />
        </div>
      )}

      {!runDetails && turn?.status === 'cancelled' && <p role="status" className="text-[11px] text-[var(--ink-3)]">{agentCopy(locale, 'cancelled')}</p>}
      {!runDetails && (turn?.status === 'error' || turn?.status === 'failed') && (() => {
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
      {runDetails}
      {msg.content_markdown && !running ? (
        <div data-comparison-only={comparisonOnly || undefined} className="weft-reply-actions">
          {steps}
          <button type="button" data-testid={`thread-copy-${msg.id}`} data-saved={copied || undefined}
            aria-label={t('dock.copyReply')} onClick={() => onCopy({ ...msg, content_markdown: plainUiMarkdown(savedResult().content_markdown, locale) })}>
            <ActionIcon saved={copied}><Copy size={13} /></ActionIcon>
            {locale === 'zh-CN' ? '复制' : 'Copy'}
          </button>
          {!daemonReadonly && onSaveToCanvas && (
            <button type="button" data-testid={`thread-save-canvas-${msg.id}`} data-canvas-primary={comparisonOnly || undefined}
              data-saved={savedToCanvas || undefined} aria-label={t('dock.saveToCanvas')} title={agentT('saveToCanvasHint')}
              onClick={() => onSaveToCanvas(savedResult())}>
              <ActionIcon saved={savedToCanvas}><LayoutGrid size={13} /></ActionIcon>
              {locale === 'zh-CN' ? '存到画布' : 'Save to canvas'}
            </button>
          )}
          <ReplyMore id={msg.id}>
            {!daemonReadonly && onInsertToDoc && (
              <button type="button" data-testid={`thread-insert-doc-${msg.id}`} data-saved={insertedToDoc || undefined}
                title={agentT('insertHint', { title: insertDocTitle })} aria-label={agentT('insertToDoc')} onClick={() => onInsertToDoc(savedResult())}>
                <ActionIcon saved={insertedToDoc}><FilePlus2 size={14} /></ActionIcon>{agentT('insertToDoc')}
              </button>
            )}
            {!daemonReadonly && !comparisonOnly && (
              <>
                <button type="button" data-testid={`thread-save-proto-${msg.id}`} data-saved={savedProto || undefined}
                  aria-label={protoHint} onClick={() => void handleSaveToPrototype()}>
                  <ActionIcon saved={savedProto}><Layers size={14} /></ActionIcon>{protoLabel}
                </button>
                <button type="button" data-testid={`thread-distill-playbook-${msg.id}`} data-saved={savedPlaybook || undefined}
                  aria-label={playbookHint} onClick={() => void handleDistillPlaybook()}>
                  <ActionIcon saved={savedPlaybook}><BookMarked size={14} /></ActionIcon>{playbookLabel}
                </button>
              </>
            )}
            <button type="button" data-testid={`thread-copy-original-${msg.id}`} onClick={() => onCopy(msg)}>
              <Code2 size={14} />{locale === 'zh-CN' ? '复制原始回复' : 'Copy original reply'}
            </button>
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
            {!hideStepTimeline && (
              <div className="weft-execution-note">
                <AgentExecutionCaption execution={msg} />
                {msg.provider_mode && formatProviderMode(msg.provider_mode, t)}{metaDuration}
              </div>
            )}
          </ReplyMore>
        </div>
      ) : steps}
    </article>
  )
}
