import { Fragment, useRef, type RefObject, type TextareaHTMLAttributes } from 'react'
import { createPortal } from 'react-dom'
import { Clock3, Eye, FileCode2, PenLine, Slash } from 'lucide-react'
import { LiveRichBlock } from '../../components/markdown/LiveRichBlock'
import { deleteSourceBlock, replaceSourceBlock } from '../../components/markdown/liveMarkdownBlocks'
import { toggleMarkdownTaskAtLine } from '../../components/markdown/markdownBlocks'
import { WeftMarkdown } from '../../components/markdown/WeftMarkdown'
import { Tooltip } from '../../components/ui/Tooltip'
import { entityKey, isBareComposerTrigger, mergeEntities, removeEntityToken, type AttachedEntity } from './agentEntities'
import {
  decorateMentionsForPreview, useAgentComposerController, useComposerPopoverPanel,
  useComposerTriggerGate, type ComposerPopoverConfig,
} from './agentComposerBlocks'
import type { AgentComposerTrigger, AgentSlashItem } from './agentMentionData'
import { renderSlashCommandIcon } from './AgentMentionResults'
import { ComposerInlineMirror } from './ComposerInlineMirror'
import { ComposerMentionList } from './ComposerMentionList'
import { ContextBudgetMeter } from './ContextBudgetMeter'
import { OutputFormatChip, type AgentOutputFormat } from './OutputFormatChips'
import { EntityPill } from './RichMentionComposer'
import { SlashCommandPreview } from './SlashCommandPreview'
import './composer.css'

function AgentComposerPopover(props: ComposerPopoverConfig) {
  const { trigger, dismiss } = useComposerTriggerGate(props)
  return trigger ? <PopoverPanel {...props} key={`${trigger.mode}-${trigger.start}`} trigger={trigger} dismiss={dismiss} /> : null
}

function PopoverPanel(props: ComposerPopoverConfig & { trigger: AgentComposerTrigger; dismiss: () => void }) {
  const popoverRef = useRef<HTMLDivElement>(null)
  const p = useComposerPopoverPanel({ ...props, popoverRef })
  if (!p.position) return null
  const { resolvedPlacement, ...style } = p.position
  const wide = p.position.width >= 520
  const isZh = p.locale === 'zh-CN'

  const renderSlashOption = (item: AgentSlashItem, flatIdx: number) => (
    <button
      key={item.id} id={`${p.listId}-${flatIdx}`} tabIndex={-1} type="button" role="option"
      aria-selected={flatIdx === p.index} data-testid={`agent-slash-option-${item.id}`}
      data-recent={(!p.query && p.recent.includes(item.id)) || undefined} title={item.description || item.label}
      onMouseMove={() => { if (flatIdx !== p.index) p.select(flatIdx) }} onClick={() => p.applySlash(item)}
      className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded-[9px] px-2 py-1.5 text-left ${
        flatIdx === p.index ? 'bg-[var(--bg-active)] text-[var(--ink)]' : 'text-[var(--ink-2)] hover:bg-[var(--bg-hover)]'
      }`}
    >
      <span className="flex min-w-0 items-center gap-2">
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[6px] border border-[var(--line)] bg-[var(--bg-canvas)]">
          {renderSlashCommandIcon(item)}
        </span>
        <span className="min-w-0">
          <span className="block truncate font-medium text-[var(--ink)]">{item.label}</span>
          {item.description && <span className="block truncate text-[length:var(--text-meta)] text-[var(--ink-2)]">{item.description}</span>}
        </span>
      </span>
      {!p.query && p.recent.includes(item.id) && (
        <span className="shrink-0 text-[var(--ink-3)]" title={p.t('nav.recent')}><Clock3 aria-hidden size={13} /></span>
      )}
    </button>
  )

  return createPortal(
    <div
      ref={popoverRef} lang={p.locale} data-testid="agent-mention-popover" data-mode={props.trigger.mode}
      data-side={resolvedPlacement} data-placement={resolvedPlacement} data-popover-open="true"
      onMouseDown={(e) => e.preventDefault()} style={style}
      className="weft-picker weft-popover-enter fixed z-[var(--z-popover)]"
    >
      {p.mention ? (
        <ComposerMentionList
          id={p.listId} activeTab={p.tab} changeTab={p.changeTab} items={p.options} query={p.query}
          loading={p.base.loading || p.extras.isLoading || p.search.pending}
          error={p.base.error || p.extras.isError || p.extraError || p.search.error}
          retry={() => { p.base.retry(); void p.extras.refetch(); p.search.retry() }}
          activeIndex={p.index} hover={p.select} choose={p.chooseMention} batch={p.batch}
          toggleBatch={() => p.setBatch(p.batch ? null : [])} commit={() => p.insertMentions(p.batch ?? [])}
        />
      ) : (
        <>
          <div className={wide ? 'grid min-h-[60px] grid-cols-[1.15fr_0.85fr] gap-2' : 'flex min-h-[60px] flex-col'}>
            <div className="flex min-h-0 min-w-0 flex-col">
              <div className="mb-1 flex items-center gap-1 px-1.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-3)]">
                <Slash className="h-3 w-3 text-[var(--signal)]" /><span>{p.t('agentBar.slashTitle')}</span>
              </div>
              <div id={p.listId} role="listbox" aria-label={p.t('agentBar.slashTitle')} className="weft-command-list max-h-60 space-y-0.5 overflow-y-auto pr-0.5">
                {p.skills.error && (
                  <div data-testid="agent-slash-query-error" role="status" className="mb-1 flex items-center gap-2 px-2 py-2 text-[11px] text-[var(--danger)]">
                    <span className="min-w-0 flex-1">{p.t('ai.dataUnavailable')}</span>
                    <button type="button" className="cursor-pointer font-medium underline underline-offset-2" onClick={p.skills.retry}>{p.t('ai.retryData')}</button>
                  </div>
                )}
                {p.commands.length === 0 ? (
                  <div className="py-4 text-center text-[11px] text-[var(--ink-3)]">{p.t('agentBar.noMatches')}</div>
                ) : (
                  <>
                    {p.groupedSlash.agentItems.length > 0 && (
                      <div data-testid="slash-group-agent">
                        <div className="px-2 pb-0.5 pt-1 text-[10px] font-medium text-[var(--ink-3)]">{isZh ? 'Agent 命令与技能' : 'Agent commands & skills'}</div>
                        {p.groupedSlash.agentItems.map((item, i) => renderSlashOption(item, i))}
                      </div>
                    )}
                    {p.groupedSlash.markdownItems.length > 0 && (
                      <div data-testid="slash-group-markdown" className={p.groupedSlash.agentItems.length > 0 ? 'mt-1 border-t border-[var(--line)] pt-1' : ''}>
                        <div className="px-2 pb-0.5 pt-1 text-[10px] font-medium text-[var(--ink-3)]">{isZh ? '插入 Markdown 块' : 'Insert Markdown block'}</div>
                        {p.groupedSlash.markdownItems.map((item, i) => renderSlashOption(item, p.groupedSlash.agentItems.length + i))}
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>
            {wide && <SlashCommandPreview item={p.commands[p.index]} />}
          </div>
          <div className="weft-mention-footer"><span>{p.t('agentBar.kbdHint')}</span></div>
        </>
      )}
    </div>,
    document.body,
  )
}

export interface AgentMarkdownComposerProps
  extends Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'value' | 'onChange' | 'onSubmit'> {
  value: string
  onChange: (value: string) => void
  entities: AttachedEntity[]
  onEntities: (entities: AttachedEntity[]) => void
  textareaRef: RefObject<HTMLTextAreaElement | null>
  anchorRef?: RefObject<HTMLElement | null>
  reopenKey?: number
  onSubmit: () => void
  onOpenChange?: (open: boolean) => void
  onMultilineChange?: (multiline: boolean) => void
  onSelectSlash: (item: AgentSlashItem, remainingText?: string) => void
  skillsOnly?: boolean
  testId: string
  onRemoveContext?: () => void
  showBudget?: boolean
  hideInlineEntities?: boolean
  variant?: 'drawer' | 'floating'
  outputFormat?: AgentOutputFormat | null
  onClearOutputFormat?: () => void
}

export function AgentMarkdownComposer({
  value, onChange, entities, onEntities, textareaRef, anchorRef, reopenKey, onSubmit,
  onOpenChange, onMultilineChange, onSelectSlash, skillsOnly, testId, onRemoveContext,
  showBudget = true, hideInlineEntities = false, variant = 'drawer',
  outputFormat = null, onClearOutputFormat, className = '', onKeyDown, onFocus, onBlur,
  disabled, ...textareaProps
}: AgentMarkdownComposerProps) {
  const rootRef = useRef<HTMLDivElement>(null)
  const richSurfaceRef = useRef<HTMLElement>(null)
  const blockTextareaRef = useRef<HTMLTextAreaElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const c = useAgentComposerController({
    value, onChange, entities, onEntities, textareaRef, richSurfaceRef, blockTextareaRef, onSubmit,
    onOpenChange, onMultilineChange, onSelectSlash, onRemoveContext, onKeyDown, variant,
  })
  const isZh = c.locale === 'zh-CN'
  const maxHeightClass = variant === 'floating' ? 'max-h-[180px]' : 'max-h-[240px]'
  const showMetaBar = Boolean(outputFormat) || c.isRichContent || c.surfaceMode === 'source'
  const singleLineGuard = c.normalized.text === '' && textareaProps.rows === 1 ? 'whitespace-nowrap overflow-hidden' : ''
  const activePopoverTargetRef: RefObject<HTMLElement | null> =
    c.activePopoverTargetKind === 'rich'
      ? richSurfaceRef
      : c.activePopoverTargetKind === 'block'
        ? (blockTextareaRef as unknown as RefObject<HTMLElement | null>)
        : (textareaRef as unknown as RefObject<HTMLElement | null>)

  return (
    <div ref={rootRef} className="weft-composer relative min-w-0 flex-1" data-composer-mode={c.richActive ? 'rich' : c.surfaceMode}>
      <AgentComposerPopover
        targetRef={activePopoverTargetRef} reopenSourceRef={textareaRef} anchorRef={anchorRef}
        reopenKey={reopenKey} value={c.activeSurfaceText} caretPos={c.caretPos} composing={c.composing}
        onChange={(next, caret) => (c.richActive ? c.updateActiveBlock(next, caret) : c.commitText(next, caret))}
        disabled={disabled} entities={entities} onCaret={c.setCaretPos}
        onSelectMention={(items) => onEntities(mergeEntities(entities, items))}
        skillsOnly={skillsOnly} onSelectSlash={c.handleSlashSelect} onOpenChange={c.updateOpen}
      />

      {showMetaBar && (
        <div data-testid="agent-composer-meta-bar" className="mb-1 flex items-center justify-between gap-1.5">
          <div className="flex min-w-0 flex-wrap items-center gap-1">
            {outputFormat && <OutputFormatChip format={outputFormat} disabled={disabled} onRemove={onClearOutputFormat} />}
          </div>
          {(c.isRichContent || c.surfaceMode === 'source') && (
            <Tooltip label={c.surfaceMode === 'source' ? (isZh ? '切换到所见即所得 (⌘E)' : 'Rich blocks (⌘E)') : (isZh ? '切换到 Markdown 源码 (⌘E)' : 'Markdown source (⌘E)')}>
              <button
                type="button" data-testid="composer-mode-toggle" aria-pressed={c.surfaceMode === 'source'}
                onMouseDown={(e) => e.preventDefault()} onClick={c.toggleSurfaceMode}
                className="inline-flex h-5 shrink-0 cursor-pointer items-center gap-1 rounded-[var(--radius-chip)] px-1.5 text-[10px] font-medium text-[var(--ink-3)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]"
              >
                {c.surfaceMode === 'source' ? <PenLine className="h-2.5 w-2.5" /> : <FileCode2 className="h-2.5 w-2.5" />}
                <span>{c.surfaceMode === 'source' ? (isZh ? '渲染' : 'Rich') : (isZh ? '源码' : 'Source')}</span>
              </button>
            </Tooltip>
          )}
        </div>
      )}

      {!hideInlineEntities && entities.length > 0 && (
        <div className="mb-1 flex max-h-20 flex-wrap gap-1 overflow-y-auto">
          {entities.map((item, idx) => (
            <EntityPill key={entityKey(item)} entity={item} onRemove={disabled ? undefined : () => { onChange(removeEntityToken(c.normalized.text, item)); onEntities(entities.filter((_, i) => i !== idx)) }} />
          ))}
        </div>
      )}

      {c.richActive && (
        <div
          ref={stageRef} data-testid="agent-composer-blocks"
          className={`weft-composer-blocks ${maxHeightClass} space-y-1 overflow-y-auto py-0.5 pl-1 pr-0.5`}
          onClick={(e) => {
            if (e.target !== stageRef.current || disabled) return
            c.setIsFocused(true)
            const last = c.blocks[c.blocks.length - 1]
            if (last?.richEditable) { c.setActiveBlockIdx(last.index); c.setActiveCaret('end') }
            else { c.setNewBlockAfter(c.blocks.length - 1); c.setNewBlockDraft(''); c.setActiveBlockIdx(null) }
          }}
        >
          {c.blocks.map((blk) => (
            <Fragment key={`cblk-${blk.index}`}>
              {blk.index === c.editingIdx ? (
                blk.richEditable ? (
                  <LiveRichBlock
                    key={`rich-${blk.index}`} draft={blk.raw} testSuffix={`composer-${blk.index}`}
                    placeholder={textareaProps.placeholder} readOnly={Boolean(disabled)} inline={{}}
                    initialCaret={c.activeCaret} surfaceRef={richSurfaceRef} compact autoFocus={c.isFocused}
                    liveInlineFormat chatEnterMode
                    onEnterSubmit={() => { if (!c.popoverOpen && !isBareComposerTrigger(c.normalized.text)) onSubmit() }}
                    onChange={(next) => c.updateActiveBlock(next)}
                    onSplit={(before, after) => {
                      onChange(replaceSourceBlock(c.normalized.text, blk, after ? `${before}\n\n${after}` : before))
                      if (after) { c.setActiveBlockIdx(blk.index + 1); c.setActiveCaret('start') }
                      else { c.setNewBlockAfter(blk.index); c.setNewBlockDraft(''); c.setActiveBlockIdx(null) }
                    }}
                    onNavigate={c.navigateBlock} onKeyDown={c.handleRichKeyDown}
                    onEmptyBackspace={() => {
                      if (blk.index === 0 || blk.raw.trim()) return false
                      onChange(deleteSourceBlock(c.normalized.text, blk.index))
                      c.setActiveBlockIdx(blk.index - 1); c.setActiveCaret('end'); return true
                    }}
                    onFocus={() => { c.setIsFocused(true); onFocus?.({} as never) }}
                    onBlur={() => { if (!c.popoverOpen) c.setActiveBlockIdx(null) }}
                    onToggleSource={c.toggleSurfaceMode} onOverlayChange={c.updateOpen}
                    onCompositionChange={c.setComposing} onCaretChange={c.setCaretPos}
                  />
                ) : (
                  <div data-testid={`agent-composer-block-editor-${blk.index}`} className="rounded-[8px] border border-[var(--line-strong)] bg-[var(--bg-canvas)]/70 p-2">
                    <textarea
                      ref={blockTextareaRef} autoFocus={c.isFocused} disabled={disabled}
                      rows={Math.max(2, Math.min(8, blk.raw.split('\n').length))} value={blk.raw}
                      onFocus={() => { c.setIsFocused(true); onFocus?.({} as never) }}
                      onChange={(e) => c.updateActiveBlock(e.target.value, e.target.selectionStart)}
                      onKeyDown={(e) => {
                        if (c.composing || e.nativeEvent.isComposing || e.keyCode === 229) return
                        const mod = e.metaKey || e.ctrlKey
                        if (mod && e.key === 'Enter' && !c.popoverOpen) { e.preventDefault(); onSubmit(); return }
                        if (mod && e.key.toLowerCase() === 'e') { e.preventDefault(); c.toggleSurfaceMode(); return }
                        if (e.key === 'Escape' && !c.popoverOpen) { e.preventDefault(); c.setActiveBlockIdx(null); return }
                        if (e.key === 'ArrowUp' && e.currentTarget.selectionStart === 0 && c.navigateBlock('up')) { e.preventDefault(); return }
                        if (e.key === 'ArrowDown' && e.currentTarget.selectionEnd === e.currentTarget.value.length && c.navigateBlock('down')) { e.preventDefault(); return }
                        if (e.key === 'Enter' && e.shiftKey && e.currentTarget.selectionEnd === e.currentTarget.value.length) {
                          e.preventDefault(); c.setNewBlockAfter(blk.index); c.setNewBlockDraft(''); c.setActiveBlockIdx(null)
                        }
                      }}
                      className="w-full resize-none bg-transparent font-mono text-[12px] leading-relaxed text-[var(--ink)] outline-none"
                    />
                    <div className="mt-1 flex justify-end">
                      <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => c.setActiveBlockIdx(null)}
                        className="inline-flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-[10px] text-[var(--ink-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]">
                        <Eye className="h-2.5 w-2.5" /><span>{isZh ? '预览' : 'Preview'}</span>
                      </button>
                    </div>
                  </div>
                )
              ) : (
                <div
                  data-testid={`agent-composer-block-${blk.index}`} data-block-kind={blk.kind}
                  onClick={(e) => {
                    if (disabled || (e.target as Element).closest('input[type="checkbox"], a, button')) return
                    c.setIsFocused(true); c.setNewBlockAfter(null); c.setActiveBlockIdx(blk.index); c.setActiveCaret('end')
                  }}
                  className="weft-composer-rendered-block cursor-text rounded-[6px] px-1 py-0.5 transition-colors hover:bg-[var(--bg-hover)]/50"
                >
                  <WeftMarkdown
                    content={decorateMentionsForPreview(blk.raw, entities)} lineOffset={blk.startLine}
                    compact showToolbar={false} hideMeta testId={`agent-composer-md-${blk.index}`}
                    onToggleTask={disabled ? undefined : (lineIdx, checked) => onChange(toggleMarkdownTaskAtLine(c.normalized.text, lineIdx, checked))}
                  />
                </div>
              )}
              {c.newBlockAfter === blk.index && (
                <LiveRichBlock
                  key={`new-after-${blk.index}`} draft={c.newBlockDraft} testSuffix="composer-new"
                  placeholder={isZh ? '继续输入，或输入 / 插入块' : 'Continue typing, or / for blocks'}
                  readOnly={Boolean(disabled)} inline={{}} initialCaret="start" surfaceRef={richSurfaceRef}
                  compact autoFocus liveInlineFormat chatEnterMode
                  onEnterSubmit={() => { if (!c.popoverOpen && !isBareComposerTrigger(c.normalized.text)) onSubmit() }}
                  onChange={(next) => c.updateActiveBlock(next)}
                  onSplit={(before, after) => { if (before) c.updateActiveBlock(after ? `${before}\n\n${after}` : before) }}
                  onNavigate={c.navigateBlock} onKeyDown={c.handleRichKeyDown}
                  onEmptyBackspace={() => { c.setNewBlockAfter(null); c.setActiveBlockIdx(blk.index); c.setActiveCaret('end'); return true }}
                  onBlur={() => { if (!c.newBlockDraft && !c.popoverOpen) c.setNewBlockAfter(null) }}
                  onToggleSource={c.toggleSurfaceMode} onOverlayChange={c.updateOpen}
                  onCompositionChange={c.setComposing} onCaretChange={c.setCaretPos}
                />
              )}
            </Fragment>
          ))}
        </div>
      )}

      <div className={c.richActive ? 'sr-only pointer-events-none absolute h-0 w-0 overflow-hidden' : 'relative'}>
        {!c.richActive && c.inlineActive && !c.composing && (
          <ComposerInlineMirror value={c.normalized.text} entities={entities} scrollTop={c.scrollTop} className={className} />
        )}
        <textarea
          aria-label={textareaProps.placeholder} {...textareaProps}
          tabIndex={c.richActive ? -1 : textareaProps.tabIndex} aria-hidden={c.richActive ? true : undefined}
          data-mirrored={!c.richActive && c.inlineActive && !c.composing}
          onCompositionStart={() => c.setComposing(true)} onCompositionEnd={() => c.setComposing(false)}
          ref={textareaRef} value={c.normalized.text} disabled={disabled} data-testid={testId}
          onFocus={(e) => { c.setIsFocused(true); onFocus?.(e) }}
          onBlur={(e) => {
            if (e.relatedTarget && rootRef.current?.contains(e.relatedTarget as Node)) return
            c.setIsFocused(false); onBlur?.(e)
          }}
          onScroll={(e) => c.setScrollTop(e.currentTarget.scrollTop)}
          onSelect={(e) => c.setCaretPos(e.currentTarget.selectionStart === e.currentTarget.selectionEnd ? e.currentTarget.selectionStart : -1)}
          onClick={(e) => c.setCaretPos(e.currentTarget.selectionStart === e.currentTarget.selectionEnd ? e.currentTarget.selectionStart : -1)}
          onKeyUp={(e) => c.setCaretPos(e.currentTarget.selectionStart === e.currentTarget.selectionEnd ? e.currentTarget.selectionStart : -1)}
          onChange={(e) => {
            if (!c.richActive) c.resizeTextarea(e.currentTarget)
            c.setScrollTop(e.currentTarget.scrollTop)
            c.commitText(e.currentTarget.value, e.currentTarget.selectionStart, (e.nativeEvent as InputEvent).inputType)
          }}
          onKeyDown={c.handleTextareaKeyDown}
          className={`weft-bare-input relative z-[1] ${singleLineGuard} ${
            !c.richActive && c.inlineActive && !c.composing ? 'caret-[var(--ink)] selection:bg-[var(--signal)]/20' : ''
          } ${className}`}
        />
      </div>
      {showBudget && <ContextBudgetMeter text={c.normalized.text} entitiesCount={entities.length} />}
    </div>
  )
}
