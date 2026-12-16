import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { BookMarked, Check, Code2, Copy, FilePlus2, Layers, LayoutGrid, StickyNote, Wrench } from 'lucide-react'
import type { AgentMessageDTO } from '../../api/endpoints/acp'
import { createPatternCard } from '../../api/endpoints/playbook'
import { createPrototype } from '../../api/endpoints/prototypes'
import { WeftMarkdown } from '../../components/markdown/WeftMarkdown'
import { Tooltip } from '../../components/ui/Tooltip'
import { host } from '../../host'
import { Disclosure } from '../../components/ui/Disclosure'
import { useI18n } from '../../i18n'
import { agentCopy } from '../../i18n/m15AgentCopy'
import { useAgentT } from '../../i18n/m18AgentCopy'
import { useM20ShellAiT } from '../../i18n/m20ShellAiCopy'
import { useUIStore } from '../../state/ui'
import { cleanAgentMarkdown, splitEntityText } from './agentEntities'
import { formatProviderMode } from './agentLabels'
import { AgentStepTimeline } from './AgentStreamTimeline'
import type { StreamTurn } from './agentStream'
import { saveMarkdownNoteToCanvas } from './canvasNoteHelper'
import { ProposalBatchGroup } from './ProposalDiffCard'
import { extractFencedBlocks } from './replyBlockExtractor'
import { EntityPill } from './RichMentionComposer'

interface AgentThreadBubbleProps {
  msg: AgentMessageDTO
  turn?: StreamTurn
  daemonReadonly: boolean
  applyingId: string | null
  copied: boolean
  savedToCanvas?: boolean
  wide?: boolean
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
  msg,
  turn,
  daemonReadonly,
  applyingId,
  copied,
  savedToCanvas = false,
  wide,
  onCopy,
  onSaveToCanvas,
  onInsertToDoc,
  insertedToDoc = false,
  insertDocTitle = '',
  onApplyProposal,
  onApplyProposals,
}: AgentThreadBubbleProps) {
  const { locale, t } = useI18n()
  const agentT = useAgentT()
  const tM20 = useM20ShellAiT()
  const qc = useQueryClient()
  const pushToast = useUIStore((s) => s.pushToast)
  const rightDrawerWidth = useUIStore(
    (s) => (s as unknown as { rightDrawerWidth?: number }).rightDrawerWidth ?? 360,
  )
  const isWide = wide ?? rightDrawerWidth >= 480
  const [blockCopied, setBlockCopied] = useState(false)
  const [savedProto, setSavedProto] = useState(false)
  const [savedPlaybook, setSavedPlaybook] = useState(false)

  const handleSaveToPrototype = async () => {
    if (!msg.content_markdown || daemonReadonly) return
    const firstLine = msg.content_markdown.split('\n').find((l) => l.trim())?.replace(/^#+\s*/, '').slice(0, 60) || 'Agent Prototype'
    try {
      const created = await createPrototype({
        title: firstLine,
        summary: msg.content_markdown.slice(0, 180),
        prompt: msg.content_markdown,
        locale,
      })
      void qc.invalidateQueries({ queryKey: ['prototypes'] })
      setSavedProto(true)
      pushToast({ tone: 'success', title: locale === 'zh-CN' ? `已生成原型：${created.title}` : `Saved to Prototype: ${created.title}` })
    } catch {
      pushToast({ tone: 'error', title: t('common.actionFailed') })
    }
  }

  const handleDistillPlaybook = async () => {
    if (!msg.content_markdown || daemonReadonly) return
    const firstLine = msg.content_markdown.split('\n').find((l) => l.trim())?.replace(/^#+\s*/, '').slice(0, 60) || 'Agent Pattern'
    try {
      await createPatternCard({
        title: firstLine,
        summary: msg.content_markdown.slice(0, 200),
        layout_notes_md: msg.content_markdown,
        tags: ['agent-distilled'],
      })
      void qc.invalidateQueries({ queryKey: ['playbook-patterns'] })
      setSavedPlaybook(true)
      pushToast({ tone: 'success', title: locale === 'zh-CN' ? '已沉淀为设计模式卡' : 'Distilled into Playbook pattern' })
    } catch {
      pushToast({ tone: 'error', title: t('common.actionFailed') })
    }
  }
  const running = turn?.status === 'running'
  const rawContent = cleanAgentMarkdown(msg.content_markdown || '')
  const content = running
    ? rawContent.replace(/(?:@\[[^\]]*\]\([^)]*|weft:\/\/[^\s)]*)$/, '')
    : rawContent
  const extractedBlocks = !running && msg.role === 'assistant' ? extractFencedBlocks(content) : []

  if (msg.role === 'user') {
    return (
      <div
        data-wide={isWide ? 'true' : 'false'}
        className={`ml-auto rounded-[var(--radius-card)] bg-[var(--bg-well)] text-[var(--ink)] ${
          isWide ? 'max-w-[78%] px-3.5 py-2.5 text-[12.5px] leading-relaxed' : 'max-w-[85%] px-3 py-2 text-xs'
        }`}
      >
        <div className="whitespace-pre-wrap break-words">
          {splitEntityText(content).map((part, i) =>
            typeof part === 'string' ? part : <EntityPill key={i} entity={part} />,
          )}
        </div>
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
        <pre
          className={`overflow-auto font-mono text-[var(--ink-3)] ${
            isWide ? 'max-h-56 text-[11px]' : 'max-h-36 text-[10px]'
          }`}
        >
          {content}
        </pre>
      </Disclosure>
    )
  }

  const metaDuration =
    msg.duration_ms !== undefined && msg.duration_ms > 0
      ? ` · ${(msg.duration_ms / 1000).toFixed(1)} s`
      : ''

  const effectiveTurn: StreamTurn | undefined =
    turn ??
    (msg.tool_calls && msg.tool_calls.length > 0
      ? {
          status: 'completed',
          runId: msg.run_id || msg.id,
          messageId: msg.id,
          text: msg.content_markdown || '',
          proposals: msg.proposals ?? [],
          startedWithHistory: true,
          steps: msg.tool_calls.map((tc, idx) => ({
            id: `${msg.id}-tc-${idx}`,
            kind: 'tool',
            label: tc.args_summary ? `${tc.tool}(${tc.args_summary})` : tc.tool,
            toolName: tc.tool,
            status: tc.status || 'ok',
            durationMs: tc.duration_ms,
            outputPreview: tc.result_preview,
            done: true,
          })),
        }
      : undefined)

  return (
    <article
      data-testid={running ? 'agent-streaming-bubble' : undefined}
      data-wide={isWide ? 'true' : 'false'}
      className={isWide ? 'group space-y-2.5 py-1.5' : 'group space-y-2 py-1'}
    >
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-[11px] text-[var(--ink-3)]">
        <span className="whitespace-nowrap">
          Weft · {running ? t('dock.streaming') : formatProviderMode(msg.provider_mode, t)}
          {metaDuration && <span className="font-mono tabular-nums">{metaDuration}</span>}
        </span>

        <div className="flex flex-wrap items-center gap-1">
          {msg.content_markdown && !daemonReadonly && onSaveToCanvas && (
            <Tooltip label={agentT('saveToCanvasHint')}>
              <button
                type="button"
                data-testid={`thread-save-canvas-${msg.id}`}
                aria-label={t('dock.saveToCanvas')}
                onClick={() => onSaveToCanvas(msg)}
                className={`inline-flex h-6 shrink-0 items-center gap-1 whitespace-nowrap rounded-[var(--radius-chip)] px-1.5 text-[10px] font-medium text-[var(--ink-3)] transition-all hover:bg-[var(--bg-hover)] hover:text-[var(--signal)] cursor-pointer ${
                  savedToCanvas
                    ? 'opacity-100'
                    : 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100'
                }`}
              >
                {savedToCanvas ? (
                  <Check className="h-3 w-3 shrink-0 text-[var(--ok)]" />
                ) : (
                  <LayoutGrid className="h-3 w-3 shrink-0" />
                )}
                <span>{t('dock.saveToCanvas')}</span>
              </button>
            </Tooltip>
          )}
          {msg.content_markdown && !running && onInsertToDoc && (
            <Tooltip label={agentT('insertHint', { title: insertDocTitle })}>
              <button
                type="button"
                data-testid={`thread-insert-doc-${msg.id}`}
                aria-label={agentT('insertToDoc')}
                onClick={() => onInsertToDoc(msg)}
                className={`inline-flex h-6 shrink-0 items-center gap-1 whitespace-nowrap rounded-[var(--radius-chip)] px-1.5 text-[10px] font-medium text-[var(--ink-3)] transition-all hover:bg-[var(--bg-hover)] hover:text-[var(--signal)] cursor-pointer ${
                  insertedToDoc
                    ? 'opacity-100'
                    : 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100'
                }`}
              >
                {insertedToDoc ? (
                  <Check className="h-3 w-3 shrink-0 text-[var(--ok)]" />
                ) : (
                  <FilePlus2 className="h-3 w-3 shrink-0" />
                )}
                <span>{agentT('insertToDoc')}</span>
              </button>
            </Tooltip>
          )}
          {msg.content_markdown && !running && !daemonReadonly && (
            <>
              <Tooltip label={locale === 'zh-CN' ? '转为可交互原型' : 'Save to Prototype'}>
                <button
                  type="button"
                  data-testid={`thread-save-proto-${msg.id}`}
                  onClick={() => void handleSaveToPrototype()}
                  className={`inline-flex h-6 shrink-0 items-center gap-1 whitespace-nowrap rounded-[var(--radius-chip)] px-1.5 text-[10px] font-medium text-[var(--ink-3)] transition-all hover:bg-[var(--bg-hover)] hover:text-[var(--signal)] cursor-pointer ${
                    savedProto ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100'
                  }`}
                >
                  {savedProto ? <Check className="h-3 w-3 text-[var(--ok)]" /> : <Layers className="h-3 w-3" />}
                  <span>{locale === 'zh-CN' ? '存原型' : 'Prototype'}</span>
                </button>
              </Tooltip>
              <Tooltip label={locale === 'zh-CN' ? '沉淀到方法论库' : 'Distill to Playbook'}>
                <button
                  type="button"
                  data-testid={`thread-distill-playbook-${msg.id}`}
                  onClick={() => void handleDistillPlaybook()}
                  className={`inline-flex h-6 shrink-0 items-center gap-1 whitespace-nowrap rounded-[var(--radius-chip)] px-1.5 text-[10px] font-medium text-[var(--ink-3)] transition-all hover:bg-[var(--bg-hover)] hover:text-[var(--signal)] cursor-pointer ${
                    savedPlaybook ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100'
                  }`}
                >
                  {savedPlaybook ? <Check className="h-3 w-3 text-[var(--ok)]" /> : <BookMarked className="h-3 w-3" />}
                  <span>{locale === 'zh-CN' ? '沉淀' : 'Playbook'}</span>
                </button>
              </Tooltip>
            </>
          )}
          {msg.content_markdown && (
            <button
              type="button"
              data-testid={`thread-copy-${msg.id}`}
              title={t('dock.copyReply')}
              aria-label={t('dock.copyReply')}
              onClick={() => onCopy(msg)}
              className={`flex h-6 w-6 items-center justify-center rounded-[var(--radius-chip)] text-[var(--ink-3)] transition-all hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer ${
                copied
                  ? 'opacity-100'
                  : 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100'
              }`}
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

      {effectiveTurn && <AgentStepTimeline turn={effectiveTurn} />}

      {msg.content_markdown && (
        <div
          className={`weft-prose text-[var(--ink)] ${
            isWide ? '[&_pre]:max-w-full [&_pre]:overflow-x-auto [&_pre]:text-[12px]' : ''
          }`}
        >
          <WeftMarkdown content={content} compact={!isWide} showToolbar={false} hideMeta />
        </div>
      )}

      {extractedBlocks.length > 0 && (
        <div
          data-testid={`reply-block-actions-${msg.id}`}
          className="flex flex-wrap items-center gap-1.5 pt-0.5 text-[10px]"
        >
          <span className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-well)] px-2 py-0.5 font-mono text-[var(--ink-3)]">
            <Code2 className="h-3 w-3" />
            {extractedBlocks[0].lang} ·{' '}
            {tM20('extractBlocksLabel', { count: extractedBlocks.length })}
          </span>
          <button
            type="button"
            data-testid={`extract-copy-block-${msg.id}`}
            onClick={() => {
              void host.copyText(extractedBlocks[0].code).then(
                () => {
                  setBlockCopied(true)
                  pushToast({ tone: 'success', title: tM20('extractCopiedToast') })
                  setTimeout(() => setBlockCopied(false), 1500)
                },
                () => pushToast({ tone: 'error', title: tM20('copyFailed') }),
              )
            }}
            className="inline-flex h-6 items-center gap-1 rounded-full border border-[var(--line)] bg-[var(--bg-surface)] px-2 text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
          >
            {blockCopied ? (
              <Check className="h-2.5 w-2.5 text-[var(--ok)]" />
            ) : (
              <Copy className="h-2.5 w-2.5" />
            )}
            <span>{tM20('extractCopyBlock')}</span>
          </button>
          {!daemonReadonly && (
            <button
              type="button"
              data-testid={`extract-create-note-${msg.id}`}
              onClick={() => {
                void saveMarkdownNoteToCanvas({
                  qc,
                  markdown: extractedBlocks[0].raw,
                  fallbackTitle: `${extractedBlocks[0].lang.toUpperCase()} Note`,
                  undoLabel: () => t('dock.undoSaveCanvasLabel'),
                }).then(() => {
                  pushToast({ tone: 'success', title: tM20('extractNoteCreatedToast') })
                })
              }}
              className="inline-flex h-6 items-center gap-1 rounded-full border border-[var(--line)] bg-[var(--bg-surface)] px-2 text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--signal)] cursor-pointer"
            >
              <StickyNote className="h-2.5 w-2.5" />
              <span>{tM20('extractCreateNote')}</span>
            </button>
          )}
        </div>
      )}

      {running && (
        <span
          aria-hidden
          className="inline-block h-3 w-1 rounded-sm bg-[var(--ink)] motion-safe:animate-pulse"
        />
      )}
      {turn?.status === 'cancelled' && (
        <p role="status" className="text-[11px] text-[var(--ink-3)]">
          {agentCopy(locale, 'cancelled')}
        </p>
      )}
      {(turn?.status === 'error' || turn?.status === 'failed') && (
        <p
          role="alert"
          className="rounded-[var(--radius-control-sm)] bg-[var(--danger-bg)] px-2.5 py-1.5 text-[11px] text-[var(--danger)]"
        >
          {agentCopy(locale, 'failed')}
        </p>
      )}

      {(msg.proposals ?? []).length > 0 && (
        <ProposalBatchGroup
          proposals={msg.proposals ?? []}
          daemonReadonly={daemonReadonly}
          applyingId={applyingId}
          onApplyBatch={(ids) => {
            if (onApplyProposals) {
              onApplyProposals(msg.run_id || '', ids)
            } else if (ids[0]) {
              onApplyProposal(msg.run_id || '', ids[0])
            }
          }}
        />
      )}
    </article>
  )
}
